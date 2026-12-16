const { run, assert } = require('./helpers.cjs');

async function mobile(page) {
    const click = id => page.locator('#' + id).click();
    const fill = (id, value) => page.fill('#' + id, value);
    const state = () => page.evaluate(() => app.manager.exportData());
    const selected = () => page.evaluate(() => app.manager.currentBoss);
    const text = id => page.textContent('#' + id);
    await click('club-btn');
    await fill('club-name', '下雪·CLUB');
    await click('lock-btn');
    assert.ok(await page.isDisabled('#club-name'));
    await click('lock-btn');
    await page.keyboard.press('Escape');
    assert.equal(await text('club-label'), '下雪·CLUB');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'club-btn');
    await fill('new-boss-name', '小雪');
    await page.press('#new-boss-name', 'Enter');
    assert.equal(await selected(), '小雪');
    await fill('operation-amount', '200.01');
    await click('recharge-btn');
    await click('boss-management-title');
    await page.locator('.boss-edit-btn').click();
    await fill('edit-boss-name', '<雪 & 月>');
    await fill('edit-boss-initial-balance', '195.15');
    await fill('edit-boss-coholder', '🌷');
    await fill('edit-boss-notes', '测试备注');
    await click('save-boss-edit-btn');
    assert.equal(await selected(), '<雪 & 月>');
    assert.equal(await text('current-balance'), '¥ 195.15');
    await fill('boss-search', 'abc');
    assert.ok(await page.isVisible('#empty-list'));
    await fill('boss-search', '备注');
    assert.ok(await page.isVisible('.boss-item'));
    await page.locator('.boss-delete-btn').click();
    await click('confirm-no-btn');
    assert.equal(await selected(), '<雪 & 月>');
    await page.locator('.select-boss').click();
    await click('open-separator-settings-btn');
    await click('separator-mode-multiple');
    await page.locator('#multiple-separator-presets button').last().click();
    await click('save-separator-btn');
    await fill('scheme-name', '星星');
    await click('confirm-yes-btn');
    await page.locator('.separator-card-edit').click();
    await fill('multiple-separators', '🌷 🍥');
    await click('save-separator-btn');
    await fill('scheme-name', '花');
    await click('confirm-yes-btn');
    assert.ok((await text('separator-cards-container')).includes('花'));
    await click('separator-lock-btn');
    assert.ok(await page.isDisabled('.separator-card-delete'));
    assert.ok(await page.isDisabled('#multiple-separators'));
    await click('separator-lock-btn');
    await click('close-separator-modal');
    await click('extract-order-btn');
    await fill('extract-order-input', '总价:100');
    assert.ok(await page.isDisabled('#apply-order-extract-btn'));
    await page.evaluate(() => { window.pasteText = '老板：<雪 & 月>\n陪陪：星,月\n类型：唱歌\n总价：20\n备注：甜蜜'; });
    await click('paste-order-btn');
    assert.ok((await text('extract-auto-result')).includes('老板已匹配'));
    await click('apply-order-extract-btn');
    assert.equal(await page.inputValue('#operation-project'), ' 🌷星 月甜蜜唱歌 20');
    await fill('operation-amount', '12');
    assert.ok(await page.isVisible('#amount-warning'));
    await fill('operation-amount', '20');
    const before = await state();
    await page.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        document.execCommand = () => false;
        document.querySelector('#copy-and-consume-btn').click();
        document.querySelector('#copy-and-consume-btn').click();
    });
    await page.waitForFunction(() => document.querySelector('#status-bar').textContent.includes('复制失败'));
    assert.equal(await text('current-balance'), '¥ 175.15');
    const after = await state();
    assert.notEqual(before, after);
    await page.evaluate(() => { navigator.clipboard.writeText = async text => { copies.push(text); }; });
    await click('copy-only');
    assert.equal(await state(), after);
    assert.equal(await page.evaluate(() => copies.at(-1)), await text('card-content'));
    await click('view-history-btn');
    assert.equal(await page.locator('.history-item').count(), 3);
    await click('close-history-modal');
    await click('open-separator-settings-btn');
    await page.locator('.separator-card-delete').click();
    await click('confirm-yes-btn');
    assert.equal(await page.locator('.separator-card').count(), 1);
    await click('save-separator-btn');
    await click('confirm-yes-btn');
    await click('clear-separators-btn');
    await click('confirm-yes-btn');
    assert.equal(await page.locator('.separator-card').count(), 1);
    await click('close-separator-modal');
    await click('boss-management-title');
    await page.locator('.boss-delete-btn').click();
    await click('confirm-yes-btn');
    assert.equal(await selected(), null);
    assert.equal(await text('boss-count'), '0');
    console.log('PASS mobile account, search, lock, scheme CRUD, extraction, double click, clipboard denial and retry');
}

