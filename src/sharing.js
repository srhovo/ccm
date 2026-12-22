function supportsPngCopy() {
    try {
        return Boolean(navigator.clipboard?.write && window.ClipboardItem &&
            (!ClipboardItem.supports || ClipboardItem.supports('image/png')));
    } catch { return false; }
}

function rememberChoice(key, value) {
    // Display preferences are optional. They must never affect the ledger.
    try { localStorage.setItem('ccm.' + key, value); } catch {}
}

class ReceiptSharing {
    constructor() {
        this.placeholder = $('card-content').textContent;
        this.revision = 0;
        this.frameVersion = 0;
        this.format = supportsPngCopy() && location.protocol === 'https:' ? 'image' : 'text';
        this.style = 'snow';
        try {
            const format = localStorage.getItem('ccm.format');
            const style = localStorage.getItem('ccm.style');
            if (['image', 'text'].includes(format)) this.format = format;
            if (Object.hasOwn(cardThemes, style)) this.style = style;
        } catch {}
        this.updateChoices();
        on('copy-format', 'click', e => {
            const button = e.target.closest('[data-format]');
            if (!button) return;
            this.setFormat(button.dataset.format);
        });
        on('picture-style', 'click', e => {
            const button = e.target.closest('[data-style]');
            if (!button || button.dataset.style === this.style) return;
            this.style = button.dataset.style;
            rememberChoice('style', this.style);
            this.updateChoices();
            this.show('', this.showingDraft);
        });
        bind({
            'copy-print': () => this.copyCurrentImage(),
            'thumbnail': () => this.show('', !!this.live),
            'view-picture': () => this.show(),
            'copy-picture': () => this.copy(),
            'save-picture': () => this.save(),
            'share-picture': () => this.share()
        });
        on('picture-modal', 'dismiss', () => this.release());
    }

    setFormat(format) {
        this.format = format;
        rememberChoice('format', format);
        this.updateChoices();
        this.onFormat?.();
    }

    sample() {
        const clubName = $('club-label').textContent || '星雪俱乐部';
        return { clubName, simpleClubName:clubName.split('·')[0] || clubName, name:'小雪', coHolder:'无',
            total:'500', recharge:'', expense:'132', projectText:'\n🪻下雪 小澈1h40min手瓦 132',
            vipNoteInput:'周末愉快', exchangeCoinInput:'20 币', balance:'368', dateStr:'2026.12.22', timeStr:'18:26' };
    }

    text(data) {
        return this.design ? fillTicket(this.design.text, data) : formatCard(data);
    }

    applyDesign(design) {
        this.design = design;
        this.cache = null;
        $('picture-style').hidden = !!design?.art;
        this.display();
    }

    async copyCurrentImage() {
        if (!this.receipt) return;
        const receipt = this.receipt;
        const clipboard = supportsPngCopy() && prepareClipboard('image/png');
        let sent = false;
        if (clipboard) {
            try { sent = await clipboard.finish(await this.image()); }
            catch { clipboard.cancel(); }
        }
        if (this.receipt !== receipt) return;
        if (sent) return notify('已复制图片，未扣款');
        if (!dialogs.length) await this.show();
    }

    updateChoices() {
        for (const button of $('copy-format').children) {
            button.setAttribute('aria-pressed', button.dataset.format === this.format);
        }
        for (const button of $('picture-style').children) {
            button.setAttribute('aria-pressed', button.dataset.style === this.style);
        }
        const image = this.format === 'image';
        $('copy-print').hidden = !image;
        $('copy-only').hidden = image;
        this.actions();
        $('template-type').textContent = image ? '图片模版' : '文字模版';
        $('template-toggle').title = image ? '切换到文字模版' : '切换到图片模版';
        this.refreshThumbnail();
        const action = $('copy-and-consume-btn');
        const imageAction = supportsPngCopy() ? '复制图片并扣款' : '扣款并预览';
        action.innerHTML = image ? icon('picture') + imageAction : icon('copy') + '复制并扣款';
    }

    setReceipt(data) {
        const changed = this.receipt !== data;
        this.live = null;
        this.receipt = data;
        if (changed) this.onReceipt?.();
        if (changed) this.cache = null;
        this.display();
    }

    preview(data, caption, selected) {
        const previous = this.live;
        this.caption = caption;
        if (!previous || Object.keys(data).some(k => data[k] !== previous[k])) {
            this.live = data;
            this.display();
        }
        this.labelOwner(selected);
    }

