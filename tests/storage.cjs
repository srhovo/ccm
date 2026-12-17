const { run, current, original, assert } = require('./helpers.cjs');
const { readFile } = require('node:fs/promises');

async function loadNew(page) {
    await page.unroute('**/*');
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: current }));
    await page.goto('https://ccm.test/');
    return page.evaluate(() => app.ready);
}
async function reload(page) {
    await page.reload();
    assert.ok(await page.evaluate(() => app.ready));
}
async function download(page, id) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#' + id)]);
    const bytes = await readFile(await file.path());
    assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf');
    return JSON.parse(bytes.subarray(3).toString('utf8'));
}

async function migration(open) {
    const page = await open(original());
    const old = await page.evaluate(() => {
        const m = app.manager;
        m.addBoss('雪', '风', 96.34);
        m.selectBoss('雪');
        m.recharge(21, '老账');
        m.updateClubName('雪·俱乐部');
        const bosses = JSON.parse(localStorage.clubCardBosses);
        for (let i = 0; i < 70; i++) bosses['老板' + i] = { remaining: 1.5, totalRecharge: 1.5 };
        bosses['雪'].records.push(...Array.from({ length: 5005 }, (_, i) => ({ type: '消费', amount: i, note: '记录' + i })));
        localStorage.clubCardBosses = JSON.stringify(bosses);
        return [localStorage.clubCardConfig, localStorage.clubCardBosses];
    });
    assert.ok(await loadNew(page));
    const migrated = await page.evaluate(async () => {
        const m = app.manager;
        const boss = m.bosses['雪'];
        const last = await m.store.history(m.head.version, boss, 5005, 5006);
        return [m.config.clubName, boss.remaining, boss.count, m.getBossCount(), last[0].note];
    });
    assert.deepEqual(migrated, ['雪·俱乐部', 117.34, 5006, 71, '记录5004']);
    await page.evaluate(async () => {
        const m = app.manager;
        m.selectBoss('雪');
        await m.consume({ amount: '7.34', project: '舞', note: '迁移后' });
        await m.updateBoss('雪', { name: '新雪' });
    });
    await reload(page);
    assert.deepEqual(await page.evaluate(() => [localStorage.clubCardConfig, localStorage.clubCardBosses]), old);
    assert.deepEqual(await page.evaluate(() => {
        const m = app.manager;
        return [m.bosses['新雪'].remaining, m.bosses['新雪'].count, m.getBossCount(), '雪' in m.bosses];
    }), [110, 5007, 71, false]);
    await page.evaluate(() => app.manager.deleteBoss('新雪'));
    await reload(page);
    await page.click('#open-storage');
    await page.click('#recover-deleted');
    await page.waitForSelector('#storage-modal', { state: 'hidden' });
    await reload(page);
    const restored = await page.evaluate(async () => JSON.parse(await app.manager.exportData()).bosses['新雪']);
    assert.equal(restored.records.length, 5007);
    assert.equal(restored.records.at(-1).after, 110);
    console.log('PASS one-time migration >50 / >5000, original keys retained, rename and delete recovery across restarts');
}

async function concurrency(open) {
    const first = await open();
    await first.evaluate(() => app.manager.addBoss('小雪', '无', 100));
    const second = await first.context().newPage();
    assert.ok(await loadNew(second));
    const attempt = page => page.evaluate(async () => {
        const m = app.manager;
        m.selectBoss('小雪');
        try { return (await m.consume({ amount: 60, project: '一起玩' })).success; }
        catch (error) { return error.message.includes('其他页面更新') ? 'conflict' : error.message; }
    });
    const results = await Promise.all([attempt(first), attempt(second)]);
    assert.deepEqual([...results].sort(), ['conflict', true]);
    const stale = results[0] === 'conflict' ? first : second;
    assert.equal(await stale.evaluate(() => app.manager.bosses['小雪'].remaining), 100);
    assert.equal(await stale.evaluate(() => app.manager.importData('{"config":{},"bosses":{}}')), false);
    await reload(first);
    const after = await first.evaluate(async () => JSON.parse(await app.manager.exportData()).bosses['小雪']);
    assert.deepEqual([after.remaining, after.records.length, after.records[0].before, after.records[0].after], [40, 1, 100, 40]);
    await second.close();
    console.log('PASS concurrent two-tab debit, stale import refused, exactly one durable record');
}

