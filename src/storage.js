// One origin-local ledger. Old localStorage entries are migration sources only.
// An account has a stable numeric id. Renaming it never rewrites its history.
const DATABASE = 'srhovo.ccm.ledger';
const MIGRATED = 'ccm.ledger.initialized';
const STORES = ['meta', 'accounts', 'records', 'recovery'];
const conflict = () => new Error('账本已在其他页面更新。请刷新并核对余额后再操作，本次未写入。');
const inconsistent = () => new Error('账本完整性检查未通过，已停止操作。请保留本机数据并核对备份。');

function storageMessage(error) {
    switch (error?.name) {
        case 'QuotaExceededError': return '本机可用存储空间不足，请先导出备份，再释放空间。';
        case 'SecurityError': return '浏览器禁止本地存储，请检查站点权限或退出私密浏览。';
        case 'VersionError': return '本机账本已升级，请打开较新版本。';
        case 'InvalidStateError': return '数据库连接已关闭，请刷新并核对最后一笔记录。';
        case 'AbortError': return '数据库事务中止，未保存。请检查可用空间并重试。';
        default: return error?.message || '无法访问本机账本，请检查存储权限。';
    }
}

function connectLedger(onClose) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE, 1);
        let blocked = false;
        request.onblocked = () => {
            blocked = true;
            reject(new Error('其他窗口正在使用旧版账本，请关闭其他窗口后重试。'));
        };
        request.onupgradeneeded = event => {
            if (blocked || event.oldVersion !== 0) return request.transaction.abort();
            for (const name of STORES) request.result.createObjectStore(name);
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            if (blocked) return db.close();
            db.onversionchange = () => { db.close(); onClose(); };
            db.onclose = onClose;
            resolve(new LedgerStore(db));
        };
    });
}

// All work is scheduled in request callbacks, without awaiting unrelated work
// inside a live transaction. Only oncomplete acknowledges a successful write.
function transaction(db, names, mode, work) {
    return new Promise((resolve, reject) => {
        let tx;
        try {
            tx = mode === 'readwrite'
                ? db.transaction(names, mode, { durability: 'strict' })
                : db.transaction(names, mode);
        } catch (error) {
            if (!(error instanceof TypeError) || mode !== 'readwrite') throw error;
            tx = db.transaction(names, mode);
        }
        let result, failure;
        tx.oncomplete = () => resolve(result);
        tx.onerror = e => { failure ||= e.target.error; };
        tx.onabort = () => reject(failure || tx.error || new Error('事务已取消，账本未更改。'));
        const guard = fn => event => {
            if (failure) return;
            try { fn(event?.target.result); }
            catch (error) {
                failure = error;
                tx.abort();
            }
        };
        const stores = Object.fromEntries(names.map(name => [name, tx.objectStore(name)]));
        guard(() => work(stores, (request, fn) => { request.onsuccess = guard(fn); }, value => { result = value; }))();
    });
}

function profile(boss, id, position, count) {
    const { name, coHolder, totalRecharge, remaining, notes, createdAt, updatedAt } = boss;
    return { id, position, count, name, coHolder, totalRecharge, remaining, notes, createdAt, updatedAt };
}
function recordKeys(id, start, end) {
    return IDBKeyRange.bound([id, start], [id, end - 1]);
}
function validIndex(value) { return Number.isSafeInteger(value) && value >= 0; }
function validateRow(row) {
    if (!row || typeof row.name !== 'string' || !row.name || !validIndex(row.id) || !validIndex(row.count) || !validIndex(row.position) ||
        !Number.isFinite(row.remaining) || row.remaining < 0 || !Number.isFinite(row.totalRecharge) ||
        row.totalRecharge < 0 || typeof row.coHolder !== 'string' || typeof row.notes !== 'string' ||
        ['__proto__', 'prototype', 'constructor'].includes(row.name)) throw inconsistent();
}

class LedgerStore {
    constructor(db) { this.db = db; }

