const { run, assert, current } = require('./helpers.cjs');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const pairs = require('./orders-fixture.cjs');
const text = p => p.textContent('#card-content');
const draft = p => p.evaluate(() => app.sharing.live);
const state = p => p.evaluate(async () => {
    const { exportTime, ...data } = JSON.parse(await app.manager.exportData());
    return JSON.stringify(data);
});
const idle = p => p.waitForFunction(() => !app.manager.busy && !app.studio.busy);

async function seed(p) {
    await p.evaluate(async () => {
        await app.manager.addBoss('嘟嘟', '阿月', 500);
        await app.manager.addBoss('小1', '小白', 500);
        app.selectBoss('嘟嘟');
    });
}

async function compareCanvas(p) {
    await p.waitForFunction(() => document.querySelector('#thumbnail canvas')?.getAttribute('aria-label') === $('card-content').textContent);
    assert.equal(await p.evaluate(async () => {
        const s = app.sharing, art = s.design?.art;
        const expected = document.createElement('canvas');
        document.body.append(expected);
        drawReceiptCanvas(expected, s.live, s.style, art, art?.photo ? await photoFor(art.photo) : null, true);
        expected.remove();
        const shown = document.querySelector('#thumbnail canvas');
        if (shown.width !== 810 || expected.height !== shown.height) return [shown.width, shown.height, expected.height];
        const pixels = canvas => canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
        const a = pixels(shown), b = pixels(expected);
        let count = 0, first = -1, last = -1, delta = 0;
        for (let i=0; i<a.length; i++) if (a[i] !== b[i]) {
            if (!count++) first = i;
            last = i;
            delta = Math.max(delta, Math.abs(a[i]-b[i]));
        }
        return !count || { count, first, last, delta, width:shown.width, height:shown.height };
    }), true);
}

async function manual(p) {
    assert.equal((await draft(p)).name, '');
    assert.equal(await p.isDisabled('#copy-only'), true);
    await seed(p);
    const initial = await state(p);
    await p.click('#club-btn');
    await p.fill('#club-name', '下雪·冬日');
    assert.match(await text(p), /下雪·冬日/);
    await p.press('#club-name','Enter');
    await idle(p);
    await p.keyboard.press('Escape');
    const before = await state(p);
    assert.notEqual(before, initial);
    await p.fill('#operation-amount','100');
    let d = await draft(p);
    assert.deepEqual([d.total,d.recharge,d.expense,d.balance,d.coHolder],['600','100','','600','阿月']);
    await p.fill('#operation-project', '手瓦');
    await p.fill('#co-holder', '小雨');
    await p.fill('#vip-note','<b>周末</b>');
    await p.fill('#exchange-coin','21 币');
    d = await draft(p);
    assert.deepEqual([d.total,d.recharge,d.expense,d.balance,d.coHolder,d.vipNoteInput,d.exchangeCoinInput],
        ['500','','100','400','小雨','<b>周末</b>','21 币']);
    assert.equal(await p.locator('#card-content b').count(), 0);
    assert.match(await text(p), /<b>周末<\/b>/);
    await p.fill('#operation-amount','501');
    assert.match(await p.textContent('#preview-state'), /余额不足/);
    assert.equal((await draft(p)).balance, '500');
    await p.fill('#operation-amount','100');
    await p.fill('#co-holder','阿月');
    await p.click('#format-image');
    await compareCanvas(p);
    await p.evaluate(() => {
        const old = HTMLCanvasElement.prototype.toBlob;
        window.encodes = 0;
        HTMLCanvasElement.prototype.toBlob = function(...args) { window.encodes++; return old.apply(this, args); };
        window.firstCanvas = $('thumbnail').firstChild;
        for (let i = 1; i <= 80; ++i) {
            $('vip-note').value = '备注 ' + i;
            $('vip-note').dispatchEvent(new Event('input'));
        }
    });
    await compareCanvas(p);
    assert.deepEqual(await p.evaluate(() => [encodes,firstCanvas === $('thumbnail').firstChild]), [0,true]);
    assert.equal((await draft(p)).vipNoteInput, '备注 80');
    await p.clock.setFixedTime(new Date('2026-06-03T05:08:09Z'));
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await compareCanvas(p);
    assert.match(await text(p), /13:08/);
    const expected = await text(p);
    await p.click('#thumbnail');
    await p.waitForSelector('#picture-preview');
    assert.equal(await p.getAttribute('#picture-preview', 'alt'), expected);
    assert.equal(await p.isVisible('#picture-modal footer'), false);
    await p.keyboard.press('Escape');
    assert.equal(await state(p), before);
    await p.click('#template-toggle');
    await p.click('#copy-and-consume-btn');
    await p.waitForFunction(() => copies.length === 1);
    assert.equal(await draft(p), null);
    assert.equal(await text(p), expected);
    assert.deepEqual(await p.evaluate(() => [copies[0], app.manager.bosses['嘟嘟'].remaining,
        Object.isFrozen(app.sharing.receipt), $('operation-amount').value]), [expected,400,true,'']);
    const paid = await state(p);
    await p.evaluate(() => app.selectBoss('小1'));
    assert.match(await text(p), /小白/);
    assert.doesNotMatch(await text(p), /嘟嘟|阿月|手瓦/);
    await p.click('#copy-only');
    assert.equal(await p.evaluate(() => copies.at(-1)),expected);
    await p.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        document.execCommand = () => false;
    });
    await p.click('#copy-only');
    assert.equal(await p.inputValue('#batch-text'),expected);
    await p.keyboard.press('Escape');
    assert.equal(await state(p), paid);
    console.log('PASS live fields, safe labels, clock, 80 edits without PNG encoding, pixels, same frozen receipt on retry & denial');
}

