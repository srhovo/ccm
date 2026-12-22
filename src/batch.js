// Persist only the current workbench. The ledger and its JSON backup retain
// the existing account and transaction format, including after a batch closes.
function checkBatch(batch, manager) {
    if (batch === null) return;
    const fail = () => { throw new Error('分单数据异常，已停止批量扣款。请先核对历史记录。'); };
    if (!batch || batch.schema !== 1 || !Array.isArray(batch.orders) || !batch.orders.length ||
        !Array.isArray(batch.receipts) || !manager.isPlainObject(batch.extras)) fail();
    for (const [id, extra] of Object.entries(batch.extras)) {
        if (!/^\d+$/.test(id) || !extra || typeof extra.note !== 'string' || typeof extra.coin !== 'string') fail();
    }
    const sums = new Map();
    for (const o of batch.orders) {
        if (!o || !Array.isArray(o.peiwanNames) || o.peiwanNames.some(n => typeof n !== 'string' || !n) ||
            [o.bossName, o.paiDan, o.projectType, o.duration, o.note].some(v => typeof v !== 'string') ||
            !Array.isArray(o.missing) || o.problem || (o.accountId !== null && !validIndex(o.accountId)) ||
            o.isValid !== Boolean(o.amount && o.projectType && o.peiwanNames.length) ||
            (o.amount !== null && manager.parseMoney(o.amount) !== o.amount) ||
            [o.payout, o.team, o.dispatch].some(n => n !== null && (!Number.isFinite(n) || n < 0))) fail();
        if (o.paid === null) continue;
        if (!validIndex(o.paid) || !o.isValid || batch.receipts[o.paid]?.id !== o.accountId) fail();
        sums.set(o.paid, (sums.get(o.paid) || 0) + Math.round(o.amount * 100));
    }
    batch.receipts.forEach(({ id, receipt }, i) => {
        if (!validIndex(id) || !receipt || typeof receipt.projectText !== 'string' || !receipt.projectText ||
            Object.values(receipt).some(v => typeof v !== 'string') ||
            !receipt.name || !sums.has(i) || sums.get(i) !== Math.round(Number(receipt.expense) * 100)) fail();
    });
}

function batchGroups(batch, manager) {
    const accounts = ownerIndex(manager).ids;
    const groups = new Map();
    batch.orders.forEach((order, index) => {
        const paid = order.paid !== null;
        const key = paid ? 'receipt-' + order.paid : order.accountId !== null
            ? 'account-' + order.accountId : 'unknown-' + index;
        if (!groups.has(key)) {
            const account = accounts.get(order.accountId);
            const receipt = paid ? batch.receipts[order.paid].receipt : null;
            groups.set(key, {
                key, account, receipt, name: receipt?.name || account?.name || order.bossName || '未填老板',
                indices: [], orders: [], cents: 0, problem: '', extras: batch.extras[order.accountId] || {}
            });
        }
        const group = groups.get(key);
        group.orders.push(order);
        group.indices.push(index);
        group.cents += Math.round((order.amount || 0) * 100);
        if (!order.isValid || !order.amount || !order.peiwanNames.length || !order.projectType) {
            group.problem = '第 ' + (index + 1) + ' 单缺少有效的' + order.missing.join('、');
        }
    });
    for (const g of groups.values()) {
        g.amount = g.cents / 100;
        if (g.receipt) continue;
        if (!g.account) g.problem ||= g.orders.some(o => o.ambiguous) ? '有多个相近姓名，请手动匹配' : '请先匹配老板';
        else if (!Number.isSafeInteger(g.cents) || !manager.parseMoney(g.amount)) g.problem ||= '金额无效或超出范围';
        else if (g.account.remaining < g.amount) g.problem ||= '余额不足，还差 ¥' + manager.formatMoney(g.amount - g.account.remaining);
    }
    return [...groups.values()];
}

// The preview and the atomic write use the same project order, extras and rounding.
function batchReceipt(m, g, now, clubName = m.config.clubName) {
    const complete = !g.problem || (g.orders.every(o => o.isValid) && m.parseMoney(g.amount) !== null);
    const projectText = complete ? m.previewProjects(g.orders, g.extras.note) : '';
    const remaining = g.problem ? g.account.remaining : m.roundMoney(g.account.remaining - g.amount);
    return makeReceipt({
        boss:{ ...g.account, remaining }, clubName, amountInput:complete ? String(g.amount) : '',
        vipNoteInput:g.extras.note || '', exchangeCoinInput:g.extras.coin || '', projectText, now
    });
}

class BatchLedger {
    constructor(manager) { this.manager = manager; }

    get current() { return this.manager.batch || null; }

    async save(batch, debits = []) {
        checkBatch(batch, this.manager);
        await this.manager.commit({ type: 'batch', batch, debits });
    }

    async add(orders) {
        checkBatch(this.current, this.manager);
        if (!orders.length || orders.some(o => o.problem || o.paid !== null)) throw new Error('请先核对订单内容');
        const old = this.current || { schema: 1, orders: [], receipts: [], extras: {} };
        await this.save({ ...old, orders: [...old.orders, ...orders] });
    }

    async edit(index, accountId) {
        const source = this.current;
        if (source?.orders[index]?.paid !== null) throw new Error('该单已处理，无法修改');
        const orders = source.orders.slice();
        if (accountId === null) orders.splice(index, 1);
        else {
            if (!ownerIndex(this.manager).ids.has(accountId)) throw new Error('老板不存在');
            orders[index] = { ...orders[index], accountId };
        }
        const extras = { ...source.extras };
        const oldId = source.orders[index].accountId;
        if (!orders.some(o => o.paid === null && o.accountId === oldId)) delete extras[oldId];
        await this.save(orders.length ? { ...source, orders, extras } : null);
    }

    async setExtras(account, note, coin) {
        const source = this.current;
        await this.save({ ...source, extras: { ...source.extras, [account.id]: { note, coin } } });
    }

    async debit(key, expected) {
        const m = this.manager;
        if (m.busy || !expected || expected !== this.current) throw conflict();
        checkBatch(expected, m);
        const groups = batchGroups(expected, m).filter(g => !g.receipt && (!key || g.key === key));
        if (!groups.length) throw new Error('没有待扣项目，请直接复制已生成的模板。');
        for (const g of groups) if (g.problem) throw new Error(g.name + ' · ' + g.problem);
        const batch = {
            ...expected, orders: expected.orders.slice(), receipts: expected.receipts.slice(), extras: { ...expected.extras }
        };
        const now = new Date();
        const debits = [];
        const receipts = [];
        for (const g of groups) {
            const old = g.account;
            const before = old.remaining;
            const after = m.roundMoney(before - g.amount);
            const receipt = batchReceipt(m, g, now);
            const project = receipt.projectText;
            const paid = batch.receipts.push({ id: old.id, receipt }) - 1;
            for (const i of g.indices) batch.orders[i] = { ...batch.orders[i], paid };
            delete batch.extras[old.id];
            debits.push({ old, record: {
                type: '消费', amount: g.amount, project, note: g.extras.note || '多项目消费',
                timestamp: now.toLocaleString('zh-CN'), before, after
            } });
            receipts.push(receipt);
        }
        await this.save(batch, debits);
        return receipts;
    }
}