async function largeBackup(open) {
    const page = await open();
    page.setDefaultTimeout(45000);
    const bosses = {};
    for (let i = 0; i < 2500; i++) bosses['老板' + i] = { remaining: 100, totalRecharge: 100 };
    bosses['老板2499'].records = Array.from({ length: 6200 }, (_, i) => ({
        type: '信息更新', amount: 0, note: '长备注'.repeat(100) + i, timestamp: '2026/6/1 08:00:00'
    }));
    const json = Buffer.from(JSON.stringify({ schemaVersion: 1, app: 'CCM', config: {}, bosses }));
    assert.ok(json.byteLength > 5 * 1024 * 1024);
    await page.evaluate(async () => {
        const m = app.manager;
        await m.addBoss('保留的老板', '原持卡人', 777);
        m.selectBoss('保留的老板');
        await m.recharge(1);
    });
    await page.click('#import-data-btn');
    await page.setInputFiles('#import-file-input', { name: '账本.json', mimeType: 'application/json', buffer: json });
    await page.waitForSelector('#confirm-import-btn:enabled');
    assert.match(await page.textContent('#import-validate-pill'), /2500.*6200/);
    await page.click('#confirm-import-btn');
    await page.waitForSelector('#import-modal', { state: 'hidden' });
    await reload(page);
    assert.equal(await page.textContent('#boss-count'), '2500');
    assert.equal(await page.locator('.boss-item').count(), 60);
    await page.click('#more-bosses');
    assert.equal(await page.locator('.boss-item').count(), 120);
    await page.fill('#boss-search', '老板2499');
    await page.click('.select-boss');
    await page.fill('#operation-amount', '7.99');
    await page.click('#copy-and-consume-btn');
    await page.waitForFunction(() => app.manager.bosses['老板2499'].count === 6201);
    await page.fill('#new-boss-name', '第2501位');
    await page.click('#add-boss-btn');
    await page.waitForFunction(() => app.manager.getBossCount() === 2501);
    await reload(page);
    await page.click('#open-storage');
    const previous = await download(page, 'download-checkpoint');
    assert.deepEqual(Object.keys(previous.bosses), ['保留的老板']);
    assert.equal(previous.bosses['保留的老板'].remaining, 778);
    assert.equal(previous.bosses['保留的老板'].records[0].amount, 1);
    await page.click('#backup-now');
    const data = await download(page, 'download-export-file-btn');
    assert.equal(Object.keys(data.bosses).length, 2501);
    const rows = data.bosses['老板2499'].records;
    assert.equal(rows.length, 6201);
    assert.deepEqual(rows.slice(0, 6200), bosses['老板2499'].records);
    assert.equal(rows.at(-1).after, 92.01);
    assert.equal(data.bosses['老板2499'].remaining, 92.01);
    const full = await readFileFromExport(page);
    await page.click('#cancel-export-btn');
    await page.click('#import-data-btn');
    await page.setInputFiles('#import-file-input', { name: '重导入.json', mimeType: 'application/json', buffer: full });
    await page.click('#confirm-import-btn:enabled');
    await page.waitForSelector('#import-modal', { state: 'hidden' });
    await reload(page);
    const info = await page.evaluate(() => [app.manager.getDataStats(), app.manager.bosses['老板2499'].remaining]);
    assert.deepEqual(info, [{ bossCount: 2501, recordCount: 6201 }, 92.01]);
    console.log('PASS', json.byteLength, 'byte input,', full.length, 'byte export reimported, 2501 bosses, 6201 entries and pre-import recovery');
}

async function readFileFromExport(page) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download-export-file-btn')]);
    return readFile(await file.path());
}

async function blocked(open) {
    const page = await open(original());
    await page.evaluate(() => { localStorage.clubCardBosses = '{bad'; });
    assert.equal(await loadNew(page), false);
    assert.ok(await page.isHidden('main'));
    assert.equal(await page.evaluate(() => localStorage.clubCardBosses), '{bad');
    assert.equal(await page.evaluate(() => app.manager.store.load()), null);
    const rescue = await download(page, 'rescue-legacy');
    assert.equal(rescue.clubCardBosses, '{bad');
    page.once('dialog', d => d.accept());
    const recovery = Buffer.from('{"config":{},"bosses":{"恢复":{"remaining":9,"totalRecharge":9}}}');
    await Promise.all([
        page.waitForEvent('load'),
        page.setInputFiles('#rescue-file', { name: 'backup.json', mimeType: 'application/json', buffer: recovery })
    ]);
    assert.ok(await page.evaluate(() => app.ready));
    assert.equal(await page.evaluate(() => app.manager.bosses['恢复'].remaining), 9);
    await page.evaluate(async () => {
        app.manager.store.db.close();
        await new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase(DATABASE);
            request.onsuccess = resolve;
            request.onerror = reject;
        });
    });
    await page.reload();
    assert.equal(await page.evaluate(() => app.ready), false);
    assert.match(await page.textContent('#startup-message'), /迁移标记/);
    const denied = await open(original());
    await denied.addInitScript(() => {
        IDBFactory.prototype.open = () => { throw new DOMException('denied', 'SecurityError'); };
    });
    assert.equal(await loadNew(denied), false);
    assert.ok(await denied.isHidden('main'));
    assert.ok(await denied.isHidden('#rescue-label'));
    console.log('PASS damaged legacy data, raw rescue, explicit backup recovery, missing DB guard, access denied');
}

