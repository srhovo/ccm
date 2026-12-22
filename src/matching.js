function templateKey(value) {
    return value.normalize('NFKC')
        .replace(/[\s\u200B\uFEFF]/gu, '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/[】\]]$/, '');
}

// Share one normalized pass between owner detection, receipt protection
// and order splitting. Drop the clipboard text at the end of this event.
let lastTemplate;
function scanTemplate(text) {
    if (lastTemplate?.text === text) return lastTemplate;
    const entries = [];
    let gap = false;
    for (const line of text.split(/\r\n?|\n|\u2028|\u2029/)) {
        const colon = line.search(/[:：]/);
        if (colon < 0) {
            if (!line.trim()) gap = true;
            continue;
        }
        const label = line.slice(0, colon);
        const key = ORDER_FIELDS.has(label) ? label : templateKey(label);
        const field = ORDER_FIELDS.get(key);
        entries.push({ key, field, value:line.slice(colon + 1).trim(), gap });
        if (field) gap = false;
    }
    if (!lastTemplate) queueMicrotask(() => { lastTemplate = null; });
    return lastTemplate = { text, entries };
}

// Keep exact names including stylised letters, internal spaces and emoji.
function templateIdentity(text) {
    const scan = scanTemplate(text);
    if (scan.identity) return scan.identity;
    const names = new Set();
    let card = false, prices = 0;
    for (const {key, field, value} of scan.entries) {
        if (field === '总价') prices++;
        if (field === '老板') {
            if (value) names.add(value);
        } else if (!field) {
            const member = /^(?:尊贵的|感谢)?VIP会员(?:姓名|昵称)?$/i.test(key);
            if (member || /^(?:VIP总充值|剩余金额|本次消费|本次充值)$/i.test(key)) card = true;
            if (member && value) names.add(value);
        }
    }
    return scan.identity = { name:names.values().next().value || '', card, conflict:names.size > 1 || prices > 1 };
}

const ownerIndexes = new WeakMap();
const normalizeOwner = value => value.normalize('NFKC').replace(/[\u200B\uFEFF]/g, '')
    .replace(/^@\s*/, '').trim().replace(/\s+/g, ' ');

// Resolve balances through the live directory. Only changes to the identity
// or membership of the directory require another normalization pass.
function ownerIndex(manager) {
    const cached = ownerIndexes.get(manager);
    if (cached && cached.version === manager.directoryVersion) return cached;
    const keys = new Map(), names = new Map();
    for (const row of Object.values(manager.bosses)) {
        keys.set(row.id, row.name);
        const key = normalizeOwner(row.name);
        names.set(key, names.has(key) ? null : row.name);
    }
    const ids = {
        get: id => keys.has(id) ? manager.bosses[keys.get(id)] : undefined,
        has: id => keys.has(id)
    };
    const index = { version:manager.directoryVersion, ids, names };
    ownerIndexes.set(manager, index);
    return index;
}

function matchOwner(identity, manager) {
    const { name, conflict } = identity;
    if (conflict) return { error: '姓名或金额有冲突，请核对每笔订单的字段。' };
    if (!name) return {};
    if (manager.findBossByName(name)) return { owner: name };
    const key = normalizeOwner(name);
    if (!key) return {};
    const owner = ownerIndex(manager).names.get(key);
    if (owner === null) return { error: '多个老板的名字写法相近，请按老板库中的完整姓名修改后再试。' };
    return { owner };
}