    actions() {
        const previous = !!(this.live && this.receipt);
        const png = supportsPngCopy();
        const state = [previous,!!this.receipt,png].join();
        if (this.actionState === state) return;
        this.actionState = state;
        $('view-picture').innerHTML = icon('picture') + (previous ? '上次图片' : this.receipt ? '查看图片' : '图片样式');
        $('copy-only').disabled = $('copy-print').disabled = !this.receipt;
        $('copy-only').innerHTML = icon('copy') + (previous ? '复制上次' : '复制文字');
        $('copy-print').innerHTML = png ? icon('copy') + (previous ? '复制上次' : '复制图片')
            : icon('picture') + (previous ? '保存上次' : '保存图片');
        $('copy-only').title = $('copy-print').title = previous ? '仅使用上次已生成的小票' : '仅复制当前小票，不会再次扣款';
    }

    display() {
        this.actions();
        const data = this.live || this.receipt;
        const text = data ? this.text(data) : this.placeholder;
        if ($('card-content').textContent !== text) $('card-content').textContent = text;
        this.refreshThumbnail();
    }

    labelOwner(selected) {
        const different = !!this.receipt && selected !== this.receipt.name;
        const last = this.receipt ? (different ? '上次模板，非当前老板 · ' : '最近生成 · ') + this.receipt.name : '';
        const message = this.live ? this.caption + (last ? ' · ' + last : '') : last;
        if ($('preview-state').textContent !== message) $('preview-state').textContent = message;
        $('preview-state').classList.toggle('danger', different);
    }

    showText() {
        this.frameVersion++;
        if (this.frame != null) cancelAnimationFrame(this.frame);
        this.frame = null;
        if (this.thumbnailUrl) URL.revokeObjectURL(this.thumbnailUrl);
        this.thumbnailUrl = null;
        if (this.liveCanvas) {
            this.liveCanvas.width = this.liveCanvas.height = 1;
            this.liveCanvas = null;
        }
        if ($('thumbnail').hidden && !$('thumbnail').firstChild && !$('card-content').hidden) return;
        $('thumbnail').hidden = true;
        if ($('thumbnail').firstChild) $('thumbnail').replaceChildren();
        $('card-content').hidden = false;
    }

    async refreshThumbnail() {
        if (this.format === 'image' && this.live && !$('receipt-ticket').hidden) {
            if (this.thumbnailUrl) URL.revokeObjectURL(this.thumbnailUrl);
            this.thumbnailUrl = null;
            this.frameVersion++;
            if (this.frame == null) this.frame = requestAnimationFrame(() => {
                this.frame = null;
                this.drawLive(this.frameVersion);
            });
            return;
        }
        // Also invalidate a frame already awaiting background image decoding.
        this.showText();
        if (this.format !== 'image' || !this.receipt || $('receipt-ticket').hidden) return;
        const task = this.image();
        try {
            const blob = await task;
            if (this.live || this.cache?.task !== task || this.format !== 'image' || this.thumbnailUrl) return;
            const img = new Image();
            const url = this.thumbnailUrl = URL.createObjectURL(blob);
            img.alt = this.receipt ? this.text(this.receipt) : '小票排版示例';
            img.src = url;
            await img.decode();
            if (url !== this.thumbnailUrl || this.live || $('receipt-ticket').hidden) return;
            $('thumbnail').replaceChildren(img);
            $('card-content').hidden = true;
            $('thumbnail').hidden = false;
        } catch {
            if (!this.live && this.cache?.task === task) this.showText();
        }
    }

    async drawLive(version) {
        const art = this.design?.art;
        try {
            const photo = art?.photo ? await photoFor(art.photo) : null;
            if (version !== this.frameVersion || !this.live || this.format !== 'image' || $('receipt-ticket').hidden) return;
            const canvas = this.liveCanvas ||= document.createElement('canvas');
            // Keep the font environment the same on the first and subsequent frames.
            if (canvas.parentNode !== $('thumbnail')) $('thumbnail').replaceChildren(canvas);
            drawReceiptCanvas(canvas, this.live, this.style, art, photo, true);
            canvas.setAttribute('role', 'img');
            canvas.setAttribute('aria-label', $('card-content').textContent);
            $('card-content').hidden = true;
            $('thumbnail').hidden = false;
        } catch {
            if (version === this.frameVersion) this.showText();
        }
    }

    // Keep only the last requested render. Never splice live inputs into a retry.
    image() {
        if (this.cache?.style !== this.style) {
            const task = renderPoster(this.receipt || this.sample(), this.style, this.design?.art);
            this.cache = { style: this.style, task };
            task.catch(() => {
                if (this.cache?.task === task) this.cache = null;
            });
        }
        return this.cache.task;
    }

    release() {
        this.revision++;
        if (this.url) URL.revokeObjectURL(this.url);
        this.url = this.file = this.blob = null;
        $('picture-body').style.height = '';
        $('picture-body').replaceChildren();
    }

    hint(message, error = false) {
        $('picture-hint').textContent = message;
        $('picture-hint').classList.toggle('error', error);
    }

