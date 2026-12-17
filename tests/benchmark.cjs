// Diagnostic, not a timing gate. Run both pages on the same machine.
// Times include JS and DOM mutation, not paint or clipboard permission prompts.
const { run, current, original, assert } = require('./helpers.cjs');

async function measure(page) {
    return page.evaluate(async () => {
        const m = app.manager;
        const bosses = {};
        for (let i = 0; i < 50; i++) {
            bosses['小雪花老板' + i] = { remaining: 100, totalRecharge: 100, coHolder: '小阳' };
        }
        bosses['小雪花老板0'].records = Array.from({ length: 5000 }, (_, i) => ({
            type: '充值', amount: 1, note: '历史 ' + i, timestamp: '2026/6/1 08:00:00'
        }));
        if (!await m.importData(JSON.stringify({ config: {}, bosses }))) throw new Error(m.lastImportError);
        app.selectBoss('小雪花老板0');
        async function median(fn, count = 7) {
            await fn();
            const samples = [];
            for (let i = 0; i < count; i++) {
                const start = performance.now();
                await fn();
                samples.push(performance.now() - start);
            }
            return Number(samples.sort((a, b) => a - b)[Math.floor(count / 2)].toFixed(2));
        }
        const search = document.querySelector('#boss-search');
        const filterMs = await median(async () => {
            for (const keyword of ['xx', 'xxh', 'x', '阳', '空', '', 'lb', '小', '999', '']) {
                search.value = keyword;
                search.dispatchEvent(new Event('input'));
            }
        });
        const historyMs = await median(async () => {
            document.querySelector('#view-history-btn').click();
            while (!document.querySelector('.history-item')) await new Promise(r => setTimeout(r, 1));
            document.querySelector('#close-history-modal').click();
        }, 5);
        const rechargeMs = await median(async () => {
            if (!await m.recharge(.01)) throw new Error('recharge failed');
        });
        const settingsMs = await median(async () => {
            for (let i = 0; i < 10; i++) await m.toggleLock();
        });
        return { filterMs, historyMs, rechargeMs, settingsMs, count: m.getDataStats() };
    });
}

run(async open => {
    const baseline = original();
    const before = await measure(await open(baseline));
    const after = await measure(await open(current));
    assert.deepEqual(before.count, after.count);
    console.table({
        before: { ...before, bytes: Buffer.byteLength(baseline) },
        after: { ...after, bytes: Buffer.byteLength(current) }
    });
});
