class CardData {
    constructor() {
        this.bosses = Object.create(null);
        this.directoryVersion = 0;
        this.searchVersion = 0;
        this.currentBoss = null;
        this.lastImportError = '';
        this.config = {
            clubName: "𝑺𝒆𝒆·𝑪𝑳𝑼𝑩",
            autoLock: false,
            locked: false,
            separatorSettings: {
                mode: "single",
                singleSeparator: "🪻",
                multipleSeparators: ["🪻", "🌻", "🌼", "🍄", "🍁", "🍃", "🌱", "🎄"],
                locked: false,
                separatorSchemes: [{
                    id: "default",
                    name: "默认方案",
                    mode: "single",
                    singleSeparator: "🪻",
                    multipleSeparators: ["🪻", "🌻", "🌼", "🍄", "🍁", "🍃", "🌱", "🎄"],
                    isDefault: true
                }],
                currentSchemeId: "default"
            }
        };
        this.defaultConfig = this.cloneData(this.config);
        this.pendingSettings = Promise.resolve();
        this.busy = false;
    }

    cloneData(value) {
        return JSON.parse(JSON.stringify(value));
    }

    isPlainObject(value) {
        return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
    }

    normalizeText(value, maxLength = 500, trim = true) {
        const text = value === null || value === undefined ? '' : String(value);
        const normalized = trim ? text.trim() : text;
        return normalized.slice(0, maxLength);
    }

    roundMoney(value) {
        const number = Number(value);
        if (!Number.isFinite(number)) return null;
        return Math.round((number + Number.EPSILON) * 100) / 100;
    }

    parseMoney(value, options = {}) {
        const { allowZero = false, allowNegative = false } = options;
        if (typeof value === 'string' && !value.trim()) return null;
        const rounded = this.roundMoney(value);
        if (rounded === null || Math.abs(rounded) > 1e12) return null;
        if (!allowNegative && rounded < 0) return null;
        if (!allowZero && rounded === 0) return null;
        return rounded;
    }

    formatMoney(value, digits = 2) {
        const normalized = this.parseMoney(value, { allowZero: true });
        return (normalized === null ? 0 : normalized).toFixed(digits);
    }

