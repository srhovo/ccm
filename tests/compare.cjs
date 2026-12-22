// Drive both real pages with a fixed clock. Compare strings without trimming,
// parsing or rounding the receipt, clipboard or exported JSON.
const { run, current, original, assert } = require('./helpers.cjs');
const { readFile } = require('node:fs/promises');

async function scenario(page) {
    const snapshots = await page.evaluate(async () => {
        const $ = id => document.getElementById(id);
        const click = async id => {
            $(id).click();
            await app.manager.pendingSettings;
            while (app.manager.busy || (id === 'export-data-btn' && $('copy-export-data-btn').disabled)) {
                await new Promise(resolve => setTimeout(resolve, 1));
            }
        };
        const input = (id, value, type = 'input') => {
            $(id).value = value;
            $(id).dispatchEvent(new Event(type, { bubbles: true }));
        };
        const data = app.manager;
        const out = {};
        const capture = async step => {
            out[step] = {
                backup: await data.exportData(),
                clipboard: copies.slice(),
                // Compare the immutable receipt, not the newly introduced
                // uncommitted draft (whose rendering is tested in live.cjs).
                card: app.live && app.sharing.live
                    ? app.sharing.receipt ? app.sharing.text(app.sharing.receipt) : app.sharing.placeholder
                    : $('card-content').textContent,
                fields: ['operation-amount', 'operation-project', 'vip-note', 'co-holder', 'exchange-coin'].map(id => $(id).value),
                projects: JSON.stringify(data.currentProjects),
                selected: data.currentBoss
            };
        };
        const order = async text => {
            await click('extract-order-btn');
            input('extract-order-input', text);
            await click('apply-order-extract-btn');
        };
        const debit = async () => {
            await click('copy-and-consume-btn');
            await Promise.resolve();
        };
        await capture('empty');
        input('club-name', '下雪·俱乐部', 'change');
        await click('auto-lock');
        await click('lock-btn');
        await click('lock-btn');
        await capture('lock');
        await click('auto-lock');
        await click('lock-btn');
        for (const name of ['小雪', '小帆', '小阳', '小雪']) {
            input('new-boss-name', name);
            await click('add-boss-btn');
        }
        input('operation-amount', '250.555');
        input('vip-note', '首充');
        await click('recharge-btn');
        await capture('recharge');
        input('co-holder', '小雪 & 桃桃');
        input('vip-note', 'VIP 备注 <&>');
        input('exchange-coin', '100币');
        await click('update-info-btn');
        await capture('info');
        input('operation-amount', '35.30');
        input('operation-project', '🎙️ 试音 & 练歌');
        await debit();
        await capture('manual');
        input('operation-amount', '9999');
        await debit();
        await capture('insufficient');
        input('operation-amount', '0.01');
        await debit();
        await capture('no project');
        await data.addSeparatorScheme('星空', 'multiple', '🍁', ['🌙', '🌟']);
        const id = data.config.separatorSettings.separatorSchemes.at(-1).id;
        await data.applySeparatorScheme(id);
        await data.updateSeparatorScheme(id, '星空2', 'multiple', '🍃', ['🌙', '🌟']);
        await data.toggleSeparatorLock();
        await capture('scheme');
        app.selectBoss('小雪');
        await order('派单：沫沫\n陪陪：绛于 下雪、小阳，小帆\n老板：小阳\n类型：同心结\n时长：2h\n总价：35元\n备注：甜蜜模式');
        await capture('matched');
        input('vip-note', '存单');
        // Only same-account orders should still match the historical single
        // receipt. The old partial-name case is covered in project-flow.cjs.
        await order('陪陪:小帆,小橘\n老板:小阳\n类型:双排\n总价:8.09\n备注:甜蜜');
        await order('陪陪:小帆\n类型:唱歌\n总价:18.05');
        await capture('multiple');
        document.querySelector('.multi-project-remove-btn').click();
        await capture('remove');
        await order('陪陪: 小澈\n类型: 歌\n总价: 5');
        input('operation-amount', '9.99');
        await debit();
        await capture('mismatched amount');
        input('exchange-coin', '¥ 22');
        await order('陪陪:星\n类型:一起玩\n总价:8');
        await click('clear-projects-btn');
        await click('clear-all-inputs-btn');
        await capture('clear');
        await data.toggleSeparatorLock();
        await data.deleteSeparatorScheme(id);
        await data.updateBoss('小阳', { name: '小阳2', initialBalance: '188.888', notes: '跳舞' });
        await data.deleteBoss('小雪');
        await capture('rename-adjust-delete');
        out.search = ['xy', 'x', '小', '桃桃', '跳舞', ' ', '🍀'].map(q => data.searchBosses(q));
        out.backups = ['', '{}', '[]', 'null', '{', '{"config":null,"bosses":{}}',
            '{"schemaVersion":2,"config":{},"bosses":{}}', '{"config":{},"bosses":{"x":{"remaining":-2}}}',
            '{"config":{},"bosses":{"x":{"records":[{"amount":"abc"}]}}}', await data.exportData()
        ].map(raw => data.validateImportPayload(raw));
        out.order = ['', '总价:0', '陪陪：甲、乙\n类型：舞\n总价：39.999元', '老板:小明\n陪陪: 王,小于\n总价：-2\n类型:a'].map(text => data.extractOrderInfo(text));
        out.values = [0, '', '  ', 'NaN', -1, .004, .005, .015, 1.005, 999999999999, 1e12, 1e12+1].map(v => [data.parseMoney(v), data.formatMoney(v)]);
        await click('export-data-btn');
        await click('copy-export-data-btn');
        await capture('export');
        return out;
    });
    const [file] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#download-export-file-btn').click()
    ]);
    const bytes = await readFile(await file.path());
    assert.equal(bytes.subarray(0, 3).toString('hex'), 'efbbbf');
    assert.equal(bytes.subarray(3).toString('utf8'), snapshots.export.backup);
    assert.equal(file.suggestedFilename(), 'CCM备份_2026-06-03.json');
    await page.locator('#cancel-export-btn').click();
    await page.locator('#import-data-btn').click();
    await page.locator('#import-file-input').setInputFiles({ name: file.suggestedFilename(), mimeType: 'application/json', buffer: bytes });
    await page.locator('#confirm-import-btn:enabled').click();
    await page.waitForSelector('#import-modal', { state: 'hidden' });
    snapshots.imported = await page.evaluate(() => app.manager.exportData());
    await page.reload();
    await page.evaluate(() => app.ready);
    snapshots.reloaded = await page.evaluate(() => app.manager.exportData());
    return snapshots;
}

run(async open => {
    const before = await scenario(await open(original()));
    const after = await scenario(await open(current));
    for (const key of Object.keys(before)) {
        assert.deepEqual(after[key], before[key], 'Difference at ' + key);
        console.log('PASS', key);
    }
    assert.equal(after.manual.clipboard[0], after.manual.card);
    assert.equal(after.matched.selected, '小阳');
    assert.equal(after.multiple.selected, '小阳');
    assert.equal(after.multiple.fields[0], '61.14');
    assert.ok(after.multiple.fields[1].includes('甜蜜2h同心结'));
    assert.equal(after['mismatched amount'].clipboard.length, 3);
    assert.equal(after.export.clipboard.at(-1), after.export.backup);
    assert.equal(after.reloaded, after.imported);
});
