class Orders {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.pasteVersion = 0;
        this.pasteQueue = [];
        this.sourceOrders = new WeakMap();
        bind({
            'extract-order-btn': () => this.open(),
            'project-paste': () => this.pasteProject(),
            'paste-template': () => {
                this.open('', false);
                return this.paste(true);
            },
            'paste-order-btn': () => this.paste(),
            'append-order-btn': () => this.paste(false, true),
            'preview-pay': () => this.previewPay(),
            'split-projects': () => this.app.work.stage(this.parsed, { includeProjects: true }),
            'clear-extract': () => {
                $('extract-order-input').value = '';
                this.preview();
                $('extract-order-input').focus();
            },
            'apply-order-extract-btn': () => this.apply(),
            'clear-projects-btn': () => {
                this.clear();
                notify('已清空所有消费项目');
            }
        });
        for (const id of ['boss-search', 'operation-project']) {
            on(id, 'paste', e => {
                const text = pastedOrders(e.clipboardData);
                if (!text) return;
                const identity = this.identify(text);
                const parsed = identity.card ? [] : readOrders(text, this.manager);
                if (!identity.name && !identity.card && !parsed.some(o => o.isValid || o.payout !== null || o.team !== null)) return;
                e.preventDefault();
                if (id === 'operation-project') return this.receiveProject(text, parsed);
                this.open(text, false);
            });
        }
        // Some mobile webviews expose the inserted text only on input.
        // Keep line breaks until order detection has run, and restore any
        // manual draft before handing the new orders to the same paste path.
        on('operation-project', 'beforeinput', e => {
            this.beforeProject = e.target.value;
        });
        on('operation-project', 'input', e => {
            this.pasteVersion++;
            const prior = this.beforeProject;
            this.beforeProject = undefined;
            if (e.isComposing) return;
            const text = e.data?.includes('\n') ? e.data : e.target.value;
            if (!text.includes('\n')) return;
            const orders = readOrders(text, this.manager);
            if (orders.some(o => o.isValid || o.payout !== null || o.team !== null) || this.identify(text).card) {
                e.target.value = prior || '';
                return this.receiveProject(text, orders);
            }
            e.target.value = e.target.value.replace(/[\r\n]/g, '');
        });
        on('extract-order-input', 'paste', e => {
            const text = pastedOrders(e.clipboardData);
            if (!text.trim()) return;
            e.preventDefault();
            const field = e.target;
            const separator = field.selectionStart && !field.value.slice(0, field.selectionStart).endsWith('\n')
                && orderFields(text).length ? '\n\n' : '';
            field.setRangeText(separator + text, field.selectionStart, field.selectionEnd, 'end');
            this.preview(true);
        });
        on('extract-order-input', 'input', e => {
            // Never switch on a partially typed name or an unfinished IME composition.
            this.preview(!e.isComposing && (e.inputType === 'insertFromPaste' || e.data?.length > 1));
        });
        on('extract-order-modal', 'dismiss', () => {
            this.pasteVersion++;
            this.result = null;
            this.parsed = [];
            this.forceBatch = false;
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

    identify(text) {
        const identity = templateIdentity(text);
        const designs = this.app.studio?.state.items || [];
        if (!designs.length || !/\d{4}\.\d\d\.\d\d/.test(text) || !/\d\d:\d\d/.test(text)) return identity;
        // Custom labels can look exactly like incoming order fields. A complete
        // match to an existing receipt may select its owner, never add an order.
        const source = text.trim().replace(/\r\n?/g, '\n');
        const receipts = new Set([this.app.sharing.receipt, ...(this.manager.batch?.receipts || []).map(r => r.receipt)]);
        const owners = new Set();
        for (const receipt of receipts) {
            if (!receipt || !source.includes(receipt.name) || !source.includes(receipt.dateStr) || !source.includes(receipt.timeStr)) continue;
            if (designs.some(s => fillTicket(s.text,receipt).trim().replace(/\r\n?/g,'\n') === source)) owners.add(receipt.name);
        }
        if (!owners.size) return identity;
        if (identity.name) owners.add(identity.name);
        return { card:true, name:owners.values().next().value, conflict:owners.size !== 1 || identity.conflict };
    }

    async pasteProject() {
        const version = ++this.pasteVersion;
        const before = $('operation-project').value;
        const head = this.manager.head;
        const current = () => this.pasteVersion === version && !dialogs.length &&
            this.manager.head === head && !$('extract-order-modal').open && $('operation-project').value === before;
        let text;
        try { text = await readOrderClipboard(); }
        catch {
            if (!current()) return;
            this.open('', true, true);
            return notify('请在文本框里长按粘贴，将追加到本批', true);
        }
        if (!current()) return;
        if (!text.trim()) return notify('剪贴板里没有订单，已保留原有内容', true);
        return this.receiveProject(text);
    }

    receiveProject(text, parsed) {
        this.pasteVersion++;
        if (this.savingPaste) {
            this.pasteQueue.push(text);
            return;
        }
        if (this.identify(text).card) return this.open(text, false);
        parsed ||= readOrders(text, this.manager);
        // Keep the field ready for the next paste. Manual inputs and
        // incomplete templates go through review before any change.
        if (!parsed.length || parsed.some(o => !o.isValid) || this.manager.currentProjects.length ||
            $('operation-project').value.trim() || $('operation-amount').value) {
            return this.open(text, false, parsed.some(o => o.isValid || o.payout !== null || o.team !== null));
        }
        return this.app.work.stage(parsed, { pastedText: text });
    }

    async savePasted(orders, text) {
        const first = !this.manager.batch;
        this.savingPaste = true;
        try {
            await this.app.work.ledger.add(orders);
        } catch (error) {
            this.open([text, ...this.pasteQueue.splice(0)].join('\n\n'), false, true);
            throw error;
        } finally {
            this.savingPaste = false;
        }
        const owner = ownerIndex(this.manager).ids.get(orders[0].accountId)?.name;
        if (first && owner && orders.every(o => o.accountId === orders[0].accountId) && !this.pendingSwitch(owner)) {
            this.app.selectBoss(owner);
        }
        notify(`已追加 ${orders.length} 单 · 本批 ${this.manager.batch.orders.length} 单，尚未扣款`);
        if (this.pasteQueue.length) return this.receiveProject(this.pasteQueue.splice(0).join('\n\n'));
        const inputTop = $('operation-project').getBoundingClientRect().top;
        const bottom = $('calculator').getBoundingClientRect().bottom;
        const height = window.visualViewport?.height || innerHeight;
        if (bottom > height && inputTop > 64) window.scrollBy(0, Math.min(inputTop - 64, bottom - height + 12));
    }

    wrongAccount() {
        const id = this.manager.bosses[this.manager.currentBoss]?.id;
        return this.manager.currentProjects.some(p => {
            const source = this.sourceOrders.get(p);
            return source?.accountId != null && source.accountId !== id;
        });
    }

    previewPay() {
        const orders = this.result?.batch ? [
            ...(this.manager.batch?.orders || []),
            ...(this.result.includeProjects ? this.app.work.singleOrders : []),
            ...this.parsed
        ] : this.result?.order && this.manager.currentProjects.length
            ? this.app.work.singleOrders.concat(this.parsed) : this.parsed;
        this.app.work.preview(orders);
    }

    open(text = '', focus = true, forceBatch = false) {
        this.forceBatch = forceBatch;
        $('extract-order-input').value = text;
        $('extract-order-modal').querySelector('details').open = false;
        openDialog('extract-order-modal', focus ? 'extract-order-input' : 'paste-order-btn');
        this.preview(Boolean(text), true);
    }

    async paste(quick = false, append = false) {
        const version = ++this.pasteVersion;
        let text;
        try {
            text = await readOrderClipboard();
        } catch {
            if (version !== this.pasteVersion) return;
            const field = $('extract-order-input');
            if (append) field.setSelectionRange(field.value.length, field.value.length);
            notify('无法读取剪贴板，请手动粘贴', true);
            return $('extract-order-input').focus();
        }
        if (version !== this.pasteVersion) return;
        if (!text.trim()) return notify('剪贴板里没有文字，已保留输入内容', true);
        const field = $('extract-order-input');
        field.value = append && field.value.trim() ? field.value.trimEnd() + '\n\n' + text.trim() : text;
        field.scrollTop = append ? field.scrollHeight : 0;
        this.preview(true, quick);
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
        const identity = this.identify(text);
        this.parsed = identity.card ? [] : readOrders(text, this.manager);
        const multiple = this.parsed.length > 1;
        const bad = this.parsed.find(o => o.problem);
        const nested = $('work-modal').open;
        const pending = this.manager.currentProjects.length;
        const canMove = !!pending && pending === this.app.work.singleOrders.length;
        const incoming = this.parsed[0];
        const different = canMove && incoming?.isValid && (this.wrongAccount() ||
            (incoming.bossName && this.app.work.singleOrders.some(o => o.accountId !== incoming.accountId)));
        const unbound = incoming?.isValid && incoming.bossName && !incoming.accountId && !incoming.ambiguous;
        const batch = this.forceBatch || multiple || different || unbound || !!this.manager.batch;
        $('split-projects').hidden = batch || !canMove || nested || !!bad || !incoming?.isValid;
        $('preview-pay').hidden = nested || !!bad || !this.parsed.some(o => o.peiwanNames.length || o.team !== null);
        $('paste-order-btn').lastChild.textContent = text ? '替换' : '粘贴';
        if (this.forceBatch && identity.card) {
            this.result = null;
            button.disabled = true;
            button.textContent = '请粘贴订单';
            output.hidden = false;
            output.textContent = '粘贴内容含旧扣卡模板。请单独粘贴原始订单，避免重复计算。';
            return;
        }
        const ready = this.parsed.some(o => o.isValid || o.payout !== null || o.team !== null);
        if (!bad && batch && this.parsed.length && (this.forceBatch || multiple || ready)) {
            this.result = ready ? { batch: this.parsed, includeProjects: canMove } : null;
            button.disabled = !ready;
            button.textContent = canMove ? '一起分单' : this.manager.batch ? '追加到本批' : '进入分单';
            output.hidden = false;
            const all = canMove ? this.app.work.singleOrders.concat(this.parsed) : this.parsed;
            const message = canMove ? `含主页待扣 ${pending} 单，将按原订单的老板分别扣款。` :
                unbound ? '未匹配到老板，进入分单后请手动匹配。' :
                !pending && ($('operation-project').value || $('operation-amount').value) ? '保留主页手填内容，本次只加入粘贴的订单。' : '';
            output.innerHTML = (message ? `<p class="warning">${message}</p>` : '') + this.app.work.summary(all);
            return;
        }
        const { owner, error } = matchOwner(identity, this.manager);
        const order = this.parsed[0] || this.manager.extractOrderInfo(text);
        // An old receipt can contain freeform project and note text that
        // looks like a second order. Never import money from a receipt.
        const valid = !identity.card && order.isValid;
        this.result = error || bad || (!valid && !owner) ? null : { owner, order: valid ? order : null };
        button.disabled = !this.result;
        button.textContent = this.forceBatch && !text ? (this.manager.batch ? '追加到本批' : '进入分单') : '应用到消费';
        output.hidden = !text;
        output.replaceChildren();
        if (!text) return;
        if (error || bad) {
            output.textContent = bad?.problem || error;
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
            warnings.push('请先处理当前待扣项目，或将订单一起分单。');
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
        if (this.result.batch) return this.app.work.stage(this.result.batch, { includeProjects: this.result.includeProjects });
        const { owner, order } = this.result;
        const current = this.manager.currentBoss;
        const manual = !this.manager.currentProjects.length && ($('operation-amount').value || $('operation-project').value);
        const warnings = [];
        if (order && repeatedOrders([order], this.manager.batch?.orders).length) {
            warnings.push('当前分单批次中已有内容相同的订单。请确认这是一笔新消费，避免重复扣款。');
        }
        if (this.pendingSwitch(owner)) {
            if (this.manager.currentProjects.length) return notify('请先处理当前待扣项目，避免切换扣款对象。', true);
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
        const accountId = result.accountId ?? this.manager.bosses[this.manager.currentBoss]?.id ?? null;
        this.sourceOrders.set(this.manager.currentProjects.at(-1), { ...result, accountId });
        this.render(true);
        closeDialog();
        notify(`已${hasExistingProjects ? '添加到' : '创建'}多消费项目，当前共 ${this.manager.getCurrentProjectsCount()} 个项目${bossStatus}`);
    }

    warn() {
        const warning = $('amount-warning');
        const total = this.manager.getCurrentProjectsTotal();
        const target = this.manager.currentBoss || '未选择老板';
        const wrong = this.wrongAccount();
        $('debit-target').textContent = wrong ? '当前老板与原订单不符，已暂停扣款' :
            this.manager.currentProjects.length ? '扣款对象 · ' + target : '';
        $('copy-and-consume-btn').disabled = wrong;
        this.app.work?.home.manual();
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
        this.app.work?.singles(projects.map(p => this.sourceOrders.get(p)).filter(Boolean));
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
