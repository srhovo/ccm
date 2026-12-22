// One logical coordinate system for pointer input, the inline canvas and exported PNG.
// An anchor specifies the first line's baseline centre. Layout expands for real data.
const PRINT_WIDTH = 1080, PRINT_HEIGHT = 1640;
const bound = (v, min, max) => Math.min(max, Math.max(min, v));
const PRINT_LAYERS = (() => {
    const layers = {};
    const add = (id, name, x, y, size, align, width, color, bold, caption) => {
        layers[id] = { name, defaults: { x, y, size, align, width, color, bold, caption } };
    };
    function pair(key, title, label, y, size = 44, accent = false) {
        add(key, title, 968, y, size, 'right', 562, accent ? 'accent' : 'ink', true);
        add(key + 'Title', title + ' · 标签', 108, y, 38, 'left', 324, '#625e79', false, label);
    }
    add('clubName', '团名', 76, 110, 64, 'left', 618, 'ink', true);
    add('dateStr', '日期', 80, 196, 36, 'left', 276, 'ink', false);
    add('timeStr', '时间', 313, 196, 36, 'left', 280, 'ink', false);
    pair('name', '会员姓名', '尊贵的 VIP 会员', 371, 54, true);
    pair('coHolder', '共同持卡人', '共同持卡人', 453, 40);
    pair('total', '总充值', 'VIP 总充值', 563);
    pair('recharge', '本次充值', '本次充值', 648, 44, true);
    pair('expense', '本次消费', '本次消费', 733, 44, true);
    add('projectTitle', '消费项目 · 标签', 110, 835, 37, 'left', 860, 'accent', true, '消费项目');
    add('projectText', '消费项目', 110, 909, 42, 'left', 860, 'ink', false);
    pair('vipNoteInput', 'VIP 存单', 'VIP 存单', 1032, 41);
    pair('exchangeCoinInput', '兑换币', '兑换币', 1115, 41);
    pair('balance', '剩余金额', '剩余金额', 1258, 62, true);
    add('exclusive', '落款 · 团名', 540, 1422, 37, 'center', 900, 'ink', true, '【团名】专属');
    add('thanks', '落款 · 会员', 540, 1487, 34, 'center', 900, 'ink', false, '感谢 VIP 会员：【会员】');
    add('support', '落款 · 致谢', 540, 1549, 34, 'center', 900, 'ink', false, '对 【团名简称】 的支持与厚爱');
    return layers;
})();

function blankArtwork(theme) {
    return { theme, photo: null, zoom: 100, panX: 50, panY: 50, wash: 0, paper: 100,
        fields: Object.fromEntries(Object.entries(PRINT_LAYERS).map(([id, spec]) => [id, { ...spec.defaults }])) };
}

// Keep only the current decoded image. Other designs and undo steps retain
// the original immutable JPEG Blob, without pinning every full-size bitmap.
let photoCache = new WeakMap();
function photoFor(blob) {
    if (!photoCache.has(blob)) {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.src = url;
        const ready = image.decode().then(() => image).finally(() => URL.revokeObjectURL(url));
        photoCache = new WeakMap([[blob, ready]]);
        ready.catch(() => {
            if (photoCache.get(blob) === ready) photoCache.delete(blob);
        });
    }
    return photoCache.get(blob);
}