    // Load just the directory. The read transaction checks both active and
    // recoverable rows so a partial ledger never boots as an empty one.
    load() {
        return transaction(this.db, STORES, 'readonly', (s, read, done) => {
            read(s.meta.get('head'), head => {
                if (!head) {
                    for (const name of STORES) read(s[name].count(), n => { if (n) throw inconsistent(); });
                    return done(null);
                }
                if (!validIndex(head.version) || !head.version || !validIndex(head.next) ||
                    typeof head.config?.clubName !== 'string' || !Array.isArray(head.config.separatorSettings?.multipleSeparators) ||
                    !Array.isArray(head.config.separatorSettings?.separatorSchemes)) throw inconsistent();
                const bosses = Object.create(null);
                const ids = new Set();
                const state = { head, bosses };
                read(s.meta.get('orderBatch'), batch => {
                    // A missing or stale draft must not look like a fresh
                    // batch. Keep the ledger and its export accessible.
                    if (batch === undefined && head.batchRevision === undefined) state.batch = null;
                    else state.batch = batch && batch.revision === head.batchRevision &&
                        validIndex(batch.revision) && batch.revision <= head.version &&
                        batch.orders?.length === head.batchSize && batch.receipts?.length === head.receiptCount
                        ? batch : { damaged: true };
                });
                let total = 0;
                if (head.deleted) {
                    validateRow(head.deleted);
                    ids.add(head.deleted.id);
                }
                read(s.accounts.getAll(), rows => {
                    if (rows.length !== head.bossCount) throw inconsistent();
                    for (const row of rows.sort((a, b) => a.position - b.position)) {
                        validateRow(row);
                        if (ids.has(row.id) || row.id >= head.next || row.position >= head.next || bosses[row.name]) throw inconsistent();
                        ids.add(row.id);
                        bosses[row.name] = row;
                        total += row.count;
                    }
                    if (total !== head.recordCount) throw inconsistent();
                    done(state);
                });
                read(s.records.count(), n => {
                    if (n !== head.recordCount + (head.deleted?.count || 0)) throw inconsistent();
                });
            });
        });
    }

    // All writers, including imports, compare the revision inside the same
    // readwrite transaction that mutates balances. A stale tab cannot win.
    write(version, change) {
        const names = change.type === 'config' ? ['meta'] : STORES;
        return transaction(this.db, names, 'readwrite', (s, read, done) => {
            read(s.meta.get('head'), current => {
                if (version === 0 ? current !== undefined : current?.version !== version) throw conflict();
                if (!current && change.type !== 'replace') throw inconsistent();
                const head = { ...current, version: version + 1, savedAt: new Date().toISOString() };
                const clearBatch = () => {
                    delete head.batchRevision;
                    delete head.batchSize;
                    delete head.receiptCount;
                    s.meta.delete('orderBatch');
                };
                let row;
                switch (change.type) {
                    case 'replace': {
                        const { config, bosses, previous } = change;
                        if (current) {
                            if (!previous) throw inconsistent();
                            s.recovery.put(previous, 'beforeImport');
                            head.backupAt = head.savedAt;
                            s.accounts.clear();
                            s.records.clear();
                        }
                        Object.assign(head, { config, bossCount: 0, recordCount: 0, next: 1, deleted: null });
                        const directory = Object.create(null);
                        for (const boss of Object.values(bosses)) {
                            const id = head.next++;
                            const account = profile(boss, id, id, boss.records.length);
                            validateRow(account);
                            s.accounts.add(account, account.name);
                            boss.records.forEach((record, i) => s.records.add(record, [id, i]));
                            directory[account.name] = account;
                            head.bossCount++;
                            head.recordCount += account.count;
                        }
                        clearBatch();
                        done({ head, bosses: directory, batch: null });
                        break;
                    }
                    case 'batch': {
                        // A batch revision, its receipts and every corresponding
                        // debit share one commit, including the all-boss action.
                        const rows = [];
                        const ids = new Set();
                        for (const { old, record } of change.debits) {
                            if (ids.has(old.id) || record.before !== old.remaining || record.after < 0 ||
                                record.amount <= 0 || !Number.isFinite(record.amount) ||
                                Math.round(record.before * 100) - Math.round(record.amount * 100) !==
                                Math.round(record.after * 100)) throw inconsistent();
                            ids.add(old.id);
                            const row = { ...old, remaining: record.after, updatedAt: head.savedAt, count: old.count + 1 };
                            validateRow(row);
                            read(s.accounts.get(old.name), stored => {
                                if (stored?.id !== old.id || stored.count !== old.count || stored.remaining !== record.before) {
                                    throw conflict();
                                }
                            });
                            s.accounts.put(row, old.name);
                            s.records.add(record, [old.id, old.count]);
                            head.recordCount++;
                            rows.push(row);
                        }
                        const batch = change.batch && { ...change.batch, revision: head.version };
                        if (batch) {
                            head.batchRevision = head.version;
                            head.batchSize = batch.orders.length;
                            head.receiptCount = batch.receipts.length;
                            s.meta.put(batch, 'orderBatch');
                        } else clearBatch();
                        done({ head, rows, batch });
                        break;
                    }
                    case 'config':
                        head.config = change.config;
                        break;
                    case 'put': {
                        const { old, boss, record } = change;
                        const id = old ? old.id : head.next++;
                        const moved = old && old.name !== boss.name;
                        const position = moved ? head.next++ : old?.position ?? id;
                        const count = old?.count || 0;
                        row = profile(boss, id, position, count + (record ? 1 : 0));
                        validateRow(row);
                        if (moved) s.accounts.delete(old.name);
                        if (!old || moved) s.accounts.add(row, row.name);
                        else s.accounts.put(row, row.name);
                        if (!old) head.bossCount++;
                        if (record) {
                            s.records.add(record, [id, count]);
                            head.recordCount++;
                        }
                        break;
                    }
                    case 'delete': {
                        const prior = head.deleted;
                        if (prior?.count) s.records.delete(recordKeys(prior.id, 0, prior.count));
                        head.deleted = change.old;
                        s.accounts.delete(change.old.name);
                        head.bossCount--;
                        head.recordCount -= change.old.count;
                        break;
                    }
                    case 'restore':
                        if (!head.deleted) throw inconsistent();
                        row = { ...head.deleted, position: head.next++ };
                        s.accounts.add(row, row.name);
                        head.bossCount++;
                        head.recordCount += row.count;
                        head.deleted = null;
                        break;
                    default: throw inconsistent();
                }
                s.meta.put(head, 'head');
                if (change.type !== 'replace' && change.type !== 'batch') done({ head, row });
            });
        });
    }

