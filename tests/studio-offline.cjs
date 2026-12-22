// Exercise the downloaded HTML, including native touch input on the artwork.
const { run, assert } = require('./helpers.cjs');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');

async function layout(p) {
    for (const [width, height] of [[320,568],[375,667],[430,932],[768,1024],[1051,740],[1366,768],[390,844]]) {
        await p.setViewportSize({width,height});
        const overflow = await p.evaluate(() => [...document.querySelectorAll(
            'body,#studio,#receipt-panel,#receipt-panel .row,#receipt-panel button,#receipt-panel .title, #canvas-area'
        )].filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.className));
        assert.deepEqual(overflow, [], 'width ' + width);
    }
}

run(async open => {
    const setup = await open();
    const p = await setup.context().browser().newPage({
        hasTouch:true, isMobile:true, viewport:{width:390,height:844}, offline:true, reducedMotion:'reduce'
    });
    const errors = [];
    p.on('pageerror',e => errors.push(e.message));
    p.on('request',r => { if (r.url().startsWith('http')) errors.push(r.url()); });
    p.setDefaultTimeout(6000);
    const target = resolve(process.env.CCM_TRIAL || resolve(__dirname,'../index.html'));
    await p.goto(pathToFileURL(target).href);
    await p.evaluate(() => app.ready);
    await p.tap('#format-text');
    await p.tap('#edit-ticket');
    await layout(p);
    await p.fill('#design-name','触控试排');
    await p.tap('#template-toggle');
    await layout(p);
    await p.evaluate(() => $('print-canvas').scrollIntoView({block:'center'}));
    const box = await p.locator('#print-canvas').boundingBox();
    const startX = box.x + box.width * .19, startY = box.y + box.width * 110/1080;
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, dx=0, dy=0) => cdp.send('Input.dispatchTouchEvent',{
        type, touchPoints:type === 'touchEnd' ? [] : [{x:startX+dx, y:startY+dy, id:1}]
    });
    await touch('touchStart');
    await touch('touchMove',10,3);
    await touch('touchMove',25,7);
    await touch('touchEnd');
    const point = await p.evaluate(() => [app.studio.field.x,app.studio.field.y]);
    assert.ok(point[0] > 130 && point[1] > 121, JSON.stringify(point));
    await p.tap('[data-art=background]');
    await p.tap('[data-theme=peach]');
    await layout(p);
    await p.tap('#save-design');
    await p.waitForFunction(() => app.studio.current?.name === '触控试排');
    await p.reload();
    await p.evaluate(() => app.ready);
    assert.deepEqual(await p.evaluate(() => {
        const a = app.studio.current.art;
        return [a.fields.clubName.x,a.fields.clubName.y,a.theme];
    }),[...point,'peach']);
    await p.fill('#new-boss-name','冬天');
    await p.tap('#add-boss-btn');
    await p.waitForFunction(() => !app.manager.busy);
    await p.fill('#operation-amount','300');
    await p.tap('#recharge-btn');
    await p.waitForSelector('#thumbnail img');
    await p.tap('#template-toggle');
    await p.tap('#edit-ticket');
    const orig = await p.inputValue('#ticket-text');
    await p.fill('#ticket-text','<b>【团名】</b>\n' + orig);
    assert.equal(await p.locator('#text-proof b').count(),0);
    await p.tap('#try-receipt');
    assert.match(await p.textContent('#text-proof'),/冬天[\s\S]*300/);
    await p.tap('#save-design');
    await p.waitForFunction(() => !app.studio.draft);
    await p.fill('#operation-amount','20');
    await p.fill('#operation-project','奶茶');
    await p.tap('#copy-and-consume-btn');
    await p.waitForFunction(() => app.manager.bosses['冬天'].remaining === 280);
    assert.match(await p.textContent('#card-content'),/^<b>.+<\/b>[\s\S]*奶茶[\s\S]*280/);
    const proof = await p.evaluate(() => {
        const data = { ...app.sharing.receipt, projectText:'下雪 🎤 小澈\n'.repeat(18) + '最后一个项目', name:'雪'.repeat(60) };
        const ctx = document.createElement('canvas').getContext('2d');
        const layout = planArtwork(ctx,data,app.studio.current.art);
        const {boxes} = layout;
        const overlaps = boxes.some((a,i) => boxes.slice(i+1).some(b =>
            a.left < b.right && a.right > b.left && a.bottom > b.top && b.bottom > a.top));
        const inside = boxes.every(b => b.left >= 0 && b.right <= 1080 && b.top >= 0 && b.bottom <= layout.height);
        return [overlaps, inside, boxes.find(b => b.key === 'projectText').lines.at(-1), layout.height > 1640];
    });
    assert.deepEqual(proof,[false,true,'最后一个项目',true]);
    assert.deepEqual(errors,[]);
    console.log('PASS offline touch drag, 7 sizes in 3 views, persisted positions, recharge & single debit, safe text and long projects');
});
