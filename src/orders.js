class Orders {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.pasteVersion = 0;
        bind({
            'extract-order-btn': () => {
                $('extract-order-input').value = '';
                $('extract-order-modal').querySelector('details').open = false;
                this.preview();
                openDialog('extract-order-modal', 'extract-order-input');
            },
            'paste-order-btn': () => this.paste(),
            'apply-order-extract-btn': () => this.apply(),
            'clear-projects-btn': () => {
                this.clear();
                notify('已清空所有消费项目');
            }
        });
        on('extract-order-input', 'input', () => this.preview());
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
            this.render(true);
            notify(`已删除消费项目，剩余 ${projects.length} 个项目`);
        });
    }

    async paste() {
        const version = ++this.pasteVersion;
        try {
            const text = await navigator.clipboard.readText();
            if (version !== this.pasteVersion) return;
            $('extract-order-input').value = text;
            this.preview();
            notify('已从剪贴板粘贴内容');
        } catch {
            if (version !== this.pasteVersion) return;
            notify('无法读取剪贴板，请手动粘贴', true);
            $('extract-order-input').focus();
        }
    }

    preview() {
        this.pasteVersion++;
        const text = $('extract-order-input').value.trim();
        const output = $('extract-auto-result');
        const result = this.manager.extractOrderInfo(text);
        this.result = result.isValid ? result : null;
        $('apply-order-extract-btn').disabled = !this.result;
        output.hidden = !text;
        output.innerHTML = !text ? '' : result.isValid ? this.renderExtractResult(result) : this.renderExtractError(result);
    }

    getExtractBossMatch(name) {
        return name && this.manager.findBossByName(name.trim());
    }

    buildExtractProjectPreview(result) {
        const settings = this.manager.config.separatorSettings;
        const separator = settings.mode === 'single' ? settings.singleSeparator : (settings.multipleSeparators[0] || '🪻');
        const sweetPart = result.note && result.note.includes('甜蜜') ? '甜蜜' : '';
        return `${separator}${result.peiwanNames.join(' ')}${sweetPart}${result.duration || ''}${result.projectType} ${result.amount}`;
    }

    renderExtractResult(result) {
        const bossName = result.bossName || '';
        const bossMatch = this.getExtractBossMatch(bossName);
        const warnings = [];
        const current = this.manager.currentBoss;
        if (this.manager.currentProjects.length && bossMatch && current && bossName !== current) {
            warnings.push(`当前还有“${escapeHTML(current)}”的待扣项目。切换后，全部项目会一起从“${escapeHTML(bossName)}”扣款。`);
        }
        if (bossName && !bossMatch) warnings.push(`订单老板“${escapeHTML(bossName)}”未在老板库中精确匹配，应用后不会自动切换老板。`);
        if (!bossName) warnings.push('订单未提取到老板名，应用后请手动确认当前老板。');
        if (result.note && result.note.includes('甜蜜')) warnings.push('已识别甜蜜模式，消费项目会自动追加“甜蜜”。');
        const fields = [
            ['派单', result.paiDan || '未提取'],
            ['老板', bossName ? `${bossName}${bossMatch ? '（已匹配）' : '（未匹配）'}` : '未提取'],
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
        const result = this.result;
        if (!result) return;
        const note = $('vip-note').value || result.note;
        const hasExistingProjects = this.manager.currentProjects.length > 0;
        let bossStatus = '';
        if (result.bossName) {
            const bossMatch = this.getExtractBossMatch(result.bossName);
            if (bossMatch) {
                this.app.selectBoss(result.bossName);
                bossStatus = `，已自动选择老板：${result.bossName}`;
            } else {
                bossStatus = '，老板未匹配，请手动确认';
            }
        }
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