async function multiple(p) {
    await seed(p);
    await p.click('#edit-ticket');
    await p.fill('#design-name','冬日');
    await p.fill('#ticket-text','今日会员【会员】\n' + await p.inputValue('#ticket-text'));
    await p.click('#template-toggle');
    await p.waitForSelector('#print-canvas');
    await p.click('#save-design');
    await idle(p);
    await p.waitForSelector('#receipt-ticket');
    await p.fill('#operation-project', pairs);
    await p.waitForFunction(() => !app.manager.busy && app.manager.batch?.orders.length === 2);
    assert.match(await text(p), /^今日会员嘟嘟/);
    assert.match(await text(p), /小澈/);
    assert.doesNotMatch(await text(p), /日记/);
    await compareCanvas(p);
    await p.evaluate(() => app.selectBoss('小1'));
    await compareCanvas(p);
    const d = await draft(p);
    assert.deepEqual([d.name,d.expense,d.balance,d.coHolder],['小1','158.4','342','小白']);
    assert.match(d.projectText, /日记/);
    assert.doesNotMatch(d.projectText, /小澈/);
    await p.evaluate(() => app.work.ledger.setExtras(app.manager.bosses['小1'],'甜蜜存单','20币'));
    await compareCanvas(p);
    assert.match(await text(p), /日记甜蜜/);
    const expected = await text(p);
    await p.fill('#vip-note','主页专用');
    assert.match(await text(p), /主页专用/);
    assert.doesNotMatch(await text(p), /甜蜜存单|日记/);
    await p.fill('#vip-note','');
    assert.equal(await text(p), expected);
    await p.click('#format-text');
    await p.click('[data-home-action][aria-label^="小1 "]');
    await p.waitForFunction(() => copies.length === 1);
    assert.equal(await p.evaluate(() => copies[0]),expected);
    assert.deepEqual(await p.evaluate(() => [app.manager.bosses['嘟嘟'].remaining,app.manager.bosses['小1'].remaining]),[500,341.6]);
    await p.click('#format-image');
    await p.waitForSelector('#thumbnail img');
    assert.equal(await p.getAttribute('#thumbnail img','alt'),expected);
    await p.evaluate(() => app.selectBoss('嘟嘟'));
    await compareCanvas(p);
    assert.doesNotMatch(await text(p), /甜蜜存单|日记|小白/);
    assert.equal((await draft(p)).balance,'368');
    console.log('PASS paired custom design, two owners one dispatcher, isolated extras, preview identical to final text & PNG labels');
}

