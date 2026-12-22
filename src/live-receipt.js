// One read-only view of current inputs. Only present() creates a sendable receipt.
// A committed receipt remains visible until the next explicit input or selection.
class LiveReceipt {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        for (const id of ['operation-amount', 'operation-project', 'vip-note', 'exchange-coin', 'co-holder', 'club-name']) {
            on(id, 'input', () => {
                if (id !== 'club-name') this.preferred = null;
                this.sync();
            });
        }
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && this.app.sharing.live) this.sync();
        });
        window.addEventListener('pageshow', () => {
            if (this.app.sharing.live) this.sync();
        });
    }

    hold() {
        clearTimeout(this.timer);
        this.timer = null;
        this.preferred = null;
    }

    select(accountId = null) {
        this.preferred = accountId;
        this.sync();
    }

    sync() {
        const { manager:m, app } = this;
        const selected = m.currentBoss ? m.findBossByName(m.currentBoss) : null;
        const projects = m.currentProjects;
        const input = $('operation-project').value;
        const amount = $('operation-amount').value;
        const now = new Date();
        const clubName = m.normalizeText($('club-name').value, 120) || m.defaultConfig.clubName;
        const groups = app.work.home.groups;
        const preferred = this.preferred ?? selected?.id;
        // Home notes and coins must never be presented as batch extras.
        const manual = $('vip-note').value || $('exchange-coin').value ||
            (selected && $('co-holder').value !== selected.coHolder);
        const homeEmpty = !projects.length && !input.trim() && !amount && !manual;
        const batch = m.batch && (this.preferred != null || homeEmpty);
        let group = batch && groups.get('account-' + preferred);
        if (batch && !group && !selected && homeEmpty) {
            for (const candidate of groups.values()) {
                if (!candidate.receipt && candidate.account) { group = candidate; break; }
            }
        }
        let data, caption;
        if (group?.account) {
            data = batchReceipt(m, group, now, clubName);
            caption = group.problem ? '分单待核对 · ' + group.problem : '分单预览 · ' + data.name + ' · 未扣款';
        } else {
            const wrong = projects.length && app.orders.wrongAccount();
            const projectText = wrong ? '' : projects.length ? m.previewProjects(projects)
                : input ? '\n' + input : '';
            const mode = !projectText && amount && !wrong ? 'recharge' : 'consume';
            const value = projects.length ? m.getCurrentProjectsTotal() : m.parseMoney(amount);
            const boss = { ...selected, name:selected?.name || '', coHolder:$('co-holder').value };
            caption = '实时预览 · 未记账';
            if (wrong) caption = '待扣项目与当前老板不符';
            else if (!projects.length && amount && !value) caption = '金额无效 · 未入账';
            else if (selected && value && mode === 'recharge') {
                const total = m.roundMoney(selected.totalRecharge + value);
                const balance = m.roundMoney(selected.remaining + value);
                if (total <= 1e12 && balance <= 1e12) {
                    boss.totalRecharge = total;
                    boss.remaining = balance;
                    caption = '充值预览 · 未入账';
                } else caption = '充值金额超出范围 · 未入账';
            } else if (selected && value && projectText) {
                if (selected.remaining >= value) {
                    boss.remaining = m.roundMoney(selected.remaining - value);
                    caption = '消费预览 · 未扣款';
                } else caption = '余额不足 · 未扣款';
            }
            data = makeReceipt({
                boss, clubName, mode, amountInput:wrong ? '' : amount, projectText,
                vipNoteInput:$('vip-note').value, exchangeCoinInput:$('exchange-coin').value, now
            });
        }
        app.sharing.preview(data, caption, selected?.name);
        if (!this.timer) this.tick();
    }

    tick() {
        this.timer = setTimeout(() => {
            this.timer = null;
            if (this.app.sharing.live && !document.hidden) this.sync();
        }, 60030 - Date.now() % 60000);
    }
}
