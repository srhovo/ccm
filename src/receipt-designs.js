// Store placeholders rather than customer data. Substitution runs exactly once:
// punctuation and token-like text inside a customer's note are never reinterpreted.
const TICKET_FIELDS = {
    clubName:'团名', name:'会员', coHolder:'共同持卡人', total:'总充值', recharge:'本次充值',
    expense:'本次消费', projectText:'消费项目', balance:'剩余金额', vipNoteInput:'存单',
    exchangeCoinInput:'兑换币', dateStr:'日期', timeStr:'时间', simpleClubName:'团名简称'
};
const FIELD_IDS = new Map(Object.entries(TICKET_FIELDS).map(([key,label]) => [label,key]));
const PRINT_TEMPLATE = formatCard(Object.fromEntries(Object.entries(TICKET_FIELDS).map(([key,label]) => [key, '【' + label + '】'])));
const DESIGN_LIMIT = 5;
function fillTicket(pattern, receipt) {
    return pattern.replace(/【([^【】\n]+)】/gu, (literal, label) => {
        const id = FIELD_IDS.get(label);
        return id ? receipt[id] ?? '' : literal;
    });
}
function missingFields(pattern) {
    return Object.values(TICKET_FIELDS).filter(name => name !== '团名简称' && !pattern.includes('【' + name + '】'));
}

function validateDesign(design) {
    const require = ok => { if (!ok) throw new Error('方案格式不完整或版本不兼容'); };
    const int = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
    require(design && typeof design.name === 'string' && design.name.trim() && design.name.length <= 28 &&
        typeof design.text === 'string' && design.text.length <= 6000 && !missingFields(design.text).length);
    const a = design.art;
    if (a === null) return;
    require(a && typeof a.theme === 'string' && Object.hasOwn(cardThemes, a.theme) &&
        int(a.zoom,100,300) && [a.panX,a.panY,a.wash,a.paper].every(v => int(v,0,100)) &&
        (a.photo === null || (a.photo instanceof Blob && a.photo.type === 'image/jpeg' && a.photo.size <= 8000000)) && a.fields);
    for (const [key, layer] of Object.entries(PRINT_LAYERS)) {
        const f = a.fields[key];
        require(f && int(f.x,0,PRINT_WIDTH) && int(f.y,0,PRINT_HEIGHT) && int(f.size,22,110) &&
            int(f.width,120,1048) && ['left','center','right'].includes(f.align) && typeof f.bold === 'boolean' &&
            typeof f.color === 'string' && /^(ink|accent|#[0-9a-f]{6})$/i.test(f.color) &&
            (layer.defaults.caption === undefined ? f.caption === undefined :
                typeof f.caption === 'string' && f.caption.length <= 100));
    }
}

function designState(value) {
    if (value === undefined) return { version:0, active:0, items:[] };
    if (!value || !validIndex(value.version) || !Array.isArray(value.items) || value.items.length > DESIGN_LIMIT ||
        new Set(value.items.map(item => item.id)).size !== value.items.length ||
        (value.active !== 0 && !value.items.some(item => item.id === value.active))) throw new Error('方案目录异常');
    for (const item of value.items) {
        if (!Number.isInteger(item.id) || item.id < 1 || item.id > DESIGN_LIMIT) throw new Error('方案编号异常');
        validateDesign(item);
    }
    return value;
}

// Separate database, independent version and atomic commit. Neither usage nor
// failure of a layout can alter a ledger revision, a balance or a paid receipt.
class DesignStore {
    async open() {
        this.db = await new Promise((resolve, reject) => {
            const req = indexedDB.open('srhovo.ccm.receipt-designs', 1);
            req.onupgradeneeded = () => req.result.createObjectStore('designs');
            req.onerror = () => reject(req.error);
            req.onblocked = () => reject(new Error('请先关闭其他版本的页面'));
            req.onsuccess = () => {
                req.result.onversionchange = () => req.result.close();
                resolve(req.result);
            };
        });
        return transaction(this.db, ['designs'], 'readonly', (s, read, done) =>
            read(s.designs.get('collection'), value => done(designState(value))));
    }

    write(old, active, items) {
        const next = designState({ version:old.version + 1, active, items });
        return transaction(this.db, ['designs'], 'readwrite', (s, read, done) => {
            read(s.designs.get('collection'), value => {
                if (designState(value).version !== old.version) throw new Error('其他页面已更新方案。请先导出草稿，再刷新核对');
                s.designs.put(next, 'collection');
                done(next);
            });
        });
    }
}

async function downloadDesign(design) {
    validateDesign(design);
    const art = design.art && { ...design.art };
    if (art?.photo) {
        const reader = new FileReader();
        art.photo = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(design.art.photo);
        });
    }
    const data = { type:'CCM-receipt', schema:1, name:design.name, text:design.text, art };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], {type:'application/json'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = '小票方案-' + design.name.replace(/[\\/:*?"<>|]/g, '-') + '.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function readDesign(file) {
    if (!file || file.size > 12000000) throw new Error('请选择小票方案 JSON 文件');
    let data;
    try { data = JSON.parse(await file.text()); } catch {}
    if (data?.type !== 'CCM-receipt' || data.schema !== 1) throw new Error('请导入小票方案文件，账本备份请从数据备份导入');
    const { name, text, art } = data;
    if (art?.photo != null) {
        if (typeof art.photo !== 'string' || !art.photo.startsWith('data:image/jpeg;base64,')) throw new Error('背景数据异常');
        const bin = atob(art.photo.slice(23));
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255) throw new Error('背景数据异常');
        art.photo = new Blob([bytes], { type:'image/jpeg' });
    }
    const result = { name, text, art };
    validateDesign(result);
    if (art?.photo) {
        const image = await photoFor(art.photo);
        if (Math.max(image.naturalWidth, image.naturalHeight) > 2400) throw new Error('背景尺寸过大');
    }
    return result;
}
