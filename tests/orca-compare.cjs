// Run the actual local ORCA page in a separate tab with all network traffic
// intercepted. Only expose the original functions to read their numeric results.
const { readFileSync } = require('node:fs');
const { run, assert } = require('./helpers.cjs');
const fixture = require('./orders-fixture.cjs');
const source = readFileSync(process.argv[2] || '../orca/index.html', 'utf8');
const end = source.lastIndexOf('})();');
assert.ok(end > 0);
const html = source.slice(0, end) + 'window.reference = {SAMPLE_DATA, parseOrders, aggregatePeople, buildProjectGroups, buildSmartGroups};\n' + source.slice(end);

run(async open => {
    const current = await open();
    const orca = await current.context().newPage();
    await orca.route('**/*', r => r.request().url() === 'https://orca.test/'
        ? r.fulfill({contentType:'text/html; charset=utf-8', body:html}) : r.abort());
    await orca.goto('https://orca.test/');
    const sample = await orca.evaluate(() => window.reference.SAMPLE_DATA);
    const cases = [sample, fixture];
    let seed = 27;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 60; i++) {
        const rows = [];
        for (let j = 0; j < 5; j++) {
            const names = Array.from({ length:9 }, (_, k) => '名' + k).filter(() => random() > 0.65);
            rows.push(['派单：人', '陪陪：' + (names.join(' ') || '名1'), '老板：' + j,
                '类型：舞', '总价：120', '团抽：6.6', '到手：' + Math.round(random() * 1000 + 1) / 100].join('\n'));
        }
        cases.push(rows.join(i % 2 ? '\n\n' : '\n'));
    }
    const expected = await orca.evaluate(cases => cases.map(text => {
        const ref = window.reference;
        const raw = ref.parseOrders(text);
        const users = ref.aggregatePeople(raw);
        const plan = ref.buildSmartGroups(raw, users);
        return {
            people: users.map(p => [p.name, p.total]),
            projects: ref.buildProjectGroups(raw).map(p => [p.label, p.participants, p.amount, p.totalForOrder]),
            labor: plan.labor, groups: plan.groupUnits.map(g => [g.amount, g.people]),
            solos: plan.soloUnits.map(p => [p.name, p.total, p.joinedGroups]),
            fees: raw.map(o => o.tuanchou)
        };
    }), cases);
    const actual = await current.evaluate(cases => cases.map(text => {
        const orders = readOrders(text, app.manager);
        const totals = settlementFor(orders);
        const plan = smartSettlement(orders, totals.people);
        const value = n => Number(payText(n));
        return {
            people: totals.people.map(p => [p.name, value(p.total)]),
            projects: totals.projects.map(p => [p.label, p.names, value(p.amount), value(p.total)]),
            labor: plan.labor, groups: plan.groups.map(g => [value(g.amount), g.names]),
            solos: plan.solos.map(p => [p.name, value(p.total), p.joined.map(value)]),
            fees: orders.map(o => o.team)
        };
    }), cases);
    actual.forEach((result, i) => assert.deepEqual(result, expected[i], 'ORCA difference in case ' + i));
    const [s] = actual;
    assert.deepEqual([s.projects.length, s.people.length, s.labor], [9, 20, 10]);
    console.log('PASS ORCA 9 orders / 20 people, user example and 60 fixed-seed cases (including group memberships & residuals)');
});
