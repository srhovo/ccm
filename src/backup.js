class Backup {
    constructor(app) {
        this.app = app;
        this.manager = app.manager;
        this.version = 0;
        bind({
            'export-data-btn': () => this.showExportModal(),
            'copy-export-data-btn': () => this.copyExportData(),
            'download-export-file-btn': () => this.downloadExportFile(),
            'import-data-btn': () => this.showImportModal(),
            'confirm-import-btn': () => this.importData()
        });
        on('import-file-input', 'change', e => this.handleImportFileSelection(e.target.files[0]));
        on('import-data', 'input', () => {
            this.version++;
            this.resetImportFileState();
            this.refreshImportValidation();
        });
        on('import-modal', 'dismiss', () => {
            this.version++;
            this.resetImportFileState();
            $('import-data').value = '';
            this.setImportValidateState('idle', '等待数据');
        });
        on('export-modal', 'dismiss', () => { $('export-data-preview').value = ''; });
    }

    getExportFileName() {
        const date = new Date().toISOString().slice(0, 10);
        return `CCM备份_${date}.json`;
    }

    showExportModal() {
        const preview = $('export-data-preview');
        preview.value = this.manager.exportData();
        this.renderExportSummary(preview.value);
        openDialog('export-modal');
    }

    renderExportSummary(data) {
        const el = $('export-summary-text');
        if (!el) return;
        const stats = this.manager.getDataStats();
        const bytes = new Blob([data || '']).size;
        const sizeText = bytes >= 1024 * 1024
            ? `${(bytes / 1024 / 1024).toFixed(2)} MB`
            : `${(bytes / 1024).toFixed(1)} KB`;
        const dateText = new Date().toLocaleString('zh-CN');
        el.textContent = `共 ${stats.bossCount} 位老板、${stats.recordCount} 条记录，约 ${sizeText}。导出时间 ${dateText}。`;
    }

    renderImportSummary() {
        const el = $('import-summary-text');
        if (!el) return;
        const stats = this.manager.getDataStats();
        el.innerHTML = `导入会<strong>整体替换</strong>当前全部数据。当前共有 ${stats.bossCount} 位老板、${stats.recordCount} 条记录。`;
    }

    setImportValidateState(state, text) {
        const pill = $('import-validate-pill');
        pill.className = 'is-' + state;
        pill.textContent = text;
        $('confirm-import-btn').disabled = state !== 'ok';
    }

    refreshImportValidation() {
        const raw = $('import-data').value;
        if (!raw.trim()) {
            this.setImportValidateState('idle', '等待数据');
            return;
        }
        const result = this.manager.validateImportPayload(raw);
        if (result.truncated) {
            this.setImportValidateState('ok', `共 ${result.truncated} 位老板超出记录上限，导入时每位只保留前 5,000 条。可导入 ${result.bossCount} 位老板 / ${result.recordCount} 条记录`);
            $('import-validate-pill').className = 'warning';
        } else if (result.ok) {
            this.setImportValidateState('ok', `可导入 ${result.bossCount} 位老板 / ${result.recordCount} 条记录`);
        } else {
            this.setImportValidateState('error', result.message);
        }
    }

    async copyExportData() {
        const data = $('export-data-preview').value || this.manager.exportData();
        const copied = await copyText(data);
        if ($('export-modal').open) notify(copied ? '备份数据已复制' : '复制失败，请手动选择文本复制', !copied);
        return copied;
    }

    downloadExportFile() {
        const data = $('export-data-preview').value || this.manager.exportData();
        const blob = new Blob(['\uFEFF', data], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = this.getExportFileName();
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 0);
        notify('JSON备份文件已下载');
    }

    resetImportFileState() {
        const input = $('import-file-input');
        const name = $('import-file-name');
        if (input) input.value = '';
        if (name) {
            name.textContent = '尚未选择文件';
            name.classList.remove('loaded');
        }
    }

    showImportModal() {
        this.resetImportFileState();
        $('import-data').value = '';
        this.renderImportSummary();
        this.setImportValidateState('idle', '等待数据');
        openDialog('import-modal');
    }

    readTextFile(file) {
        if (file && typeof file.text === 'function') return file.text();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error || new Error('文件读取失败'));
            reader.readAsText(file, 'utf-8');
        });
    }

    async handleImportFileSelection(file) {
        const version = ++this.version;
        const fileName = $('import-file-name');
        if (!file) {
            this.resetImportFileState();
            return;
        }
        $('import-data').value = '';
        this.setImportValidateState('idle', '等待数据');
        const normalizedName = String(file.name || '').trim();
        const lowerName = normalizedName.toLowerCase();
        const acceptedType = !file.type || ['application/json', 'text/json', 'text/plain'].includes(file.type);
        if ((!lowerName.endsWith('.json') && !lowerName.endsWith('.txt')) || !acceptedType) {
            this.resetImportFileState();
            notify('请选择 JSON 备份文件', true);
            return;
        }
        if (!Number.isFinite(file.size) || file.size <= 0 || file.size > 5 * 1024 * 1024) {
            this.resetImportFileState();
            notify('备份文件必须大于0且不超过5MB', true);
            return;
        }
        this.setImportValidateState('idle', '正在读取文件…');
        try {
            const content = (await this.readTextFile(file)).replace(/^\uFEFF/, '');
            if (version !== this.version) return;
            if (!content.trim()) throw new Error('文件内容为空');
            $('import-data').value = content;
            fileName.textContent = `已读取：${normalizedName}`;
            fileName.classList.add('loaded');
            this.refreshImportValidation();
        } catch (error) {
            if (version !== this.version) return;
            this.resetImportFileState();
            $('import-data').value = '';
            this.refreshImportValidation();
            notify(`文件读取失败：${error.message || '格式无效'}`, true);
        }
    }

    importData() {
        const manager = this.manager;
        if (!manager.importData($('import-data').value)) {
            this.refreshImportValidation();
            return notify('数据导入失败：' + manager.lastImportError, true);
        }
        closeDialog();
        this.app.renderClub();
        $('boss-search').value = '';
        this.app.directory.refresh();
        this.app.directory.expand(true);
        this.app.orders.render();
        const { bossCount, recordCount } = manager.getDataStats();
        notify(`数据导入成功：${bossCount} 位老板 / ${recordCount} 条记录`);
    }
}