async function failures(page) {
    const result = await page.evaluate(async () => {
        const m = app.manager;
        const checks = [];
        const check = (value, label) => { if (!value) throw new Error(label); checks.push(label); };
        m.addBoss('小阳', '小雪', 10);
        m.selectBoss('小阳');
        const snapshot = () => JSON.stringify([m.exportData(), m.currentBoss, localStorage.clubCardConfig, localStorage.clubCardBosses]);
        const before = snapshot();
        const write = Storage.prototype.setItem;
        let failedKey = 'clubCardBosses';
        Storage.prototype.setItem = function(key, value) {
            if (key === failedKey) throw new DOMException('quota', 'QuotaExceededError');
            return write.call(this, key, value);
        };
        check(!m.recharge(5) && snapshot() === before, 'recharge rollback');
        check(!m.consume({ amount: 1 }).success && snapshot() === before, 'debit rollback');
        check(!m.updateBossInfo('x', 'changed') && snapshot() === before, 'info rollback');
        check(!m.updateBoss('小阳', { name: '月' }).success && snapshot() === before, 'rename rollback');
        check(!m.deleteBoss('小阳').success && snapshot() === before, 'delete rollback');
        check(!m.addBoss('月').success && snapshot() === before, 'add rollback');
        check(!m.importData('{"config":{"clubName":"other"},"bosses":{}}') && snapshot() === before, 'second key rollback');
        failedKey = 'clubCardConfig';
        check(!m.toggleLock() && snapshot() === before, 'lock rollback');
        check(!m.updateSeparatorSettings('single', 'a') && snapshot() === before, 'separator rollback');
        Storage.prototype.setItem = write;
        const payload = JSON.parse(m.exportData());
        for (const bad of [
            { ...payload, bosses: { x: { name: '__proto__' } } },
            { ...payload, bosses: { a: { name: 'b' }, b: {} } },
            { ...payload, bosses: Object.fromEntries(Array.from({ length: 51 }, (_, n) => [n, {}])) },
            { ...payload, config: { separatorSettings: { mode: 'bad' } } }
        ]) {
            const raw = JSON.stringify(bad);
            check(!m.validateImportPayload(raw).ok && !m.importData(raw) && snapshot() === before, 'invalid backup');
        }
        app.backup.showImportModal();
        const source = document.getElementById('import-data');
        const confirm = document.getElementById('confirm-import-btn');
        const tooMany = { config: {}, bosses: { x: { records: Array.from({ length: 5001 }, () => ({ amount: 1 })) } } };
        source.value = JSON.stringify(tooMany);
        source.dispatchEvent(new Event('input'));
        check(!confirm.disabled && document.querySelector('#import-validate-pill').textContent.includes('5,000') &&
            snapshot() === before, 'record cap warning');
        const file = { name: 'test.json', type: 'application/json', size: 100, text: async () => m.exportData() };
        await app.backup.handleImportFileSelection(file);
        check(!confirm.disabled && snapshot() === before, 'preflight only');
        await app.backup.handleImportFileSelection({ ...file, size: 6 * 1024 ** 2 });
        check(confirm.disabled && !source.value, 'size rejection');
        await app.backup.handleImportFileSelection({ ...file, name: 'test.zip' });
        check(confirm.disabled, 'extension rejection');
        let resolve;
        const delayed = () => app.backup.handleImportFileSelection({ ...file, text: () => new Promise(r => { resolve = r; }) });
        const pending = delayed();
        source.value = 'editing';
        source.dispatchEvent(new Event('input'));
        resolve(m.exportData());
        await pending;
        check(source.value === 'editing' && confirm.disabled, 'late read after edit');
        const pendingClose = delayed();
        document.getElementById('cancel-import-btn').click();
        resolve(m.exportData());
        await pendingClose;
        check(!source.value && confirm.disabled && snapshot() === before, 'late read after dismiss');
        localStorage.clubCardConfig = '{';
        return checks.length;
    });
    await page.reload();
    assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('clubCardConfig_corrupt_')).length), 1);
    assert.equal(await page.textContent('#boss-count'), '1');
    console.log('PASS', result, 'failure/validation checks + corrupt storage recovery');
}

