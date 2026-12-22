// Logical width is 1080. Measure and wrap every value before allocating the
// bitmap. Very long receipts get a smaller bitmap or a full-text fallback.
const posterSegmenter = typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter('zh', { granularity: 'grapheme' }) : null;
function posterTools(ctx) {
    const segmenter = posterSegmenter;
    const font = (size, weight) => weight + ' ' + size + 'px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
    function wrap(value, width, size, weight) {
        const lines = [];
        ctx.font = font(size, weight);
        for (const paragraph of value.split(/\r\n?|\n/)) {
            // Simple ASCII and CJK have no combining sequences. Keep the exact
            // prefix measurements used by exported receipts, including spaces.
            const split = segmenter && /[^\x20-\x7e\u4e00-\u9fff]/.test(paragraph);
            let line = '';
            for (const item of split ? segmenter.segment(paragraph) : paragraph) {
                const part = split ? item.segment : item;
                if (line && ctx.measureText(line + part).width > width) {
                    lines.push(line);
                    line = '';
                }
                line += part;
                if (lines.length > 240 || line.length > 2048) throw new RangeError('图片内容过长');
            }
            lines.push(line);
        }
        return lines;
    }

    return { wrap, font };
}

function planPoster(ctx, data, theme) {
    const { wrap, font } = posterTools(ctx);
    const title = wrap(data.clubName, 585, 66, 700);
    const horizon = 318 + (title.length - 1) * 84;
    let y = horizon + 34;
    const elements = [];
    function add(lines, x, middle, size, weight, color, align = 'left', leading = 60) {
        elements.push({ lines, x, middle, font: font(size, weight), color, align, leading });
    }
    function row(label, value, { size = 43, weight = 600, color = theme.ink, gap = 24 } = {}) {
        const leading = Math.ceil(size * 1.4);
        const lines = wrap(value || '—', 572, size, weight);
        const middle = y + leading / 2;
        add([label], 108, middle, 38, 500, '#635e76');
        add(lines, 970, middle, size, weight, value ? color : '#88849b', 'right', leading);
        y += leading * lines.length + gap;
    }
    add(title, 76, 114, 66, 700, theme.ink, 'left', 84);
    add([data.dateStr + '   ' + data.timeStr], 80, horizon - 143, 34, 500, theme.ink);
    row('尊贵的 VIP 会员', data.name, { size: 54, weight: 700, color: theme.accent, gap: 12 });
    row('共同持卡人', data.coHolder, { size: 40, weight: 500, gap: 27 });
    const divider = y;
    y += 28;
    row('VIP 总充值', data.total);
    row('本次充值', data.recharge, { color: theme.accent });
    row('本次消费', data.expense, { color: theme.accent });
    const projectTop = y;
    y += 25;
    add(['消费项目'], 112, y + 23, 37, 600, theme.accent);
    y += 67;
    const project = wrap(data.projectText.replace(/^\n/, '') || '—', 843, 41, 500);
    add(project, 112, y + 19, 41, 500, theme.ink, 'left', 63);
    y += project.length * 63 + 16;
    const projectBottom = y;
    y += 30;
    row('VIP 存单', data.vipNoteInput, { size: 41, weight: 500 });
    row('兑换币', data.exchangeCoinInput, { size: 41, weight: 500 });
    const tear = y + 12;
    y += 43;
    row('剩余金额', data.balance, { size: 64, weight: 700, color: theme.accent, gap: 36 });
    const bottom = y;
    y += 70;
    function centered(value, size, weight) {
        const lines = wrap(value, 725, size, weight);
        add(lines, 540, y, size, weight, theme.ink, 'center', 54);
        y += lines.length * 54;
    }
    centered(data.clubName + '专属', 36, 700);
    centered('感谢 VIP 会员：' + data.name, 34, 500);
    centered('对 ' + data.simpleClubName + ' 的支持与厚爱', 34, 500);
    return { elements, horizon, divider, projectTop, projectBottom, tear, bottom, height: y + 16 };
}

function drawPoster(ctx, layout, theme) {
    const { horizon, divider, projectTop, projectBottom, bottom, tear, height } = layout;
    paintScenery(ctx, theme, horizon, height);
    function box(x, y, w, h, radius, color) {
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.arcTo(x + w, y, x + w, y + h, radius);
        ctx.arcTo(x + w, y + h, x, y + h, radius);
        ctx.arcTo(x, y + h, x, y, radius);
        ctx.arcTo(x, y, x + w, y, radius);
        ctx.fillStyle = color;
        ctx.fill();
    }
    box(46, horizon + 10, 988, bottom - horizon, 46, theme.rock + '54');
    box(46, horizon, 988, bottom - horizon, 46, '#ffffff');
    box(84, projectTop, 912, projectBottom - projectTop, 28, theme.tint);
    ctx.fillStyle = '#eae8ef';
    ctx.fillRect(108, divider, 864, 2);
    ctx.setLineDash([13, 12]);
    ctx.strokeStyle = theme.rock;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(92, tear);
    ctx.lineTo(988, tear);
    ctx.stroke();
    for (const x of [46, 1034]) {
        ctx.fillStyle = theme.paper;
        ctx.beginPath();
        ctx.arc(x, tear, 23, 0, 2 * Math.PI);
        ctx.fill();
    }
    ctx.textBaseline = 'middle';
    for (const { lines, x, middle, font, color, align, leading } of layout.elements) {
        ctx.font = font;
        ctx.fillStyle = color;
        ctx.textAlign = align;
        lines.forEach((line, i) => ctx.fillText(line, x, middle + i * leading));
    }
}

// A live frame paints to an existing canvas. Only exports need PNG encoding.
function drawReceiptCanvas(canvas, data, style, art, photo, preview = false) {
    const theme = cardThemes[style];
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('无法创建画布');
    const layout = art ? planArtwork(ctx, data, art) : planPoster(ctx, data, theme);
    const scale = Math.min(preview ? .75 : 1, 8192 / layout.height);
    if (scale < .5) throw new RangeError('图片内容过长');
    const width = Math.ceil(1080 * scale), height = Math.ceil(layout.height * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    // A fractional last row may only be partially covered on a reused frame.
    if (preview) ctx.clearRect(0, 0, width, height);
    ctx.save();
    try {
        ctx.scale(scale, scale);
        if (art) paintArtwork(ctx, layout, art, photo);
        else drawPoster(ctx, layout, theme);
    } finally { ctx.restore(); }
}

async function renderPoster(data, style, art = null) {
    const canvas = document.createElement('canvas');
    try {
        const photo = art?.photo ? await photoFor(art.photo) : null;
        drawReceiptCanvas(canvas, data, style, art, photo);
        const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!png?.size) throw new Error('无法生成图片');
        return png;
    } finally {
        canvas.width = canvas.height = 0;
    }
}
