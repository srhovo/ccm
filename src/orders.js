class Orders {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.pasteVersion = 0;
        bind({
            'extract-order-btn': () => this.open(),
            'paste-template': () => {
                this.open('', false);
                return this.paste(true);
            },
            'paste-order-btn': () => this.paste(),
            'apply-order-extract-btn': () => this.apply(),
            'clear-projects-btn': () => {
                this.clear();
                notify('已清空所有消费项目');
            }
        });
        for (const id of ['boss-search', 'operation-project']) {
            on(id, 'paste', e => {
                const text = e.clipboardData?.getData('text/plain');
                if (!text) return;
                const identity = templateIdentity(text);
                if (!identity.name && !identity.card && !this.manager.extractOrderInfo(text).isValid) return;
                e.preventDefault();
                this.open(text, false);
            });
        }
        on('extract-order-input', 'input', e => {
            // Never switch on a partially typed name or an unfinished IME composition.
            this.preview(!e.isComposing && (e.inputType === 'insertFromPaste' || e.data?.length > 1));
        });
        on('extract-order-modal', 'dismiss', () => {
            this.pasteVersion++;
            this.result = null;
        });
        on('operation-amount', 'input', () => this.warn());
        on('vip-note', 'input', () => this.projectText());
        on('multi-project-list', 'click', e => {
            const btn = e.target.closest('.multi-project-remove-btn');
            if (!btn) return;
            const projects = this.manager.removeProjectFromCurrent(Number(btn.dataset.index));
            if (!projects.length) $('operation-project').value = '';
            this.render(true);
            notify('已删除消费项目，剩余 ' + projects.length + ' 个项目');
        });
    }

    open(text = '', focus = true) {
        $('extract-order-input').value = text;
        $('extract-order-modal').querySelector('details').open = false;
        openDialog('extract-order-modal', focus ? 'extract-order-input' : 'paste-order-btn');
        this.preview(Boolean(text), true);
    }

    async paste(quick = false) {
        const version = ++this.pasteVersion;
        let text;
        try {
            text = await navigator.clipboard.readText();
        } catch {
            if (version !== this.pasteVersion) return;
            notify('无法读取剪贴板，请手动粘贴', true);
            return $('extract-order-input').focus();
        }
        if (version !== this.pasteVersion) return;
        $('extract-order-input').value = text;
        this.preview(true, quick);
        if (!text.trim()) notify('剪贴板里没有文字，请粘贴文字模板', true);
    }

    pendingSwitch(owner) {
        const current = this.manager.currentBoss;
        if (!owner || !current || current === owner) return false;
        const last = this.app.sharing.receipt;
        const coin = $('exchange-coin').value;
        const differentCoin = coin && (last?.name !== owner || last.exchangeCoinInput !== coin);
        return Boolean(this.manager.currentProjects.length || differentCoin || $('operation-amount').value ||
            $('operation-project').value || $('vip-note').value ||
            $('co-holder').value !== this.manager.bosses[current].coHolder);
    }

    preview(auto = false, quick = false) {
        this.pasteVersion++;
        const text = $('extract-order-input').value.trim();
        const output = $('extract-auto-result');
        const button = $('apply-order-extract-btn');
        const identity = templateIdentity(text);
        const { owner, error } = matchOwner(identity, this.manager);
        const order = this.manager.extractOrderInfo(text);
        // An old receipt can contain freeform project and note text that
        // looks like a second order. Never import money from a receipt.
        const valid = !identity.card && order.isValid;
        this.result = error || (!valid && !owner) ? null : { owner, order: valid ? order : null };
        button.disabled = !this.result;
        button.textContent = '应用到消费';
        output.hidden = !text;
        output.replaceChildren();
        if (!text) return;
        if (error) {
            output.textContent = error;
            return;
        }
        if (auto && owner && !this.pendingSwitch(owner) && owner !== this.manager.currentBoss) {
            this.app.selectBoss(owner);
        }
        const selected = owner && owner === this.manager.currentBoss;
        if (valid) {
            order.bossName = identity.name;
            output.innerHTML = this.renderExtractResult(order, owner);
            if (!owner && this.manager.currentBoss) button.textContent = '应用给 ' + this.manager.currentBoss;
        } else if (identity.name || identity.card) {
            if (quick && selected && identity.card) return this.apply();
            button.textContent = selected ? '完成' : '仅选择老板';
            const details = document.createElement('div');
            details.className = 'extract-result-card';
            const status = selected ? '已选择老板' : '老板已匹配';
            const hint = identity.card ? '只识别姓名，原卡的金额和项目不会带入。' : '仅选老板，添加消费项目还需陪陪、类型和总价。';
            details.textContent = owner ? status + '「' + owner + '」。' + hint
                : (identity.name ? '未匹配到「' + identity.name + '」' : '未识别到会员姓名') + '，请核对老板库。';
            output.append(details);
        } else {
            output.innerHTML = this.renderExtractError(order);
        }
        if (this.pendingSwitch(owner)) {
            const warning = document.createElement('div');
            warning.className = 'warning';
            warning.textContent = '当前「' + this.manager.currentBoss + '」有未处理内容，尚未切换老板。';
            output.prepend(warning);
        }
    }

    buildExtractProjectPreview(result) {
        const settings = this.manager.config.separatorSettings;
        const separator = settings.mode === 'single' ? settings.singleSeparator : (settings.multipleSeparators[0] || '🪻');
        const sweetPart = result.note && result.note.includes('甜蜜') ? '甜蜜' : '';
        return `${separator}${result.peiwanNames.join(' ')}${sweetPart}${result.duration || ''}${result.projectType} ${result.amount}`;
    }

    renderExtractResult(result, bossMatch) {
        const bossName = result.bossName || '';
        const warnings = [];
        const current = this.manager.currentBoss;
        if (this.manager.currentProjects.length && bossMatch && current && bossMatch !== current) {
            warnings.push(`当前还有“${escapeHTML(current)}”的待扣项目。切换后，全部项目会一起从“${escapeHTML(bossMatch)}”扣款。`);
        }
        if (bossName && !bossMatch) warnings.push(`订单老板“${escapeHTML(bossName)}”未在老板库中精确匹配，应用后不会自动切换老板。`);
        if (!bossName) warnings.push('订单未提取到老板名，应用后请手动确认当前老板。');
        if (result.note && result.note.includes('甜蜜')) warnings.push('已识别甜蜜模式，消费项目会自动追加“甜蜜”。');
        const fields = [
            ['派单', result.paiDan || '未提取'],
            ['老板', bossName ? `${bossMatch || bossName}${bossMatch ? (current === bossMatch ? '（已选中）' : '（已匹配）') : '（未匹配）'}` : '未提取'],
            ['陪陪', result.peiwanNames.join('、')],
            ['类型', result.projectType],
            ['时长', result.duration || '未提取'],
            ['总价', result.amount],
            ['备注', result.note || '无', 'full']
        ].map(([label, value, cls]) => `
            <div class="extract-field ${cls || ''}">
                <div class="extract-field-label">${escapeHTML(label)}</div>
                <div class="extract-field-value">${escapeHTML(value)}</div>
            </div>
        `).join('');
        const preview = escapeHTML(this.buildExtractProjectPreview(result));
        const warningHtml = warnings.length ? `
            <ul class="extract-warning-list">
                ${warnings.map(item => `<li>${item}</li>`).join('')}
            </ul>
        ` : '';
        return `
            <div class="extract-result-card">
                <div class="extract-result-head">
                    <span>成功提取订单信息</span>
                    <span class="extract-status-pill ${bossMatch ? 'ok' : 'warn'}">${bossMatch ? '老板已匹配' : '需确认老板'}</span>
                </div>
                <div class="extract-result-grid">${fields}</div>
                <div>
                    <div class="extract-field-label">消费项目预览</div>
                    <div class="extract-preview-line">${preview}</div>
                </div>
                ${warningHtml}
            </div>
        `;
    }

    renderExtractError(result) {
        const missing = [];
        if (!result.peiwanNames.length) missing.push('陪陪');
        if (!result.projectType) missing.push('类型');
        if (!result.amount || result.amount <= 0) missing.push('总价');
        return `
            <div class="extract-result-card">
                <div class="extract-result-head">
                    <span>暂未提取到有效订单</span>
                    <span class="extract-status-pill error">缺少 ${escapeHTML(missing.join(' / ') || '关键信息')}</span>
                </div>
                <div class="extract-preview-line">
                    需要包含：派单、陪陪、老板、类型、总价、备注等字段；其中陪陪、类型、总价为应用到消费的必要信息。
                </div>
            </div>
        `;
    }

    apply() {
        if (!this.result) return;
        const { owner, order } = this.result;
        const current = this.manager.currentBoss;
        const manual = !this.manager.currentProjects.length && ($('operation-amount').value || $('operation-project').value);
        const warnings = [];
        if (this.pendingSwitch(owner)) {
            warnings.push('从「' + current + '」切换到「' + owner + '」？待处理内容会保留，共同持卡人将按新老板更新。');
        }
        if (manual && order) warnings.push('将用这份订单替换手填的金额和项目。');
        if (warnings.length) {
            return confirmAction(warnings.join(' '), () => this.finish(owner, order), { label: '确认应用' });
        }
        this.finish(owner, order);
    }

    finish(owner, result) {
        if (owner && owner !== this.manager.currentBoss) this.app.selectBoss(owner);
        if (!result) {
            closeDialog();
            return notify('已选择老板「' + owner + '」，未改动账本');
        }
        const note = $('vip-note').value || result.note;
        const hasExistingProjects = this.manager.currentProjects.length > 0;
        const bossStatus = owner ? '，老板：' + owner : '，请核对扣款对象';
        const projectData = {
            peiwanNames: result.peiwanNames,
            projectType: result.projectType,
            duration: result.duration,
            amount: result.amount,
            note: note,
            timestamp: new Date().toLocaleString('zh-CN')
        };
        this.manager.addProjectToCurrent(projectData);
        this.render(true);
        closeDialog();
        notify(`已${hasExistingProjects ? '添加到' : '创建'}多消费项目，当前共 ${this.manager.getCurrentProjectsCount()} 个项目${bossStatus}`);
    }

    warn() {
        const warning = $('amount-warning');
        const total = this.manager.getCurrentProjectsTotal();
        const target = this.manager.currentBoss || '未选择老板';
        $('debit-target').textContent = this.manager.currentProjects.length ? '扣款对象 · ' + target : '';
        warning.hidden = !this.manager.currentProjects.length || total === this.manager.parseMoney($('operation-amount').value);
        if (!warning.hidden) warning.textContent = `实际扣款按项目合计 ¥${this.manager.formatMoney(total)}，模板金额按输入框填写。`;
    }

    projectText() {
        if (this.manager.currentProjects.length) {
            $('operation-project').value = this.manager.generateMultiProjectText(this.manager.currentProjects).replace(/\n/g, ' ');
        }
    }

    clear() {
        this.manager.clearCurrentProjects();
        $('operation-project').value = '';
        this.render(true);
    }

    render(syncAmount = false) {
        const projects = this.manager.currentProjects;
        const total = this.manager.getCurrentProjectsTotal();
        if (syncAmount) $('operation-amount').value = total || '';
        this.warn();
        this.projectText();
        $('multi-project-container').hidden = !projects.length;
        $('multi-project-total').textContent = this.manager.formatMoney(total);
        const mode = this.manager.config.separatorSettings.mode === 'single' ? '统一表情包' : '逐个表情包';
        $('project-summary').textContent = `${projects.length} 个项目 · ${mode}`;
        $('multi-project-list').innerHTML = projects.map((p, index) => `
            <div class="multi-project-item">
                <div>${escapeHTML(p.peiwanNames.join(' '))} - ${escapeHTML(p.projectType)}
                    ${p.note.includes('甜蜜') ? '<span class="sweet">甜蜜</span>' : ''}
                    <small>${p.duration ? '时长: ' + escapeHTML(p.duration) + ' · ' : ''}${escapeHTML(p.timestamp)}</small>
                </div>
                <strong>${this.manager.formatMoney(p.amount)}</strong>
                <button class="multi-project-remove-btn" data-index="${index}" aria-label="删除第 ${index + 1} 个项目">${icon('close')}</button>
            </div>`).join('');
    }
}
