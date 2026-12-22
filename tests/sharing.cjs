const { run, assert } = require('./helpers.cjs');
const { readFile } = require('node:fs/promises');

async function seed(page) {
    await page.evaluate(async () => {
        const m = app.manager;
        for (const name of ['星星', '星星糖', '阿月', 'A雪', 'Ａ雪', '小满']) {
            await m.addBoss(name, name === '小满' ? '阿月' : '无', 200);
        }
        app.selectBoss('星星');
    });
}

async function preview(page) {
    await page.click('#view-picture');
    await page.waitForSelector('#picture-preview');
    assert.equal(await page.isVisible('#picture-modal footer'), false);
    assert.equal(await page.getAttribute('#picture-preview', 'alt'), '空白扣卡图样');
    await page.evaluate(() => {
        for (const style of ['mint', 'snow', 'peach']) {
            document.querySelector('[data-style=' + style + ']').click();
        }
    });
    await page.waitForSelector('#picture-preview');
    assert.equal(await page.evaluate(() => {
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage($('picture-preview'), 0, 0);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return r > g && r > b && app.sharing.style === 'peach';
    }), true);
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => [
        app.manager.getBossCount(), copies.length, $('copy-only').disabled, app.sharing.url, Boolean(app.sharing.receipt)
    ]), [0, 0, true, null, false]);
    console.log('PASS blank preview, rapid theme changes, no receipt or transaction');
}

async function matching(page) {
    await seed(page);
    const current = () => page.evaluate(() => app.manager.currentBoss);
    const paste = async text => {
        await page.evaluate(t => { window.pasteText = t; }, text);
        await page.click('#paste-order-btn');
    };
    await page.evaluate(() => {
        app.selectBoss('小满');
        app.generateCard();
        app.selectBoss('星星');
    });
    assert.match(await page.textContent('#card-content'), /会员：星星/);
    await page.click('#copy-only');
    const owner = await page.evaluate(() => copies.at(-1));
    assert.match(owner, /会员：小满/);
    const before = await page.evaluate(() => app.manager.exportData());
    await page.evaluate(t => { window.pasteText = t; }, owner);
    await page.click('#paste-template');
    assert.equal(await current(), '小满');
    assert.equal(await page.isVisible('#extract-order-modal'), false);
    assert.equal(await page.inputValue('#co-holder'), '阿月');
    assert.equal(await page.inputValue('#operation-amount'), '');
    assert.equal(await page.inputValue('#operation-project'), '');

    await page.click('#extract-order-btn');
    await paste('🍧尊贵的VIP会员：星星\n共同持卡人：小满\n陪陪：甲\n类型：舞\n总价：20\n感谢VIP会员：星星');
    assert.equal(await current(), '星星');
    assert.equal(await page.textContent('#apply-order-extract-btn'), '完成');
    for (const bad of [
        '老板：星', '共同持卡人：小满', '备注：老板：阿月', '老板：@A雪',
        '老板：阿月\n老板：小满', '老板：小满\n感谢VIP会员：星星',
        '老板：小满\n陪陪：甲\n总价：1\n类型：舞\n总价：2', '老板：<img src=x onerror=alert(1)>'
    ]) {
        await paste(bad);
        assert.equal(await page.isDisabled('#apply-order-extract-btn'), true, bad);
        assert.equal(await current(), '星星', bad);
        assert.equal(await page.locator('#extract-auto-result img').count(), 0);
    }
    await paste('老板：Ａ雪');
    assert.equal(await current(), 'Ａ雪');
    await paste('👑【老板昵称】: ＠阿\u200B月\n陪陪：星星、糖糖\n类型：同心结\n总价：28.50');
    assert.equal(await current(), '阿月');
    assert.equal(await page.inputValue('#operation-amount'), '');
    await page.click('#apply-order-extract-btn');
    assert.equal(await page.inputValue('#operation-amount'), '28.5');
    await page.click('#extract-order-btn');
    await paste('老板：小满\n陪陪：甲\n类型：唱歌\n总价：20');
    assert.equal(await current(), '阿月');
    await page.click('#apply-order-extract-btn');
    await page.click('#confirm-no-btn');
    assert.equal(await current(), '阿月');
    assert.equal(await page.inputValue('#operation-amount'), '28.5');
    await page.click('#apply-order-extract-btn');
    await page.click('#confirm-yes-btn');
    await page.waitForSelector('#work-modal[open]');
    assert.equal(await current(), '阿月');
    assert.deepEqual(await page.locator('#debit-groups .group-heading strong').allTextContents(), ['阿月', '小满']);
    assert.deepEqual(await page.locator('#debit-groups .group-heading b').allTextContents(), ['¥28.50', '¥20.00']);
    await page.click('#end-batch');
    await page.click('#confirm-yes-btn');
    await page.waitForSelector('#work-modal[open]', { state: 'detached' });
    assert.equal(await page.inputValue('#operation-amount'), '');
    assert.equal(await page.inputValue('#operation-project'), '');
    assert.equal(await page.evaluate(() => app.manager.exportData()), before);

    // A delayed clipboard read must not overwrite a later manual edit.
    await page.click('#extract-order-btn');
    await page.evaluate(() => {
        navigator.clipboard.readText = () => new Promise(r => { window.late = r; });
        $('paste-order-btn').click();
    });
    await page.fill('#extract-order-input', '老板：阿月');
    await page.evaluate(() => window.late('老板：星星'));
    assert.equal(await page.inputValue('#extract-order-input'), '老板：阿月');
    await page.keyboard.press('Escape');
    console.log('PASS card-only selection, exact/normalised names, conflicts, pending switches, cancellation and stale reads');
}

