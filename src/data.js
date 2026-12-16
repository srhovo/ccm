// Compatibility limits from the original single-file application.
const RECORD_LIMIT = 5000;
const BOSS_LIMIT = 50;

class CardData {
    constructor() {
        this.bosses = {};
        this.currentBoss = null;
        this.dataWarnings = [];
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
        this.loadData();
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

    restoreStorageValue(key, value) {
        try {
            if (value === null || value === undefined) localStorage.removeItem(key);
            else localStorage.setItem(key, value);
        } catch (error) {
            console.error(`恢复存储 ${key} 失败:`, error);
        }
    }

    getStorageValue(key) {
        try { return localStorage.getItem(key); }
        catch (error) {
            this.dataWarnings.push(`${key} 无法读取，已使用内存数据继续运行`);
            console.error(`读取存储 ${key} 失败:`, error);
            return null;
        }
    }

    safeParseStorage(key, fallback) {
        let raw = null;
        try {
            raw = this.getStorageValue(key);
            if (raw === null) return this.cloneData(fallback);
            return JSON.parse(raw);
        } catch (error) {
            if (raw !== null) {
                const backupKey = `${key}_corrupt_${Date.now()}`;
                try {
                    localStorage.setItem(backupKey, raw);
                    this.dataWarnings.push(`${key} 数据损坏，已使用安全默认值并保留损坏副本`);
                } catch {
                    this.dataWarnings.push(`${key} 数据损坏，无法保留副本，请检查存储空间`);
                }
            }
            console.error(`读取 ${key} 失败:`, error);
            return this.cloneData(fallback);
        }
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
        const result = fallback;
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
                raw.separatorSchemes.slice(0, 100).forEach(item => {
                    const normalized = this.normalizeSeparatorScheme(item, null, strict);
                    if (normalized && !schemes.some(current => current.id === normalized.id)) schemes.push(normalized);
                });
                result.separatorSchemes = schemes;
            }
        }
        // Preserve the legacy fallback to the first scheme when a nonempty
        // external library omits "default". An empty list cannot be applied.
        if (!result.separatorSchemes.length) {
            if (strict) throw new Error('分隔符方案库不能为空');
            result.separatorSchemes = this.cloneData(this.defaultConfig.separatorSettings.separatorSchemes);
        }
        const first = result.separatorSchemes[0];
        const defaultScheme = this.normalizeSeparatorScheme(first, first);
        if (!result.separatorSchemes.some(item => item.id === 'default')) result.separatorSchemes.unshift(defaultScheme);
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

