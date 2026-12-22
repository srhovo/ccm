function workMetrics(items) {
    return items.map(([label, value]) => `<div><span>${label}</span><b>${escapeHTML(value)}</b></div>`).join('');
}

function debitTotal(groups) {
    let cents = 0n;
    for (const g of groups) {
        if (!Number.isSafeInteger(g.cents) || g.orders.some(o => !o.amount)) return '待核对';
        cents += BigInt(g.cents);
    }
    return '¥' + (cents / 100n) + '.' + String(cents % 100n).padStart(2, '0');
}

class Workbench {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.ledger = new BatchLedger(this.manager);
        this.reports = new WeakMap();
        this.groupTerms = new WeakMap();
        this.mode = 'common';
        this.home = new OrderPanel(this);
        this.reset();
        bind({
            'work-entry': () => this.ledger.current ? this.open() : this.append(),
            'single-settlement': () => this.preview(this.singleOrders),
            'empty-pay': () => this.append(),
            'work-tabs': e => {
                const view = e.target.closest('[data-view]')?.dataset.view;
                if (view) this.switchView(view);
            },
            'batch-append': () => this.append(),
            'end-batch': () => this.end(),
            'debit-groups': e => this.handleGroup(e),
            'debit-all': () => this.confirmAll(),
            'batch-format': e => {
                const format = e.target.closest('[data-format]')?.dataset.format;
                if (!format) return;
                this.app.sharing.setFormat(format);
                this.drawGroups();
            },
            'pay-modes': e => {
                const mode = e.target.closest('[data-mode]')?.dataset.mode;
                if (!mode) return;
                this.mode = mode;
                this.renderPay();
                $('work-body').scrollTop = 0;
            },
            'copy-pay': () => this.copy(this.report.summary, '结账文案'),
            'export-pay': () => saveSettlement(this.report),
            'copy-team': () => this.copy(this.data.teamText, '团抽'),
            'fill-pay': () => this.fillPay(),
            'save-pay': () => this.savePay(),
            'copy-batch-text': () => this.copy($('batch-text').value, $('batch-text-title').textContent),
            'pay-results': e => {
                const button = e.target.closest('[data-copy-row]');
                if (button) return this.copy(this.report.rows[button.dataset.copyRow].line, '本条结账');
            },
            'bind-list': e => this.bindAccount(e),
            'save-extra': async () => {
                await this.ledger.setExtras(this.extraAccount, $('extra-note').value, $('extra-coin').value);
                this.app.live.select(this.extraAccount.id);
                closeDialog();
                this.drawGroups();
            }
        });
        on('bind-search', 'input', () => this.drawMatches());
        on('group-search', 'input', () => this.filterGroups());
        on('work-modal', 'dismiss', () => {
            this.paySource = this.data = this.report = this.previewOrders = this.groups = null;
            this.groupMarkup = this.drawnGroups = null;
            $('debit-groups').replaceChildren();
            $('pay-results').replaceChildren();
        });
        on('batch-text-modal', 'dismiss', () => { $('batch-text').value = ''; });
        on('fill-modal', 'dismiss', () => $('fill-fields').replaceChildren());
    }

    reset() {
        this.singles([]);
    }

    singles(orders, paid = false) {
        this.singleOrders = orders;
        this.singlePaid = paid;
        $('single-settlement').textContent = (paid ? '上次结账' : '结账') + ' · ' + orders.length + ' 单';
        this.home.render();
    }

    summary(orders) {
        const groups = batchGroups({ orders, extras: {} }, this.manager);
        const duplicates = repeatedOrders(orders, this.ledger.current?.orders);
        const matches = groups.filter(g => g.account).length;
        return `<div class="work-totals">${workMetrics([['识别订单', orders.length + ' 单'],
            ['匹配老板', matches + ' 位'], ['总价合计', debitTotal(groups)]])}</div>
            ${duplicates.length ? `<div class="warning">第 ${duplicates.join('、')} 单内容重复，加入前请核对。</div>` : ''}
            ${this.ledger.current ? '<div class="warning">将加入当前批次，结账会一起重算。新开一批请先结束本批。</div>' : ''}
            <div class="work-list">${groups.slice(0, 12).map(g => `<div class="extract-summary">
                <div><strong>${escapeHTML(g.name)}</strong><small>${g.orders.length} 单 · ${escapeHTML(g.orders.map(o => o.projectType || '缺少类型').join('、'))}</small></div>
                <div><b>${debitTotal([g])}</b><small class="${g.problem ? 'danger' : ''}">${escapeHTML(g.problem || '已匹配')}</small></div>
            </div>`).join('')}</div>
            ${groups.length > 12 ? '<p class="hint">仅预览前 12 组。进入分单后可查看和搜索全部订单。</p>' : ''}`;
    }

    append() { this.app.orders.open('', true, true); }

    stage(parsed, { includeProjects = false, pastedText = '' } = {}) {
        const previous = this.ledger.current;
        const orders = includeProjects ? this.singleOrders.concat(parsed) : parsed;
        const duplicates = repeatedOrders(orders, previous?.orders || (this.singlePaid ? this.singleOrders : []));
        const fromCalculator = $('work-modal').open && $('debit-panel').hidden;
        const apply = async () => {
            if (this.ledger.current !== previous || (!pastedText && this.app.orders.parsed !== parsed)) return;
            if (pastedText) return this.app.orders.savePasted(orders, pastedText);
            await this.ledger.add(orders);
            if (includeProjects) this.app.orders.clear();
            closeDialog($('extract-order-modal'));
            this.open(null, fromCalculator ? 'pay' : 'debit');
            notify(`已加入 ${orders.length} 单，尚未扣款`);
        };
        const prompts = [];
        if (includeProjects) prompts.push('将主页待扣项目和新单按原订单的老板分别处理，加入后清空主页项目。存单和兑换币请在分单中另填。');
        if (duplicates.length) prompts.push(`第 ${duplicates.join('、')} 单与其他订单内容完全相同，可能重复计费。确认是不同的订单吗？`);
        if (prompts.length) {
            return confirmAction(prompts.join(' '), apply, { label: duplicates.length ? '保留并加入' : '转入分单' });
        }
        return apply();
    }

    end() {
        const count = this.ledger.current.orders.filter(o => o.paid === null).length;
        confirmAction(`${count ? '还有 ' + count + ' 单未扣。' : ''}结束后清除本批订单和回执，已扣余额和历史记录保持不变。`, async () => {
            await this.ledger.save(null);
            closeDialog();
            notify('本批已结束');
        }, { label: '结束本批' });
    }

    preview(orders) {
        if (!orders?.length || $('work-modal').open) return;
        this.open(orders);
    }

    open(preview = null, view = 'debit') {
        this.previewOrders = preview;
        $('group-search').value = '';
        if (!preview) checkBatch(this.ledger.current, this.manager);
        this.data = null;
        $('work-tabs').hidden = $('end-batch').hidden = !!preview;
        const title = preview ? '订单整理计算器' : '分单结账';
        if ($('work-title').textContent !== title) $('work-title').innerHTML = icon('wallet') + title;
        this.switchView(preview ? 'pay' : view);
        openDialog('work-modal');
    }

    switchView(view) {
        const pay = view === 'pay';
        for (const button of $('work-tabs').children) button.setAttribute('aria-pressed', button.dataset.view === view);
        $('debit-panel').hidden = $('debit-actions').hidden = pay;
        $('pay-panel').hidden = $('pay-actions').hidden = !pay;
        if (pay) this.renderPay();
        else this.drawGroups();
        // openDialog resets scroll after showing the modal. Writing scrollTop
        // while it is still hidden forces a second synchronous layout.
        if ($('work-modal').open) $('work-body').scrollTop = 0;
    }

    drawGroups() {
        const batch = this.ledger.current;
        const source = batch === this.home.batch && this.home.head === this.manager.head && this.home.groups.size
            ? this.home.groups : null;
        const image = this.app.sharing.format === 'image';
        const action = image && !supportsPngCopy() ? '扣款并预览' : '复制并扣款';
        if (source && this.drawnGroups === source && this.drawnImage === image && this.drawnAction === action) {
            return this.filterGroups();
        }
        this.groups = source ? [...source.values()] : batchGroups(batch, this.manager);
        const pending = this.groups.filter(g => !g.receipt);
        this.pendingCount = pending.length;
        this.blocked = pending.some(g => g.problem);
        for (const button of $('batch-format').children) {
            button.setAttribute('aria-pressed', button.dataset.format === this.app.sharing.format);
        }
        $('batch-totals').innerHTML = workMetrics([
            ['本批订单', batch.orders.length + ' 单'], ['已生成', batch.receipts.length + ' 张'],
            ['待扣合计', pending.some(g => g.orders.some(o => !o.isValid)) ? '待核对' : debitTotal(pending)]
        ]);
        $('debit-progress').textContent = pending.length ? '待处理 ' + pending.length + ' 组' : '本批已扣完';
        const groups = $('debit-groups');
        const expanded = new Set([...groups.querySelectorAll('details[open]')].map(el => el.dataset.key));
        const markup = this.groups.map((g, i) => {
            const paid = Boolean(g.receipt);
            const account = g.account;
            const info = paid ? '已扣款 · 模板余额 ' + g.receipt.balance :
                account ? '余额 ¥' + this.manager.formatMoney(account.remaining) +
                (g.problem ? '' : ' → ¥' + this.manager.formatMoney(account.remaining - g.amount)) : '待匹配老板';
            const extras = [g.extras.note, g.extras.coin].filter(Boolean).map(escapeHTML).join(' · ');
            return `<article class="debit-card ${paid ? 'is-paid' : ''}" data-group="${i}">
                <div class="group-heading">
                    <div><strong>${escapeHTML(g.name)}</strong><small>${escapeHTML(info)}</small></div>
                    <b>${debitTotal([g])}</b>
                </div>
                <details data-key="${g.key}" ${expanded.has(g.key) || g.problem && !paid ? 'open' : ''}>
                    <summary>${g.orders.length} 单 · ${escapeHTML(g.orders.map(o => o.projectType || '缺少类型').join('、'))}</summary>
                    ${g.orders.map((o, j) => `<div class="order-line" data-order="${g.indices[j]}">
                        <div><strong>第 ${g.indices[j] + 1} 单 · ${escapeHTML(o.bossName || '无姓名')} · ¥${o.amount ?? '—'}</strong>
                        <small>${escapeHTML([o.peiwanNames.join(' '), o.duration, o.projectType, o.note].filter(Boolean).join(' · '))}</small></div>
                        ${paid ? '' : `<button class="text" data-action="bind">${account ? '改选' : '匹配'}</button>
                        <button class="text danger" data-action="remove">移除</button>`}
                    </div>`).join('')}
                </details>
                ${g.problem ? `<div class="warning">${escapeHTML(g.problem)}</div>` : ''}
                ${!paid && extras ? `<small>${extras}</small>` : ''}
                <div class="debit-controls">${paid ?
                    `<button data-action="text">看文字</button><button data-action="image">看图片</button>
                    <button class="mint" data-action="copy">${icon('copy')}复制${image ? '图片' : '文字'}</button>` :
                    account ? `<button data-action="extras">存单与兑换币</button>
                    <button class="primary" data-action="debit" ${g.problem ? 'disabled' : ''} aria-label="${escapeHTML(g.name)} ${action}">${action}</button>` : ''}
                </div>
            </article>`;
        });
        // The comparison includes the row index, order indices and owner key.
        const previous = this.groupMarkup;
        if (!previous || markup.length !== previous.length) groups.innerHTML = markup.join('');
        else {
            for (let i = 0; i < markup.length; i++) {
                if (markup[i] !== previous[i]) groups.children[i].outerHTML = markup[i];
            }
        }
        this.drawnGroups = source;
        this.drawnImage = image;
        this.drawnAction = action;
        this.groupMarkup = markup;
        $('group-search').hidden = this.groups.length <= 4;
        if ($('group-search').hidden) $('group-search').value = '';
        this.filterGroups();
    }

    filterGroups() {
        const term = normalizeOwner($('group-search').value).toLowerCase();
        const cards = $('debit-groups').children;
        let visible = 0;
        this.groups.forEach((g, i) => {
            let values = this.groupTerms.get(g);
            if (term && !values) {
                values = [g.name, ...g.orders.flatMap(o => [o.bossName, ...o.peiwanNames])]
                    .map(value => normalizeOwner(value).toLowerCase());
                this.groupTerms.set(g, values);
            }
            const show = !term || values.some(value => value.includes(term));
            if (cards[i].hidden === show) cards[i].hidden = !show;
            if (show) visible++;
        });
        $('group-empty').hidden = visible !== 0;
        const all = $('debit-all');
        all.disabled = !term && this.blocked;
        const label = term ? '清除搜索 · 查看全部' : !this.pendingCount ? '查看陪陪结账'
            : this.blocked ? '请先核对待扣项' : '全部扣款 · ' + this.pendingCount + ' 位';
        if (all.textContent !== label) all.textContent = label;
    }

    async handleGroup(e) {
        const button = e.target.closest('[data-action]');
        if (!button || this.manager.busy) return;
        const g = this.groups[Number(button.closest('[data-group]').dataset.group)];
        const index = Number(button.closest('[data-order]')?.dataset.order);
        switch (button.dataset.action) {
            case 'bind':
                this.bindIndex = index;
                $('bind-order').textContent = '第 ' + (index + 1) + ' 单 · ' + (this.ledger.current.orders[index].bossName || '未填姓名');
                $('bind-search').value = '';
                this.drawMatches();
                return openDialog('bind-modal', 'bind-search');
            case 'remove':
                return confirmAction('从本批移除第 ' + (index + 1) + ' 单？结账和团抽会一起重算。', async () => {
                    await this.ledger.edit(index, null);
                    this.data = null;
                    if (this.ledger.current) this.drawGroups();
                    else closeDialog();
                }, { label: '移除订单' });
            case 'extras':
                this.extraAccount = g.account;
                $('extra-title').textContent = g.name + ' · 本次模板';
                $('extra-note').value = g.extras.note || '';
                $('extra-coin').value = g.extras.coin || '';
                return openDialog('extra-modal');
            case 'debit':
                return this.charge(g.key, this.ledger.current);
            case 'image':
                this.app.present(g.receipt);
                return this.app.sharing.show();
            case 'text':
                return this.showText(this.app.sharing.text(g.receipt), '扣卡文字');
            case 'copy':
                return this.copyReceipt(g.receipt);
        }
    }

    drawMatches(limit = 30) {
        const names = this.manager.searchBosses($('bind-search').value);
        this.bindLimit = limit;
        $('bind-list').innerHTML = names.slice(0, limit).map(name => `<button data-name="${escapeHTML(name)}">
            <strong>${escapeHTML(name)}</strong><span>¥${this.manager.formatMoney(this.manager.bosses[name].remaining)}</span>
            </button>`).join('') + (names.length > limit ? '<button data-more>加载更多</button>' : '')
            || '<p>未找到老板。可先关闭面板，到老板管理中添加，再回到本批匹配。</p>';
    }

    async bindAccount(e) {
        if (e.target.closest('[data-more]')) return this.drawMatches(this.bindLimit + 30);
        const button = e.target.closest('[data-name]');
        if (!button) return;
        const account = this.manager.findBossByName(button.dataset.name);
        await this.ledger.edit(this.bindIndex, account.id);
        this.app.live.select(account.id);
        closeDialog();
        this.drawGroups();
    }

    confirmAll() {
        // Never charge hidden accounts from a filtered list.
        if (normalizeOwner($('group-search').value)) {
            $('group-search').value = '';
            this.filterGroups();
            $('work-body').scrollTop = 0;
            return;
        }
        const batch = this.ledger.current;
        const pending = this.groups.filter(g => !g.receipt);
        if (!pending.length) return this.switchView('pay');
        if (pending.some(g => g.problem)) return;
        const details = pending.map(g => g.name + ' ¥' + g.amount.toFixed(2)).join('、');
        confirmAction(`本次共扣 ${pending.length} 位老板 ${debitTotal(pending)}。${details}。确认后各生成一张模板，可逐张复制。`,
            () => this.charge(null, batch), { label: '确认全部扣款' });
    }

    async charge(key, expected) {
        if (this.manager.busy) return;
        const previewOwner = this.app.sharing.live?.name || this.manager.currentBoss;
        const image = this.app.sharing.format === 'image';
        const pending = this.ledger.debit(key, expected);
        const clipboard = key && this.manager.busy && (!image || supportsPngCopy())
            ? prepareClipboard(image ? 'image/png' : 'text/plain') : null;
        let receipts;
        try { receipts = await pending; }
        catch (error) {
            clipboard?.cancel();
            throw error;
        }
        this.app.directory.refresh();
        if ($('work-modal').open) this.drawGroups();
        if (!key) {
            const selected = receipts.find(r => r.name === previewOwner);
            if (selected) this.app.present(selected);
            return notify('已扣款，生成 ' + receipts.length + ' 张模板，可分别复制');
        }
        const [receipt] = receipts;
        this.app.present(receipt);
        await this.app.sharing.afterDebit(clipboard, image, receipt.name + ' ¥' + receipt.expense);
    }

    showText(text, title) {
        $('batch-text-title').textContent = title;
        $('batch-text').value = text;
        openDialog('batch-text-modal');
    }

    async copyReceipt(receipt) {
        this.app.present(receipt);
        const sharing = this.app.sharing;
        if (sharing.format === 'text') {
            return this.copy(sharing.text(receipt), receipt.name + ' 的文字');
        }
        const clipboard = supportsPngCopy() && prepareClipboard('image/png');
        let ok = false;
        if (clipboard) {
            try { ok = await clipboard.finish(await sharing.image()); }
            catch { clipboard.cancel(); }
        }
        if (ok) {
            if (sharing.receipt === receipt) notify(receipt.name + ' 的图片已复制，未再次扣款');
        } else if (sharing.receipt === receipt && (!dialogs.length || dialogs.at(-1) === $('work-modal'))) {
            await sharing.show('已扣款，未能直接复制图片。');
        }
    }

    async copy(text, what) {
        if (!text) return false;
        const origin = dialogs.at(-1);
        const ok = await copyText(text);
        if (origin !== dialogs.at(-1)) return ok;
        if (!ok) {
            if (!origin || origin === $('work-modal')) this.showText(text, what);
            $('batch-text').focus();
            $('batch-text').select();
        }
        notify(ok ? '已复制' + what : '复制失败，请长按选中的文字复制', !ok);
        return ok;
    }

    fillPay() {
        $('fill-fields').innerHTML = this.ledger.current.orders.map((o, i) => {
            if (payUnits(o.payout) !== null && payUnits(o.team) !== null && !o.originalTerms) return '';
            const input = (key, label) => {
                if (payUnits((o.originalTerms || o)[key]) !== null) return '';
                const value = payUnits(o[key]) === null ? '' : payText(payUnits(o[key]));
                return `<label>${label}<input inputmode="decimal" data-index="${i}" data-key="${key}" value="${value}"></label>`;
            };
            return `<section><strong>第 ${i + 1} 单 · ${escapeHTML(o.bossName || o.projectType)}</strong>
                <small>${escapeHTML(o.peiwanNames.join('、'))}</small>
                <div class="row">${input('payout', '每人到手')}${input('team', '团抽')}</div></section>`;
        }).join('');
        openDialog('fill-modal');
    }

    async savePay() {
        const batch = this.ledger.current;
        const orders = batch.orders.slice();
        for (const field of $('fill-fields').querySelectorAll('input')) {
            const { index, key } = field.dataset;
            const o = orders[index];
            const value = numericField(field.value);
            if (field.value.trim() && payUnits(value) === null) {
                field.focus();
                return notify('请输入非负金额，最多保留 6 位小数', true);
            }
            if (value !== o[key]) {
                const originalTerms = o.originalTerms || { payout: o.payout, team: o.team };
                orders[index] = { ...o, originalTerms, [key]: value };
            }
        }
        await this.ledger.save({ ...batch, orders });
        this.data = null;
        closeDialog();
        this.renderPay();
        notify('已重算结账，老板余额未变');
    }

    renderPay() {
        const orders = this.previewOrders || this.ledger.current.orders;
        // A committed order list is replaced on append, edit, removal or debit.
        // Reuse its exact totals across tabs without retaining closed batches.
        const data = this.data = orders === this.home.orders ? this.home.totals :
            this.paySource === orders && this.data ? this.data : settlementFor(orders);
        this.paySource = orders;
        if (!data.issues.length) data.smart ||= smartSettlement(orders, data.people);
        showValue('smart-status', data.smart && orders.length ? '智能方案 · ' + data.smart.labor + ' 劳动力' : '');
        let reports = this.reports.get(data);
        if (!reports) this.reports.set(data, reports = new Map());
        if (!reports.has(this.mode)) reports.set(this.mode, settlementReport(orders, data, this.mode));
        const report = reports.get(this.mode);
        const preview = !!this.previewOrders;
        if (report === this.report && preview === this.reportPreview) return;
        this.report = report;
        this.reportPreview = preview;
        const blocked = data.issues.length > 0;
        for (const button of $('pay-modes').children) button.setAttribute('aria-pressed', button.dataset.mode === this.mode);
        $('pay-totals').innerHTML = workMetrics([['订单', orders.length], ['陪陪', blocked ? '待核对' : data.people.length],
            ['分组', blocked ? '—' : report.rows.length], ['到手合计', blocked ? '—' : '¥' + payText(data.pay)]]);
        $('pay-description').textContent = (report.hint || (this.mode === 'common'
            ? '按陪陪昵称跨单汇总。' : '按每笔订单列出参与人和单人到手。')) +
            (this.previewOrders ? '仅预览所选订单。' : '含本批已扣及待扣订单。') + '不会发起转账。';
        const warnings = [];
        if (blocked) warnings.push(data.issues.join('，') + '。请核对原单，已暂停生成结账文案。');
        if (data.unbalanced.length) warnings.push('第 ' + data.unbalanced.join('、') +
            ' 单的到手小计、团抽和派抽之和与总价不符，请核对。仍按原单金额计算。');
        $('pay-warning').hidden = !warnings.length;
        $('pay-warning').textContent = warnings.join(' ');
        const missing = orders.some(o => payUnits(o.payout) === null || payUnits(o.team) === null);
        $('fill-pay').hidden = !!this.previewOrders || (!missing && !orders.some(o => o.originalTerms));
        $('fill-pay').textContent = missing ? '补全到手与团抽' : '修改补填金额';
        $('pay-results').innerHTML = report.rows.map((row, i) => `<article class="pay-card">
            <div class="group-heading">
                <strong>${escapeHTML(row.title)}</strong>
                <b>¥${row.amount}</b>
                <button data-copy-row="${i}" class="text" aria-label="复制第 ${i + 1} 项">${icon('copy')}</button>
            </div>
            <div class="pay-calc">${escapeHTML(row.detail)}</div>
            <div class="pay-tags">${row.tags.map(t => `<span>${escapeHTML(t)}</span>`).join('')}</div>
        </article>`).join('');
        $('empty-pay').hidden = !!orders.length;
        if (!orders.length) $('pay-description').textContent = '粘贴一单或多单即可查看结账方案，无需先扣款。';
        $('copy-pay').disabled = $('export-pay').disabled = blocked || !orders.length;
        $('team-equation').textContent = orders.length ? data.teamText : '团抽总和 · 暂无订单';
        $('team-equation').classList.toggle('danger', !data.teamReady);
        $('copy-team').disabled = !data.teamReady || !orders.length;
    }
}
