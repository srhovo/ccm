class BossManager extends CardData {
    constructor() {
        super();
        this.currentProjects = [];
        this.currentSeparatorIndex = 0;
        this.initials = new WeakMap();
        this.searchFields = new WeakMap();
        this.searches = new Map();
        this.letterCache = new Map();
        this.collator = new Intl.Collator('zh-CN-u-co-pinyin');
    }

    async addBoss(name, coHolder = '🈚️', initialBalance = 0, notes = '') {
        const cleanName = this.normalizeText(name, 80);
        if (!cleanName) return { success: false, message: '老板姓名不能为空' };
        if (['__proto__', 'prototype', 'constructor'].includes(cleanName)) return { success: false, message: '老板姓名无效' };
        const balance = this.parseMoney(initialBalance, { allowZero: true });
        if (balance === null) return { success: false, message: '初始余额必须是有效的非负金额' };
        if (cleanName in this.bosses) return { success: false, message: `老板 "${cleanName}" 已存在` };
        const boss = {
            name: cleanName,
            coHolder: this.normalizeText(coHolder, 120, false),
            totalRecharge: balance,
            remaining: balance,
            notes: this.normalizeText(notes, 1000, false),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        await this.commit({ type: 'put', boss });
        return { success: true, message: `老板 "${cleanName}" 添加成功`, boss: this.bosses[cleanName] };
    }

    findBossByName(name) {
        return Object.hasOwn(this.bosses, name) ? this.bosses[name] : undefined;
    }

    searchBosses(keyword) {
        if (this.nameVersion !== this.directoryVersion) {
            this.names = Object.keys(this.bosses);
            this.nameVersion = this.directoryVersion;
        }
        if (this.queryVersion !== this.searchVersion) {
            this.queryVersion = this.searchVersion;
            this.searches.clear();
            this.searchSize = 0;
        }
        if (!keyword.trim()) return this.names.slice();
        const query = keyword.toLowerCase();
        const hit = this.searches.get(query);
        if (hit) {
            this.searches.delete(query);
            this.searches.set(query, hit);
            return hit.slice();
        }
        let source = this.names;
        for (const [prefix, names] of this.searches) {
            if (names.length < source.length && query.startsWith(prefix)) source = names;
        }
        const pinyin = /^[a-z0-9]+$/.test(query);
        const matches = source.filter(name => {
            const boss = this.bosses[name];
            let fields = this.searchFields.get(boss);
            if (!fields) {
                fields = [name.toLowerCase(),boss.coHolder.toLowerCase(),boss.notes.toLowerCase()];
                this.searchFields.set(boss,fields);
            }
            return fields[0].includes(query) || fields[1].includes(query) || fields[2].includes(query)
                || (pinyin && this.initialsFor(boss).includes(query));
        });
        // Budget retained references as well as queries. Evict the least
        // recently used results first. Never truncate the actual results.
        if (query.length <= 120 && matches.length <= 8192) {
            while (this.searches.size >= 32 || this.searchSize + matches.length > 32768) {
                const oldest = this.searches.keys().next().value;
                this.searchSize -= this.searches.get(oldest).length;
                this.searches.delete(oldest);
            }
            this.searches.set(query, matches);
            this.searchSize += matches.length;
        }
        return matches.slice();
    }

    getPinyinFirstLetters(name) {
        const boundaries = '阿芭擦搭蛾发噶哈击喀垃妈拿噢啪期然撒塌挖昔压匝';
        const initials = 'abcdefghjklmnopqrstwxyz';
        return Array.from(String(name || '')).map(char => {
            if (/[a-z0-9]/i.test(char)) return char.toLowerCase();
            if (!/[\u3400-\u9fff]/.test(char)) return '';
            if (this.letterCache.has(char)) return this.letterCache.get(char);
            for (let index = boundaries.length - 1; index >= 0; index -= 1) {
                if (this.collator.compare(char, boundaries[index]) >= 0) {
                    this.letterCache.set(char, initials[index]);
                    return initials[index];
                }
            }
            return '';
        }).join('');
    }

    initialsFor(boss) {
        if (!this.initials.has(boss)) this.initials.set(boss, this.getPinyinFirstLetters(boss.name));
        return this.initials.get(boss);
    }

    async updateBoss(oldName, newData) {
        if (!this.findBossByName(oldName)) return { success: false, message: '老板不存在' };
        const boss = this.bosses[oldName];
        const nextName = this.normalizeText(newData.name || oldName, 80);
        if (!nextName || ['__proto__', 'prototype', 'constructor'].includes(nextName)) return { success: false, message: '老板姓名无效' };
        if (nextName !== oldName && this.bosses[nextName]) return { success: false, message: `名字 "${nextName}" 已存在` };
        let nextBalance;
        if (newData.initialBalance !== undefined) {
            nextBalance = this.parseMoney(newData.initialBalance, { allowZero: true });
            if (nextBalance === null) return { success: false, message: '余额必须是有效的非负金额' };
        }
        const target = {
            ...boss,
            name: nextName,
            coHolder: newData.coHolder !== undefined ? this.normalizeText(newData.coHolder, 120, false) : boss.coHolder,
            notes: newData.notes !== undefined ? this.normalizeText(newData.notes, 1000, false) : boss.notes,
            updatedAt: new Date().toISOString()
        };
        let record;
        if (nextBalance !== undefined) {
            const balanceDiff = this.roundMoney(nextBalance - target.remaining);
            const nextTotal = this.roundMoney(target.totalRecharge + balanceDiff);
            if (balanceDiff === null || nextTotal === null || nextTotal < 0 || nextTotal > 1e12) return { success: false, message: '余额调整会产生无效金额' };
            const before = target.remaining;
            target.totalRecharge = nextTotal;
            target.remaining = nextBalance;
            if (balanceDiff !== 0) {
                record = {
                    type: '余额调整', amount: Math.abs(balanceDiff), note: `余额调整为 ${nextBalance}`,
                    timestamp: new Date().toLocaleString('zh-CN'), before, after: nextBalance
                };
            }
        }
        await this.commit({ type: 'put', old: boss, boss: target, record });
        return {
            success: true,
            message: nextName !== oldName ? `老板信息已更新（姓名从 "${oldName}" 改为 "${nextName}"）` : '老板信息已更新',
            boss: this.bosses[nextName]
        };
    }

    async deleteBoss(name) {
        if (!this.findBossByName(name)) return { success: false, message: "老板不存在" };
        await this.commit({ type: 'delete', old: this.bosses[name] });
        return { success: true, message: `老板 "${name}" 已删除` };
    }

    selectBoss(name) {
        if (this.findBossByName(name)) {
            this.currentBoss = name;
            return this.bosses[name];
        }
        return null;
    }

    getBossList() {
        return Object.keys(this.bosses);
    }

    getBossCount() {
        return this.head.bossCount;
    }

    async restoreDeleted() {
        const deleted = this.head.deleted;
        if (!deleted) throw new Error('没有可恢复的老板');
        if (this.findBossByName(deleted.name)) throw new Error('已存在同名老板，请先修改现有老板的姓名。');
        await this.commit({ type: 'restore' });
        return deleted.name;
    }

    async recharge(amount, note = '') {
        if (!this.currentBoss) return false;
        const value = this.parseMoney(amount);
        if (value === null) return false;
        const old = this.bosses[this.currentBoss];
        const boss = { ...old };
        const before = boss.remaining;
        boss.totalRecharge = this.roundMoney(boss.totalRecharge + value);
        boss.remaining = this.roundMoney(boss.remaining + value);
        if (this.parseMoney(boss.totalRecharge, { allowZero: true }) === null ||
            this.parseMoney(boss.remaining, { allowZero: true }) === null) throw new Error('充值后金额超出可保存范围');
        const record = {
            type: '充值', amount: value, note: this.normalizeText(note || '充值', 1000, false),
            timestamp: new Date().toLocaleString('zh-CN'), before, after: boss.remaining
        };
        boss.updatedAt = new Date().toISOString();
        await this.commit({ type: 'put', old, boss, record });
        return true;
    }

    async consume({ amount, project, note }) {
        if (!this.currentBoss) return { success: false, message: '请先选择老板' };
        const hasProjects = this.currentProjects.length > 0;
        const consumedAmount = hasProjects ? this.getCurrentProjectsTotal() : this.parseMoney(amount);
        if (consumedAmount === null || consumedAmount <= 0) {
            return { success: false, message: hasProjects ? '消费项目金额无效' : '请输入有效的金额' };
        }
        const old = this.bosses[this.currentBoss];
        const boss = { ...old };
        if (boss.remaining < consumedAmount) return { success: false, message: '余额不足，消费失败' };
        const before = boss.remaining;
        boss.remaining = this.roundMoney(boss.remaining - consumedAmount);
        const record = {
            type: '消费',
            amount: consumedAmount,
            project: hasProjects
                ? this.generateMultiProjectText(this.currentProjects)
                : this.normalizeText(project || '未指定项目', 2000, false),
            note: this.normalizeText(note || (hasProjects ? '多项目消费' : '消费'), 1000, false),
            timestamp: new Date().toLocaleString('zh-CN'),
            before,
            after: boss.remaining
        };
        boss.updatedAt = new Date().toISOString();
        await this.commit({ type: 'put', old, boss, record });
        return { success: true, message: `消费成功: ${this.formatMoney(consumedAmount)}元`, amount: consumedAmount };
    }

    async updateBossInfo(coHolder, note = '') {
        if (!this.currentBoss) return false;
        const old = this.bosses[this.currentBoss];
        const boss = { ...old };
        boss.coHolder = this.normalizeText(coHolder, 120, false);
        let record;
        if (note) {
            record = {
                type: '信息更新', amount: 0, note: this.normalizeText(note, 1000, false),
                timestamp: new Date().toLocaleString('zh-CN')
            };
        }
        boss.updatedAt = new Date().toISOString();
        await this.commit({ type: 'put', old, boss, record });
        return true;
    }


    // The change event of a text input can coincide with a click on Lock.
    // Serialize settings against the last committed configuration.
    configure(edit) {
        const apply = async () => {
            const config = this.cloneData(this.config);
            const result = edit(config, config.separatorSettings);
            if (result !== undefined) await this.commit({ type: 'config', config });
            return result;
        };
        const pending = this.pendingSettings.then(apply);
        this.pendingSettings = pending.catch(() => {});
        return pending;
    }

    updateClubName(name) {
        return this.configure(config => config.clubName = this.normalizeText(name, 120) || this.defaultConfig.clubName);
    }

    toggleLock() {
        return this.configure(config => config.locked = config.autoLock || !config.locked);
    }

    setAutoLock(enabled) {
        return this.configure(config => {
            config.autoLock = enabled;
            return true;
        });
    }

    toggleSeparatorLock() {
        return this.configure((_, settings) => settings.locked = !settings.locked);
    }

    updateSeparatorSettings(mode, value) {
        return this.configure((_, settings) => {
            if (settings.locked || !['single', 'multiple'].includes(mode)) return;
            settings.mode = mode;
            if (mode === 'single') {
                settings.singleSeparator = this.normalizeText(value, 20, false) || '🪻';
            } else {
                const raw = Array.isArray(value) ? value : String(value ?? '').split(' ');
                const list = raw.map(item => this.normalizeText(item, 20, false)).filter(Boolean).slice(0, 50);
                settings.multipleSeparators = list.length ? list : ['🪻'];
            }
            return true;
        });
    }

    addSeparatorScheme(name, mode, singleSeparator, multipleSeparators) {
        return this.configure((_, settings) => {
            if (settings.locked) return;
            const scheme = this.normalizeSeparatorScheme({
                id: `scheme_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                name: name || `${mode === 'single' ? '统一' : '逐个'}表情包方案`,
                mode, singleSeparator, multipleSeparators, timestamp: new Date().toLocaleString('zh-CN')
            });
            settings.separatorSchemes.push(scheme);
            return scheme;
        });
    }

    activate(settings, scheme) {
        if (!scheme) return;
        settings.mode = scheme.mode;
        settings.singleSeparator = scheme.singleSeparator;
        settings.multipleSeparators = [...scheme.multipleSeparators];
        settings.currentSchemeId = scheme.id;
        return true;
    }

    updateSeparatorScheme(id, name, mode, singleSeparator, multipleSeparators) {
        return this.configure((_, settings) => {
            if (settings.locked || id === 'default') return;
            const index = settings.separatorSchemes.findIndex(item => item.id === id);
            if (index < 0) return;
            const old = settings.separatorSchemes[index];
            const scheme = this.normalizeSeparatorScheme({
                ...old, name, mode, singleSeparator, multipleSeparators, timestamp: new Date().toLocaleString('zh-CN')
            }, old);
            settings.separatorSchemes[index] = scheme;
            if (settings.currentSchemeId === id) this.activate(settings, scheme);
            return true;
        });
    }

    deleteSeparatorScheme(id) {
        return this.configure((_, settings) => {
            if (settings.locked || id === 'default') return;
            const index = settings.separatorSchemes.findIndex(item => item.id === id);
            if (index < 0) return;
            settings.separatorSchemes.splice(index, 1);
            if (settings.currentSchemeId === id) return this.activate(settings, settings.separatorSchemes.find(s => s.id === 'default'));
            return true;
        });
    }

    applySeparatorScheme(id) {
        return this.configure((_, settings) => {
            if (!settings.locked) return this.activate(settings, settings.separatorSchemes.find(s => s.id === id));
        });
    }

    clearSchemes() {
        return this.configure((_, settings) => {
            if (settings.locked) return;
            settings.separatorSchemes = settings.separatorSchemes.filter(s => s.isDefault || s.id === 'default');
            return this.activate(settings, settings.separatorSchemes.find(s => s.id === 'default'));
        });
    }

    // Pending order lines are never written to the backup.
    getCurrentSeparator() {
        const settings = this.config.separatorSettings;
        if (settings.mode === "single") {
            return settings.singleSeparator;
        } else {
            const separators = settings.multipleSeparators;
            if (separators.length === 0) return "🪻";
            const separator = separators[this.currentSeparatorIndex % separators.length];
            this.currentSeparatorIndex = (this.currentSeparatorIndex + 1) % separators.length;
            return separator;
        }
    }

    resetSeparatorIndex() {
        this.currentSeparatorIndex = 0;
    }

    generateSingleProjectText(peiwanNames, projectType, duration = "", amount = 0, note = "", separator = this.getCurrentSeparator()) {
        const isSweet = note && note.includes("甜蜜");
        const peiwanPart = peiwanNames.join(" ");
        const durationPart = duration ? duration : "";
        const sweetPart = isSweet ? "甜蜜" : "";
        return `${separator}${peiwanPart}${sweetPart}${durationPart}${projectType} ${amount}`;
    }

    previewProjects(projects, note) {
        if (!projects?.length) return '';
        const settings = this.config.separatorSettings;
        const sequence = settings.mode === 'single' ? [settings.singleSeparator] : settings.multipleSeparators;
        return '\n' + projects.map((p,i) => {
            const separator = sequence.length ? sequence[i % sequence.length] : '🪻';
            return this.generateSingleProjectText(p.peiwanNames, p.projectType, p.duration, p.amount, note || p.note, separator);
        }).join('\n');
    }

    generateMultiProjectText(projects) {
        if (!projects || projects.length === 0) return "";
        const s = this.config.separatorSettings;
        this.currentSeparatorIndex = s.mode === 'multiple' && s.multipleSeparators.length
            ? projects.length % s.multipleSeparators.length : 0;
        return this.previewProjects(projects);
    }

    extractOrderInfo(text) {
        const result = {
            amount: 0,
            peiwanNames: [],
            projectType: "",
            duration: "",
            note: "",
            bossName: "",
            paiDan: "",
            isValid: false,
            rawText: text
        };
        if (!text.trim()) return result;
        text.split('\n').map(line => line.trim()).filter(line => line).forEach(line => {
            const match = line.match(/^([^：:]+)[：:]\s*(.+)$/);
            if (match) {
                const key = match[1].trim();
                const value = match[2].trim();
                switch (key) {
                    case '派单': result.paiDan = value; break;
                    case '陪陪': result.peiwanNames = value.split(/[\s,，、]+/).filter(name => name.trim()); break;
                    case '老板': result.bossName = value; break;
                    case '类型': result.projectType = value; break;
                    case '时长': result.duration = value; break;
                    case '总价': result.amount = this.parseMoney(value, { allowZero: true }) || 0; break;
                    case '备注': result.note = value; break;
                }
            }
        });
        if (result.amount === 0) {
            const priceMatch = text.match(/总价[：:]\s*(\d+(\.\d+)?)/);
            if (priceMatch) result.amount = this.parseMoney(priceMatch[1], { allowZero: true }) || 0;
        }
        result.isValid = result.peiwanNames.length > 0 && result.projectType !== "" && result.amount > 0;
        return result;
    }

    addProjectToCurrent(projectData) {
        const amount = this.parseMoney(projectData?.amount);
        if (amount === null) return this.currentProjects;
        this.pendingPreview = null;
        this.currentProjects.push({
            ...projectData,
            peiwanNames: Array.isArray(projectData.peiwanNames) ? projectData.peiwanNames.map(name => this.normalizeText(name, 80)).filter(Boolean) : [],
            projectType: this.normalizeText(projectData.projectType, 120),
            duration: this.normalizeText(projectData.duration, 80),
            note: this.normalizeText(projectData.note, 1000, false),
            timestamp: this.normalizeText(projectData.timestamp || new Date().toLocaleString('zh-CN'), 80),
            amount
        });
        return this.currentProjects;
    }

    removeProjectFromCurrent(index) {
        if (index >= 0 && index < this.currentProjects.length) {
            this.pendingPreview = null;
            this.currentProjects.splice(index, 1);
        }
        return this.currentProjects;
    }

    clearCurrentProjects() {
        this.pendingPreview = null;
        this.currentProjects = [];
        this.resetSeparatorIndex();
        return this.currentProjects;
    }

    // Read-only input preview. The actual debit always sums the current
    // projects again, independent of this display cache.
    projectPreview() {
        const settings = this.config.separatorSettings;
        if (this.pendingPreview?.settings !== settings) {
            const text = this.previewProjects(this.currentProjects);
            this.pendingPreview = { settings, text, line:text.replace(/\n/g,' '), total:this.getCurrentProjectsTotal() };
        }
        return this.pendingPreview;
    }

    getCurrentProjectsTotal() {
        let cents = 0;
        for (const project of this.currentProjects) cents += Math.round(project.amount * 100);
        return Number.isSafeInteger(cents) ? cents / 100 : 0;
    }

    getCurrentProjectsCount() {
        return this.currentProjects.length;
    }
}
