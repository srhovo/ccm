const { assert, run } = require('./helpers.cjs');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');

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
    await touch.goto(pathToFileURL(resolve(__dirname, '../index.html')).href);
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
    assert.deepEqual(errors, []);
    assert.deepEqual(requests, []);
    console.log('PASS file URL, touch input, motion enabled, offline recharge/debit, history and reload');
});
