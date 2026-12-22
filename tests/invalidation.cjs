// Isolated browser profiles. Exercise changes that invalidate derived data.
const { run, assert } = require('./helpers.cjs');
const pairs = require('./orders-fixture.cjs');

async function backups(p) {
    const result = await p.evaluate(async () => {
        const m = app.manager, ui = app.backup;
        const bosses = {};
        for (let i=0; i<1310; i++) {
            const records = Array.from({length:i%4+1},(_,j)=>({
                type:'充值',amount:50,note:'账户'+i+' / 流水'+j,timestamp:'2026-01-01'
            }));
            bosses['会员'+i] = {records,remaining:90,totalRecharge:100,createdAt:'2026-01-01'};
        }
        if (!await m.importData(JSON.stringify({config:{},bosses}))) throw Error(m.lastImportError);
        await m.deleteBoss('会员540');
        await m.updateBoss('会员32',{name:'改名'});
        async function check() {
            const backup = JSON.parse(await m.exportData()).bosses;
            const keys = Object.keys(backup);
            for (const name of keys) {
                const source = bosses[name === '改名' ? '会员32' : name];
                if (JSON.stringify(source.records) !== JSON.stringify(backup[name].records)) throw Error(name);
            }
            if (keys.join() !== Object.keys(m.bosses).join()) throw Error('export order');
            return keys.length;
        }
        const counts = [await check()];
        await m.restoreDeleted();
        counts.push(await check());
        const source = await m.exportData();
        let decodes = 0;
        const decode = m.decodeBackup.bind(m);
        m.decodeBackup = (...args)=>{decodes++; return decode(...args);};
        const field=$('import-data');
        const enter = text => {
            ui.showImportModal();
            field.value = text;
            field.dispatchEvent(new Event('input'));
        };
        enter(source);
        await ui.importData();
        counts.push(decodes);
        enter(source);
        closeDialog();
        if (!await m.importData(source)) throw Error(m.lastImportError);
        counts.push(decodes);
        enter(source);
        field.value = '{';
        await ui.importData();
        if (await m.exportData() !== source) throw Error('invalid replacement');
        closeDialog();
        const legacy=JSON.stringify({bosses:{旧版:{records:[{amount:1}]}},config:{}});
        decodes = 0;
        enter(legacy);
        await ui.importData();
        counts.push(decodes);
        return counts;
    });
    assert.deepEqual(result,[1309,1310,1,3,2]);
    console.log('PASS chunked export preserves names, positions and every record across rename, deletion, restore; guarded preflight reuse');
}

async function damagedRange(p) {
    const denied = await p.evaluate(async () => {
        const m = app.manager;
        const row={records:[{amount:1},{amount:2}]};
        await m.importData(JSON.stringify({config:{}, bosses:{甲:row,乙:row,丙:row}}));
        const id=m.bosses['乙'].id;
        await transaction(m.store.db,['records'],'readwrite',s=>{
            s.records.delete([id,1]);
            s.records.add({amount:2},[id,3]);
        });
        // Same total number of records, different ordinal in the middle.
        try { await m.exportData(); } catch(e) { return e.message; }
        return '';
    });
    assert.match(denied,/完整性/);
    console.log('PASS a missing ordinal hidden by an extra record aborts the export');
}

async function changes(p) {
    const result = await p.evaluate(async input=>{
        const m=app.manager, w=app.work;
        await m.addBoss('嘟嘟','小白',500,'首笔');
        await m.addBoss('小1','小蓝',500);
        m.searchBosses('首笔').length=0;
        if (m.searchBosses('首笔')[0]!=='嘟嘟') throw Error('returned results must be independent');
        await m.updateBoss('嘟嘟',{coHolder:'小雪',notes:'备注'});
        if (m.searchBosses('小白').length || m.searchBosses('首笔').length || m.searchBosses('备注')[0]!=='嘟嘟') throw Error('search');
        app.selectBoss('嘟嘟');
        const record={amount:20.35,peiwanNames:['甲'],projectType:'舞'};
        m.addProjectToCurrent(record);
        const totals=[m.projectPreview().total];
        m.addProjectToCurrent({...record,amount:10.54});
        totals.push(m.projectPreview().total);
        await m.updateSeparatorSettings('single','🍒');
        if (!m.projectPreview().line.includes('🍒')) throw Error('separator');
        m.removeProjectFromCurrent(0);
        totals.push(m.projectPreview().total);
        m.clearCurrentProjects();
        totals.push(m.projectPreview().total);
        await w.ledger.add(readOrders(input,m));
        w.open();
        const list=$('debit-groups');
        const a=list.children[0], b=list.children[1];
        await w.ledger.setExtras(m.bosses['嘟嘟'],'会员专属','90币');
        w.drawGroups();
        if (list.children[0]===a || list.children[1]!==b || !list.children[0].textContent.includes('90币')) throw Error('wrong card');
        w.switchView('pay');
        const old=$('pay-results').firstChild;
        w.renderPay();
        if ($('pay-results').firstChild!==old) throw Error('replaced report');
        const source=w.ledger.current;
        const orders=source.orders.slice();
        orders[0]={...orders[0],payout:50,team:6};
        await w.ledger.save({...source,orders});
        w.renderPay();
        if ($('pay-results').firstChild===old || w.data.pay!==218800000 || w.data.fee!==13920000) throw Error('stale report');
        w.switchView('debit');
        await w.charge(w.groups[0].key,w.ledger.current);
        if (!list.children[0].classList.contains('is-paid') || list.children[1].classList.contains('is-paid')) throw Error('paid');
        await w.ledger.edit(1,m.bosses['嘟嘟'].id);
        w.drawGroups();
        if (w.groups[1].name!=='嘟嘟' || w.groups[1].account.remaining!==368) throw Error('rebind');
        return totals;
    },pairs);
    assert.deepEqual(result,[20.35,30.89,10.54,0]);
    console.log('PASS search, project amounts and separator, unaffected DOM retained, supplemental pay, debit and rebind');
}