    // A range must contain exactly the expected number of records. Verify the
    // revision on every read, including each page of history.
    history(version, row, start, end) {
        if (end <= start) return Promise.resolve([]);
        return transaction(this.db, ['meta', 'records'], 'readonly', (s, read, done) => {
            read(s.meta.get('head'), head => { if (head?.version !== version) throw conflict(); });
            read(s.records.getAll(recordKeys(row.id, start, end)), records => {
                if (records.length !== end - start) throw inconsistent();
                done(records);
            });
        });
    }

    snapshot(version, rows) {
        return transaction(this.db, ['meta', 'records'], 'readonly', (s, read, done) => {
            read(s.meta.get('head'), head => {
                if (head?.version !== version) throw conflict();
                const bosses = Object.create(null);
                const active = [];
                for (const row of rows) {
                    const { name, coHolder, totalRecharge, remaining, notes, createdAt, updatedAt } = row;
                    const boss = { name, coHolder, totalRecharge, remaining, notes, records: [], createdAt, updatedAt };
                    bosses[name] = boss;
                    if (row.count) active.push(row);
                }
                // Keep JSON in directory order. Read neighbouring account ids
                // together, skipping gaps (including a recoverable deletion).
                // Verify every key in a shared range before assigning records.
                active.sort((a,b) => a.id - b.id);
                for (let start = 0; start < active.length;) {
                    const first = active[start];
                    let end = start + 1, count = first.count;
                    while (end < active.length && active[end].id === active[end-1].id + 1 &&
                        count + active[end].count <= 1024) {
                        count += active[end++].count;
                    }
                    if (end === start + 1) {
                        read(s.records.getAll(recordKeys(first.id, 0, first.count)), records => {
                            if (records.length !== first.count) throw inconsistent();
                            bosses[first.name].records = records;
                        });
                    } else {
                        const chunk = active.slice(start, end);
                        const last = chunk.at(-1);
                        const range = IDBKeyRange.bound([first.id,0],[last.id,last.count-1]);
                        read(s.records.getAllKeys(range), keys => {
                            if (keys.length !== count) throw inconsistent();
                            let index = 0;
                            for (const row of chunk) for (let j = 0; j < row.count; j++) {
                                const key = keys[index++];
                                if (key.length !== 2 || key[0] !== row.id || key[1] !== j) throw inconsistent();
                            }
                        });
                        read(s.records.getAll(range), records => {
                            if (records.length !== count) throw inconsistent();
                            let index = 0;
                            for (const row of chunk) {
                                bosses[row.name].records = records.slice(index, index + row.count);
                                index += row.count;
                            }
                        });
                    }
                    start = end;
                }
                done(bosses);
            });
        });
    }

    beforeImport(version) {
        return transaction(this.db, ['meta', 'recovery'], 'readonly', (s, read, done) => {
            if (version !== undefined) {
                read(s.meta.get('head'), head => { if (head?.version !== version) throw conflict(); });
            }
            read(s.recovery.get('beforeImport'), text => {
                if (!text) throw inconsistent();
                done(text);
            });
        });
    }
}
