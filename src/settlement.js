// ORCA steps 2 and 3. "到手" is per participant, "团抽" is per order.
// Use integer units for exact sums, including sub-cent rates from templates.
const PAY_SCALE = 1000000;
function payUnits(value) {
    if (!Number.isFinite(value) || value < 0) return null;
    const units = Math.round(value * PAY_SCALE);
    return Number.isSafeInteger(units) && units / PAY_SCALE === value ? units : null;
}
function payText(units) {
    if (units === null) return '—';
    const digits = String(units).padStart(7, '0');
    const fraction = digits.slice(-6).replace(/0+$/, '');
    return digits.slice(0, -6) + (fraction ? '.' + fraction : '');
}
const payOrder = (a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh-Hans-CN');

function settlementFor(orders) {
    const people = new Map();
    const projects = [];
    const issues = [];
    const unbalanced = [];
    const team = [];
    const missingTeam = [];
    let pay = 0;
    orders.forEach((o, i) => {
        const amount = payUnits(o.payout);
        const rate = payUnits(o.team);
        if (rate === null) missingTeam.push(i + 1);
        else team.push(rate);
        const label = `${i + 1}. ${o.paiDan || '未知派单'} / ${o.bossName || '未知老板'} / ${o.projectType || '未填类型'}${o.duration ? ' / ' + o.duration : ''}`;
        const names = o.peiwanNames;
        const error = !names.length ? '缺少陪陪' : amount === null ? '到手缺失或无效'
            : new Set(names).size !== names.length ? '同一单内陪陪重名' : '';
        if (error) issues.push('第 ' + (i + 1) + ' 单' + error);
        const total = error ? null : amount * names.length;
        projects.push({ label, names, amount, total, note: o.note });
        if (error) return;
        const price = payUnits(o.amount), dispatch = payUnits(o.dispatch);
        if (price !== null && dispatch !== null && rate !== null && total + rate + dispatch !== price) {
            unbalanced.push(i + 1);
        }
        pay += total;
        for (const name of names) {
            if (!people.has(name)) people.set(name, { name, total: 0, items: [] });
            const p = people.get(name);
            p.total += amount;
            p.items.push({ amount, index: i });
        }
    });
    const fee = team.reduce((sum, n) => sum + n, 0);
    if (!Number.isSafeInteger(pay)) issues.push('到手合计超出精确计算范围');
    const teamText = !Number.isSafeInteger(fee) ? '团抽超出精确计算范围' : missingTeam.length
        ? '第 ' + missingTeam.join('、') + ' 单团抽缺失或无效'
        : '团抽总和 = ' + team.map(payText).join(' + ') + ' = ' + payText(fee);
    return { people: [...people.values()].sort(payOrder), projects, issues, unbalanced, pay, fee, teamText,
        teamReady: !missingTeam.length && Number.isSafeInteger(fee), smart: null };
}

// Same scoring as ORCA. Score candidate values once and compare subsets
// without sorting a new options array per person. Bound combinatorial work.
function smartSettlement(orders, people) {
    const positive = people.filter(p => p.total > 0);
    const baseline = positive.length;
    const plan = (groups, solos, bounded = false) => {
        const due = new Map(people.map(p => [p.name, p.total]));
        for (const g of groups) for (const name of g.names) due.set(name, due.get(name) - g.amount);
        for (const p of solos) due.set(p.name, due.get(p.name) - p.total);
        if ([...due.values()].some(n => n !== 0)) throw new Error('智能结账未通过逐人核对，请改用常规结账。');
        return { groups: groups.sort((a, b) => b.amount - a.amount), solos: solos.sort(payOrder),
            baseline, labor: groups.length * 3 + solos.length, bounded };
    };
    if (baseline > 100) {
        const buckets = new Map();
        for (const p of positive) {
            if (!buckets.has(p.total)) buckets.set(p.total, []);
            buckets.get(p.total).push(p.name);
        }
        const groups = [], solos = [];
        for (const [amount, names] of buckets) {
            if (names.length > 3) groups.push({ amount, names });
            else for (const name of names) solos.push({ name, total: amount, joined: [] });
        }
        return plan(groups, solos, true);
    }
    const merged = new Map();
    for (const o of orders) {
        if (o.peiwanNames.length < 3 || !o.payout) continue;
        const names = [...o.peiwanNames].sort();
        const key = JSON.stringify([names, o.payout]);
        if (!merged.has(key)) merged.set(key, { names, amount: 0 });
        merged.get(key).amount += payUnits(o.payout);
    }
    const sources = new Map();
    for (const { amount, names } of merged.values()) {
        if (!sources.has(amount)) sources.set(amount, new Set());
        names.forEach(name => sources.get(amount).add(name));
    }
    const totals = [...new Set(positive.map(p => p.total))].sort((a, b) => a - b);
    const values = new Set([...sources.keys(), ...totals]);
    totals.forEach((v, i) => { for (let j = 0; j < i; j++) values.add(v - totals[j]); });
    const ranked = [];
    for (const amount of values) {
        const support = positive.filter(p => p.total >= amount).length;
        if (support < 3) continue;
        const score = support + positive.filter(p => p.total === amount).length * 3 + (sources.has(amount) ? 12 : 0);
        ranked.push({ amount, score });
    }
    ranked.sort((a, b) => b.score - a.score || a.amount - b.amount);
    const shortlist = ranked.filter((v, i) => i < 20 || sources.has(v.amount));
    const candidates = shortlist.slice(0, 24).map(v => v.amount).sort((a, b) => a - b);
    const limit = Math.min(4, Math.floor((baseline - 1) / 3), candidates.length);
    let best = { amounts: [], masks: positive.map(() => 0), labor: baseline, solos: baseline, touches: 0 };
    function consider(amounts) {
        const count = amounts.length;
        const sums = [0], bits = [0];
        for (let mask = 1; mask < 1 << count; mask++) {
            const bit = mask & -mask;
            sums.push(sums[mask ^ bit] + amounts[Math.log2(bit)]);
            bits.push(bits[mask ^ bit] + 1);
        }
        const usage = Array(count).fill(0);
        const masks = [];
        let solos = 0, touches = 0;
        for (const p of positive) {
            let affinity = 0;
            for (let i = 0; i < count; i++) if (sources.get(amounts[i])?.has(p.name)) affinity |= 1 << i;
            let chosen = 0, score = 0;
            for (let mask = 1; mask < sums.length; mask++) {
                if (sums[mask] > p.total) continue;
                // Exact payout, then source affinity, then number of groups,
                // then largest remainder. Keep the first mask on ties.
                const rank = (sums[mask] === p.total ? 100 : 0) + bits[mask & affinity] * 10 + bits[mask];
                if (rank > score || (rank === score && sums[mask] < sums[chosen])) {
                    chosen = mask;
                    score = rank;
                }
            }
            if (p.total !== sums[chosen]) solos++;
            if (count * 3 + solos > best.labor) return;
            masks.push(chosen);
            touches += bits[chosen];
            for (let i = 0; i < count; i++) if (chosen & (1 << i)) usage[i]++;
        }
        if (usage.some(n => n < 3)) return;
        const labor = count * 3 + solos;
        if (labor < best.labor || (labor === best.labor && (solos < best.solos ||
            (solos === best.solos && touches > best.touches)))) {
            best = { amounts: [...amounts], masks, labor, solos, touches };
        }
    }
    function combine(start, need, amounts) {
        if (!need) return consider(amounts);
        for (let i = start; i <= candidates.length - need; i++) {
            amounts.push(candidates[i]);
            combine(i + 1, need - 1, amounts);
            amounts.pop();
        }
    }
    for (let k = 1; k <= limit && k * 3 <= best.labor; k++) combine(0, k, []);
    const groups = best.amounts.map((amount, i) => ({
        amount, names: positive.filter((p, j) => best.masks[j] & (1 << i)).map(p => p.name)
    }));
    const solos = [];
    positive.forEach((p, i) => {
        const joined = best.amounts.filter((amount, j) => best.masks[i] & (1 << j));
        const total = p.total - joined.reduce((sum, n) => sum + n, 0);
        if (total) solos.push({ name: p.name, total, joined });
    });
    return plan(groups, solos, shortlist.length > candidates.length);
}

const PAY_MODES = { common: '常规结账', project: '同项目结账', smart: '智能结账' };

function settlementReport(orders, data, mode) {
    const rows = [];
    const name = PAY_MODES[mode];
    const summary = [`模式：${name}`, `订单数：${orders.length}`, `陪玩人数：${data.people.length}`];
    let headers, hint = '';
    if (data.issues.length) return { name, rows, hint, summary: '', csv: '' };
    if (mode === 'common') {
        headers = ['陪玩名字', '个人总收入', '计算过程'];
        for (const p of data.people) {
            const total = payText(p.total);
            const expr = p.items.map(item => payText(item.amount)).join(' + ') + ' = ' + total;
            const tags = p.items.map(item => '第' + (item.index + 1) + '单 · ' + (orders[item.index].bossName || '未填老板'));
            rows.push({ title: p.name, amount: total, detail: expr, tags,
                line: p.name + '：' + total, cells: [p.name, total, expr] });
        }
    } else if (mode === 'project') {
        headers = ['项目', '陪玩名单', '单人到手', '人数', '项目总额'];
        for (const p of data.projects) {
            const total = payText(p.total);
            const expr = `${p.names.length} 人 × ${payText(p.amount)} = ${total}`;
            rows.push({ title: p.label, amount: total, detail: expr + (p.note ? ' · ' + p.note : ''), tags: p.names,
                line: p.label + '：' + expr, cells: [p.label, p.names.join(' / '), payText(p.amount), p.names.length, total] });
        }
    } else {
        headers = ['类型', '金额', '人数', '名单', '来源'];
        data.smart ||= smartSettlement(orders, data.people);
        const { labor, baseline, groups, solos, bounded } = data.smart;
        summary.push(`智能结账：${labor} 劳动力（${groups.length} 群聊×3 + ${solos.length} 单独转账）`);
        hint = `${groups.length} 个群 × 3 + ${solos.length} 笔单转 = ${labor} 劳动力，较逐人转账节省 ${baseline - labor}。每群至少 3 人，可跨群。`
            + (bounded ? '本批采用精简组合，已逐人核对金额。' : '');
        groups.forEach((g, i) => {
            const title = '群聊' + (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));
            const amount = payText(g.amount);
            rows.push({ title, amount, detail: `${g.names.length} 人 · 每人 ¥${amount} · 共 ¥${payText(g.names.length * g.amount)}`, tags: g.names,
                line: `${title} 每人${amount}元：${g.names.join('、')}`,
                cells: [title, amount, g.names.length, g.names.join(' / '), '允许跨群，成本3'] });
        });
        for (const solo of solos) {
            const amount = payText(solo.total);
            const total = payText(solo.total + solo.joined.reduce((a, b) => a + b, 0));
            const detail = '总应收 ' + total + ' · 群内分配 ' + (solo.joined.map(payText).join(' + ') || '0');
            rows.push({ title: solo.name, amount, detail: '单独转账 · ' + detail, tags: [],
                line: `单独：${solo.name} ${amount}元`, cells: ['单独转账', amount, 1, solo.name, detail] });
        }
    }
    function csvCell(value) {
        let s = String(value);
        if (/^\s*[=+\-@＝＋－＠\t\r]/.test(s)) s = "'" + s;
        return /[,"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }
    return { name, rows, hint, summary: [...summary, ...rows.map(r => r.line)].join('\n'),
        csv: '\uFEFF' + [headers, ...rows.map(r => r.cells)].map(row => row.map(csvCell).join(',')).join('\r\n') };
}

function saveSettlement(report) {
    if (!report.csv) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([report.csv], { type: 'text/csv;charset=utf-8' }));
    link.download = report.name + '导出.csv';
    $('work-modal').append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
