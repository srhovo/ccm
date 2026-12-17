// Read only explicit owner fields. Keep the raw value for exact lookup, including
// stylised letters, internal spaces, emoji joiners and literal @ in stored names.
function templateIdentity(text) {
    const names = new Set();
    let card = false;
    let prices = 0;
    for (const line of text.split(/\r\n?|\n/)) {
        const colon = line.search(/[:：]/);
        if (colon < 0) continue;
        const key = line.slice(0, colon).normalize('NFKC')
            .replace(/[\s\u200B\uFEFF]/gu, '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/[】\]]$/, '');
        const member = /^(?:尊贵的|感谢)?VIP会员(?:姓名|昵称)?$/i.test(key);
        if (key === '总价') prices++;
        if (member || /^(?:VIP总充值|剩余金额|本次消费|本次充值)$/i.test(key)) card = true;
        if (!member && !/^老板(?:姓名|昵称|名)?$/.test(key)) continue;
        const name = line.slice(colon + 1).trim();
        if (name) names.add(name);
    }
    return { name: names.values().next().value || '', card, conflict: names.size > 1 || prices > 1 };
}

function matchOwner(identity, manager) {
    const { name, conflict } = identity;
    if (conflict) return { error: '识别到不同的老板姓名或多笔订单，请一次粘贴一份模板。' };
    if (!name) return {};
    if (manager.findBossByName(name)) return { owner: name };
    const normalize = value => value.normalize('NFKC').replace(/[\u200B\uFEFF]/g, '')
        .replace(/^@\s*/, '').trim().replace(/\s+/g, ' ');
    const key = normalize(name);
    if (!key) return {};
    let owner;
    for (const candidate of Object.keys(manager.bosses)) {
        if (normalize(candidate) !== key) continue;
        if (owner) return { error: '多个老板的名字写法相近，请按老板库中的完整姓名修改后再试。' };
        owner = candidate;
    }
    return { owner };
}