    // The blank style preview has no transaction behind it and cannot be sent.
    async show(message = '', draft = false) {
        // Keep the style buttons in place while the new PNG is decoding.
        const body = $('picture-body');
        const previousHeight = body.offsetHeight;
        this.release();
        if (previousHeight) body.style.height = previousHeight + 'px';
        const sample = !this.receipt || Boolean(draft && this.live);
        this.showingDraft = sample;
        const data = sample ? this.live : this.receipt;
        $('picture-modal').querySelector('footer').hidden = sample;
        $('picture-title').innerHTML = icon('picture') + (sample ? '图片样式预览' : '扣卡图片');
        const revision = this.revision;
        const copy = $('copy-picture');
        const preview = new Image();
        preview.id = 'picture-preview';
        copy.disabled = $('save-picture').disabled = true;
        $('share-picture').hidden = true;
        this.hint('正在生成图片…');
        openDialog('picture-modal');
        try {
            const blob = await (sample ? renderPoster(data, this.style, this.design?.art) : this.image());
            if (revision !== this.revision) return;
            this.url = URL.createObjectURL(blob);
            preview.src = this.url;
            await preview.decode();
            if (revision !== this.revision) return;
            preview.alt = sample && !data?.name && !data?.projectText && !data?.recharge ? '空白扣卡图样' : this.text(data);
            body.replaceChildren(preview);
            body.style.height = '';
            if (sample) return this.hint('仅预览样式。充值、更新信息或扣款后可复制和保存图片。');
            this.blob = blob;
            $('save-picture').disabled = false;
            this.hint(message ? message + '可长按保存，无需再次扣款。' : '可长按图片保存。复制、保存或分享都不会再次扣款。', Boolean(message));
            try {
                this.file = new File([blob], 'CCM-' + this.receipt.dateStr + '.png', { type: 'image/png' });
                $('share-picture').hidden = !(navigator.share && navigator.canShare?.({ files: [this.file] }));
            } catch { /* Download and long press remain available. */ }
        } catch (error) {
            if (revision !== this.revision) return;
            this.release();
            this.cache = null;
            const reason = error instanceof RangeError ? '内容过长，无法完整生成图片。' : '无法生成图片。';
            if (sample) return this.hint(reason, true);
            this.hint(message + reason + '可复制完整文字，无需再次扣款。', true);
        }
        copy.innerHTML = this.url && supportsPngCopy() ? icon('picture') + '复制图片' : icon('copy') + '复制文字';
        copy.disabled = false;
    }

    async copy() {
        const revision = this.revision;
        const image = this.url && supportsPngCopy();
        let ok = false;
        if (image) {
            // The preview already has the final bytes. Retry with a concrete
            // Blob even on browsers that rejected deferred clipboard items.
            try {
                await navigator.clipboard.write([new ClipboardItem({ 'image/png': this.blob })]);
                ok = true;
            } catch { /* Offer saving the visible image. */ }
        } else {
            ok = await copyText(this.text(this.receipt));
        }
        if (revision !== this.revision) return;
        this.hint(ok ? (image ? '图片已复制，未再次扣款' : '文字已复制，未再次扣款')
            : (this.url ? '复制失败，请长按保存或下载图片。' : '复制失败，可关闭后手动选择文字。'), !ok);
    }

    save() {
        if (!this.url) return;
        const link = document.createElement('a');
        link.href = this.url;
        link.download = this.file?.name || 'CCM.png';
        $('picture-modal').append(link);
        link.click();
        link.remove();
    }

    async share() {
        const revision = this.revision;
        try {
            await navigator.share({ files: [this.file] });
        } catch (error) {
            if (revision === this.revision && error.name !== 'AbortError') this.hint('分享失败，请保存图片后发送。', true);
        }
    }

    async afterDebit(clipboard, image, message) {
        const receipt = this.receipt;
        if (!image) {
            const text = this.text(receipt);
            const ok = await (clipboard ? clipboard.finish(text) : copyText(text));
            if (receipt === this.receipt) notify(ok ? '扣款成功并已复制: ' + message : '扣款成功，但复制失败，请手动复制模板', !ok);
            return;
        }
        let ok = false;
        if (clipboard) {
            try {
                ok = await clipboard.finish(await this.image());
            } catch {
                clipboard.cancel();
            }
        }
        if (receipt !== this.receipt) return;
        if (ok) return notify('已扣款，图片已复制 · ' + receipt.name);
        const hint = clipboard ? '已扣款，图片复制失败。' : '已扣款，当前浏览器未能直接复制图片。';
        if (dialogs.length && dialogs.at(-1) !== $('work-modal')) {
            notify(hint + '请在扣卡模板中查看。', true);
        } else {
            await this.show(hint);
        }
    }
}
