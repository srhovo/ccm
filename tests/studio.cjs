const { run, assert } = require('./helpers.cjs');
const { readFile } = require('node:fs/promises');
const pairs = require('./orders-fixture.cjs');

const settled = p => p.waitForFunction(() => !app.studio.busy && !app.manager.busy);
const reload = async p => { await p.reload(); await p.evaluate(() => app.ready); };
const ledger = p => p.evaluate(() => app.manager.exportData());
const range = async (p, id, value) => {
    await p.locator('#' + id).evaluate((el, v) => {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles:true }));
        el.dispatchEvent(new Event('change', { bubbles:true }));
    }, value);
};
async function choose(p, id) {
    await p.selectOption('#design-list', String(id));
    await settled(p);
    assert.equal(await p.inputValue('#design-list'), String(id));
}
async function photo(p, color) {
    // Known pixels from a local test fixture. No network or file dependencies.
    const url = await p.evaluate(color => {
        const canvas = document.createElement('canvas');
        canvas.width = 900;
        canvas.height = 900;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = color;
        ctx.fillRect(0,0,900,900);
        ctx.fillStyle = '#ffbf75';
        ctx.fillRect(670,0,230,900);
        return canvas.toDataURL();
    },color);
    await p.setInputFiles('#print-photo', {
        name:'test.png', mimeType:'image/png', buffer:Buffer.from(url.split(',')[1],'base64')
    });
    await settled(p);
    assert.equal(await p.isVisible('#photo-tuning'), true);
}