async function layout(page) {
    await page.evaluate(() => {
        const m = app.manager;
        const unsafe = '<img src="x" onerror="window.injected=true">';
        const long = '超级长的名字'.repeat(10) + '💜';
        const bosses = {};
        for (let i = 0; i < 50; i++) bosses[long + i] = { coHolder: 'x'.repeat(120), remaining: 999999999999.99, totalRecharge: 999999999999.99 };
        bosses[long + 0].records = Array.from({ length: 5000 }, (_, i) => ({ amount: i, note: unsafe + i, type: '消费' }));
        m.importData(JSON.stringify({ config: { clubName: 'A'.repeat(120) }, bosses }));
        app.renderClub();
        app.selectBoss(long + 0);
        app.generateCard();
        m.addProjectToCurrent({ amount: 50, peiwanNames: [unsafe], projectType: 'X'.repeat(120) });
        app.orders.render(true);
    });
    assert.ok(await page.isVisible('#history-warning'));
    const sizes = [[320,568],[360,640],[375,667],[390,844],[430,932],[540,720],[760,800],[768,1024],[820,430],[1024,768],[1051,760],[1280,720],[1366,768],[1440,900]];
    const problems = [];
    for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => app.directory.expand(true));
        const errors = await page.evaluate(() => {
            const problems = [];
            for (const el of document.querySelectorAll('body, main, .panel, .membership, .figures, .member, #boss-list, #multi-project-list, .action-row, .row, .topbar, button, #card-content')) {
                if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) problems.push([el.id || el.className || el.tagName, el.clientWidth, el.scrollWidth]);
            }
            return problems;
        });
        if (errors.length) problems.push({ width, errors: errors.slice(0, 6) });
    }
    assert.deepEqual(problems, []);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.evaluate(() => app.directory.showHistory());
    assert.equal(await page.locator('.history-item').count(), 60);
    await page.evaluate(() => {
        const more = document.querySelector('#more-history');
        for (let i = 0; i < 84 && !more.hidden; i++) more.click();
    });
    assert.equal(await page.locator('.history-item').count(), 5000);
    assert.equal(await page.locator('.history-item b').last().innerText(), '-0.00');
    assert.equal(await page.locator('img').count(), 0);
    await page.keyboard.press('Escape');
    await page.waitForSelector('#history-modal:not([open])', { state: 'attached' });
    assert.equal(await page.locator('.history-item').count(), 0);
    for (const id of ['club-btn', 'open-separator-settings-btn', 'extract-order-btn', 'export-data-btn', 'import-data-btn']) {
        await page.locator('#' + id).click();
        const overflow = await page.evaluate(() => [...document.querySelectorAll('dialog[open], dialog[open] .body,dialog[open] footer')]
            .some(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().bottom > innerHeight + 1));
        assert.equal(overflow, false, id);
        await page.keyboard.press('Escape');
        await page.waitForSelector('dialog[open]', { state: 'detached' });
    }
    console.log('PASS', sizes.length, 'viewport sizes, 50 bosses, long text, 5000 history items, dialogs');
}

run(async open => {
    await mobile(await open(undefined, { width: 390, height: 844 }));
    await failures(await open());
    await layout(await open());
});