async function artwork(p) {
    const result = await p.evaluate(async ()=>{
        app.sharing.setFormat('image');
        const s=app.studio;
        s.begin();
        const original=s.draw.bind(s);
        let draws=0;
        s.draw=()=>{draws++;original();};
        const control=$('print-size');
        for(let i=0;i<68;i++) {
            control.value=28+i;
            control.dispatchEvent(new Event('input'));
        }
        await new Promise(requestAnimationFrame);
        const renders=draws;
        const ctx=s.canvas.getContext('2d');
        const match=()=>{
            const full=planArtwork(ctx,s.sample,s.draft.art,s.drag?.key);
            if(JSON.stringify(full)!==JSON.stringify(s.layout)) throw Error('changed geometry');
        };
        match();
        for(let i=0;i<36;i++) {
            const key=Object.keys(PRINT_LAYERS)[i%Object.keys(PRINT_LAYERS).length];
            const f=s.draft.art.fields[key];
            f.size=30+i%10;
            f.bold=!f.bold;
            f.width=120+i*8;
            f.y=120+i*35;
            s.draw();
            match();
        }
        s.finish();
        let resolve;
        const decode = photoFor;
        photoFor=()=>new Promise(done=>{resolve=done;});
        app.sharing.applyDesign({text:PRINT_TEMPLATE,art:{...blankArtwork('snow'),photo:new Blob()}});
        await new Promise(requestAnimationFrame);
        app.sharing.setFormat('text');
        resolve(null);
        photoFor=decode;
        await new Promise(requestAnimationFrame);
        return [renders,s.measurements.size,$('card-content').hidden,$('thumbnail').hidden,!!app.sharing.liveCanvas];
    });
    assert.deepEqual(result,[1,0,false,true,false]);
    console.log('PASS 68 slider inputs coalesced to one paint, 37 exact editor layouts, release on close and delayed photo after mode change');
}

async function navigation(p) {
    const values = await p.evaluate(async () => {
        const m=app.manager, w=app.work;
        const bosses = {};
        for(let i=0;i<2500;i++) bosses['雪'+i] = {coHolder:'共同持卡人',remaining:50,totalRecharge:50};
        if (!await m.importData(JSON.stringify({config:{},bosses}))) throw Error(m.lastImportError);
        const names=Object.keys(m.bosses);
        for (const query of ['共','共同','共同持','共同持卡','共同持卡人','持','持卡','持卡人','同','同持','同持卡','同持卡人','卡','卡人','人']) {
            if (m.searchBosses(query).length!==names.length) throw Error('truncated search');
        }
        const peak=m.searchSize;
        for (let i=0;i<100;i++) {
            const q='雪'+i;
            const expected=names.filter(name=>name.includes(q));
            if (expected.join()!==m.searchBosses(q).join()) throw Error('stale name');
        }
        if (peak>32768 || m.searchSize>32768 || m.searches.size>32) throw Error('unbounded cache');
        const text = names.slice(0,36).map((name,i)=>'老板：'+name+'\n陪陪：小雪'+i+'\n类型：手瓦\n总价：10\n到手：6\n团抽：1').join('\n');
        await w.ledger.add(readOrders(text,m));
        w.open(null,'pay');
        const body=$('work-body');
        body.scrollTop=500;
        const scroll=body.scrollTop;
        closeDialog();
        w.open(null,'pay');
        const reopened=body.scrollTop;
        body.scrollTop=250;
        w.switchView('debit');
        const switched=body.scrollTop;
        closeDialog();
        return [scroll>0, reopened, switched, m.head.recordCount];
    });
    assert.deepEqual(values,[true,0,0,0]);
    console.log('PASS search eviction, complete results, modal reopen and tab scroll reset with no transaction');
}

run(async open => {
    for (const check of [backups,damagedRange,changes,artwork,navigation]) {
        const page = await open();
        await check(page);
        await page.close();
    }
});