async function native(page) {
    await seed(page);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://ccm.test' });
    await page.evaluate(async () => {
        delete navigator.clipboard;
        await navigator.clipboard.writeText('老板：小满\n陪陪：阿月\n类型：同心结\n总价：33.30');
    });
    await page.click('#extract-order-btn');
    await page.focus('#extract-order-input');
    await page.keyboard.press('Control+v');
    await page.waitForSelector('#extract-order-modal[open]');
    assert.equal(await page.textContent('#current-name'), '小满');
    await page.click('#apply-order-extract-btn');
    await page.fill('#vip-note', '🌙 甜蜜 123');
    await page.fill('#exchange-coin', '99 币');
    await page.click('#format-image');
    await page.click('#copy-and-consume-btn');
    await page.waitForFunction(() => $('status-bar').textContent.includes('图片已复制'));
    const real = await page.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        const blob = await item.getType('image/png');
        const png = await createImageBitmap(blob);
        return [item.types, png.width, png.height];
    });
    assert.deepEqual(real.slice(0, 2), [['image/png'], 1080]);
    assert.ok(real[2] > 1200);
    assert.equal(await page.textContent('#current-balance'), '¥ 166.70');
    await page.click('#thumbnail');
    await page.waitForSelector('#picture-preview');
    assert.equal(await page.getAttribute('#picture-preview', 'alt'), await page.textContent('#card-content'));
    await page.click('[data-style=peach]');
    await page.click('[data-style=mint]');
    await page.waitForSelector('#picture-preview');
    const [download] = await Promise.all([page.waitForEvent('download'), page.click('#save-picture')]);
    const bytes = await readFile(await download.path());
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), 1080);
    assert.equal(download.suggestedFilename(), 'CCM-2026.06.03.png');
    await page.keyboard.press('Escape');
    await page.click('#format-text');
    await page.click('#copy-only');
    const text = await page.textContent('#card-content');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), text);
    await page.focus('#boss-search');
    await page.keyboard.press('Control+v');
    assert.equal(await page.inputValue('#boss-search'), '');
    await page.reload();
    await page.evaluate(() => app.ready);
    assert.deepEqual(await page.evaluate(() => [
        app.sharing.format, app.sharing.style, app.manager.bosses['小满'].remaining, app.manager.bosses['小满'].count
    ]), ['text', 'mint', 166.7, 1]);
    console.log('PASS native paste, Chromium clipboard PNG roundtrip, download, text retry and preferences after reload');
}

