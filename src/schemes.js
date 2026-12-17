class SchemeEditor {
    constructor(manager, onChange) {
        this.manager = manager;
        this.onChange = onChange;
        const sequence = manager.defaultConfig.separatorSettings.multipleSeparators;
        this.presets('single', sequence.map(item => [item, item]));
        this.presets('multiple', [
            ['默认序列', sequence.join(' ')], ['彩虹序列', '❤️ 🧡 💛 💚 💙 💜'], ['星星序列', '⭐ 🌟 ✨ ⚡ 💫']
        ]);
        bind({
            'open-separator-settings-btn': () => {
                this.editing = null;
                this.render();
                openDialog('separator-settings-modal');
            },
            'separator-lock-btn': async () => {
                const locked = await manager.toggleSeparatorLock();
                this.render();
                notify(locked ? '分隔符号设置已锁定' : '分隔符号设置已解锁');
            },
            'save-separator-btn': () => this.save(),
            'clear-separators-btn': () => confirmAction('确定要清空所有分隔符号方案吗？默认方案将保留。', async () => {
                if (!await manager.clearSchemes()) return notify('保存失败，方案库未清空', true);
                this.editing = null;
                this.render();
                notify('分隔符号方案库已清空（默认方案已保留）');
            }, { label: '确定清空' })
        });
        for (const mode of ['single', 'multiple']) {
            const input = this.input(mode);
            on('separator-mode-' + mode, 'click', () => this.change(mode, input.value));
            on(input.id, 'change', () => this.change(mode, input.value, false));
        }
        on('separator-cards-container', 'click', e => this.handleCard(e));
        on('separator-settings-modal', 'dismiss', () => this.onChange());
        this.render();
    }

    get settings() { return this.manager.config.separatorSettings; }

    input(mode) { return $(mode === 'single' ? 'single-separator' : 'multiple-separators'); }

    presets(mode, items) {
        const list = $(mode + '-separator-presets');
        for (const [label, value] of items) {
            const button = document.createElement('button');
            button.className = 'separator-preset';
            button.textContent = label;
            button.dataset.separator = value;
            list.append(button);
        }
        list.onclick = handled(e => {
            const preset = e.target.closest('[data-separator]');
            if (preset) return this.change(mode, preset.dataset.separator);
        });
    }

    async change(mode, value, refresh = true) {
        if (!await this.manager.updateSeparatorSettings(mode, value)) {
            this.render();
            return notify('分隔符号设置已锁定或保存失败', true);
        }
        // Preserve the hidden mode's value when toggling between inputs.
        if (refresh) this.render();
        if (!$('separator-settings-modal').open) this.onChange();
        notify(mode === 'single' ? '统一分隔表情包已更新' : '逐个分隔表情包已更新');
    }

    render() {
        const { mode, singleSeparator, multipleSeparators, locked, separatorSchemes, currentSchemeId } = this.settings;
        this.input(mode).value = mode === 'single' ? singleSeparator : multipleSeparators.join(' ');
        for (const value of ['single', 'multiple']) {
            $(value + '-separator-mode').hidden = value !== mode;
            $('separator-mode-' + value).setAttribute('aria-pressed', String(value === mode));
        }
        renderLock('separator-lock-btn', locked);
        $('save-separator-btn').textContent = this.editing ? '保存修改' : '保存当前方案';
        const list = $('separator-cards-container');
        list.innerHTML = separatorSchemes.map((scheme, i) => {
            const description = scheme.mode === 'single'
                ? '统一: ' + scheme.singleSeparator : '逐个: ' + scheme.multipleSeparators.join(' ');
            const active = currentSchemeId === scheme.id;
            const name = escapeHTML(scheme.name);
            return `<div class="separator-card" data-index="${i}">
                <button class="choose-scheme" aria-pressed="${active}">
                    <strong>${name}${scheme.isDefault ? ' (默认)' : ''}</strong>
                    <small>${escapeHTML(description)}</small>
                    ${scheme.timestamp ? '<small>' + escapeHTML(scheme.timestamp) + '</small>' : ''}
                </button>
                ${scheme.isDefault ? '' : `
                    <button class="separator-card-edit" aria-label="编辑 ${name}">${icon('edit')}</button>
                    <button class="separator-card-delete" aria-label="删除 ${name}">${icon('trash')}</button>`}
            </div>`;
        }).join('');
        this.disableControls(locked || this.loading);
    }

    disableControls(locked) {
        const controls = $('separator-settings-modal').querySelectorAll('input, button:not([data-close]):not(#separator-lock-btn)');
        controls.forEach(button => { button.disabled = locked; });
    }

    async handleCard(e) {
        const row = e.target.closest('.separator-card');
        if (!row || this.settings.locked) return;
        const scheme = this.settings.separatorSchemes[row.dataset.index];
        if (e.target.closest('.separator-card-delete')) {
            return confirmAction(`确定要删除方案 "${scheme.name}" 吗？`, async () => {
                if (!await this.manager.deleteSeparatorScheme(scheme.id)) return notify('方案删除失败', true);
                if (this.editing === scheme.id) this.editing = null;
                this.render();
            });
        }
        // A delayed configuration commit must not overwrite a new draft or
        // let the save action target the previously selected scheme.
        this.loading = true;
        this.disableControls(true);
        try {
            if (!await this.manager.applySeparatorScheme(scheme.id)) return notify('方案载入失败', true);
            this.editing = e.target.closest('.separator-card-edit') ? scheme.id : null;
        } finally {
            this.loading = false;
            this.render();
        }
        if (this.editing === scheme.id && $('separator-settings-modal').open) {
            this.input(scheme.mode).focus();
            notify(`已载入方案 "${scheme.name}"，修改后点击保存`);
        }
    }

    save() {
        const { mode, locked, separatorSchemes } = this.settings;
        if (locked) return;
        const single = this.input('single').value;
        const multiple = mode === 'multiple' ? this.input(mode).value.split(' ').filter(s => s.trim()) : [];
        const editing = separatorSchemes.find(s => s.id === this.editing);
        const value = editing?.name || (mode === 'single' ? '统一' : '逐个') + '表情包方案';
        confirmAction(editing ? '请输入修改后的方案名称' : '请输入方案名称', async name => {
            const saved = editing
                ? await this.manager.updateSeparatorScheme(editing.id, name, mode, single, multiple)
                : await this.manager.addSeparatorScheme(name, mode, single, multiple);
            if (!saved) return notify('方案保存失败', true);
            this.editing = null;
            this.render();
            notify(`分隔符号方案 "${name.trim()}" 已${editing ? '更新' : '保存'}`);
        }, { value, label: '保存' });
    }
}
