// Exercise the actual home input, not just the explicit batch dialog.
// Use isolated accounts only. Native clipboard calls run inside Chromium.
const { run, assert } = require('./helpers.cjs');
const { join } = require('node:path');
const { readFileSync } = require('node:fs');
const pairs = require('./orders-fixture.cjs');
const [first, second] = pairs.split('\n\n');

async function prepare(open) {
    const p = await open(undefined, { width: 390, height: 844 });
    await p.evaluate(async () => {
        for (const name of ['嘟嘟', '小1', '小阳']) await app.manager.addBoss(name, '无', 500);
        app.directory.refresh();
        app.selectBoss('小阳');
    });
    return p;
}

const balance = page => page.evaluate(() => Object.values(app.manager.bosses).map(b => [b.remaining, b.count]));
const row = name => '.home-group:has(.home-info strong:text-is("' + name + '")) [data-home-action]';

async function evidence(p, selector, name) {
    if (!process.env.CCM_EVIDENCE) return;
    const previous = p.viewportSize();
    await p.setViewportSize({width:390, height:1000});
    await p.waitForSelector('#status-bar', {state:'hidden'});
    await p.locator(selector).screenshot({path:join(process.env.CCM_EVIDENCE, name + '.png')});
    await p.setViewportSize(previous);
}

