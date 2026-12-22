class Directory {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.rows = new Map();
        this.limit = 60;
        on('more-bosses', 'click', () => {
            this.limit += 60;
            this.drawRows();
        });
        this.narrow = matchMedia('(max-width: 760px)');
        this.narrow.addEventListener('change', () => this.expand(!this.narrow.matches || !this.manager.currentBoss));
        bind({
            'boss-management-title': () => this.expand($('boss-management-content').hidden),
            'save-boss-edit-btn': () => this.saveEdit(),
            'view-history-btn': () => this.showHistory()
        });
        on('new-boss-form', 'submit', async e => {
            e.preventDefault();
            const input = $('new-boss-name');
            if (!input.value.trim()) return notify('请输入老板姓名', true);
            const result = await this.manager.addBoss(input.value);
            if (!result.success) return notify(result.message, true);
            input.value = $('boss-search').value = '';
            this.select(result.boss.name);
            this.rows.get(result.boss.name)?.scrollIntoView({ block: 'nearest' });
        });
        on('boss-search', 'input', () => { this.limit = 60; this.filter(); });
        on('boss-list', 'click', e => {
            const item = e.target.closest('.boss-item');
            if (!item) return;
            const name = item.dataset.boss;
            if (e.target.closest('.boss-edit-btn')) return this.edit(name);
            if (e.target.closest('.boss-delete-btn')) return this.confirmDelete(name);
            if (this.app.orders.pendingSwitch(name)) {
                return confirmAction('切换到「' + name + '」？当前待处理内容将保留，共同持卡人会按新老板更新。',
                    () => this.select(name), { label: '确认切换' });
            }
            this.select(name);
        });
        on('history-modal', 'dismiss', () => {
            this.observer?.disconnect();
            this.observer = null;
            $('history-content').replaceChildren();
        });
    }

    expand(open) {
        $('boss-management-content').hidden = !open;
        $('boss-management-title').setAttribute('aria-expanded', String(open));
    }

    createRow(name) {
        const row = document.createElement('div');
        row.className = 'boss-item';
        row.dataset.boss = name;
        row.innerHTML = `<button class="select-boss">
            <span class="avatar" aria-hidden="true"></span>
            <span class="identity"><strong></strong><small></small></span>
            </button>
            <button class="boss-edit-btn" title="编辑">${icon('edit')}</button>
            <button class="boss-delete-btn" title="删除">${icon('trash')}</button>`;
        row.querySelector('.avatar').textContent = Array.from(name)[0];
        row.querySelector('strong').textContent = name;
        row.querySelector('.boss-edit-btn').setAttribute('aria-label', '编辑 ' + name);
        row.querySelector('.boss-delete-btn').setAttribute('aria-label', '删除 ' + name);
        this.rows.set(name, row);
        return row;
    }

    // Limit initial DOM size without imposing a limit on searchable accounts.
    drawRows() {
        const current = this.manager.currentBoss;
        const last = this.drawn;
        if (last && last.matches === this.matches && last.head === this.manager.head &&
            last.limit === this.limit && last.current === current) return;
        const names = this.matches.slice(0, this.limit);
        if (current && !names.includes(current) && this.matches.includes(current)) names.unshift(current);
        const visible = new Set(names);
        $('more-bosses').hidden = visible.size >= this.matches.length;
        const list = $('boss-list');
        for (const [name, row] of this.rows) {
            if (!visible.has(name)) {
                row.remove();
                this.rows.delete(name);
            }
        }
        names.forEach((name, index) => {
            const boss = this.manager.bosses[name];
            const row = this.rows.get(name) || this.createRow(name);
            if (row !== list.children[index]) list.insertBefore(row, list.children[index] || null);
            const selected = name === this.manager.currentBoss;
            const button = row.firstElementChild;
            if (row.isCurrent !== selected) {
                row.isCurrent = selected;
                row.classList.toggle('selected', selected);
                button.setAttribute('aria-pressed', selected);
            }
            if (row.account === boss) return;
            row.account = boss;
            const balance = `余额 ${this.manager.formatMoney(boss.remaining)}`;
            const total = `总充值 ${this.manager.formatMoney(boss.totalRecharge)}`;
            const meta = row.querySelector('small');
            if (meta.dataset.summary !== balance + total) {
                meta.dataset.summary = balance + total;
                meta.innerHTML = `<span>${balance}</span> <span>${total}</span>`;
            }
            button.title = name + ' · ' + balance + ' · ' + total;
        });
        this.drawn = { matches:this.matches, head:this.manager.head, limit:this.limit, current };
    }

    refresh() {
        showValue('boss-count', this.manager.getBossCount());
        this.filter();
        const boss = this.manager.currentBoss && this.manager.findBossByName(this.manager.currentBoss);
        const wide = boss && (boss.name.length > 12 || boss.coHolder.length > 18 ||
            boss.totalRecharge >= 10000 || boss.remaining >= 10000);
        $('current-boss-info').classList.toggle('wide', Boolean(wide));
        showValue('current-name', boss?.name || '未选择老板');
        showValue('current-holder', boss?.coHolder || '—');
        this.app.orders.warn();
        this.app.sharing.labelOwner(boss?.name);
        for (const [id, key] of [['current-balance', 'remaining'], ['current-total', 'totalRecharge']]) {
            showValue(id, boss ? '¥ ' + this.manager.formatMoney(boss[key]) : '—');
        }
    }

    filter() {
        const keyword = $('boss-search').value;
        if (keyword !== this.keyword || this.searchVersion !== this.manager.searchVersion) {
            this.matches = this.manager.searchBosses(keyword);
            this.keyword = keyword;
            this.searchVersion = this.manager.searchVersion;
        }
        this.drawRows();
        showValue('boss-stats', `搜索到 ${this.matches.length} 位老板`);
        $('boss-list').hidden = !this.matches.length;
        const empty = $('empty-list');
        empty.hidden = this.matches.length > 0;
        if (!this.matches.length) {
            empty.querySelector('strong').textContent = this.manager.getBossCount() ? '未找到匹配的老板' : '还没有老板';
            empty.querySelector('p').textContent = this.manager.getBossCount() ? '换个关键词试试' : '输入姓名，添加第一位老板';
        }
    }

    select(name) {
        const boss = this.manager.selectBoss(name);
        if (!boss) return;
        const keyword = $('boss-search').value;
        if (keyword) {
            const matches = this.keyword === keyword && this.searchVersion === this.manager.searchVersion
                ? this.matches : this.manager.searchBosses(keyword);
            if (!matches.includes(name)) $('boss-search').value = '';
        }
        $('co-holder').value = boss.coHolder;
        this.refresh();
        this.app.live.select();
        if (this.narrow.matches) {
            if ($('boss-management-content').contains(document.activeElement)) $('boss-management-title').focus({ preventScroll: true });
            this.expand(false);
        }
        notify(`已选择老板: ${name}`);
    }

    edit(name) {
        const boss = this.manager.findBossByName(name);
        if (!boss) return;
        $('edit-boss-name').value = boss.name;
        $('edit-boss-coholder').value = boss.coHolder;
        $('edit-boss-initial-balance').value = '';
        $('edit-boss-notes').value = boss.notes;
        this.editing = name;
        openDialog('edit-boss-modal', 'edit-boss-name');
    }

    async saveEdit() {
        const name = $('edit-boss-name').value.trim();
        if (!name) return notify('老板姓名不能为空', true);
        const result = await this.manager.updateBoss(this.editing, {
            name, coHolder: $('edit-boss-coholder').value.trim(),
            initialBalance: $('edit-boss-initial-balance').value || undefined,
            notes: $('edit-boss-notes').value.trim()
        });
        if (!result.success) return notify(result.message, true);
        closeDialog();
        this.refresh();
        if (this.manager.currentBoss === result.boss.name) {
            $('co-holder').value = result.boss.coHolder;
            this.app.live.select();
        }
        notify(result.message);
    }

    confirmDelete(name) {
        confirmAction(`确定要删除老板 "${name}" 吗？本机仅保留最近删除的一位，下一次删除或导入将替换恢复记录。`, async () => {
            const selected = this.manager.currentBoss === name;
            const result = await this.manager.deleteBoss(name);
            if (!result.success) return notify(result.message, true);
            if (selected) {
                $('co-holder').value = '🈚️';
                $('exchange-coin').value = $('vip-note').value = '';
                this.app.orders.clear();
            }
            this.refresh();
            $('boss-search').focus({ preventScroll: true });
            notify(result.message);
        });
    }

    showHistory() {
        const boss = this.manager.currentBoss && this.manager.findBossByName(this.manager.currentBoss);
        if (!boss) return notify('请先选择一位老板', true);
        const content = $('history-content');
        const version = this.manager.head.version;
        let end = boss.count;
        content.innerHTML = `<h3>${escapeHTML(boss.name)} 的交易记录</h3>
            <p>总记录数: ${end}</p><div class="history-list"></div>
            ${end ? '<button id="more-history">加载更多</button>' : '<p class="empty">暂无记录</p>'}`;
        openDialog('history-modal');
        if (!end) return;
        const more = $('more-history');
        let loading = false;
        const append = async () => {
            if (loading || !end) return;
            loading = true;
            more.disabled = true;
            try {
                const start = Math.max(0, end - 60);
                const records = await this.manager.store.history(version, boss, start, end);
                if (!more.isConnected) return;
                const html = records.reverse().map(record => {
                    const plus = record.type === '充值';
                    const balance = record.before !== undefined && record.after !== undefined
                        ? `<small>余额: ${this.manager.formatMoney(record.before)} → ${this.manager.formatMoney(record.after)}</small>` : '';
                    return `<div class="history-item">
                        <div><strong>${escapeHTML(record.type)}</strong> - ${escapeHTML(record.note || record.project || '')}
                        <small>${escapeHTML(record.timestamp)}</small>${balance}</div>
                        <b class="${plus ? 'credit' : 'debit'}">${plus ? '+' : '-'}${this.manager.formatMoney(record.amount)}</b>
                    </div>`;
                });
                content.querySelector('.history-list').insertAdjacentHTML('beforeend', html.join(''));
                end = start;
                if (!end) {
                    more.hidden = true;
                    this.observer?.disconnect();
                }
            } catch (error) {
                if (more.isConnected) {
                    this.observer?.disconnect();
                    reportFailure(error);
                }
            } finally {
                loading = false;
                more.disabled = false;
            }
        };
        more.onclick = append;
        append();
        if (end && 'IntersectionObserver' in window) {
            this.observer = new IntersectionObserver(entries => {
                if (more.isConnected && entries.some(e => e.isIntersecting)) append();
            }, { root: content, rootMargin: '200px' });
            this.observer.observe(more);
        }
    }
}