    normalizeSeparatorScheme(raw, fallback = null, strict = false) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('分隔符方案格式无效');
            return fallback ? this.cloneData(fallback) : null;
        }
        const mode = raw.mode === 'multiple' ? 'multiple' : (raw.mode === 'single' ? 'single' : fallback?.mode || 'single');
        if (strict && raw.mode !== undefined && !['single', 'multiple'].includes(raw.mode)) throw new Error('分隔符方案模式无效');
        const id = this.normalizeText(raw.id || fallback?.id || `scheme_${Date.now()}`, 80);
        const name = this.normalizeText(raw.name || fallback?.name || '未命名方案', 80);
        const singleSeparator = this.normalizeText(raw.singleSeparator || fallback?.singleSeparator || '🪻', 20, false) || '🪻';
        const sourceSeparators = Array.isArray(raw.multipleSeparators) ? raw.multipleSeparators : (fallback?.multipleSeparators || ['🪻']);
        if (strict && raw.multipleSeparators !== undefined && !Array.isArray(raw.multipleSeparators)) throw new Error('逐个分隔符格式无效');
        const multipleSeparators = sourceSeparators.map(item => this.normalizeText(item, 20, false)).filter(Boolean).slice(0, 50);
        return {
            id,
            name,
            mode,
            singleSeparator,
            multipleSeparators: multipleSeparators.length ? multipleSeparators : ['🪻'],
            isDefault: Boolean(raw.isDefault || fallback?.isDefault),
            ...(raw.timestamp || fallback?.timestamp ? { timestamp: this.normalizeText(raw.timestamp || fallback.timestamp, 80) } : {})
        };
    }

    normalizeSeparatorSettings(raw, strict = false) {
        const fallback = this.cloneData(this.defaultConfig.separatorSettings);
        if (raw === undefined || raw === null) return fallback;
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('分隔符设置格式无效');
            return fallback;
        }
        const result = { ...fallback };
        if (raw.mode !== undefined) {
            if (!['single', 'multiple'].includes(raw.mode)) {
                if (strict) throw new Error('分隔符模式无效');
            } else result.mode = raw.mode;
        }
        if (raw.singleSeparator !== undefined) result.singleSeparator = this.normalizeText(raw.singleSeparator, 20, false) || fallback.singleSeparator;
        if (raw.multipleSeparators !== undefined) {
            if (!Array.isArray(raw.multipleSeparators)) {
                if (strict) throw new Error('逐个分隔符格式无效');
            } else {
                const list = raw.multipleSeparators.map(item => this.normalizeText(item, 20, false)).filter(Boolean).slice(0, 50);
                result.multipleSeparators = list.length ? list : fallback.multipleSeparators;
            }
        }
        if (raw.locked !== undefined) result.locked = Boolean(raw.locked);
        if (raw.separatorSchemes !== undefined) {
            if (!Array.isArray(raw.separatorSchemes)) {
                if (strict) throw new Error('分隔符方案库格式无效');
            } else {
                const schemes = [];
                const ids = new Set();
                raw.separatorSchemes.forEach(item => {
                    const normalized = this.normalizeSeparatorScheme(item, null, strict);
                    if (normalized && !ids.has(normalized.id)) {
                        ids.add(normalized.id);
                        schemes.push(normalized);
                    }
                });
                result.separatorSchemes = schemes;
            }
        }
        if (!result.separatorSchemes.some(item => item.id === 'default')) {
            result.separatorSchemes.unshift(fallback.separatorSchemes[0]);
        }
        const requestedId = this.normalizeText(raw.currentSchemeId || result.currentSchemeId, 80);
        result.currentSchemeId = result.separatorSchemes.some(item => item.id === requestedId) ? requestedId : 'default';
        return result;
    }

    normalizeConfig(raw, strict = false) {
        const result = this.cloneData(this.defaultConfig);
        if (raw === undefined || raw === null) return result;
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('配置格式无效');
            return result;
        }
        if (raw.clubName !== undefined) result.clubName = this.normalizeText(raw.clubName, 120) || result.clubName;
        if (raw.autoLock !== undefined) result.autoLock = Boolean(raw.autoLock);
        if (raw.locked !== undefined) result.locked = Boolean(raw.locked);
        result.separatorSettings = this.normalizeSeparatorSettings(raw.separatorSettings, strict);
        return result;
    }

    normalizeRecord(raw, strict = false, preview) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('交易记录格式无效');
            return null;
        }
        const amount = this.parseMoney(raw.amount ?? 0, { allowZero: true });
        if (amount === null) {
            if (strict) throw new Error('交易记录金额无效');
            return null;
        }
        if (preview && !raw.timestamp) preview.usesClock = true;
        const record = {
            type: this.normalizeText(raw.type || '记录', 40),
            amount,
            note: this.normalizeText(raw.note || '', 1000, false),
            timestamp: this.normalizeText(raw.timestamp || new Date().toLocaleString('zh-CN'), 80)
        };
        if (raw.project !== undefined) record.project = String(raw.project ?? '');
        for (const field of ['before', 'after']) {
            if (raw[field] !== undefined) {
                const value = this.parseMoney(raw[field], { allowZero: true });
                if (value === null) {
                    if (strict) throw new Error(`交易记录 ${field} 无效`);
                } else record[field] = value;
            }
        }
        return record;
    }

    normalizeBoss(raw, key, strict = false, preview) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error(`老板 ${key} 数据格式无效`);
            return null;
        }
        const name = this.normalizeText(raw.name || key, 80);
        if (!name || ['__proto__', 'prototype', 'constructor'].includes(name)) {
            if (strict) throw new Error('老板姓名无效');
            return null;
        }
        const totalRecharge = this.parseMoney(raw.totalRecharge ?? 0, { allowZero: true });
        const remaining = this.parseMoney(raw.remaining ?? 0, { allowZero: true });
        if (totalRecharge === null || remaining === null) {
            if (strict) throw new Error(`老板 ${name} 金额数据无效`);
            return null;
        }
        if (raw.records !== undefined && !Array.isArray(raw.records)) {
            if (strict) throw new Error(`老板 ${name} 交易记录格式无效`);
        }
        if (preview && !raw.createdAt) preview.usesClock = true;
        const records = [];
        if (Array.isArray(raw.records)) {
            for (const item of raw.records) {
                const record = this.normalizeRecord(item, strict, preview);
                if (record) records.push(record);
            }
        }
        return {
            name,
            coHolder: this.normalizeText(raw.coHolder ?? '🈚️', 120, false),
            totalRecharge,
            remaining,
            notes: this.normalizeText(raw.notes ?? '', 1000, false),
            records,
            createdAt: this.normalizeText(raw.createdAt || new Date().toISOString(), 80),
            updatedAt: this.normalizeText(raw.updatedAt || raw.createdAt || new Date().toISOString(), 80)
        };
    }

    normalizeBosses(raw, strict = false, preview) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('老板数据格式无效');
            return {};
        }
        const keys = Object.keys(raw);
        const result = Object.create(null);
        keys.forEach(key => {
            const boss = this.normalizeBoss(raw[key], key, strict, preview);
            if (!boss) return;
            if (Object.prototype.hasOwnProperty.call(result, boss.name)) {
                if (strict) throw new Error(`老板姓名重复: ${boss.name}`);
                return;
            }
            result[boss.name] = boss;
        });
        return result;
    }

    async initialize(onClose) {
        this.store = await connectLedger(onClose);
        let state = await this.store.load();
        if (!state) {
            this.emptyDatabase = true;
            if (localStorage.getItem(MIGRATED)) {
                throw new Error('检测到以前的迁移标记，但当前账本不存在。为避免回退到过期余额，请从最新备份恢复。');
            }
            const config = localStorage.getItem('clubCardConfig');
            const bosses = localStorage.getItem('clubCardBosses');
            let initial;
            try {
                initial = {
                    config: this.normalizeConfig(config === null ? this.defaultConfig : JSON.parse(config), true),
                    bosses: this.normalizeBosses(bosses === null ? {} : JSON.parse(bosses), true)
                };
            } catch (error) {
                throw new Error('旧数据未通过校验，原件已保留。' + error.message);
            }
            // A second tab can open concurrently. The version check happens
            // inside the write transaction, so only one migration can commit.
            try {
                state = await this.store.write(0, { type: 'replace', ...initial });
            } catch (error) {
                state = await this.store.load();
                if (!state) throw error;
            }
            this.migrated = config !== null || bosses !== null;
            this.emptyDatabase = false;
        }
        this.accept(state);
        this.markInitialized();
    }

    markInitialized() {
        try { localStorage.setItem(MIGRATED, '1'); }
        catch { this.markerUnavailable = true; }
    }

    accept({ head, bosses, row, rows, batch }, old) {
        // Account identity changes invalidate the name/id map. Ordinary balance
        // writes, settings and batch appends leave the search vocabulary intact.
        if (bosses || old?.name !== row?.name) this.directoryVersion++;
        if (bosses || old?.name !== row?.name || old?.coHolder !== row?.coHolder || old?.notes !== row?.notes) {
            this.searchVersion++;
        }
        if (batch !== undefined) this.batch = batch;
        if (rows) for (const updated of rows) this.bosses[updated.name] = updated;
        this.head = head;
        this.config = head.config;
        if (bosses) this.bosses = bosses;
        if (old && old.name !== row?.name) {
            delete this.bosses[old.name];
            if (this.currentBoss === old.name) this.currentBoss = row?.name ?? null;
        }
        if (row) this.bosses[row.name] = row;
        if (this.currentBoss && !this.bosses[this.currentBoss]) this.currentBoss = null;
    }

    // Staged changes are invisible until the database transaction completes.
    async commit(change) {
        if (this.busy) throw new Error('正在保存，请稍后操作。');
        if (!this.head || this.closed) throw new Error('账本未就绪，请刷新后核对。');
        this.busy = true;
        let committed = false;
        try {
            this.onBusy?.(true, change.type);
            const version = this.head.version;
            if (change.type === 'replace') change.previous = await this.exportData();
            const state = await this.store.write(version, change);
            this.accept(state, change.old);
            committed = true;
        } finally {
            this.busy = false;
            this.onBusy?.(false, change.type, committed);
        }
    }

    async exportData() {
        const { config, version } = this.head;
        const bosses = await this.store.snapshot(version, Object.values(this.bosses));
        return JSON.stringify({
            schemaVersion: 1, app: 'CCM', config, bosses, exportTime: new Date().toISOString()
        }, null, 2);
    }

    getDataStats(bosses) {
        if (!bosses) return { bossCount: this.head.bossCount, recordCount: this.head.recordCount };
        const rows = Object.values(bosses);
        return { bossCount: rows.length, recordCount: rows.reduce((n, b) => n + b.records.length, 0) };
    }

    // Use the same strict normalizers for preflight and commit. Preview never
    // touches storage, the selection or the running configuration.
    decodeBackup(text, preview = false, details) {
        const data = JSON.parse(text.replace(/^\uFEFF/, ''));
        if (!this.isPlainObject(data)) throw new Error(preview ? '内容必须是对象' : '导入内容必须是对象');
        if (data.schemaVersion !== undefined && (!Number.isInteger(data.schemaVersion) || data.schemaVersion > 1)) {
            throw new Error(preview ? `不支持的备份版本 ${data.schemaVersion}` : '不支持的备份版本');
        }
        if (!Object.hasOwn(data, 'config') || !Object.hasOwn(data, 'bosses')) {
            throw new Error(preview ? '缺少 config 或 bosses 字段' : '缺少 config 或 bosses');
        }
        return {
            config: this.normalizeConfig(data.config, true),
            bosses: this.normalizeBosses(data.bosses, true, details)
        };
    }

    // Reuse strict validation only inside the active import dialog. Legacy
    // files with missing dates still derive them at the moment of import.
    #prepared;
    discardImport() { this.#prepared = null; }

    validateImportPayload(text, prepare = false) {
        if (prepare) this.discardImport();
        if (typeof text !== 'string' || !text.trim()) return { ok: false, message: '内容为空' };
        try {
            const details = {};
            const data = this.decodeBackup(text, true, details);
            if (prepare && !details.usesClock) this.#prepared = {text, data};
            return { ok: true, message: '格式校验通过', ...this.getDataStats(data.bosses) };
        } catch (error) {
            return { ok: false, message: error.message || 'JSON 解析失败' };
        }
    }

    async importData(text) {
        try {
            const prepared = this.#prepared;
            this.discardImport();
            const data = prepared && prepared.text === text ? prepared.data : this.decodeBackup(text);
            await this.commit({ type: 'replace', ...data });
            this.lastImportError = '';
            return true;
        } catch (error) {
            this.lastImportError = storageMessage(error);
            return false;
        }
    }
}
