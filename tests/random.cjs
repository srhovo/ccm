// Seeded ledger differential. Compare each operation, including the result of
// failed debits, and the complete JSON strings and storage after every batch.
const { run, original, assert } = require('./helpers.cjs');
async function exercise(page) {
    return page.evaluate(async () => {
        let seed = 336;
        const random = n => {
            seed = (1664525 * seed + 1013904223) >>> 0;
            return Math.floor(seed / 4294967296 * n);
        };
        const pick = array => array[random(array.length)];
        const field = id => document.getElementById(id);
        const m = app.manager;
        const names = ['雪', '小阳', '阿奇', 'ABC', '💜', '珂珂', '么么', '团子', '花 & 云'];
        for (const name of names) await m.addBoss(name, '无', 500);
        const out = [];
        for (let n = 1; n <= 1000; n++) {
            const name = pick(names);
            m.selectBoss(name);
            const amount = pick([String(random(5000) / 100), '0.005', '45.555', '-1', '0', '', '1.005', '99999']);
            const note = pick(['', '普通', '甜蜜时光', '💛', 'x & < y']);
            field('operation-amount').value = amount;
            field('vip-note').value = note;
            const project = pick(['', '单排', '唱歌', '🎈星愿']);
            field('operation-project').value = project;
            const action = random(9);
            let result;
            switch (action) {
                case 0:
                case 1: result = await m.recharge(amount, note); break;
                case 2: result = await m.updateBossInfo(pick(names), note); break;
                case 3: result = (await m.updateBoss(name, { initialBalance: amount, notes: note })).success; break;
                case 4: result = await m.updateSeparatorSettings('multiple', ['🌱', '🌻', '🍁']); break;
                case 5: result = await m.updateSeparatorSettings('single', pick(['🌷', '🪻', '❄️'])); break;
                default:
                    if (action === 6) {
                        const count = 1 + random(5);
                        for (let i = 0; i < count; i++) {
                            m.addProjectToCurrent({ amount: random(3600) / 100, note, projectType: project,
                                peiwanNames: [pick(names), pick(names)], duration: pick(['', '2h']) });
                        }
                    }
                    result = m.consume ? await m.consume({ amount, project, note }) : m.performConsumeOnly(false);
                    break;
            }
            const boss = m.bosses[name];
            const count = boss.count ?? boss.records.length;
            const last = m.store ? (count ? (await m.store.history(m.head.version, boss, count - 1, count))[0] : undefined) : boss.records.at(-1);
            out.push([n, action, result, boss.remaining, boss.totalRecharge, count, last]);
            m.clearCurrentProjects();
            if (n % 100 === 0) out.push(await m.exportData());
        }
        return out;
    });
}
run(async open => {
    const before = await exercise(await open(original()));
    const after = await exercise(await open());
    assert.equal(before.length, after.length);
    for (let i = 0; i < before.length; i++) assert.deepEqual(before[i], after[i], 'Mismatch at sample ' + i);
    console.log('PASS 1000 seeded operations and 10 complete backup/storage comparisons');
});
