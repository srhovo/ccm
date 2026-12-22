// The home page and the detailed workbench operate on the same batch.
// Rows carry a stable group key, never the index of the currently selected VIP.
class OrderPanel {
    constructor(work) {
        this.work = work;
        this.manager = work.manager;
        const details = () => work.open();
        bind({
            'home-debits': event => this.choose(event),
            'show-batch': details,
            'home-end': () => work.end(),
            'home-more': details,
            'home-pay': () => this.settle(work.mode),
            'home-modes': event => {
                const mode = event.target.closest('[data-calculator]')?.dataset.calculator;
                if (mode) this.settle(mode);
            },
            'home-team': () => work.copy(this.totals.teamText, '团抽')
        });
        on('operation-project', 'input', () => this.manual());
    }

    manual() {
        const batch = !!this.work.ledger.current;
        const useBatch = batch && !this.manager.currentProjects.length &&
            !$('operation-amount').value && !$('operation-project').value.trim();
        if (this.hasBatch === batch && this.useBatch === useBatch) return;
        this.hasBatch = batch;
        this.useBatch = useBatch;
        $('copy-and-consume-btn').hidden = useBatch;
        $('show-batch').hidden = !useBatch;
        $('clear-all-inputs-btn').lastChild.textContent = batch ? '清空输入' : '全部清除';
        const choice = $('output-choice');
        const target = batch ? $('home-output') : $('manual-actions').parentElement;
        if (choice.parentElement !== target) target.insertBefore(choice, batch ? null : $('manual-actions'));
    }

    render() {
        const batch = this.work.ledger.current;
        if (this.head === this.manager.head && this.batch === batch &&
            this.single === this.work.singleOrders && this.singlePaid === this.work.singlePaid) {
            return this.manual();
        }
        this.single = this.work.singleOrders;
        this.singlePaid = this.work.singlePaid;
        this.batch = batch;
        this.head = this.manager.head;
        const currentOrders = this.orders;
        const currentTotals = this.totals;
        this.orders = null;
        this.groups = new Map();
        this.manual();
        $('home-end').hidden = true;
        const single = this.work.singleOrders;
        const caption = $('home-pay-info');
        const copy = $('home-team');
        copy.hidden = true;
        this.totals = null;
        $('single-settlement').hidden = !batch || !single.length;
        if (batch) {
            try { checkBatch(batch, this.manager); }
            catch {
                $('work-status').textContent = '分单数据异常，请核对历史记录';
                caption.textContent = '请先核对当前批次';
                this.renderRows();
                return;
            }
            const groups = batchGroups(batch, this.manager);
            $('home-end').hidden = false;
            for (const group of groups) this.groups.set(group.key, group);
            const pending = groups.filter(g => !g.receipt);
            const people = new Set(batch.orders.map(o => o.paiDan).filter(Boolean));
            const source = people.size === 1 ? '派单 ' + [...people][0] + ' · ' : '';
            const status = pending.length ? '待扣 ' + debitTotal(pending) : '已全部扣款';
            $('work-status').textContent = source + `本批 ${batch.orders.length} 单 · ${status}`;
        } else {
            $('work-status').textContent = '粘贴订单后按老板分别扣款';
        }
        this.renderRows();
        const orders = batch?.orders || single;
        if (!orders.length) {
            caption.textContent = '粘贴后自动汇总陪陪到手与团抽';
            return;
        }
        this.orders = orders;
        const data = this.totals = currentOrders === orders && currentTotals ? currentTotals : settlementFor(orders);
        const pay = data.issues.length ? '到手待核对' : `${data.people.length} 人到手 ¥${payText(data.pay)}`;
        const team = data.teamReady ? '团抽 ¥' + payText(data.fee) : '团抽待补';
        const label = batch ? '本批' : this.work.singlePaid ? '上次' : '当前';
        caption.innerHTML = `${label} ${orders.length} 单 · <span>${pay}</span> <span>${team}</span>`;
        copy.hidden = !data.teamReady;
    }

    renderRows() {
        const entries = [...this.groups.values()];
        const image = this.work.app.sharing.format === 'image';
        const debit = image && !supportsPngCopy() ? '扣款并预览' : '复制并扣款';
        const retry = image ? '复制图片' : '复制文字';
        const limit = 4;
        $('home-note').hidden = !entries.some(g => !g.receipt && g.account);
        const html = entries.slice(0, limit).map(g => {
            const paid = !!g.receipt;
            const title = escapeHTML(g.name);
            const action = paid ? retry : g.problem ? (g.account ? '去核对' : '去匹配') : debit;
            const details = paid ? '已扣款 · 查看回执' : g.problem ||
                `${g.orders.length} 单 · 扣后 ¥${this.manager.formatMoney(g.account.remaining - g.amount)}`;
            return `<div class="home-group" data-owner-key="${g.key}">
                <button class="home-info" aria-label="${title} 分单详情" data-info>
                    <span><strong>${title}</strong> <b>${debitTotal([g])}</b></span>
                    <small class="${g.problem ? 'danger' : paid ? 'settled' : ''}">${escapeHTML(details)}</small>
                </button>
                <button class="${paid ? 'mint' : g.problem ? 'peach' : 'primary'}" data-home-action
                    aria-label="${title} ${action}">${action}</button>
            </div>`;
        }).join('');
        if (html !== this.lastRows) {
            this.lastRows = html;
            $('home-debits').innerHTML = html;
        }
        $('home-more').hidden = entries.length <= limit;
        $('home-more').textContent = '查看全部 ' + entries.length + ' 组并搜索';
    }

    choose(event) {
        const row = event.target.closest('[data-owner-key]');
        if (!row || this.manager.busy) return;
        if (this.batch !== this.work.ledger.current || this.head !== this.manager.head) {
            this.render();
            return notify('账本有更新，请核对后再操作', true);
        }
        const group = this.groups.get(row.dataset.ownerKey);
        if (!group) return;
        if (event.target.closest('[data-info]') || group.problem) {
            if (!group.receipt && group.account) this.work.app.live.select(group.account.id);
            this.work.open();
            const details = $('debit-groups').querySelector(`details[data-key="${group.key}"]`);
            details.open = true;
            details.parentElement.scrollIntoView({ block: 'nearest' });
            return;
        }
        if (group.receipt) return this.work.copyReceipt(group.receipt);
        return this.work.charge(group.key, this.batch);
    }

    settle(mode) {
        this.work.mode = mode;
        if (this.batch) return this.work.open(null, 'pay');
        this.work.open(this.work.singleOrders, 'pay');
    }
}
