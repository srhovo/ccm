const { assert, run } = require('./helpers.cjs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const pairs = require('./orders-fixture.cjs');

run(async open => {
    const page = await open();
    const context = page.context();
    const touch = await context.browser().newPage({
        hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2, reducedMotion: 'no-preference', offline: true
    });
    const errors = [];
    const requests = [];
    touch.on('request', request => {
        if (request.url().startsWith('http')) requests.push(request.url());
    });
    touch.on('pageerror', e => errors.push(e.message));
    touch.setDefaultTimeout(4000);
    await touch.goto(pathToFileURL(resolve(process.env.CCM_TRIAL || resolve(__dirname, '../index.html'))).href);
    await touch.fill('#new-boss-name', '小雪');
    await touch.tap('#add-boss-btn');
    await touch.waitForFunction(() => !app.manager.busy);
    await touch.fill('#operation-amount', '200');
    await touch.tap('#recharge-btn');
    await touch.waitForFunction(() => !app.manager.busy);
    await touch.fill('#operation-amount', '33.33');
    await touch.fill('#operation-project', '唱歌');
    await touch.tap('#copy-and-consume-btn');
    await touch.waitForFunction(() => !app.manager.busy);
    assert.equal(await touch.textContent('#current-balance'), '¥ 166.67');
    assert.match(await touch.textContent('#card-content'), /剩余金额：167/);
    await touch.tap('#view-history-btn');
    await touch.waitForSelector('.history-item');
    assert.equal(await touch.locator('.history-item').count(), 2);
    await touch.tap('#close-history-modal');
    await touch.reload();
    await touch.tap('.select-boss');
    assert.equal(await touch.textContent('#current-balance'), '¥ 166.67');
    await touch.evaluate(async () => {
        for (const name of ['嘟嘟', '小1']) await app.manager.addBoss(name, '无', 500);
        app.directory.refresh();
    });
    // Emulate a mobile input event with multiline data, no ClipboardEvent.
    for (const [i, text] of pairs.split('\n\n').entries()) {
        await touch.fill('#operation-project', text);
        await touch.waitForFunction(n => app.manager.batch?.orders.length === n && !app.manager.busy, i+1);
    }
    assert.equal(await touch.locator('#home-modes button').count(), 3);
    assert.match(await touch.innerText('#home-pay-info'), /217\.8.*14\.52/);
    await touch.tap('#format-text');
    for (const i of [0,1]) {
        await touch.locator('#home-debits [data-home-action]').nth(i).tap();
        await touch.waitForFunction(n => !app.manager.busy && app.manager.batch.receipts.length === n, i+1);
        if (await touch.isVisible('dialog[open]')) await touch.keyboard.press('Escape');
    }
    await touch.reload();
    await touch.waitForFunction(() => app.ready);
    assert.deepEqual(await touch.evaluate(() => ['小雪', '嘟嘟', '小1'].map(name => {
        const b = app.manager.bosses[name];
        return [b.remaining, b.count];
    })), [[166.67,2],[368,1],[341.6,1]]);
    assert.deepEqual(await touch.locator('.home-group [data-home-action]').allTextContents(), ['复制文字','复制文字']);
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log('PASS file URL, touch, motion enabled, offline recharge, debit, two multiline inputs, calculator, receipts, history and reload');
});
