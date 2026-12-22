// Order boundaries come from repeated fields, not empty lines. Chat exports
// can insert blank lines between fields or omit them between messages.
const ORDER_FIELDS = new Map([
    ['派单', '派单'], ['派单员', '派单'], ['陪玩', '陪陪'], ['陪陪', '陪陪'],
    ['老板', '老板'], ['客户', '老板'], ['老板昵称', '老板'], ['老板名', '老板'], ['老板姓名', '老板'],
    ['总价', '总价'], ['总额', '总价'], ['到手价', '到手'], ['到手', '到手'],
    ...['团抽', '派抽', '时长', '类型', '备注'].map(key => [key, key])
]);

function orderFields(raw) {
    const rows = [];
    let fields = new Map();
    let problem = '';
    function flush() {
        if (fields.size) rows.push({ fields, problem });
        fields = new Map();
        problem = '';
    }
    const entries = scanTemplate(raw).entries.filter(e => e.field);
    const anchor = key => key === '派单' || key === '老板' || key === '陪陪';
    for (let i = 0; i < entries.length; i++) {
        const {field:key, value, gap} = entries[i];
        const next = entries[i + 1]?.field;
        const body = fields.has('总价') || fields.has('到手') || fields.has('类型') || fields.has('团抽');
        // An omitted first field must not cause the next order's owner to
        // be attached to the previous order. Ignore incidental blank lines.
        if (anchor(key) && fields.size && (
            (fields.has(key) && (key === '派单' || body || (gap && anchor(next)))) ||
            (body && anchor(next) && fields.has(next) && (gap || key === '派单' || fields.has('备注')))
        )) flush();
        if (fields.has(key)) problem = '同一单出现多个「' + key + '」，请核对原文。';
        fields.set(key, value);
    }
    flush();
    if (rows.length > 1) {
        for (const row of rows) {
            if (row.fields.size === 1 && row.fields.has('老板')) row.problem = '有单独的老板字段，请核对各单姓名。';
        }
    }
    return rows;
}

function pastedOrders(clipboard) {
    if (!clipboard) return '';
    return orderText(clipboard.getData('text/plain') || '', clipboard.getData('text/html'));
}

async function readOrderClipboard() {
    const clipboard = navigator.clipboard;
    // Chat apps can supply multiple items, or truncate only text/plain.
    if (clipboard?.read) {
        try {
            const items = await clipboard.read();
            const parts = await Promise.all(items.map(async item => {
                const get = async type => {
                    if (!item.types.includes(type)) return '';
                    try { return await (await item.getType(type)).text(); }
                    catch { return ''; }
                };
                return orderText(...await Promise.all([get('text/plain'), get('text/html')]));
            }));
            if (parts.some(t => t.trim())) return parts.filter(t => t.trim()).join('\n\n');
        } catch (error) {
            if (error.name === 'NotAllowedError') throw error;
        }
    }
    return clipboard.readText();
}

function orderText(plain, html) {
    if (!html) return plain;
    // Convert inertly. Do not insert clipboard HTML or load remote images.
    const rich = html.replace(/<br\s*\/?>|<\/(?:div|p|li|tr|section|article)>/gi, '\n')
        .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    if (!plain.trim()) return rich;
    if (rich.trim() === plain.trim()) return plain;
    const count = text => orderFields(text).filter(row => row.fields.has('陪陪') &&
        (row.fields.has('总价') || row.fields.has('到手'))).length;
    return count(rich) > count(plain) ? rich : plain;
}

function numericField(value) {
    if (!value) return null;
    const clean = value.normalize('NFKC').replace(/[\u200B\uFEFF]/g, '').replace(/^[¥￥]\s*|\s*元$/g, '').trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(clean)) return null;
    const number = Number(clean.replaceAll(',', ''));
    return Number.isFinite(number) ? number : null;
}

function readOrders(raw, manager) {
    return orderFields(raw).map(({ fields, problem }) => {
        const get = key => fields.get(key) || '';
        const bossName = get('老板');
        const { owner, error } = matchOwner({ name: bossName }, manager);
        const peiwanNames = get('陪陪').split(/[\s,，、]+/).filter(Boolean);
        const price = numericField(get('总价'));
        const amount = price === null ? null : manager.parseMoney(price);
        const projectType = get('类型');
        const missing = [];
        if (!peiwanNames.length) missing.push('陪陪');
        if (!projectType) missing.push('类型');
        if (!amount) missing.push('总价');
        return {
            bossName, accountId: owner ? manager.bosses[owner].id : null, paid: null,
            peiwanNames, projectType, amount, duration: get('时长'), note: get('备注'), paiDan: get('派单'),
            payout: numericField(get('到手')), team: numericField(get('团抽')), dispatch: numericField(get('派抽')),
            isValid: !problem && !missing.length, problem, missing, ambiguous: !!error
        };
    });
}

// Every edit to a batch replaces affected order objects. Never retain
// previous batch text after the corresponding orders have been discarded.
const orderKeys = new WeakMap();
function sameOrderKey(o) {
    const cached = orderKeys.get(o);
    if (cached !== undefined) return cached;
    const terms = o.originalTerms || o;
    const key = JSON.stringify([o.bossName, o.paiDan, o.peiwanNames, o.projectType, o.duration,
        o.amount, terms.payout, terms.team, o.dispatch, o.note]);
    orderKeys.set(o, key);
    return key;
}

function repeatedOrders(orders, previous = []) {
    const known = new Set(previous.map(sameOrderKey));
    const indices = [];
    orders.forEach((order, i) => {
        const key = sameOrderKey(order);
        if (known.has(key)) indices.push(i + 1);
        known.add(key);
    });
    return indices;
}