async function nativeFlow(open) {
    const p = await prepare(open);
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://ccm.test' });
    await p.evaluate(() => { delete navigator.clipboard; });
    const paste = async (text, n) => {
        await p.evaluate(text => navigator.clipboard.writeText(text), text);
        await p.focus('#operation-project');
        await p.keyboard.press('Control+v');
        await p.waitForFunction(n => app.manager.batch?.orders.length === n && !app.manager.busy, n);
        assert.equal(await p.locator('dialog[open]').count(), 0);
    };
    const copied = () => p.evaluate(() => navigator.clipboard.readText());
    const initial = await balance(p);
    assert.equal(await p.isVisible('#calculator'), true);
    await p.click('#home-pay');
    assert.equal(await p.isVisible('#empty-pay'), true);
    assert.equal(await p.isDisabled('#copy-pay'), true);
    await p.keyboard.press('Escape');
    await paste(first, 1);
    assert.equal(await p.innerText('#current-name'), '嘟嘟');
    await paste(second, 2);
    assert.equal(await p.inputValue('#operation-amount'), '');
    assert.equal(await p.inputValue('#operation-project'), '');
    assert.equal(await p.isVisible('#copy-and-consume-btn'), false);
    assert.equal(await p.locator('#home-debits [data-home-action]').count(), 2);
    assert.deepEqual(await p.locator('.home-info b').allTextContents(), ['¥132.00', '¥158.40']);
    assert.match(await p.innerText('#work-status'), /小逸.*2 单.*290\.40/);
    assert.match(await p.innerText('#home-pay-info'), /3 人到手 ¥217\.8.*团抽 ¥14\.52/);
    for (const [width,height] of [[320,568], [375,667], [768,1024], [1024,768], [1366,768], [390,844]]) {
        await p.setViewportSize({width,height});
        assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll(
            'body,.payment,.work-banner,#calculator,.home-group,#home-modes button,.home-group button,.action-row'
        )].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1).map(e => e.id || e.className)), [], String(width));
    }
    await evidence(p, '.payment', 'project');
    await p.click('#home-team');
    assert.equal(await copied(), '团抽总和 = 6.6 + 7.92 = 14.52');
    for (const [mode, check] of [['common', /下雪：108\.9/], ['project', /小1 \/ 手瓦 \/ 2h：2 人 × 59.4 = 118.8/],
        ['smart', /3 单独转账[\s\S]*单独：下雪 108\.9元/]]) {
        await p.click('[data-calculator=' + mode + ']');
        assert.equal(await p.getAttribute('[data-mode=' + mode + ']', 'aria-pressed'), 'true');
        assert.match(await p.innerText('#team-equation'), /14\.52/);
        assert.equal(await p.isVisible('#smart-status'), true);
        if (mode === 'common') await evidence(p, '#work-modal', 'orca');
        await p.click('#copy-pay');
        await p.waitForFunction(() => $('status-bar').textContent === '已复制结账文案');
        assert.match(await copied(), check);
        const [download] = await Promise.all([p.waitForEvent('download'), p.click('#export-pay')]);
        const [title, detail, lines] = {
            common: ['常规', '下雪,108.9,49.5 + 59.4 = 108.9', 4],
            project: ['同项目', '下雪 / 日记,59.4,2,118.8', 3],
            smart: ['智能', '单独转账,108.9,1,下雪', 4]
        }[mode];
        assert.equal(download.suggestedFilename(), title + '结账导出.csv');
        const csv = readFileSync(await download.path(), 'utf8');
        assert.ok(csv.startsWith('\uFEFF') && csv.includes(detail));
        assert.equal(csv.split('\r\n').length, lines);
        await p.keyboard.press('Escape');
    }
    assert.deepEqual(await balance(p), initial);
    await p.evaluate(() => app.selectBoss('小阳'));
    await p.click('#format-text');
    await p.click(row('嘟嘟'));
    await p.waitForFunction(() => $('status-bar').textContent.includes('扣款成功并已复制'));
    const text = await copied();
    assert.match(text, /会员：嘟嘟[\s\S]*本次消费：132[\s\S]*下雪 小澈1h40min手瓦 132/);
    assert.doesNotMatch(text, /小1|日记/);
    assert.deepEqual(await balance(p), [[368,1],[500,0],[500,0]]);
    await p.reload();
    await p.evaluate(() => { delete navigator.clipboard; return app.ready; });
    await p.click(row('嘟嘟'));
    await p.waitForFunction(() => $('status-bar').textContent.includes('嘟嘟 的文字'));
    assert.equal(await copied(), text);
    await p.click('#format-image');
    await p.click(row('小1'));
    await p.waitForFunction(() => $('status-bar').textContent.includes('图片已复制'));
    const image = await p.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        const bitmap = await createImageBitmap(await item.getType('image/png'));
        return [bitmap.width, app.sharing.receipt.name, $('card-content').textContent];
    });
    assert.deepEqual(image.slice(0,2), [1080, '小1']);
    assert.match(image[2], /本次消费：158\.4[\s\S]*下雪 日记2h手瓦 158\.4/);
    assert.match(image[2], /剩余金额：342/); // Legacy receipt rounds, ledger does not.
    assert.doesNotMatch(image[2], /小澈|嘟嘟/);
    await p.click('#format-text');
    await p.click(row('小1'));
    await p.waitForFunction(() => $('status-bar').textContent.includes('小1 的文字'));
    assert.equal(await copied(), image[2]);
    assert.deepEqual(await balance(p), [[368,1],[341.6,1],[500,0]]);
    const records = await p.evaluate(async () => JSON.parse(await app.manager.exportData()).bosses);
    assert.deepEqual(records['嘟嘟'].records.map(r => r.amount), [132]);
    assert.deepEqual(records['小1'].records.map(r => r.amount), [158.4]);
    assert.equal(records['小阳'].records.length, 0);
    assert.match(await p.innerText('#home-pay-info'), /217\.8.*14\.52/);
    console.log('PASS native consecutive paste, three calculator modes, 6 widths, direct receipt text & PNG, reload, balance and history');
}

