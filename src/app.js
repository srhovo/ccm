class ClubCardApp {
    constructor() {
        initDialogs();
        this.manager = new BossManager();
        this.directory = new Directory(this);
        this.orders = new Orders(this);
        this.schemes = new SchemeEditor(this.manager, () => this.orders.render());
        this.backup = new Backup(this);
        this.renderClub();
        this.directory.refresh();
        this.bindEvents();
        if (this.manager.dataWarnings.length) {
            $('storage-state').textContent = this.manager.dataWarnings[0];
            notify(this.manager.dataWarnings[0], true);
        }
    }

    bindEvents() {
        const manager = this.manager;
        bind({
            'club-btn': () => openDialog('club-modal'),
            'lock-btn': () => {
                const locked = manager.toggleLock();
                this.renderClub();
                if (manager.lastSaveError) return notify('保存失败，锁定状态未更改', true);
                notify(locked ? '俱乐部名称已锁定' : '俱乐部名称已解锁');
            },
            'copy-and-consume-btn': () => this.copyAndConsume(),
            'copy-only': async () => {
                const copied = await this.copyCardToClipboard();
                notify(copied ? '模板已复制，未扣款' : '复制失败，请手动复制模板', !copied);
            },
            'recharge-btn': () => this.recharge(),
            'update-info-btn': () => this.updateBossInfo(),
            'clear-all-inputs-btn': () => {
                this.orders.clear();
                $('vip-note').value = $('exchange-coin').value = '';
                notify('已清除所有消费/充值输入框内容');
            }
        });
        on('club-name', 'change', e => {
            manager.updateClubName(e.target.value);
            this.renderClub();
            if (manager.lastSaveError) return notify('保存失败，名称未更改', true);
            notify('俱乐部名称已更新');
        });
        on('club-name', 'keydown', e => {
            if (e.key === 'Enter' && !e.isComposing) e.target.blur();
        });
        on('auto-lock', 'change', e => {
            const saved = manager.setAutoLock(e.target.checked);
            this.renderClub();
            if (!saved) return notify('保存失败，设置未更改', true);
            notify(e.target.checked ? '已启用启动时自动锁定' : '已禁用启动时自动锁定');
        });
    }

    renderClub() {
        const { locked, clubName, autoLock } = this.manager.config;
        $('club-name').value = $('club-label').textContent = clubName;
        $('club-name').disabled = locked;
        $('auto-lock').checked = autoLock;
        renderLock('lock-btn', locked);
    }

    selectBoss(name) { this.directory.select(name); }

    recharge() {
        if (!this.manager.currentBoss) return notify('请先选择一位老板', true);
        const input = $('operation-amount');
        const amount = this.manager.parseMoney(input.value);
        if (amount === null) return notify('请输入有效的金额', true);
        if (!this.manager.recharge(amount, $('vip-note').value)) return notify('充值失败', true);
        this.directory.refresh();
        this.generateCard('recharge');
        input.value = '';
        this.orders.warn();
        notify(`充值成功: ${amount}元，模板已生成`);
    }

    updateBossInfo() {
        if (!this.manager.currentBoss) return notify('请先选择一位老板', true);
        if (!this.manager.updateBossInfo($('co-holder').value, $('vip-note').value)) {
            return notify('保存失败，老板信息未修改', true);
        }
        this.directory.refresh();
        this.generateCard();
        notify('老板信息已更新');
    }

    // Commit once, render the receipt while inputs still exist, then clear
    // synchronously. Clipboard permission or latency cannot repeat a debit.
    async copyAndConsume() {
        const result = this.manager.consume({
            amount: $('operation-amount').value,
            project: $('operation-project').value,
            note: $('vip-note').value
        });
        if (!result.success) return notify(result.message, true);
        this.generateCard();
        const pending = this.copyCardToClipboard();
        $('vip-note').value = '';
        this.orders.clear();
        this.directory.refresh();
        const copied = await pending;
        notify(copied ? `扣款成功并已复制: ${result.message}` : '扣款成功，但复制失败，请手动复制模板', !copied);
    }

    generateCard(mode = '') {
        const { config, currentBoss, bosses, currentProjects } = this.manager;
        if (!currentBoss) return notify('请先选择一位老板', true);
        const manual = $('operation-project').value;
        let projectText = '';
        if (mode !== 'recharge') {
            projectText = currentProjects.length
                ? this.manager.generateMultiProjectText(currentProjects)
                : (manual ? '\n' + manual : '');
        }
        const receipt = $('card-content');
        receipt.textContent = formatCard({
            boss: bosses[currentBoss], clubName: config.clubName, mode,
            amountInput: $('operation-amount').value, vipNoteInput: $('vip-note').value,
            exchangeCoinInput: $('exchange-coin').value, projectText, now: new Date()
        });
        receipt.scrollTop = 0;
        $('preview-state').textContent = '最近生成 · ' + currentBoss;
        $('copy-only').disabled = false;
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            receipt.animate?.([{ opacity: 0.5, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], 190);
        }
    }

    copyCardToClipboard() { return copyText($('card-content').textContent); }
}

window.app = new ClubCardApp();