async function denied(page) {
    await seed(page);
    await page.evaluate(() => {
        navigator.clipboard.write = async items => {
            const png = await items[0].getType('image/png');
            const saved = (await app.manager.store.load()).bosses['星星'];
            window.atCopy = [png.type, saved.remaining, saved.count];
            throw new Error('denied');
        };
        navigator.canShare = data => data.files.length === 1 && data.files[0].type === 'image/png';
        navigator.share = async data => { window.shared = data.files[0]; };
    });
    await page.click('#format-image');
    await page.fill('#operation-amount', '19.99');
    await page.fill('#operation-project', '唱歌');
    await page.evaluate(() => {
        $('copy-and-consume-btn').click();
        $('copy-and-consume-btn').click();
    });
    await page.waitForSelector('#picture-preview');
    assert.deepEqual(await page.evaluate(() => window.atCopy), ['image/png', 180.01, 1]);
    assert.match(await page.textContent('#picture-hint'), /已扣款.*复制失败/);
    const original = await page.textContent('#card-content');
    const after = await page.evaluate(() => app.manager.exportData());
    await page.evaluate(() => {
        navigator.clipboard.write = async items => { window.retry = await items[0].getType('image/png'); };
    });
    await page.click('#copy-picture');
    await page.waitForFunction(() => window.retry?.size);
    await page.click('#share-picture');
    assert.equal(await page.evaluate(() => shared.size === retry.size), true);
    for (const [width, height] of [[320, 568], [390, 844], [820, 430], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        assert.equal(await page.evaluate(() => [...document.querySelectorAll('#picture-modal, #picture-modal footer, #picture-style, #picture-modal .body')]
            .some(el => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().bottom > innerHeight + 1)), false);
    }
    await page.keyboard.press('Escape');
    await page.evaluate(() => app.selectBoss('小满'));
    assert.match(await page.textContent('#preview-state'), /非当前老板/);
    await page.fill('#vip-note', '新的备注');
    await page.click('#view-picture');
    await page.waitForSelector('#picture-preview');
    assert.equal(await page.getAttribute('#picture-preview', 'alt'), original);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => app.manager.exportData()), after);
    console.log('PASS clipboard denial, image retry, simulated file share, mobile dialog, frozen receipt and single debit');
}

async function fallback(page) {
    await seed(page);
    await page.click('#format-image');
    await page.fill('#operation-amount', '10.51');
    await page.fill('#vip-note', '本次充值 🌷');
    await page.click('#recharge-btn');
    await page.waitForSelector('#thumbnail img');
    const fields = await page.evaluate(() => {
        const data = app.sharing.receipt;
        const ctx = document.createElement('canvas').getContext('2d');
        const text = planPoster(ctx, data, cardThemes.snow).elements.flatMap(e => e.lines);
        const project = ('🎙️👩‍🎤阿月和小满的一首歌 '.repeat(6) + '\n').repeat(12) + '尾行';
        const long = planPoster(ctx, { ...data, projectText: project }, cardThemes.snow);
        const lines = long.elements.flatMap(e => e.lines);
        return [data.recharge, data.expense, data.balance, text, long.height,
            lines.join('').includes(project.replace(/\n/g, '')), lines.some(line => line.endsWith('\u200D'))];
    });
    assert.deepEqual(fields.slice(0, 3), ['10.51', '', '211']);
    for (const field of ['星星', '无', '10.51', '211', '本次充值 🌷', '2026.06.03   13:07']) assert.ok(fields[3].includes(field));
    assert.ok(fields[4] > 3000 && fields[5] && !fields[6]);
    await page.fill('#operation-amount', '10.50');
    await page.fill('#operation-project', '节目');
    await page.click('#copy-and-consume-btn');
    await page.waitForSelector('#picture-preview');
    assert.match(await page.textContent('#copy-picture'), /文字/);
    await page.click('#copy-picture');
    assert.equal(await page.evaluate(() => copies.at(-1)), await page.textContent('#card-content'));
    await page.keyboard.press('Escape');
    await page.fill('#operation-amount', '20');
    await page.fill('#operation-project', '长'.repeat(6000));
    await page.click('#copy-and-consume-btn');
    await page.waitForFunction(() => $('picture-hint').textContent.includes('内容过长'));
    assert.equal(await page.isDisabled('#save-picture'), true);
    await page.click('#copy-picture');
    assert.equal(await page.evaluate(() => copies.at(-1).includes('长'.repeat(6000))), true);
    assert.equal(await page.textContent('#current-balance'), '¥ 180.01');
    console.log('PASS recharge values, emoji and multiline layout, no image clipboard, oversize fallback with complete text');
}

async function failedWrite(page) {
    await seed(page);
    await page.evaluate(() => {
        navigator.clipboard.write = async items => {
            await items[0].getType('image/png');
            window.leaked = true;
        };
        app.manager.store.write = async () => { throw new DOMException('full', 'QuotaExceededError'); };
    });
    await page.click('#format-image');
    await page.fill('#operation-amount', '5');
    await page.click('#copy-and-consume-btn');
    await page.waitForFunction(() => $('status-bar').textContent.includes('空间不足'));
    assert.deepEqual(await page.evaluate(() => [Boolean(window.leaked), Boolean(app.sharing.receipt),
        $('operation-amount').value, app.manager.bosses['星星'].remaining]), [false, false, '5', 200]);
    console.log('PASS database failure before PNG delivery, no receipt, inputs and balance retained');
}

run(async open => {
    for (const test of [preview, matching, native, denied, fallback, failedWrite]) {
        const page = await open();
        await test(page);
        await page.context().close();
    }
});