async function testStudio(p) {
    await p.evaluate(async () => {
        for (const name of ['嘟嘟','小1']) await app.manager.addBoss(name, '无', 500);
        app.directory.refresh();
        app.selectBoss('小1');
    });
    const initial = await ledger(p);
    await p.click('#edit-ticket');
    const template = await p.inputValue('#ticket-text');
    await p.fill('#design-name', '薄荷糖');
    await p.fill('#ticket-text', template.replace('【剩余金额】',''));
    await p.click('#save-design');
    assert.match(await p.innerText('#missing-fields'), /剩余金额/);
    assert.equal(await p.evaluate(() => app.studio.state.items.length), 0);
    await p.click('#repair-fields');
    assert.equal(await p.isVisible('#field-check'), false);
    const text = '❄️  雪夜 【会员】\n\n' + template.replace('🐾⋆⁺🍥ᨳ','❄️').replace('【时间】','【时间】  结单') + '\n🍧 谢谢';
    await p.fill('#ticket-text', text.replaceAll('𝐕𝐈𝐏会员：','来宾 · '));
    assert.match(await p.textContent('#text-proof'), /雪夜 小雪\n\n/);
    await p.click('#template-toggle');
    assert.equal(await p.innerText('#template-type'), '图片模版');
    await p.waitForSelector('#print-canvas');
    const canvas = p.locator('#print-canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const origin = await p.evaluate(() => {
        const b = app.studio.layout.boxes.find(b => b.key === 'timeStr');
        return { x:(b.left+b.right)/2, y:b.baseline };
    });
    const unit = box.width / 1080;
    const x = box.x + origin.x * unit, y = box.y + origin.y * unit;
    await p.mouse.move(x,y);
    await p.mouse.down();
    await p.mouse.move(x + 38, y + 9, { steps:5 });
    await p.mouse.up();
    assert.equal(await p.inputValue('#print-layer'), 'timeStr');
    const moved = Number(await p.inputValue('#print-x'));
    assert.ok(moved > 410);
    await p.click('#undo-art');
    assert.equal(await p.inputValue('#print-x'), '313');
    await range(p, 'print-size', 52);
    await range(p, 'print-color', '#234560');
    await range(p, 'print-x', moved);
    await p.click('#print-bold');
    await p.selectOption('#print-layer','expenseTitle');
    await p.fill('#print-caption','订单小计');
    await p.click('[data-art=background]');
    await photo(p,'#f2aaaa');
    await photo(p,'#5fbfb1');
    await range(p,'art-zoom',125);
    await range(p,'art-panX',30);
    await range(p,'art-wash',0);
    await range(p,'art-paper',68);
    await p.click('#template-toggle');
    assert.equal(await p.inputValue('#ticket-text'), text.replaceAll('𝐕𝐈𝐏会员：','来宾 · '));
    await p.click('#save-design');
    await settled(p);
    assert.equal(await p.isVisible('#studio'), false);
    assert.equal(await p.inputValue('#design-list'), '1');
    assert.equal(await ledger(p), initial);
    await reload(p);
    assert.equal(await p.inputValue('#design-list'), '1');
    assert.deepEqual(await p.evaluate(() => {
        const {art} = app.studio.current;
        const f = art.fields.timeStr;
        return [art.zoom,art.panX,art.paper,art.photo.type,f.x,f.size,f.color,f.bold,art.fields.expenseTitle.caption];
    }),[125,30,68,'image/jpeg',moved,52,'#234560',true,'订单小计']);
    await p.fill('#operation-project',pairs);
    await p.waitForFunction(() => app.manager.batch?.orders.length === 2 && !app.manager.busy);
    const first = p.locator('[data-home-action]').first();
    const second = p.locator('[data-home-action]').last();
    await first.click();
    await p.waitForFunction(() => copies.length === 1);
    const card = await p.evaluate(() => copies[0]);
    assert.match(card,/^❄️  雪夜 嘟嘟\n\n[\s\S]*132[\s\S]*368[\s\S]*13:07  结单/);
    assert.doesNotMatch(card,/小1|日记/);
    await p.click('#copy-only');
    assert.equal(await p.evaluate(() => copies.at(-1)), card);
    await p.evaluate(() => {
        navigator.clipboard.write = async items => {
            const b = await items[0].getType('image/png');
            const bitmap = await createImageBitmap(b);
            const ctx = document.createElement('canvas').getContext('2d');
            ctx.drawImage(bitmap,0,0);
            window.imageBytes = [bitmap.width,bitmap.height,...ctx.getImageData(0,0,1,1).data];
            bitmap.close();
        };
    });
    await p.click('#template-toggle');
    await second.click();
    await p.waitForFunction(() => window.imageBytes && !app.manager.busy);
    const [w,h,r,g,b] = await p.evaluate(() => window.imageBytes);
    assert.deepEqual([w,h],[1080,1640]);
    assert.ok(g > r && b > r);
    assert.match(await p.textContent('#card-content'), /雪夜 小1[\s\S]*158\.4/);
    assert.doesNotMatch(await p.textContent('#card-content'), /嘟嘟|小澈/);
    await p.click('#copy-print');
    await p.click('#thumbnail');
    await p.waitForSelector('#picture-preview');
    assert.equal(await p.isVisible('#picture-style'),false);
    await p.keyboard.press('Escape');
    const paid = await ledger(p);
    const accounts = JSON.parse(paid).bosses;
    assert.deepEqual(['嘟嘟','小1'].map(name => [accounts[name].remaining, accounts[name].records.length]),[[368,1],[341.6,1]]);
    await choose(p,0);
    assert.doesNotMatch(await p.textContent('#card-content'),/雪夜/);
    await choose(p,1);
    await p.click('#template-toggle');
    await first.click();
    await p.waitForFunction(() => copies.at(-1).includes('嘟嘟'));
    assert.equal(await p.evaluate(() => copies.at(-1)),card);
    await p.evaluate(text => {
        app.selectBoss('小1');
        window.pasteText = text;
    },card);
    if (!await p.isVisible('#paste-template')) await p.click('#boss-management-title');
    await p.click('#paste-template');
    assert.equal(await p.innerText('#current-name'),'嘟嘟');
    assert.equal(await p.evaluate(() => app.manager.batch.orders.length),2);
    assert.equal(await ledger(p),paid);
    console.log('PASS inline editing, mandatory fields, drag/undo, replace photo, restart, two owners, custom PNG pixels & no replay');

    await p.click('#edit-ticket');
    await p.click('#try-receipt');
    assert.match(await p.textContent('#text-proof'),/雪夜 嘟嘟/);
    assert.doesNotMatch(await p.inputValue('#ticket-text'),/嘟嘟/);
    await p.click('#template-toggle');
    assert.equal(await p.evaluate(() => app.studio.layout.boxes.find(b => b.key === 'name').lines[0]), '嘟嘟');
    await p.click('#template-toggle');
    const [download] = await Promise.all([p.waitForEvent('download'),p.click('#export-design')]);
    const bytes = await readFile(await download.path());
    const exported = JSON.parse(bytes.toString());
    assert.match(exported.art.photo, /^data:image\/jpeg;base64,/);
    assert.ok(!bytes.toString().includes('嘟嘟'));
    for (let n=2;n<=5;n++) {
        await p.click('#clone-design');
        await p.fill('#scheme-name','方案' + n);
        await p.click('#confirm-yes-btn');
        await settled(p);
        assert.equal(await p.inputValue('#design-list'),String(n));
        await p.click('#edit-ticket');
    }
    assert.equal(await p.isDisabled('#clone-design'),true);
    await p.fill('#design-name','确认五套时也可修改');
    await p.click('#save-design');
    await settled(p);
    assert.equal(await p.locator('#design-list option').count(),6);
    await choose(p,0);
    await p.click('#edit-ticket');
    assert.equal(await p.isDisabled('#save-design'),true);
    await p.click('#cancel-design');
    await choose(p,1);
    await p.click('#edit-ticket');
    await p.click('#delete-design');
    await p.click('#confirm-yes-btn');
    await settled(p);
    assert.equal(await p.inputValue('#design-list'),'0');
    await p.click('#edit-ticket');
    await p.setInputFiles('#design-file',{name:'方案.json',mimeType:'application/json',buffer:bytes});
    await settled(p);
    assert.equal(await p.inputValue('#design-name'),'薄荷糖');
    await p.click('#save-design');
    await settled(p);
    assert.equal(await p.inputValue('#design-list'),'1');
    assert.equal(await p.locator('#design-list option').count(),6);
    assert.equal(await ledger(p),paid);
    console.log('PASS five custom slots + original, edit at limit, delete, export/import & re-use slot');

    await p.context().grantPermissions(['clipboard-read','clipboard-write'], {origin:'https://ccm.test'});
    await p.evaluate(() => { delete navigator.clipboard; });
    await p.click('#template-toggle');
    await p.click('#copy-print');
    await p.waitForFunction(() => $('status-bar').textContent.includes('已复制图片，未扣款'));
    const actual = await p.evaluate(async () => {
        const [item] = await navigator.clipboard.read();
        const png = await createImageBitmap(await item.getType('image/png'));
        const ctx = document.createElement('canvas').getContext('2d');
        ctx.drawImage(png,0,0);
        return [png.width,png.height,...ctx.getImageData(0,0,1,1).data];
    });
    assert.deepEqual(actual,[w,h,r,g,b,255]);
    await p.click('#template-toggle');
    await p.click('#copy-only');
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), card);
    assert.equal(await ledger(p),paid);
    console.log('PASS native custom clipboard PNG and text after reimport');

    await p.click('#edit-ticket');
    await p.fill('#design-name','不能存下的修改');
    await p.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(...args) {
            if (this.name === 'designs') throw new DOMException('full','QuotaExceededError');
            return put.apply(this,args);
        };
    });
    await p.click('#save-design');
    await settled(p);
    assert.match(await p.innerText('#design-error'),/空间不足/);
    assert.equal(await p.inputValue('#design-name'),'不能存下的修改');
    await p.click('#cancel-design');
    await p.click('#confirm-yes-btn');
    await reload(p);
    assert.equal(await p.evaluate(() => app.studio.current.name),'薄荷糖');
    assert.equal(await ledger(p),paid);
    assert.equal(await p.evaluate(async () => {
        const other = new DesignStore();
        const old = await other.open();
        await other.write(old,0,old.items);
        try { await app.studio.store.write(app.studio.state,0,[]); return false; }
        catch (e) { return /其他页面/.test(e.message); }
    }),true);
    await reload(p);
    assert.equal(await p.locator('#design-list option').count(),6);
    assert.equal(await ledger(p),paid);
    console.log('PASS failed write retains draft, previous designs, concurrent edit protection and exact ledger');
}

run(async open => {
    await testStudio(await open(undefined, {width:390,height:844}));
});