async function interrupted(open) {
    const page = await open();
    await page.evaluate(async () => {
        const m = app.manager;
        await m.addBoss('雪', '无', 50);
        app.selectBoss('雪');
        const add = IDBObjectStore.prototype.add;
        IDBObjectStore.prototype.add = function(value, key) {
            if (this.name === 'records') throw new DOMException('not enough storage', 'QuotaExceededError');
            return add.call(this, value, key);
        };
        navigator.clipboard.write = async items => {
            const data = await items[0].getType('text/plain');
            copies.push(await data.text());
        };
    });
    await page.fill('#operation-amount', '15');
    await page.fill('#operation-project', '测试');
    await page.click('#copy-and-consume-btn');
    await page.waitForFunction(() => document.querySelector('#status-bar').textContent.includes('空间不足'));
    assert.equal(await page.inputValue('#operation-amount'), '15');
    assert.equal(await page.evaluate(() => copies.length), 0);
    assert.equal(await page.textContent('#current-balance'), '¥ 50.00');
    await reload(page);
    const row = await page.evaluate(() => app.manager.bosses['雪']);
    assert.equal(row.remaining, 50);
    assert.equal(row.count, 0);
    console.log('PASS quota rejection between account and history write, no clipboard output, input retained, reload consistent');
}

async function integrity(open) {
    const page = await open();
    await page.evaluate(async () => {
        const m = app.manager;
        await m.addBoss('导入前', '无', 168);
        if (!await m.importData(JSON.stringify({ config: {}, bosses: { x: { remaining: 5, records: [{ amount: 5 }] } } }))) {
            throw new Error(m.lastImportError);
        }
        const tx = m.store.db.transaction(['records'], 'readwrite');
        tx.objectStore('records').clear();
        await new Promise((resolve, reject) => {
            tx.oncomplete = resolve;
            tx.onabort = reject;
        });
    });
    await page.reload();
    assert.equal(await page.evaluate(() => app.ready), false);
    assert.match(await page.textContent('#startup-message'), /完整性/);
    assert.ok(await page.isHidden('main'));
    assert.ok(await page.isHidden('#rescue-label'));
    const backup = await download(page, 'rescue-checkpoint');
    assert.equal(backup.bosses['导入前'].remaining, 168);
    console.log('PASS incomplete database blocks writes and still exposes the previous recovery copy');
}

async function failedMigration(open) {
    const page = await open(original());
    const raw = await page.evaluate(() => {
        app.manager.addBoss('原账', '无', 500);
        return localStorage.clubCardBosses;
    });
    await page.addInitScript(() => {
        if (sessionStorage.testAbort) return;
        sessionStorage.testAbort = 'once';
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(value, key) {
            const request = put.call(this, value, key);
            if (this.name === 'meta') this.transaction.abort();
            return request;
        };
    });
    assert.equal(await loadNew(page), false);
    assert.deepEqual(await page.evaluate(async () => [
        localStorage.clubCardBosses, localStorage.getItem(MIGRATED), await app.manager.store.load()
    ]), [raw, null, null]);
    await reload(page);
    assert.equal(await page.evaluate(() => app.manager.bosses['原账'].remaining), 500);
    console.log('PASS interrupted first migration leaves no marker, preserves legacy bytes and retries successfully');
}

async function deferredClipboard(open) {
    const page = await open();
    await page.evaluate(async () => {
        const m = app.manager;
        await m.addBoss('测试', '无', 100);
        app.selectBoss('测试');
        navigator.clipboard.write = async items => {
            const data = await items[0].getType('text/plain');
            const stored = await m.store.load();
            window.whenCopied = [stored.bosses['测试'].remaining, stored.bosses['测试'].count];
            copies.push(await data.text());
        };
        navigator.clipboard.writeText = async () => { throw new Error('unexpected fallback'); };
        const original = m.store.write.bind(m.store);
        m.store.write = (...args) => new Promise(resolve => {
            window.release = () => resolve(original(...args));
        });
    });
    await page.fill('#operation-amount', '35.50');
    await page.fill('#operation-project', '唱歌');
    await page.click('#copy-and-consume-btn');
    await page.evaluate(() => document.querySelector('#copy-and-consume-btn').click());
    assert.deepEqual(await page.evaluate(() => [
        app.manager.busy, app.manager.bosses['测试'].remaining, copies.length,
        document.querySelector('#operation-amount').value, document.querySelector('#copy-only').disabled
    ]), [true, 100, 0, '35.50', true]);
    await page.evaluate(() => window.release());
    await page.waitForFunction(() => copies.length === 1);
    assert.deepEqual(await page.evaluate(() => window.whenCopied), [64.5, 1]);
    assert.equal(await page.evaluate(() => copies[0]), await page.textContent('#card-content'));
    await reload(page);
    assert.equal(await page.evaluate(() => app.manager.bosses['测试'].remaining), 64.5);
    console.log('PASS delayed commit, rapid repeat tap, clipboard released only after durable balance and record');
}

run(async open => {
    await deferredClipboard(open);
    await failedMigration(open);
    await integrity(open);
    await migration(open);
    await concurrency(open);
    await blocked(open);
    await interrupted(open);
    await largeBackup(open);
});
