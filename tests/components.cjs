// Diagnostic only. Compare against the deployed live-preview release, in one process.
// All data is synthetic. No external requests, transfers or real clipboard writes.
const { run, current, assert } = require('./helpers.cjs');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const base = process.argv[2] ? readFileSync(process.argv[2], 'utf8') :
    execFileSync('git', ['show','a9628bbe8ac560ff9605ca4430c17a469c441efc:index.html'], {cwd:__dirname, encoding:'utf8'});

async function test(page) {
    return page.evaluate(async () => {
        const m = app.manager, work = app.work;
        const results = {}, metrics = {};
        const hash = async data => {
            const bytes = new TextEncoder().encode(JSON.stringify(data));
            return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].join('.');
        };
        async function bench(name, n, fn) {
            const samples = [];
            for (let sample=0; sample<7; sample++) {
                const start = performance.now();
                for (let i=0;i<n;i++) await fn(i);
                if (sample >= 2) samples.push(performance.now()-start);
            }
            metrics[name] = +samples.sort((a,b)=>a-b)[2].toFixed(2);
        }
        const bosses = {};
        for (let i=0;i<1500;i++) {
            const name = '雪团会员' + i;
            bosses[name] = { remaining:5000, totalRecharge:5000, coHolder:'月' + i%10, notes:'冬日'+i%23,
                records:[{type:'充值',amount:5000,timestamp:'2026/06/03 12:00:00',note:'测试 '+i}] };
        }
        if (!await m.importData(JSON.stringify({config:{},bosses}))) throw Error(m.lastImportError);
        app.selectBoss('雪团会员5');
        await bench('export1500',1,()=>m.exportData());
        results.export = await hash(await m.exportData());
        // Each measured pass uses different keywords. Exact-query hits in
        // the retyping test must not be confused with first-time lookups.
        let round = 0;
        const queries = [];
        await bench('distinct60',60,i=>{
            const q = '雪团会员' + (100 + (round++ * 97) % 1300);
            queries.push(m.searchBosses(q).join('|'));
        });
        results.distinct = await hash(queries);
        await bench('search60',60,i=>m.searchBosses(['xt','xthy','雪团','雪团会','雪团会员12','月3'][i%6]));
        app.directory.limit=600;
        app.directory.refresh();
        await bench('list60',60,()=>app.directory.refresh());
        results.directory = await hash($('boss-list').innerText);
        const make = i => ['派单：小逸','陪陪：下雪'+i+' 小澈'+i%11,'老板：雪团会员'+i%96,
            '类型：手瓦','时长：1h40min','总价：132','团抽：6.6','派抽：26.4','到手：49.5','备注：88折'].join('\n');
        const raw = Array.from({length:240},(_,i)=>make(i)).join('\n\n');
        const markup = '<p>' + raw.replaceAll('\n','<br>') + '</p>';
        const input = $('extract-order-input');
        app.orders.open('',false);
        await bench('extract8',8,i=>{
            input.value = orderText(raw,markup) + ' ' + i;
            app.orders.preview();
        });
        results.parsed = await hash([app.orders.parsed,$('extract-auto-result').innerText]);
        closeDialog();
        const orders = readOrders(raw,m);
        await bench('duplicate50',50,()=>repeatedOrders(orders,orders));
        const payOrders = Array.from({length:80}, (_,i)=>({
            peiwanNames:['小雪'+i],payout: (1023+i*4231%56789)/100
        }));
        const people = settlementFor(payOrders).people;
        await bench('smart80',1,()=>smartSettlement(payOrders,people));
        results.smart = await hash(smartSettlement(payOrders,people));
        const all = [];
        let seed = 97;
        const rng = max => (seed=seed*16807%2147483647)%max;
        for (const n of [0,1,3,4,6,7,8,10,12,13,16,18,25,45,58,79,99,100,101,124]) {
            for (const type of [0,1]) {
                const list = Array.from({length:n},(_,j)=>({peiwanNames:['名'+j],payout:type ? rng(8) : rng(22222)/100}));
                for(let j=0;j<Math.floor(n/6);j++) {
                    const names = [...new Set(Array.from({length:4+rng(5)},()=> '名'+rng(n)))];
                    list.push({peiwanNames:names,payout:1+rng(9)});
                }
                const people = settlementFor(list).people;
                all.push(smartSettlement(list,people));
            }
        }
        results.plans = await hash(all);
        const art = blankArtwork('snow'), sample=app.sharing.sample();
        const ctx = document.createElement('canvas').getContext('2d');
        const cache = new Map();
        await bench('art160',160,i=>{
            art.fields.timeStr.x = 300 + i%100;
            planArtwork(ctx,sample,art,'timeStr',cache);
        });
        results.art = await hash(planArtwork(ctx,sample,art,'',cache));
        await work.ledger.add(orders);
        work.open();
        const search = $('group-search');
        await bench('groupFilter60',60,i=>{
            search.value=['小','小澈','小澈2','下雪1','没有',''][i%6];
            work.filterGroups();
        });
        await bench('groupRefresh6',6,()=>work.drawGroups());
        results.groups = await hash($('debit-groups').textContent);
        work.switchView('pay');
        await bench('report6',6,()=>work.renderPay());
        results.pay = await hash([work.report,$('pay-results').textContent]);
        closeDialog();
        results.exportAfter = await hash(await m.exportData());
        return { metrics,results };
    });
}

run(async open => {
    const old = await open(base);
    const before = await test(old);
    await old.close();
    console.log('before',JSON.stringify(before.metrics));
    if (process.env.CCM_MEASURE_BASE) return;
    const after = await test(await open(current));
    console.log('after',JSON.stringify(after.metrics));
    assert.deepEqual(after.results,before.results);
    assert.equal(after.results.exportAfter,after.results.export);
    console.log('PASS identical ledger, directory, extraction, group rows, report, artwork and 41 smart plans');
});
