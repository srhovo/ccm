class BossManager extends CardData {
    constructor() {
        super();
        this.currentProjects = [];
        this.currentSeparatorIndex = 0;
        this.initials = new WeakMap();
        this.collator = new Intl.Collator('zh-CN-u-co-pinyin');
    }

    addBoss(name, coHolder = '🈚️', initialBalance = 0, notes = '') {
        const cleanName = this.normalizeText(name, 80);
        if (!cleanName) return { success: false, message: '老板姓名不能为空' };
        if (['__proto__', 'prototype', 'constructor'].includes(cleanName)) return { success: false, message: '老板姓名无效' };
        const balance = this.parseMoney(initialBalance, { allowZero: true });
        if (balance === null) return { success: false, message: '初始余额必须是有效的非负金额' };
        if (this.getBossCount() >= BOSS_LIMIT) return { success: false, message: '老板数量已达上限（50个），无法添加新老板' };
        if (cleanName in this.bosses) return { success: false, message: `老板 "${cleanName}" 已存在` };
        this.bosses[cleanName] = {
            name: cleanName,
            coHolder: this.normalizeText(coHolder, 120, false),
            totalRecharge: balance,
            remaining: balance,
            notes: this.normalizeText(notes, 1000, false),
            records: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };
        if (!this.saveData()) {
            delete this.bosses[cleanName];
            return { success: false, message: '保存失败，未添加老板' };
        }
        return { success: true, message: `老板 "${cleanName}" 添加成功`, boss: this.bosses[cleanName] };
    }

    findBossByName(name) {
        return Object.hasOwn(this.bosses, name) ? this.bosses[name] : undefined;
    }

    searchBosses(keyword) {
        if (!keyword.trim()) return Object.keys(this.bosses);
        const lowerKeyword = keyword.toLowerCase();
        return Object.keys(this.bosses).filter(bossName => {
            const boss = this.bosses[bossName];
            if (bossName.toLowerCase().includes(lowerKeyword) ||
                this.initialsFor(boss).includes(lowerKeyword) ||
                (boss.coHolder && boss.coHolder.toLowerCase().includes(lowerKeyword)) ||
                (boss.notes && boss.notes.toLowerCase().includes(lowerKeyword))) {
                return true;
            }
            return false;
        });
    }

    getPinyinFirstLetters(name) {
        const boundaries = '阿芭擦搭蛾发噶哈击喀垃妈拿噢啪期然撒塌挖昔压匝';
        const initials = 'abcdefghjklmnopqrstwxyz';
        return Array.from(String(name || '')).map(char => {
            if (/[a-z0-9]/i.test(char)) return char.toLowerCase();
            if (!/[\u3400-\u9fff]/.test(char)) return '';
            for (let index = boundaries.length - 1; index >= 0; index -= 1) {
                if (this.collator.compare(char, boundaries[index]) >= 0) {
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

    updateBoss(oldName, newData) {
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
            records: Array.isArray(boss.records) ? [...boss.records] : [],
            updatedAt: new Date().toISOString()
        };
        if (nextBalance !== undefined) {
            const balanceDiff = this.roundMoney(nextBalance - target.remaining);
            const nextTotal = this.roundMoney(target.totalRecharge + balanceDiff);
            if (balanceDiff === null || nextTotal === null || nextTotal < 0) return { success: false, message: '余额调整会产生无效金额' };
            const before = target.remaining;
            target.totalRecharge = nextTotal;
            target.remaining = nextBalance;
            if (balanceDiff !== 0) {
                target.records.push({
                    type: '余额调整', amount: Math.abs(balanceDiff), note: `余额调整为 ${nextBalance}`,
                    timestamp: new Date().toLocaleString('zh-CN'), before, after: nextBalance
                });
            }
        }
        const snapshot = { ...this.bosses };
        if (nextName !== oldName) delete this.bosses[oldName];
        this.bosses[nextName] = target;
        if (this.currentBoss === oldName) this.currentBoss = nextName;
        if (!this.saveData()) {
            this.bosses = snapshot;
            if (this.currentBoss === nextName) this.currentBoss = oldName;
            return { success: false, message: '保存失败，老板信息未修改' };
        }
        return {
            success: true,
            message: nextName !== oldName ? `老板信息已更新（姓名从 "${oldName}" 改为 "${nextName}"）` : '老板信息已更新',
            boss: this.bosses[nextName]
        };
    }

    deleteBoss(name) {
        if (!this.findBossByName(name)) return { success: false, message: "老板不存在" };
        const snapshot = { ...this.bosses };
        const selected = this.currentBoss;
        delete this.bosses[name];
        if (this.currentBoss === name) this.currentBoss = null;
        if (!this.saveData()) {
            this.bosses = snapshot;
            this.currentBoss = selected;
            return { success: false, message: '保存失败，未删除老板' };
        }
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
        return Object.keys(this.bosses).length;
    }

    // Transactions append at most one record and mutate scalar fields.
    // Keep a constant-size rollback checkpoint, even for a long history.
    checkpoint(boss) {
        const previous = { ...boss };
        const count = boss.records.length;
        return () => {
            boss.records.length = count;
            Object.assign(boss, previous);
        };
    }

    recharge(amount, note = '') {
        if (!this.currentBoss) return false;
        const value = this.parseMoney(amount);
        if (value === null) return false;
        const boss = this.bosses[this.currentBoss];
        const rollback = this.checkpoint(boss);
        const before = boss.remaining;
        boss.totalRecharge = this.roundMoney(boss.totalRecharge + value);
        boss.remaining = this.roundMoney(boss.remaining + value);
        boss.records.push({
            type: '充值', amount: value, note: this.normalizeText(note || '充值', 1000, false),
            timestamp: new Date().toLocaleString('zh-CN'), before, after: boss.remaining
        });
        boss.updatedAt = new Date().toISOString();
        if (this.saveData()) return true;
        rollback();
        return false;
    }

    consume({ amount, project, note }) {
        if (!this.currentBoss) return { success: false, message: '请先选择老板' };
        const hasProjects = this.currentProjects.length > 0;
        const consumedAmount = hasProjects ? this.getCurrentProjectsTotal() : this.parseMoney(amount);
        if (consumedAmount === null || consumedAmount <= 0) {
            return { success: false, message: hasProjects ? '消费项目金额无效' : '请输入有效的金额' };
        }
        const boss = this.bosses[this.currentBoss];
        const rollback = this.checkpoint(boss);
        if (boss.remaining < consumedAmount) return { success: false, message: '余额不足，消费失败' };
        const before = boss.remaining;
        boss.remaining = this.roundMoney(boss.remaining - consumedAmount);
        boss.records.push({
            type: '消费',
            amount: consumedAmount,
            project: hasProjects
                ? this.generateMultiProjectText(this.currentProjects)
                : this.normalizeText(project || '未指定项目', 2000, false),
            note: this.normalizeText(note || (hasProjects ? '多项目消费' : '消费'), 1000, false),
            timestamp: new Date().toLocaleString('zh-CN'),
            before,
            after: boss.remaining
        });
        boss.updatedAt = new Date().toISOString();
        if (!this.saveData()) {
            rollback();
            return { success: false, message: '保存失败，消费未完成' };
        }
        return { success: true, message: `消费成功: ${this.formatMoney(consumedAmount)}元`, amount: consumedAmount };
    }

    updateBossInfo(coHolder, note = '') {
        if (!this.currentBoss) return false;
        const boss = this.bosses[this.currentBoss];
        const rollback = this.checkpoint(boss);
        boss.coHolder = this.normalizeText(coHolder, 120, false);
        if (note) {
            boss.records.push({
                type: '信息更新', amount: 0, note: this.normalizeText(note, 1000, false),
                timestamp: new Date().toLocaleString('zh-CN')
            });
        }
        boss.updatedAt = new Date().toISOString();
        if (this.saveData()) return true;
        rollback();
        return false;
    }

    // Club and separator settings
    toggleSeparatorLock() {
        const settings = this.config.separatorSettings;
        const previous = settings.locked;
        settings.locked = !previous;
        if (!this.saveData('config')) {
            settings.locked = previous;
            return previous;
        }
        return settings.locked;
    }

    updateSeparatorSettings(mode, value) {
        const settings = this.config.separatorSettings;
        if (settings.locked || !['single', 'multiple'].includes(mode)) return false;
        const snapshot = this.cloneData(settings);
        settings.mode = mode;
        if (mode === 'single') {
            settings.singleSeparator = this.normalizeText(value, 20, false) || '🪻';
        } else {
            const rawList = Array.isArray(value) ? value : String(value ?? '').split(' ');
            const list = rawList.map(item => this.normalizeText(item, 20, false)).filter(Boolean).slice(0, 50);
            settings.multipleSeparators = list.length ? list : ['🪻'];
        }
        if (!this.saveData('config')) {
            this.config.separatorSettings = snapshot;
            return false;
        }
        return true;
    }

    addSeparatorScheme(name, mode, singleSeparator, multipleSeparators) {
        if (this.config.separatorSettings.locked) return null;
        const settings = this.config.separatorSettings;
        const snapshot = this.cloneData(settings);
        const schemeId = `scheme_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const scheme = this.normalizeSeparatorScheme({
            id: schemeId,
            name: name || `${mode === 'single' ? '统一' : '逐个'}表情包方案`,
            mode,
            singleSeparator,
            multipleSeparators,
            timestamp: new Date().toLocaleString('zh-CN')
        }, null, false);
        if (!scheme) return null;
        settings.separatorSchemes.push(scheme);
        if (!this.saveData('config')) {
            this.config.separatorSettings = snapshot;
            return null;
        }
        return scheme;
    }

    updateSeparatorScheme(schemeId, name, mode, singleSeparator, multipleSeparators) {
        const settings = this.config.separatorSettings;
        if (settings.locked || schemeId === 'default') return false;
        const index = settings.separatorSchemes.findIndex(item => item.id === schemeId);
        if (index < 0) return false;
        const snapshot = this.cloneData(settings);
        const updated = this.normalizeSeparatorScheme({
            ...settings.separatorSchemes[index],
            name,
            mode,
            singleSeparator,
            multipleSeparators,
            timestamp: new Date().toLocaleString('zh-CN')
        }, settings.separatorSchemes[index], false);
        if (!updated) return false;
        settings.separatorSchemes[index] = updated;
        if (settings.currentSchemeId === schemeId) {
            settings.mode = updated.mode;
            settings.singleSeparator = updated.singleSeparator;
            settings.multipleSeparators = [...updated.multipleSeparators];
        }
        if (!this.saveData('config')) {
            this.config.separatorSettings = snapshot;
            return false;
        }
        return true;
    }

    deleteSeparatorScheme(schemeId) {
        const settings = this.config.separatorSettings;
        if (settings.locked || schemeId === 'default') return false;
        const index = settings.separatorSchemes.findIndex(item => item.id === schemeId);
        if (index < 0) return false;
        const snapshot = this.cloneData(settings);
        const deletingCurrent = settings.currentSchemeId === schemeId;
        settings.separatorSchemes.splice(index, 1);
        if (deletingCurrent) {
            const fallback = settings.separatorSchemes.find(item => item.id === 'default') || settings.separatorSchemes[0];
            if (!fallback) {
                this.config.separatorSettings = snapshot;
                return false;
            }
            settings.currentSchemeId = fallback.id;
            settings.mode = fallback.mode;
            settings.singleSeparator = fallback.singleSeparator;
            settings.multipleSeparators = [...fallback.multipleSeparators];
        }
        if (!this.saveData('config')) {
            this.config.separatorSettings = snapshot;
            return false;
        }
        return true;
    }

    applySeparatorScheme(schemeId) {
        const settings = this.config.separatorSettings;
        if (settings.locked) return false;
        const scheme = settings.separatorSchemes.find(item => item.id === schemeId);
        if (!scheme) return false;
        const snapshot = this.cloneData(settings);
        settings.mode = scheme.mode;
        settings.singleSeparator = scheme.singleSeparator;
        settings.multipleSeparators = [...scheme.multipleSeparators];
        settings.currentSchemeId = schemeId;
        if (!this.saveData('config')) {
            this.config.separatorSettings = snapshot;
            return false;
        }
        return true;
    }

    updateClubName(name) {
        const previous = this.config.clubName;
        this.config.clubName = this.normalizeText(name, 120) || this.defaultConfig.clubName;
        if (!this.saveData('config')) this.config.clubName = previous;
    }

    toggleLock() {
        const previous = this.config.locked;
        this.config.locked = !this.config.locked;
        if (this.config.autoLock) this.config.locked = true;
        if (!this.saveData('config')) this.config.locked = previous;
        return this.config.locked;
    }

    setAutoLock(enabled) {
        const previous = this.config.autoLock;
        this.config.autoLock = enabled;
        if (this.saveData('config')) return true;
        this.config.autoLock = previous;
        return false;
    }

    clearSchemes() {
        const settings = this.config.separatorSettings;
        if (settings.locked) return false;
        const previous = settings.separatorSchemes;
        settings.separatorSchemes = previous.filter(s => s.isDefault);
        const fallback = settings.separatorSchemes.find(s => s.id === 'default') || settings.separatorSchemes[0];
        if (fallback ? this.applySeparatorScheme(fallback.id) : this.saveData('config')) return true;
        this.config.separatorSettings.separatorSchemes = previous;
        return false;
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

    generateSingleProjectText(peiwanNames, projectType, duration = "", amount = 0, note = "") {
        const separator = this.getCurrentSeparator();
        const isSweet = note && note.includes("甜蜜");
        const peiwanPart = peiwanNames.join(" ");
        const durationPart = duration ? duration : "";
        const sweetPart = isSweet ? "甜蜜" : "";
        return `${separator}${peiwanPart}${sweetPart}${durationPart}${projectType} ${amount}`;
    }

    generateMultiProjectText(projects) {
        if (!projects || projects.length === 0) return "";
        this.resetSeparatorIndex();
        const projectLines = projects.map(project => {
            return this.generateSingleProjectText(
                project.peiwanNames,
                project.projectType,
                project.duration,
                project.amount,
                project.note
            );
        });
        return "\n" + projectLines.join("\n");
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
            this.currentProjects.splice(index, 1);
        }
        return this.currentProjects;
    }

    clearCurrentProjects() {
        this.currentProjects = [];
        this.resetSeparatorIndex();
        return this.currentProjects;
    }

    getCurrentProjectsTotal() {
        return this.roundMoney(this.currentProjects.reduce((total, project) => {
            const amount = this.parseMoney(project.amount, { allowZero: true });
            return total + (amount === null ? 0 : amount);
        }, 0)) || 0;
    }

    getCurrentProjectsCount() {
        return this.currentProjects.length;
    }
}