    normalizeRecord(raw, strict = false) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('交易记录格式无效');
            return null;
        }
        const amount = this.parseMoney(raw.amount ?? 0, { allowZero: true });
        if (amount === null) {
            if (strict) throw new Error('交易记录金额无效');
            return null;
        }
        const record = {
            type: this.normalizeText(raw.type || '记录', 40),
            amount,
            note: this.normalizeText(raw.note || '', 1000, false),
            timestamp: this.normalizeText(raw.timestamp || new Date().toLocaleString('zh-CN'), 80)
        };
        if (raw.project !== undefined) record.project = this.normalizeText(raw.project, 2000, false);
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

    normalizeBoss(raw, key, strict = false) {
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
        const records = (Array.isArray(raw.records) ? raw.records : []).slice(0, RECORD_LIMIT).map(item => this.normalizeRecord(item, strict)).filter(Boolean);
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

    normalizeBosses(raw, strict = false) {
        if (!this.isPlainObject(raw)) {
            if (strict) throw new Error('老板数据格式无效');
            return {};
        }
        const keys = Object.keys(raw);
        if (strict && keys.length > BOSS_LIMIT) throw new Error('老板数量超过上限');
        const result = {};
        keys.slice(0, BOSS_LIMIT).forEach(key => {
            const boss = this.normalizeBoss(raw[key], key, strict);
            if (!boss) return;
            if (Object.prototype.hasOwnProperty.call(result, boss.name)) {
                if (strict) throw new Error(`老板姓名重复: ${boss.name}`);
                return;
            }
            result[boss.name] = boss;
        });
        return result;
    }

    oversizedHistories(bosses) {
        if (!this.isPlainObject(bosses)) return 0;
        return Object.values(bosses).filter(boss =>
            Array.isArray(boss?.records) && boss.records.length > RECORD_LIMIT
        ).length;
    }

    loadData() {
        this.hasSavedBosses = false;
        const savedConfig = this.safeParseStorage('clubCardConfig', this.defaultConfig);
        const savedBosses = this.safeParseStorage('clubCardBosses', {});
        if (this.oversizedHistories(savedBosses)) {
            this.dataWarnings.push('部分历史超出上限，每位老板仅读入前 5,000 条记录');
        }
        this.config = this.normalizeConfig(savedConfig, false);
        this.bosses = this.normalizeBosses(savedBosses, false);
        if (this.currentBoss && !this.bosses[this.currentBoss]) this.currentBoss = null;
        return this.bosses;
    }

    // Only the baseline two keys are durable. Revert the first write if the
    // second fails. No JSON roundtrip of every history on a settings-only edit.
    saveData(scope = 'both') {
        const configKey = 'clubCardConfig';
        const bossesKey = 'clubCardBosses';
        let oldConfig;
        let wroteConfig = false;
        try {
            oldConfig = localStorage.getItem(configKey);
            const config = JSON.stringify(this.config);
            const writeBosses = scope !== 'config' || !this.hasSavedBosses || localStorage.getItem(bossesKey) === null;
            const bosses = writeBosses ? JSON.stringify(this.bosses) : null;
            if (config !== oldConfig) {
                localStorage.setItem(configKey, config);
                wroteConfig = true;
            }
            if (writeBosses) localStorage.setItem(bossesKey, bosses);
            this.hasSavedBosses = true;
            this.lastSaveError = '';
            return true;
        } catch (error) {
            if (wroteConfig) this.restoreStorageValue(configKey, oldConfig);
            this.lastSaveError = error.message || '未知错误';
            return false;
        }
    }

    exportData() {
        return JSON.stringify({
            schemaVersion: 1,
            app: 'CCM',
            config: this.config,
            bosses: this.bosses,
            exportTime: new Date().toISOString()
        }, null, 2);
    }

    getDataStats(bosses = this.bosses) {
        const names = Object.keys(bosses);
        let recordCount = 0;
        names.forEach(name => {
            const boss = bosses[name];
            if (boss && Array.isArray(boss.records)) recordCount += boss.records.length;
        });
        return { bossCount: names.length, recordCount };
    }

    // Use the same strict normalizers for preflight and commit. Preview never
    // touches storage, the selection or the running configuration.
    decodeBackup(text, preview = false) {
        const data = JSON.parse(text);
        if (!this.isPlainObject(data)) throw new Error(preview ? '内容必须是对象' : '导入内容必须是对象');
        if (data.schemaVersion !== undefined && (!Number.isInteger(data.schemaVersion) || data.schemaVersion > 1)) {
            throw new Error(preview ? `不支持的备份版本 ${data.schemaVersion}` : '不支持的备份版本');
        }
        if (!Object.hasOwn(data, 'config') || !Object.hasOwn(data, 'bosses')) {
            throw new Error(preview ? '缺少 config 或 bosses 字段' : '缺少 config 或 bosses');
        }
        return {
            config: this.normalizeConfig(data.config, true),
            bosses: this.normalizeBosses(data.bosses, true),
            ...(preview ? { truncated: this.oversizedHistories(data.bosses) } : {})
        };
    }

    validateImportPayload(text) {
        if (typeof text !== 'string' || !text.trim()) return { ok: false, message: '内容为空' };
        try {
            const { bosses, truncated } = this.decodeBackup(text, true);
            return { ok: true, message: '格式校验通过', ...this.getDataStats(bosses), ...(truncated ? { truncated } : {}) };
        } catch (error) {
            return { ok: false, message: error.message || 'JSON 解析失败' };
        }
    }

    importData(text) {
        const previous = { config: this.config, bosses: this.bosses, currentBoss: this.currentBoss };
        try {
            Object.assign(this, this.decodeBackup(text));
            if (!this.currentBoss || !Object.hasOwn(this.bosses, this.currentBoss)) this.currentBoss = null;
            if (!this.saveData()) throw new Error('写入本地存储失败');
            this.lastImportError = '';
            return true;
        } catch (error) {
            Object.assign(this, previous);
            this.lastImportError = error.message || '未知错误';
            return false;
        }
    }
}