async function reviewFlow(open) {
    const p = await prepare(open);
    const before = await balance(p);
    await p.click('#extract-order-btn');
    await p.fill('#extract-order-input', first);
    await p.click('#apply-order-extract-btn');
    assert.equal(await p.innerText('#current-name'), '嘟嘟');
    await p.evaluate(() => app.selectBoss('小阳'));
    assert.equal(await p.isDisabled('#copy-and-consume-btn'), true);
    await p.evaluate(() => app.copyAndConsume());
    assert.deepEqual(await balance(p), before);
    await p.evaluate(() => app.selectBoss('嘟嘟'));
    await p.click('#extract-order-btn');
    await p.fill('#extract-order-input', second.replace('老板：小1', '老板：小'));
    assert.equal(await p.innerText('#apply-order-extract-btn'), '一起分单');
    await p.click('#preview-pay');
    assert.match(await p.innerText('#team-equation'), /14\.52/);
    await p.keyboard.press('Escape');
    await p.click('#apply-order-extract-btn');
    await p.click('#confirm-yes-btn');
    await p.waitForSelector('#work-modal[open]');
    assert.equal(await p.isDisabled('#debit-all'), true);
    assert.deepEqual(await p.evaluate(() => app.manager.batch.orders.map(o => o.accountId)),
        [await p.evaluate(() => app.manager.bosses['嘟嘟'].id), null]);
    await p.keyboard.press('Escape');
    assert.deepEqual(await p.locator('.home-group [data-home-action]').allTextContents(), ['复制并扣款', '去匹配']);
    await p.click('#home-end');
    await p.click('#confirm-yes-btn');
    await p.waitForFunction(() => !app.manager.batch && !app.manager.busy);
    assert.equal(await p.isVisible('#copy-and-consume-btn'), true);
    assert.deepEqual(await balance(p), before);
    console.log('PASS single-account protection, partial-name review, combined preview and ending an uncharged batch');
}

async function simultaneous(open, fail) {
    const p = await prepare(open);
    const before = await balance(p);
    await p.evaluate(({ first, second, fail }) => {
        if (fail) app.manager.store.write = async () => { throw new DOMException('full', 'QuotaExceededError'); };
        for (const text of [first,second]) {
            const data = new DataTransfer();
            data.setData('text/plain', text);
            $('operation-project').dispatchEvent(new ClipboardEvent('paste', {
                clipboardData: data, bubbles: true, cancelable: true
            }));
        }
    }, { first, second, fail });
    if (fail) {
        await p.waitForSelector('#extract-order-modal[open]');
        assert.equal(await p.inputValue('#extract-order-input'), pairs);
        assert.equal(await p.evaluate(() => !!app.manager.batch), false);
    } else {
        await p.waitForFunction(() => app.manager.batch?.orders.length === 2 && !app.manager.busy);
        assert.deepEqual(await p.locator('.home-info strong').allTextContents(), ['嘟嘟','小1']);
        await p.evaluate(text => { window.pasteText = text; }, second);
        await p.click('#project-paste');
        await p.click('#confirm-no-btn');
        assert.equal(await p.evaluate(() => app.manager.batch.orders.length), 2);
        await p.evaluate(text => { window.pasteText = text; }, first.replace('132','110'));
        await p.click('#project-paste');
        await p.waitForFunction(() => app.manager.batch.orders.length === 3 && !app.manager.busy);
        assert.deepEqual(await p.locator('.home-info b').allTextContents(), ['¥242.00','¥158.40']);
    }
    assert.deepEqual(await balance(p), before);
    console.log(fail ? 'PASS failed draft write restores both pending templates' :
        'PASS two immediate pastes, duplicate cancellation, append and same-owner grouping');
}

async function fromCalculator(open) {
    const p = await prepare(open);
    await p.click('[data-calculator=smart]');
    await p.click('#empty-pay');
    await p.fill('#extract-order-input', pairs);
    await p.click('#apply-order-extract-btn');
    await p.waitForSelector('#team-equation');
    assert.match(await p.innerText('#team-equation'), /14\.52/);
    assert.equal(await p.getAttribute('[data-mode=smart]', 'aria-pressed'), 'true');
    await p.keyboard.press('Escape');
    assert.deepEqual(await p.locator('.home-info strong').allTextContents(), ['嘟嘟','小1']);
    console.log('PASS calculator-first entry and return to the same mode with linked orders');
}

run(async open => {
    await nativeFlow(open);
    await reviewFlow(open);
    await simultaneous(open, false);
    await simultaneous(open, true);
    await fromCalculator(open);
});
