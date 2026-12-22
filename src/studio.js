// The editor owns a disposable draft. Only a successful IndexedDB commit
// can replace the design used to copy or share an actual receipt.
class ReceiptStudio {
    constructor(app) {
        this.app = app;
        this.sharing = app.sharing;
        this.store = new DesignStore();
        this.state = designState();
        this.canvas = $('print-canvas');
        this.measurements = new Map();
        this.history = [];
        this.layer = 'clubName';
        this.sharing.onReceipt = () => {
            // Never silently switch a live proof to another customer's data.
            this.real = false;
            this.showSource();
        };
        this.sharing.onFormat = () => {
            this.app.work.home.renderRows();
            if (this.draft) this.view();
        };
        for (const name of FIELD_IDS.keys()) $('text-field').add(new Option('【' + name + '】',name));
        for (const [key,spec] of Object.entries(PRINT_LAYERS)) $('print-layer').add(new Option(spec.name,key));
        bind({
            'try-receipt': () => {
                this.real = !this.real;
                this.showSource();
            },
            'template-toggle': () => {
                if (this.busy) return;
                this.sharing.setFormat(this.sharing.format === 'text' ? 'image' : 'text');
            },
            'edit-ticket': () => this.begin(),
            'cancel-design': () => this.discard(),
            'save-design': () => this.save(false),
            'clone-design': () => this.save(true),
            'delete-design': () => this.remove(),
            'reset-design': () => this.restore(),
            'insert-field': () => this.insert('【' + $('text-field').value + '】'),
            'repair-fields': () => this.repair(),
            'export-design': () => this.job(async () => {
                await downloadDesign(this.collect());
                notify('方案已导出，未包含账本数据');
            }),
            'import-design': () => $('design-file').click(),
            'art-tabs': e => this.pickTab(e.target),
            'clean-proof': () => { this.clean = !this.clean; this.sync(); },
            'undo-art': () => {
                if (!this.history.length) return;
                this.draft.art = this.history.pop();
                this.loadPhoto();
            },
            'choose-photo': () => $('print-photo').click(),
            'clear-photo': () => {
                this.image = null;
                this.change(a => { a.photo = null; a.paper = 100; });
            },
            'print-bold': () => this.change((a,f) => { f.bold = !f.bold; }),
            'print-align': e => {
                const align = e.target.closest('[data-align]')?.dataset.align;
                if (align) this.align(align);
            },
            'reset-layer': () => this.change(a => { a.fields[this.layer] = { ...PRINT_LAYERS[this.layer].defaults }; })
        });
        // Some touch browsers suppress the click immediately after a drag.
        // Only the non-destructive tabs accept a direct touch release. Native
        // click remains the keyboard path, and selecting the same tab is inert.
        on('art-tabs', 'pointerup', e => {
            if (e.pointerType !== 'touch' || !e.isPrimary) return;
            const button = e.target.closest('[data-art]');
            if (button?.contains(document.elementFromPoint(e.clientX, e.clientY))) this.pickTab(button);
        });
        on('design-list', 'change', e => this.select(Number(e.target.value)));
        on('design-name', 'input', () => { this.dirty = true; this.error(); });
        on('ticket-text', 'input', () => { this.dirty = true; this.proof(); });
        on('design-file', 'change', e => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            const accept = () => this.job(async () => {
                const draft = await readDesign(file);
                this.begin(draft);
                this.dirty = true;
                notify('已载入草稿，保存方案后才会使用');
            });
            if (this.dirty) confirmAction('导入会替换这份未保存的草稿，已保存方案不变。', accept, { label:'继续导入' });
            else return accept();
        });
        on('print-photo','change', e => {
            const file = e.target.files[0];
            e.target.value = '';
            if (!file) return;
            return this.job(async () => {
                const photo = await importPhoto(file);
                this.image = await photoFor(photo);
                this.change(a => Object.assign(a, {photo, zoom:100, panX:50, panY:50, wash:18, paper:78}));
            });
        });
        on('photo-options','click', e => {
            const theme = e.target.closest('[data-theme]')?.dataset.theme;
            if (theme) this.change(a => { a.theme = theme; });
        });
        on('print-layer','change', e => { this.layer = e.target.value; this.sync(); });
        this.controls();
        this.pointers();
        window.addEventListener('beforeunload', e => {
            if (this.draft && (this.dirty || this.busy)) { e.preventDefault(); e.returnValue = true; }
        });
    }

    get current() { return this.state.items.find(s => s.id === this.state.active); }
    get full() { return this.state.items.length >= DESIGN_LIMIT; }
    get field() { return this.draft.art.fields[this.layer]; }

    async load() {
        try { this.state = await this.store.open(); }
        catch {
            this.error('小票方案暂时无法读取，已使用系统原版。请刷新重试，账本仍可正常使用。');
            $('edit-ticket').disabled = true;
            $('design-list').disabled = true;
        }
        this.apply();
    }

    apply() {
        const list = $('design-list');
        list.replaceChildren(new Option('系统原版', '0'));
        for (const item of this.state.items) list.add(new Option(item.name, item.id));
        list.value = this.state.active;
        this.sharing.applyDesign(this.current);
        this.sharing.labelOwner(this.app.manager.currentBoss);
    }

    showSource(redraw = true) {
        if (!this.draft) return;
        const receipt = this.sharing.receipt;
        this.real = this.real && !!receipt;
        this.sample = this.real ? receipt : this.sharing.sample();
        $('try-data').hidden = !receipt;
        $('try-name').textContent = receipt ? '最近生成 · ' + receipt.name : '';
        $('try-receipt').textContent = this.real ? '换回示例' : '用本次小票试排';
        $('try-receipt').setAttribute('aria-pressed', this.real);
        for (const tag of document.querySelectorAll('#studio .sample-tag')) tag.textContent = this.real ? '本次小票' : '示例数据';
        this.proof();
        if (redraw) this.draw();
    }

    error(message = '') {
        $('design-error').textContent = message;
        $('design-error').hidden = !message;
    }

    async job(task) {
        if (this.busy) return;
        this.busy = true;
        this.error();
        const panel = $('receipt-panel');
        panel.inert = true;
        try { await task(); }
        catch (error) {
            const message = error.name === 'QuotaExceededError' ? '空间不足，原方案已保留。请导出草稿，释放空间后重试。' :
                '小票方案未更改。' + (error.message || '请重试');
            this.error(message);
            notify(message, true);
            $('design-list').value = this.state.active;
        } finally {
            panel.inert = false;
            this.busy = false;
        }
    }

    select(id) {
        if (this.draft || id === this.state.active) return;
        return this.job(async () => {
            this.state = await this.store.write(this.state, id, this.state.items);
            this.apply();
            notify('已应用「' + (this.current?.name || '系统原版') + '」，未扣款');
        });
    }

    begin(imported) {
        if (!this.draft) this.previousFormat = this.sharing.format;
        const active = imported || this.current;
        this.draft = active ? { ...active, art:active.art ? this.copyArt(active.art) : null }
            : { name:'', text:PRINT_TEMPLATE, art:null };
        this.dirty = false;
        this.history = [];
        this.real = false;
        this.clean = false;
        this.layer = 'clubName';
        this.lastControl = null;
        this.image = null;
        this.error();
        this.editing(true);
        $('design-name').value = this.draft.name;
        $('design-count').textContent = this.state.items.length + ' / ' + DESIGN_LIMIT;
        $('clone-design').hidden = !this.draft.id;
        $('clone-design').disabled = this.full;
        $('delete-design').hidden = !this.draft.id;
        $('ticket-text').value = this.draft.text;
        $('save-design').disabled = !this.draft.id && this.full;
        if (!this.draft.id && this.full) this.error('已有 5 套方案。可导出草稿，或取消后选择已有方案编辑或删除。');
        this.showSource(false);
        this.view();
    }

    editing(open) {
        $('studio').hidden = $('draft-actions').hidden = !open;
        $('receipt-actions').hidden = $('receipt-ticket').hidden = $('design-bar').hidden = open;
        $('receipt-panel').classList.toggle('editing', open);
    }

    view() {
        this.cancelPaint();
        const image = this.sharing.format === 'image';
        $('type-editor').hidden = image;
        $('art-editor').hidden = !image;
        if (image) {
            this.draft.art ||= blankArtwork(this.sharing.style);
            this.tab('fields', false);
            this.loadPhoto();
        } else this.proof();
    }

    finish() {
        this.cancelPaint();
        this.measurements.clear();
        this.editing(false);
        this.draft = this.image = this.drag = this.layout = this.sample = null;
        $('try-name').textContent = '';
        this.history = [];
        this.dirty = false;
        this.error();
        this.canvas.width = this.canvas.height = 1;
        $('ticket-text').value = $('design-name').value = '';
        $('text-proof').textContent = '';
        if ($('receipt-panel').getBoundingClientRect().top < 0) $('receipt-panel').scrollIntoView({ block:'start' });
    }

    discard() {
        const leave = () => {
            this.finish();
            this.sharing.setFormat(this.previousFormat);
        };
        if (!this.dirty) return leave();
        confirmAction('放弃未保存的编辑？已保存的小票方案不会更改。', leave, { label:'放弃编辑' });
    }

    collect() {
        const name = $('design-name').value.trim();
        const text = $('ticket-text').value;
        if (!name) throw new Error('请填写方案名称');
        if (missingFields(text).length) {
            this.sharing.setFormat('text');
            throw new Error('请先补回缺失字段');
        }
        return { name, text, art:this.draft.art };
    }

    save(copy) {
        if (!this.draft || this.busy) return;
        if (copy) {
            const original = $('design-name').value.trim();
            const value = original === this.current?.name ? original.slice(0, 24) + ' 副本' : original;
            return confirmAction('保留原方案，为当前排版另取一个名称。', name => {
                if (!this.draft) return;
                $('design-name').value = name.trim().slice(0,28);
                // Even if the write fails, retrying Save must not replace the source.
                this.draft.id = null;
                $('clone-design').hidden = $('delete-design').hidden = true;
                this.dirty = true;
                return this.commit();
            }, { value, label:'另存并使用' });
        }
        return this.commit();
    }

    commit() {
        return this.job(async () => {
            const design = this.collect();
            const items = this.state.items.slice();
            const id = this.draft.id;
            if (items.some(s => s.id !== id && s.name === design.name)) throw new Error('方案名已存在，请换个名称');
            if (!id && this.full) throw new Error('最多保存 5 套方案');
            design.id = id || [1,2,3,4,5].find(slot => !items.some(s => s.id === slot));
            if (id) items[items.findIndex(s => s.id === id)] = design;
            else items.push(design);
            validateDesign(design);
            if (design.art) await renderPoster(this.sharing.sample(), design.art.theme, design.art);
            this.state = await this.store.write(this.state, design.id, items);
            this.finish();
            this.apply();
            notify('已保存并使用「' + design.name + '」，未改动账本');
        });
    }

    remove() {
        const active = this.current;
        if (!active || this.draft.id !== active.id) return;
        confirmAction('删除「' + active.name + '」及本次编辑？将恢复系统原版，余额和历史记录保持不变。', () => this.job(async () => {
            this.state = await this.store.write(this.state, 0, this.state.items.filter(item => item !== active));
            this.finish();
            this.apply();
            notify('已删除小票方案');
        }), { label:'删除方案' });
    }

    restore() {
        const image = this.sharing.format === 'image';
        confirmAction('还原' + (image ? '图片' : '文字') + '排版？另一种排版会保留，保存后生效。', () => {
            this.dirty = true;
            if (image) {
                this.snapshot();
                this.draft.art = blankArtwork(this.sharing.style);
                this.loadPhoto();
            } else {
                $('ticket-text').value = PRINT_TEMPLATE;
                this.proof();
            }
        }, { label:'还原' });
    }

    proof() {
        const text = $('ticket-text').value;
        const missing = missingFields(text);
        $('field-check').hidden = !missing.length;
        $('missing-fields').textContent = '缺少字段 · ' + missing.join('、');
        $('text-proof').textContent = fillTicket(text, this.sample);
        if (!missing.length && !this.full) this.error();
    }

    insert(token) {
        const field = $('ticket-text');
        field.setRangeText(token, field.selectionStart, field.selectionEnd, 'end');
        this.dirty = true;
        this.proof();
        field.focus();
    }

    repair() {
        const field = $('ticket-text');
        field.setSelectionRange(field.value.length, field.value.length);
        this.insert(missingFields(field.value).map(name => '\n' + name + '：【' + name + '】').join(''));
    }

    // Keep a short history of independent layer objects. Photo Blobs are immutable
    // and shared between snapshots, so dragging never copies a raster.
    copyArt(art) {
        const fields = {};
        for (const key of Object.keys(PRINT_LAYERS)) fields[key] = { ...art.fields[key] };
        return { ...art, fields };
    }

    snapshot() {
        this.lastControl = null;
        this.dirty = true;
        if (this.history.length >= 25) this.history.shift();
        const art = this.draft.art;
        this.history.push(this.copyArt(art));
        $('undo-art').disabled = false;
    }

    change(fn) {
        this.snapshot();
        fn(this.draft.art, this.field);
        this.sync();
    }

    pickTab(target) {
        const next = target.closest('[data-art]')?.dataset.art;
        if (next && next !== this.section) this.tab(next);
    }

    tab(section, refresh = true) {
        this.section = section;
        this.clean = false;
        for (const b of $('art-tabs').children) b.setAttribute('aria-pressed', b.dataset.art === section);
        if (refresh) this.sync();
    }

    align(align) {
        const b = this.layout?.boxes.find(b => b.key === this.layer);
        this.change((a,f) => {
            f.align = align;
            if (b) f.x = Math.round(align === 'left' ? b.left : align === 'right' ? b.right : (b.left + b.right) / 2);
        });
    }

    async loadPhoto() {
        const photo = this.draft.art.photo;
        this.image = null;
        this.sync();
        if (!photo) return;
        try {
            const image = await photoFor(photo);
            if (photo !== this.draft?.art?.photo) return;
            this.image = image;
            this.draw();
        } catch {
            if (photo === this.draft?.art?.photo) this.error('背景无法显示，请重新上传或移除。');
        }
    }

    controls() {
        const setup = (id, key, group, kind) => {
            const el = $(id);
            on(id, 'input', () => {
                if (this.lastControl !== el) this.snapshot();
                this.lastControl = el;
                const value = kind === 'range' ? el.valueAsNumber : el.value;
                (group ? this.draft.art : this.field)[key] = value;
                if (kind === 'range') el.nextElementSibling.value = value;
                this.queuePaint();
            });
            on(id, 'change', () => { this.lastControl = null; });
        };
        for (const key of ['size','width','x','y']) setup('print-' + key, key, false, 'range');
        for (const key of ['color','caption']) setup('print-' + key, key);
        for (const key of ['panX','panY','wash','zoom','paper']) setup('art-' + key, key, true, 'range');
    }

    sync() {
        const art = this.draft?.art;
        if (!art) return;
        const f = this.field;
        const background = this.section === 'background';
        $('clean-proof').textContent = this.clean ? '继续编辑' : '预览';
        $('layer-options').hidden = this.clean || background;
        $('photo-options').hidden = this.clean || !background;
        $('undo-art').disabled = !this.history.length || this.clean;
        $('print-layer').value = this.layer;
        $('print-bold').setAttribute('aria-pressed', f.bold);
        $('print-color').value = cardThemes[art.theme][f.color] || f.color;
        $('print-caption').hidden = f.caption === undefined;
        $('print-caption').value = f.caption || '';
        for (const b of $('print-align').children) b.setAttribute('aria-pressed', b.dataset.align === f.align);
        for (const el of document.querySelectorAll('[data-theme]')) el.setAttribute('aria-pressed', el.dataset.theme === art.theme);
        $('photo-label').textContent = art.photo ? '更换背景图片' : '上传背景图片';
        $('photo-tuning').hidden = $('clear-photo').hidden = !art.photo;
        const tune = (id, value) => {
            const input = $(id);
            input.value = value;
            input.nextElementSibling.value = value;
        };
        for (const key of ['size','x','y','width']) tune('print-' + key, f[key]);
        for (const key of ['zoom','panX','panY','wash','paper']) tune('art-' + key, art[key]);
        this.canvas.style.touchAction = this.clean || (background && !art.photo) ? 'pan-y' : 'none';
        this.draw();
    }

    cancelPaint() {
        if (this.paintFrame != null) cancelAnimationFrame(this.paintFrame);
        this.paintFrame = null;
    }

    queuePaint() {
        if (this.paintFrame == null) this.paintFrame = requestAnimationFrame(() => {
            this.paintFrame = null;
            this.draw();
        });
    }

    draw() {
        this.cancelPaint();
        const art = this.draft?.art;
        if (!art || $('art-editor').hidden) return;
        const ctx = this.canvas.getContext('2d', { alpha:false });
        const frame = $('layer-frame');
        frame.hidden = true;
        try {
            const layout = planArtwork(ctx, this.sample, art, this.drag?.key, this.measurements);
            this.layout = layout;
            const scale = Math.min(1,8192 / layout.height);
            const w = Math.ceil(PRINT_WIDTH * scale), h = Math.ceil(layout.height * scale);
            if (this.canvas.width !== w) this.canvas.width = w;
            if (this.canvas.height !== h) this.canvas.height = h;
            ctx.setTransform(scale,0,0,scale,0,0);
            ctx.clearRect(0,0,PRINT_WIDTH,layout.height);
            paintArtwork(ctx, layout, art, this.image);
            const box = layout.boxes.find(b => b.key === this.layer);
            const background = this.section === 'background';
            const shifted = layout.boxes.some(b => b.shift > .5);
            $('art-hint').textContent = this.clean ? '导出时自动代入真实信息' :
                background ? (art.photo ? '拖动背景调整裁切位置' : '可上传自己的照片') :
                shifted ? '有重叠，已自动向下避让' : '点选文字，拖动调整位置';
            if (this.clean || background) return;
            frame.hidden = false;
            Object.assign(frame.style, {
                left:(box.left - 8) / PRINT_WIDTH * 100 + '%',
                top:(box.top - 4) / layout.height * 100 + '%',
                width:(box.right - box.left + 16) / PRINT_WIDTH * 100 + '%',
                height:(box.bottom - box.top + 8) / layout.height * 100 + '%'
            });
        } catch {
            this.layout = null;
            this.canvas.width = PRINT_WIDTH;
            this.canvas.height = 160;
            $('art-hint').textContent = '排版过长，请换回示例、缩小字号或增大行宽';
        }
    }

    move(x, y) {
        this.field.x = bound(Math.round(x),0,PRINT_WIDTH);
        this.field.y = bound(Math.round(y),0,PRINT_HEIGHT);
    }

    pointers() {
        const canvas = this.canvas;
        const point = e => {
            const rect = canvas.getBoundingClientRect();
            return [(e.clientX - rect.left) * PRINT_WIDTH / rect.width, (e.clientY - rect.top) * this.layout.height / rect.height];
        };
        on('print-canvas','pointerdown', e => {
            if (this.paintFrame != null) this.draw();
            if (!this.layout || this.clean || this.drag || e.button !== 0 || !e.isPrimary) return;
            const [x,y] = point(e);
            const art = this.draft.art;
            let key = '';
            if (this.section === 'fields') {
                let nearest = 30;
                for (const b of this.layout.boxes) {
                    const dist = Math.hypot(Math.max(0,b.left - x,x - b.right), Math.max(0,b.top - y,y - b.bottom));
                    if (dist < nearest) { nearest = dist; key = b.key; }
                }
                if (!key) return;
                this.layer = key;
                this.sync();
            } else if (!this.image) return;
            canvas.setPointerCapture(e.pointerId);
            this.drag = { id:e.pointerId, x,y, key, startX:this.field.x, startY:this.field.y, panX:art.panX, panY:art.panY };
        });
        on('print-canvas','pointermove', e => {
            const d = this.drag;
            if (!this.layout || !d || d.id !== e.pointerId) return;
            const [x,y] = point(e);
            const dx = x - d.x, dy = y - d.y;
            if (!d.moved) {
                if (Math.hypot(dx,dy) < 5) return;
                this.snapshot();
                d.moved = true;
            }
            if (d.key) this.move(d.startX + dx, d.startY + dy);
            else {
                const a = this.draft.art;
                const { naturalWidth:w, naturalHeight:h } = this.image;
                const scale = Math.max(PRINT_WIDTH/w, this.layout.height/h) * a.zoom / 100;
                const pan = (start, space, delta) => space > 1 ? bound(Math.round(start - delta * 100 / space),0,100) : start;
                a.panX = pan(d.panX, w*scale - PRINT_WIDTH, dx);
                a.panY = pan(d.panY, h*scale - this.layout.height, dy);
            }
            this.queuePaint();
        });
        const release = e => {
            if (this.drag?.id !== e.pointerId) return;
            this.drag = null;
            this.sync();
        };
        for (const event of ['pointerup','pointercancel','lostpointercapture']) on('print-canvas',event,release);
        on('print-canvas','keydown', e => {
            if (this.clean || this.section !== 'fields') return;
            const dir = {ArrowUp:[0,-1], ArrowDown:[0,1], ArrowLeft:[-1,0], ArrowRight:[1,0]}[e.key];
            if (!dir) return;
            e.preventDefault();
            if (!e.repeat) this.snapshot();
            const step = e.shiftKey ? 10 : 1;
            this.move(this.field.x + dir[0] * step, this.field.y + dir[1] * step);
            this.sync();
        });
    }
}