async function directory(p) {
    await seed(p);
    await p.fill('#boss-search','小白');
    assert.equal(await p.locator('#boss-list .boss-item').count(),1);
    assert.deepEqual(await p.evaluate(async () => {
        const m = app.manager;
        const id = m.bosses['小1'].id;
        ownerIndex(m);
        await m.updateBoss('小1',{ name:'小鹿',coHolder:'冬雪',notes:'123' });
        app.directory.refresh();
        return [m.searchBosses('小白'),m.searchBosses('冬雪'),m.searchBosses('123'),ownerIndex(m).ids.get(id).name];
    }),[[],['小鹿'],['小鹿'],'小鹿']);
    assert.equal(await p.locator('#boss-list .boss-item').count(),0);
    await p.click('#extract-order-btn');
    await p.fill('#extract-order-input',pairs.split('\n\n')[0]);
    await p.click('#apply-order-extract-btn');
    assert.equal((await draft(p)).balance,'368');
    await p.fill('#operation-amount','1');
    assert.deepEqual(await p.evaluate(() => [app.sharing.live.expense,app.sharing.live.balance]),['1','368']);
    await p.evaluate(() => app.selectBoss('小鹿'));
    assert.equal(await p.isDisabled('#copy-and-consume-btn'),true);
    assert.doesNotMatch(await text(p), /小澈|手瓦/);
    await p.evaluate(() => app.selectBoss('嘟嘟'));
    await p.fill('#exchange-coin','22币');
    await p.fill('#vip-note','A的存单');
    await p.evaluate(() => app.directory.confirmDelete('嘟嘟'));
    await p.click('#confirm-yes-btn');
    await idle(p);
    await p.evaluate(() => app.selectBoss('小鹿'));
    assert.doesNotMatch(await text(p), /22币|A的存单|嘟嘟|手瓦/);
    assert.deepEqual(await p.evaluate(() => [app.manager.currentProjects.length, $('operation-amount').value, $('operation-project').value]),[0,'','']);
    console.log('PASS rename and search invalidation, mismatched amount, wrong owner, delete clears pending inputs');
}

async function upgrade(open) {
    const base = process.argv[2] ? readFileSync(process.argv[2], 'utf8') :
        execFileSync('git', ['show','fb8fb085b4c32ea1a4d8b1dd31d3f9deb3284008:index.html'], {cwd:__dirname, encoding:'utf8'});
    const p = await open(base);
    await seed(p);
    await p.click('#edit-ticket');
    await p.fill('#design-name', '旧版留存');
    await p.fill('#ticket-text','升级前【会员】\n' + await p.inputValue('#ticket-text'));
    await p.click('#template-toggle');
    await p.waitForSelector('#print-canvas');
    await p.click('#save-design');
    await idle(p);
    await p.click('#format-text');
    await p.fill('#operation-project',pairs);
    await p.waitForFunction(() => !app.manager.busy && app.manager.batch?.orders.length === 2);
    await p.click('[data-home-action][aria-label^="嘟嘟 "]');
    await p.waitForFunction(() => copies.length === 1);
    const oldText = await p.evaluate(() => copies[0]);
    assert.match(oldText,/^升级前嘟嘟/);
    const before = await state(p);
    const content = () => p.evaluate(() => [app.manager.batch,app.studio.state]);
    const saved = await content();
    await p.route('https://ccm.test/', r => r.fulfill({contentType:'text/html; charset=utf-8',body:current}));
    await p.reload();
    assert.ok(await p.evaluate(() => app.ready));
    assert.equal(await state(p),before);
    assert.deepEqual(await content(), saved);
    assert.match(await text(p),/^升级前小1/);
    await p.click('#format-image');
    await compareCanvas(p);
    await p.click('#format-text');
    await p.click('[data-home-action][aria-label^="嘟嘟 "]');
    await p.waitForFunction(() => copies.length === 1);
    assert.equal(await p.evaluate(() => copies[0]),oldText);
    assert.equal(await state(p),before);
    await p.click('[data-home-action][aria-label^="小1 "]');
    await p.waitForFunction(() => copies.length === 2);
    assert.deepEqual(await p.evaluate(() => [app.manager.bosses['嘟嘟'].remaining,
        app.manager.bosses['小1'].remaining, app.manager.head.recordCount]),[368,341.6,2]);
    console.log('PASS DIY upgrade retains layout, settings, partially paid batch, exact ledger and retry without replay');
}

run(async open => {
    await manual(await open(undefined, {width:390,height:844}));
    await multiple(await open());
    await directory(await open());
    await upgrade(open);
});
