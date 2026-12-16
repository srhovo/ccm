// Drive both real pages with a fixed clock. Compare strings without trimming,
// parsing or rounding the receipt, clipboard or exported JSON.
const { run, current, original, assert } = require('./helpers.cjs');
const { readFile } = require('node:fs/promises');

async function scenario(page) {
    const snapshots = await page.evaluate(async () => {
        const $ = id => document.getElementById(id);
        const click = id => $(id).click();
        const input = (id, value, type = 'input') => {
            $(id).value = value;
            $(id).dispatchEvent(new Event(type, { bubbles: true }));
        };
        const data = app.manager;
        const out = {};
        const capture = step => {
            out[step] = {
                backup: data.exportData(),
                clipboard: copies.slice(),
                card: $('card-content').textContent,
                storage: [localStorage.clubCardConfig, localStorage.clubCardBosses],
                fields: ['operation-amount', 'operation-project', 'vip-note', 'co-holder', 'exchange-coin'].map(id => $(id).value),
                projects: JSON.stringify(data.currentProjects),
                selected: data.currentBoss
            };
        };
        const order = text => {
            click('extract-order-btn');
            input('extract-order-input', text);
            click('apply-order-extract-btn');
        };
        const debit = async () => {
            click('copy-and-consume-btn');
            await Promise.resolve();
        };
        capture('empty');
        input('club-name', '下雪·俱乐部', 'change');
        click('auto-lock');
        click('lock-btn');
        click('lock-btn');
        capture('lock');
        click('auto-lock');
        click('lock-btn');
        for (const name of ['小雪', '小帆', '小阳', '小雪']) {
            input('new-boss-name', name);
            click('add-boss-btn');
        }
        input('operation-amount', '250.555');
        input('vip-note', '首充');
        click('recharge-btn');
        capture('recharge');
        input('co-holder', '小雪 & 桃桃');
        input('vip-note', 'VIP 备注 <&>');
        input('exchange-coin', '100币');
        click('update-info-btn');
        capture('info');
        input('operation-amount', '35.30');
        input('operation-project', '🎙️ 试音 & 练歌');
        await debit();
        capture('manual');
        input('operation-amount', '9999');
        await debit();
        capture('insufficient');
        input('operation-amount', '0.01');
        await debit();
        capture('no project');
        data.addSeparatorScheme('星空', 'multiple', '🍁', ['🌙', '🌟']);
        const id = data.config.separatorSettings.separatorSchemes.at(-1).id;
        data.applySeparatorScheme(id);
        data.updateSeparatorScheme(id, '星空2', 'multiple', '🍃', ['🌙', '🌟']);
        data.toggleSeparatorLock();
        capture('scheme');
        app.selectBoss('小雪');
        order('派单：沫沫\n陪陪：绛于 下雪、小阳，小帆\n老板：小阳\n类型：同心结\n时长：2h\n总价：35元\n备注：甜蜜模式');
        capture('matched');
        input('vip-note', '存单');
        order('陪陪:小帆,小橘\n老板:小\n类型:双排\n总价:8.09\n备注:甜蜜');
        order('陪陪:小帆\n类型:唱歌\n总价:18.05');
        capture('multiple');
        document.querySelector('.multi-project-remove-btn').click();
        capture('remove');
        order('陪陪: 小澈\n类型: 歌\n总价: 5');
        input('operation-amount', '9.99');
        await debit();
        capture('mismatched amount');
        input('exchange-coin', '¥ 22');
        order('陪陪:星\n类型:一起玩\n总价:8');
        click('clear-projects-btn');
        click('clear-all-inputs-btn');
        capture('clear');
        data.toggleSeparatorLock();
        data.deleteSeparatorScheme(id);
        data.updateBoss('小阳', { name: '小阳2', initialBalance: '188.888', notes: '跳舞' });
        data.deleteBoss('小雪');
        capture('rename-adjust-delete');
        out.search = ['xy', 'x', '小', '桃桃', '跳舞', ' ', '🍀'].map(q => data.searchBosses(q));
        out.backups = ['', '{}', '[]', 'null', '{', '{"config":null,"bosses":{}}',
            '{"schemaVersion":2,"config":{},"bosses":{}}', '{"config":{},"bosses":{"x":{"remaining":-2}}}',
            '{"config":{},"bosses":{"x":{"records":[{"amount":"abc"}]}}}', data.exportData()
        ].map(raw => data.validateImportPayload(raw));
        out.order = ['', '总价:0', '陪陪：甲、乙\n类型：舞\n总价：39.999元', '老板:小明\n陪陪: 王,小于\n总价：-2\n类型:a'].map(text => data.extractOrderInfo(text));
        out.values = [0, '', '  ', 'NaN', -1, .004, .005, .015, 1.005, 999999999999, 1e12, 1e12+1].map(v => [data.parseMoney(v), data.formatMoney(v)]);
        click('export-data-btn');
        click('copy-export-data-btn');
        capture('export');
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
    snapshots.imported = await page.evaluate(() => app.manager.exportData());
    await page.reload();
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