// Only local raster bytes are accepted. Re-encode at printable resolution,
// discarding the source filename, EXIF location and camera metadata.
async function importPhoto(file) {
    if (!file?.size || file.size > 25 * 1024 * 1024) throw new Error('请选择 25 MB 以内的图片');
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const is = (...values) => values.every((v, i) => header[i] === v);
    if (!(is(255,216,255) || is(137,80,78,71,13,10,26,10) ||
        (is(82,73,70,70) && String.fromCharCode(...header.slice(8)) === 'WEBP'))) {
        throw new Error('请使用 JPG、PNG 或 WebP 图片');
    }
    const image = await photoFor(file).catch(() => { throw new Error('图片无法读取，请换一张'); });
    const { naturalWidth:w, naturalHeight:h } = image;
    if (!w || !h || w * h > 64000000) throw new Error('图片过大，请先缩小尺寸');
    const scale = Math.min(1, 2400 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    try {
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d', { alpha:false });
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', .92));
        if (!blob?.size || blob.size > 8000000) throw new Error('背景处理失败，请使用较小图片');
        return blob;
    } finally {
        canvas.width = canvas.height = 0;
    }
}

function planArtwork(ctx, data, art, moving = '', measurements) {
    const { font, wrap } = posterTools(ctx);
    const theme = cardThemes[art.theme];
    const boxes = [];
    const keys = Object.keys(PRINT_LAYERS).sort((a,b) => art.fields[a].y - art.fields[b].y);
    let height = PRINT_HEIGHT;
    for (const key of keys) {
        const f = art.fields[key];
        const text = f.caption === undefined ? data[key] : fillTicket(f.caption, data);
        const value = (text || '').replace(/^\n/, '') || '—';
        const weight = f.bold ? 700 : 500;
        // Only editor frames share measurements. Exports always measure
        // on their own canvas. Recompute collisions even on a cache hit.
        let metric = measurements?.get(key);
        if (!metric || metric.ctx !== ctx || metric.value !== value || metric.limit !== f.width ||
            metric.size !== f.size || metric.weight !== weight) {
            const lines = wrap(value, f.width, f.size, weight);
            const width = Math.max(1, ...lines.map(line => ctx.measureText(line).width));
            metric = {ctx, value, limit:f.width, size:f.size, weight, lines, width};
            measurements?.set(key, metric);
        }
        const {lines, width} = metric;
        const leading = Math.ceil(f.size * 1.36);
        if (width > PRINT_WIDTH - 32) throw new RangeError('图片内容过宽');
        const offset = width * ({left:0, center:.5, right:1})[f.align];
        const left = bound(f.x - offset, 16, PRINT_WIDTH - 16 - width);
        const h = lines.length * leading;
        const top = Math.max(12, f.y - leading / 2);
        let y = top;
        // Treat elements independently so that short values can share a row.
        // Never truncate a transaction when its name or project spans extra lines.
        if (!moving) {
            for (const b of boxes) {
                if (left < b.right + 6 && left + width + 6 > b.left && y < b.bottom + 4) y = b.bottom + 4;
            }
        }
        const box = { key, left, top:y, right:left + width, bottom:y + h, shift:y - top,
            x:left + offset, baseline:y + leading / 2, leading, lines, align:f.align,
            font:font(f.size, weight), color:theme[f.color] || f.color };
        boxes.push(box);
        height = Math.max(height, Math.ceil(box.bottom + 36));
    }
    if (height > 16384) throw new RangeError('图片内容过长');
    return { boxes, height };
}

function paintArtwork(ctx, layout, art, photo) {
    const { boxes, height } = layout;
    const theme = cardThemes[art.theme];
    if (photo) {
        const scale = Math.max(PRINT_WIDTH / photo.naturalWidth, height / photo.naturalHeight) * art.zoom / 100;
        const w = photo.naturalWidth * scale, h = photo.naturalHeight * scale;
        ctx.drawImage(photo, (PRINT_WIDTH - w) * art.panX / 100, (height - h) * art.panY / 100, w, h);
        ctx.fillStyle = 'rgba(255,255,255,' + art.wash / 100 + ')';
        ctx.fillRect(0, 0, PRINT_WIDTH, height);
    } else paintScenery(ctx, theme, 302, height);
    const byKey = Object.fromEntries(boxes.map(b => [b.key, b]));
    ctx.save();
    ctx.globalAlpha = art.paper / 100;
    const top = 298, bottom = Math.max(1342, ...boxes.filter(b => !['exclusive','thanks','support'].includes(b.key)).map(b => b.bottom + 36));
    function rounded(x,y,w,h,r,color) {
        ctx.fillStyle = color;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x,y,w,h,r);
        else ctx.rect(x,y,w,h);
        ctx.fill();
    }
    rounded(46, top + 10, 988, bottom - top, 44, theme.rock + '55');
    rounded(46, top, 988, bottom - top, 44, '#fff');
    const area = byKey.projectText, tag = byKey.projectTitle;
    if (tag.top > top && tag.bottom <= area.top && area.bottom - tag.top < (area.lines.length + 2) * area.leading) {
        rounded(84, tag.top - 19, 912, area.bottom - tag.top + 41, 28, theme.tint);
    }
    ctx.strokeStyle = theme.rock;
    ctx.lineWidth = 2;
    for (const at of [505, 1180]) {
        if (boxes.some(b => b.top < at + 6 && b.bottom > at - 6)) continue;
        ctx.beginPath();
        if (at === 1180) ctx.setLineDash([14,12]);
        ctx.moveTo(96, at);
        ctx.lineTo(984, at);
        ctx.stroke();
    }
    ctx.restore();
    ctx.textBaseline = 'middle';
    for (const b of boxes) {
        ctx.textAlign = b.align;
        ctx.font = b.font;
        ctx.fillStyle = b.color;
        b.lines.forEach((line,i) => ctx.fillText(line, b.x, b.baseline + i * b.leading));
    }
}
