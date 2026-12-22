// Diagnostic medians only. Run in isolation. Compare with the previous DIY release.
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { run, current, assert } = require('./helpers.cjs');
const pairs = require('./orders-fixture.cjs');
const base = process.argv[2] ? readFileSync(process.argv[2], 'utf8') :
    execFileSync('git', ['show', 'fb8fb085b4c32ea1a4d8b1dd31d3f9deb3284008:index.html'], { cwd: __dirname,encoding:'utf8' });

async function measure(page) {
    return page.evaluate(async input => {
        const m = app.manager;
        const bosses = {};
        for (let i = 0; i < 2500; i++) {
            const name = i === 0 ? '嘟嘟' : i === 1 ? '小1' : '下雪老板' + i;
            bosses[name] = { remaining:5000, totalRecharge:5000, coHolder:'雪团' + i%10, notes:'备注'+i%20 };
        }
        if (!await m.importData(JSON.stringify({config:{},bosses}))) throw Error(m.lastImportError);
        app.selectBoss('嘟嘟');
        const sample = app.sharing.sample();
        const ctx = document.createElement('canvas').getContext('2d');
        const cases = ['下','下雪','下雪老板20','下雪老板200','雪团3','小1','xx','xxlb','xxlb1','xxlb12','没有','备注15'];
        const orders = readOrders(input, m);
        await app.work.ledger.add(Array.from({length:10}, () => orders).flat());
        app.work.mode = 'smart';
        const work = app.work;
        function median(n, fn) {
            const times = [];
            for (let i=0; i<9; i++) {
                const start = performance.now();
                for (let j=0;j<n;j++) fn(j);
                if (i>1) times.push(performance.now()-start);
            }
            return +times.sort((a,b)=>a-b)[3].toFixed(2);
        }
        let sum = 0;
        const times = {
            search48:median(48,i=> { sum += m.searchBosses(cases[i%cases.length]).length; }),
            refresh40:median(40,()=>app.directory.refresh()),
            layout60:median(60,()=>{sum += planPoster(ctx,sample,cardThemes.snow).height;}),
            settlement12:median(12,()=>{work.open(null,'pay');sum += work.report.summary.length;closeDialog();})
        };
        const checks = { sum, matches:cases.map(q=>m.searchBosses(q).join('|')),
            results:$('boss-list').textContent, panel:$('home-debits').innerText, reports:[], png:[] };
        for (const mode of ['common','project','smart']) {
            work.mode = mode;
            work.open(null,'pay');
            checks.reports.push(work.report.csv);
            closeDialog();
        }
        for (const style of Object.keys(cardThemes)) {
            const art = blankArtwork(style);
            const long = { ...sample, name:'小满 👨‍👩‍👦',projectText:sample.projectText.repeat(7),
                vipNoteInput:'雪天🍧'.repeat(26)+'\n换行' };
            for (const [data,design] of [[sample,null],[long,null],[long,art]]) {
                const bytes = await (await renderPoster(data,style,design)).arrayBuffer();
                const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
                checks.png.push(Array.from(digest).join('-'));
            }
        }
        return { times, checks };
    },pairs);
}

// A committed transaction should still look exactly like the DIY release.
// Compare the entire scrollable page, without hiding any application elements.
async function screens(p) {
    await p.evaluate(async () => {
        await app.manager.addBoss('嘟嘟','阿月',500);
        app.selectBoss('嘟嘟');
        $('operation-project').value = '下雪 小澈1h40min手瓦';
        $('operation-amount').value = '132';
        await app.copyAndConsume();
        clearTimeout(noticeTimer);
        $('status-bar').hidden = true;
    });
    const shots = {};
    for (const [width,height] of [[390,844],[768,1024],[1366,768]]) {
        await p.setViewportSize({ width,height });
        for (const format of ['text','image']) {
            await p.evaluate(f=>app.sharing.setFormat(f),format);
            await p.waitForSelector(format === 'text' ? '#card-content' : '#thumbnail img');
            const png = await p.screenshot({fullPage:true,animations:'disabled'});
            shots[width + '-' + format] = createHash('sha256').update(png).digest('hex');
        }
    }
    return shots;
}

run(async open => {
    const previous = await open(base);
    const before = await measure(previous);
    await previous.close();
    const after = await measure(await open(current));
    for (const k of Object.keys(before.checks)) assert.deepEqual(after.checks[k],before.checks[k],k);
    console.log('PASS identical searches, rows, three CSV outputs and ' + after.checks.png.length + ' full PNG files');
    console.table({ before:before.times, after:after.times });
    assert.deepEqual(await screens(await open(current)),await screens(await open(base)));
    console.log('PASS identical full-page screenshots for final text and image at three viewport sizes');
});
