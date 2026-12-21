const { run, assert } = require('./helpers.cjs');
const { readFileSync } = require('node:fs');
const pairs = require('./orders-fixture.cjs');

const [first, second] = pairs.split('\n\n');

async function setup(open, money = 1000) {
    const page = await open(undefined, { width: 390, height: 844 });
    await page.evaluate(async money => {
        const m = app.manager;
        await m.addBoss('嘟嘟', '金鱼', 600);
        await m.addBoss('小1', '清泉', money);
        app.directory.refresh();
        app.selectBoss('小1');
    }, money);
    return page;
}

async function stage(page, input = pairs) {
    await page.click('#work-entry');
    await page.fill('#extract-order-input', input);
    await page.click('#apply-order-extract-btn');
    await page.waitForSelector('#work-modal[open]');
}

async function rollback(open) {
    const p = await setup(open);
    await stage(p);
    const state = () => p.evaluate(async () => [await app.manager.store.load(), await app.manager.exportData(), copies]);
    const before = await state();
    await p.evaluate(() => {
        const proto = IDBObjectStore.prototype, add = proto.add;
        let count = 0;
        proto.add = function(...args) {
            if (this.name === 'records' && ++count === 2) {
                proto.add = add;
                throw new DOMException('full', 'QuotaExceededError');
            }
            return add.apply(this, args);
        };
    });
    await p.click('#debit-all');
    await p.click('#confirm-yes-btn');
    await p.waitForFunction(() => $('status-bar').textContent.includes('存储空间不足'));
    assert.deepEqual(await state(), before, 'partial commit');
    await p.reload();
    await p.evaluate(() => app.ready);
    assert.deepEqual(await state(), before, 'aborted batch changed after reload');
    const outcomes = await p.evaluate(async () => {
        const other = new BossManager();
        await other.initialize(() => {});
        const both = [app.work.ledger, new BatchLedger(other)];
        const results = await Promise.allSettled(both.map(l => l.debit(null, l.current)));
        const { head, bosses, batch } = await other.store.load();
        other.store.db.close();
        return [results.map(r => r.reason?.message.includes('其他页面') ? 'conflict' : r.status).sort(),
            head.recordCount, bosses['嘟嘟'].remaining, bosses['小1'].remaining, batch.receipts.length];
    });
    assert.deepEqual(outcomes, [['conflict', 'fulfilled'], 2, 468, 841.6, 2]);
    await p.reload();
    assert.equal(await p.evaluate(async () => {
        await app.ready;
        const ledger = app.work.ledger;
        try { await ledger.debit(null, ledger.current); } catch (e) { return e.message.includes('没有待扣'); }
        return false;
    }), true);
    console.log('PASS rollback on second write, restart, concurrent connections and replay guard');
}

async function layout(p) {
    for (const [width, height] of [[320, 568], [768, 1024], [1280, 720], [844, 390], [390, 844]]) {
        await p.setViewportSize({ width, height });
        const errors = await p.evaluate(() => {
            const dialog = dialogs.at(-1);
            const nodes = [...dialog.querySelectorAll('button, header, footer, .body, .choices, article, .work-totals')];
            const bad = nodes.filter(el => {
                const b = el.getBoundingClientRect();
                return b.width && (el.scrollWidth > el.clientWidth + 1 || b.right > innerWidth + 1 || b.left < -1);
            });
            if (dialog.querySelector('.body').clientHeight < 92) bad.push(dialog);
            return bad.map(el => el.id || el.className || el.textContent.slice(0, 40));
        });
        assert.deepEqual(errors, [], `${width}x${height}: ${errors}`);
    }
}

async function example(open) {
    const p = await setup(open);
    const click = selector => p.locator(selector).first().click();
    const paste = async (s, append = false) => {
        await p.evaluate(value => { window.pasteText = value; }, s);
        await click(append ? '#append-order-btn' : '#paste-order-btn');
    };
    const last = () => p.evaluate(() => copies.at(-1));
    await click('#extract-order-btn');
    await paste(first);
    await paste('', true);
    assert.equal(await p.inputValue('#extract-order-input'), first);
    await paste(second, true);
    assert.equal(await p.inputValue('#extract-order-input'), pairs);
    assert.match(await p.textContent('#extract-auto-result'), /290\.40/);
    await layout(p);
    await click('#preview-pay');
    assert.equal(await p.isVisible('#debit-all'), false);
    await p.keyboard.press('Escape');
    assert.equal(await p.evaluate(() => app.manager.batch), null);
    await click('#apply-order-extract-btn');
    await p.waitForSelector('#work-modal[open]');
    await layout(p);
    assert.equal(await p.locator('[data-action=debit]').count(), 2);
    assert.equal(await p.evaluate(() => app.manager.head.recordCount), 0);
    await click('[data-view=pay]');
    await layout(p);
    assert.equal(await p.isVisible('#pay-warning'), false);
    assert.match(await p.textContent('#pay-totals'), /217\.8/);
    await click('#copy-pay');
    assert.equal(await last(), '模式：常规结账\n订单数：2\n陪玩人数：3\n下雪：108.9\n日记：59.4\n小澈：49.5');
    await click('#copy-team');
    assert.equal(await last(), '团抽总和 = 6.6 + 7.92 = 14.52');
    await click('[data-copy-row="0"]');
    assert.equal(await last(), '下雪：108.9');
    await click('[data-mode=project]');
    await click('#copy-pay');
    assert.match(await last(), /嘟嘟 \/ 手瓦 \/ 1h40min：2 人 × 49.5 = 99/);
    assert.match(await last(), /小1 \/ 手瓦 \/ 2h：2 人 × 59.4 = 118.8/);
    const [download] = await Promise.all([p.waitForEvent('download'), click('#export-pay')]);
    assert.equal(download.suggestedFilename(), '同项目结账导出.csv');
    assert.match(readFileSync(await download.path(), 'utf8'), /^\uFEFF项目,陪玩名单,[\s\S]*下雪 \/ 日记,59\.4,2,118\.8/);
    await click('[data-mode=smart]');
    await click('#copy-pay');
    assert.match(await last(), /0 群聊×3 \+ 3 单独转账[\s\S]*单独：下雪 108\.9元/);
    await click('[data-view=debit]');
    await click('[data-action=extras]');
    await p.fill('#extra-note', '嘟嘟专用');
    await p.fill('#extra-coin', '20币');
    await click('#save-extra');
    await click('[data-action=debit]');
    await p.waitForSelector('[data-action=copy]');
    const receipt = await last();
    assert.match(receipt, /会员：嘟嘟[\s\S]*本次消费：132[\s\S]*下雪 小澈1h40min手瓦 132[\s\S]*嘟嘟专用[\s\S]*20币/);
    assert.doesNotMatch(receipt, /日记|清泉|小1/);
    await p.reload();
    await p.evaluate(() => app.ready);
    await click('#work-entry');
    await click('[data-action=copy]');
    assert.equal(await last(), receipt);
    await click('#debit-all');
    assert.match(await p.textContent('#confirm-message'), /1 位老板 ¥158\.40/);
    await click('#confirm-yes-btn');
    await p.waitForSelector('[data-group="1"] [data-action=copy]');
    assert.equal(await p.evaluate(() => copies.length), 1);
    await layout(p);
    await click('[data-group="1"] [data-action=copy]');
    assert.match(await last(), /会员：小1[\s\S]*本次消费：158\.4[\s\S]*下雪 日记2h手瓦 158\.4/);
    assert.doesNotMatch(await last(), /嘟嘟|小澈|20币/);
    await p.evaluate(() => {
        navigator.clipboard.write = async items => {
            const blob = await items[0].getType('image/png');
            window.picture = [blob.type, blob.size, app.sharing.receipt.name];
        };
    });
    await click('#batch-format [data-format=image]');
    await click('[data-action=copy]');
    await p.waitForFunction(() => window.picture);
    const [type, bytes, name] = await p.evaluate(() => picture);
    assert.equal(type, 'image/png');
    assert.ok(bytes > 2000);
    assert.equal(name, '嘟嘟');
    await click('[data-action=text]');
    assert.equal(await p.inputValue('#batch-text'), receipt);
    await p.keyboard.press('Escape');
    await click('#batch-append');
    await paste(first);
    assert.equal(await p.isVisible('#preview-pay'), false);
    await click('#apply-order-extract-btn');
    await click('#confirm-no-btn');
    assert.equal(await p.evaluate(() => app.manager.batch.orders.length), 2);
    await click('#apply-order-extract-btn');
    await click('#confirm-yes-btn');
    await p.waitForSelector('[data-group="2"]');
    assert.equal(await p.locator('[data-action=debit]').count(), 1);
    assert.match(await p.textContent('#batch-totals'), /132\.00/);
    await click('[data-view=pay]');
    assert.match(await p.textContent('#team-equation'), /21\.12/);
    await click('#end-batch');
    await click('#confirm-yes-btn');
    await p.waitForFunction(() => !app.manager.batch);
    const snapshot = await p.evaluate(async () => JSON.parse(await app.manager.exportData()));
    assert.equal(snapshot.bosses['嘟嘟'].remaining, 468);
    assert.equal(snapshot.bosses['小1'].remaining, 841.6);
    assert.deepEqual(Object.values(snapshot.bosses).map(b => b.records.length), [1, 1]);
    console.log('PASS two-boss example, preview, append, responsive tabs, 3 modes, CSV, text and PNG, duplicate confirmation');
}

async function protectedEdits(open) {
    const p = await setup(open, 10);
    await p.evaluate(text => {
        const html = text.split('\n').map(s => '<div>' + s + '</div>').join('');
        navigator.clipboard.read = async () => [new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([text.split('\n\n')[0]], { type: 'text/plain' })
        })];
    }, pairs.replace('小1', '未入库'));
    await p.click('#work-entry');
    await p.click('#paste-order-btn');
    await p.waitForFunction(() => app.orders.parsed.length === 2);
    await p.click('#apply-order-extract-btn');
    await p.waitForSelector('[data-action=bind]:visible');
    assert.equal(await p.isDisabled('#debit-all'), true);
    const bind = async name => {
        await p.click('[data-order="1"] [data-action=bind]');
        await p.fill('#bind-search', name);
        await p.click(`#bind-list [data-name="${name}"]`);
        await p.waitForSelector('#bind-modal[open]', { state: 'detached' });
    };
    await bind('小1');
    assert.equal(await p.isDisabled('#debit-all'), true);
    assert.match(await p.textContent('#debit-groups'), /还差 ¥148\.40/);
    assert.equal(await p.evaluate(async () => {
        const l = app.work.ledger;
        try { await l.debit(null, l.current); } catch { return app.manager.head.recordCount; }
    }), 0);
    await bind('嘟嘟');
    assert.equal(await p.locator('[data-action=debit]').count(), 1);
    await p.click('[data-action=debit]');
    await p.waitForSelector('[data-action=copy]');
    const state = await p.evaluate(async () => {
        const m = app.manager;
        const json = await m.exportData();
        const ok = await m.importData(json);
        return [copies[0], JSON.parse(json).bosses, json.includes('orderBatch'), ok, m.batch, (await m.store.load()).batch];
    });
    assert.match(state[0], /本次消费：290\.4[\s\S]*下雪 小澈[\s\S]*下雪 日记/);
    assert.equal(state[1]['嘟嘟'].records.length, 1);
    assert.equal(state[1]['小1'].records.length, 0);
    assert.deepEqual(state.slice(2), [false, true, null, null]);
    console.log('PASS multipart paste, unmatched account, insufficient funds, manual rebind, shared receipt, import reset');
}

async function missingFields(open) {
    const p = await setup(open);
    const raw = first.replace('团抽：6.6', '').replace('到手：49.5', '');
    await stage(p, raw);
    await p.click('[data-action=debit]');
    await p.waitForSelector('[data-action=copy]');
    const before = await p.evaluate(() => app.manager.exportData());
    await p.click('[data-view=pay]');
    for (const id of ['copy-team', 'copy-pay', 'export-pay']) assert.equal(await p.isDisabled('#' + id), true);
    await p.click('#fill-pay');
    await p.fill('[data-key=payout]', '-3');
    await p.click('#save-pay');
    assert.equal(await p.isVisible('#fill-modal'), true);
    await p.fill('[data-key=payout]', '49.5');
    await p.click('#save-pay');
    await p.waitForSelector('#copy-pay:enabled');
    assert.equal(await p.isDisabled('#copy-team'), true);
    await p.click('#fill-pay');
    await p.fill('[data-key=team]', '6.6');
    await p.click('#save-pay');
    await p.waitForSelector('#copy-team:enabled');
    assert.equal(await p.evaluate(() => app.manager.exportData()), before);
    await p.reload();
    await p.evaluate(() => app.ready);
    await p.click('#work-entry');
    await p.click('[data-view=pay]');
    assert.match(await p.textContent('#pay-totals'), /¥99/);
    assert.match(await p.textContent('#team-equation'), /= 6.6$/);
    await p.evaluate(() => {
        navigator.clipboard.writeText = async () => { throw new Error('denied'); };
        document.execCommand = () => false;
    });
    await p.click('#copy-pay');
    await p.waitForSelector('#batch-text-modal[open]');
    assert.match(await p.inputValue('#batch-text'), /模式：常规结账[\s\S]*小澈：49\.5/);
    await p.keyboard.press('Escape');
    assert.deepEqual(await p.evaluate(text => repeatedOrders(readOrders(text, app.manager), app.manager.batch.orders), raw), [1]);
    assert.equal(await p.evaluate(() => app.manager.head.recordCount), 1);
    console.log('PASS missing vs zero, supplemental settlement, unchanged ledger and duplicate detection across reload');
}

async function parsing(open) {
    const p = await setup(open);
    const result = await p.evaluate(async raw => {
        const m = app.manager;
        const orders = readOrders(raw.replace(/\n\n/g, '\n').replaceAll('派单', '派单员').replaceAll('陪陪', '陪玩')
            .replaceAll('老板', '客户').replaceAll('总价', '总额').replaceAll('到手', '到手价'), m);
        const partial = readOrders('陪陪：A\n类型：唱\n总价：2\n\n老板：小1\n陪陪：B\n类型：舞\n总价：3', m);
        const n = name => '陪陪：' + name + '\n老板：小1\n类型：舞\n总价：20\n到手：10\n团抽：０';
        const many = readOrders(['=A', '一', '二', '三', '四', '五', '六', '七'].map(n).join('\n'), m);
        const data = settlementFor(many);
        const report = mode => settlementReport(many, data, mode);
        const common = report('common'), project = report('project'), smart = report('smart');
        const large = readOrders(n(Array.from({ length: 110 }, (_, i) => '人' + i).join(' ')), m);
        const fast = smartSettlement(large, settlementFor(large).people);
        const cents = settlementFor(readOrders(n('单人').replace('10', '0.000025') + '\n' +
            n('单人').replace('10', '0.000075'), m));
        const duplicate = settlementFor(readOrders(n('甲 甲'), m));
        const badSum = settlementFor(readOrders(n('A') + '\n派抽：2', m));
        await app.work.ledger.add(orders);
        await m.updateBoss('嘟嘟', { name: '新名' });
        await m.deleteBoss('小1');
        await m.addBoss('小1', '', 800);
        const groups = batchGroups(m.batch, m);
        return [orders.map(o => o.amount), partial.map(o => o.bossName), common.summary.split('\n').length,
            project.summary.split('\n').length, common.csv.includes("'=A,10,10 = 10"), data.teamReady, data.fee,
            smart.rows[0].tags.length, smart.rows[0].amount, data.smart.labor, fast.bounded, fast.groups[0].names.length,
            payText(cents.pay), duplicate.issues.length, badSum.unbalanced, groups[0].account.name, groups[1].problem];
    }, pairs);
    assert.deepEqual(result, [[132, 158.4], ['', '小1'], 11, 11, true, true, 0, 8, '10', 3, true, 110,
        '0.0001', 1, [1], '新名', '请先匹配老板']);
    console.log('PASS aliases, no blank lines, integer zeros, no truncation, formula escaping, smart fallback, ID reuse guard');
}

async function scaleAndContinuity(open) {
    const p = await setup(open);
    await p.click('#extract-order-btn');
    await p.fill('#extract-order-input', first);
    await p.click('#apply-order-extract-btn');
    await p.click('#extract-order-btn');
    await p.fill('#extract-order-input', second);
    assert.equal(await p.innerText('#apply-order-extract-btn'), '一起分单');
    await p.click('#apply-order-extract-btn');
    await p.click('#confirm-yes-btn');
    await p.waitForSelector('#work-modal[open]');
    assert.equal(await p.inputValue('#operation-amount'), '');
    assert.equal(await p.locator('[data-action=debit]').count(), 2);
    await p.keyboard.press('Escape');
    await p.evaluate(async () => {
        const m = app.manager;
        const lines = [];
        for (let i = 0; i < 55; i++) {
            await m.addBoss('雪' + i, '', 80);
            lines.push('老板：雪' + i + '\n陪陪：陪' + i + '\n类型：舞\n总价：10\n到手：5\n团抽：1');
        }
        await app.work.ledger.add(readOrders(lines.join('\n'), m));
    });
    assert.equal(await p.locator('.home-group').count(), 4);
    assert.match(await p.innerText('#home-more'), /57 组/);
    await p.click('#home-more');
    await p.fill('#group-search', '陪53');
    await layout(p);
    assert.equal(await p.locator('.debit-card:visible').count(), 1);
    await p.click('#debit-all');
    assert.equal(await p.isVisible('#confirm-modal'), false);
    assert.equal(await p.locator('.debit-card:visible').count(), 57);
    await p.click('#debit-all');
    assert.match(await p.textContent('#confirm-message'), /57 位老板 ¥840\.40/);
    await p.click('#confirm-yes-btn');
    await p.waitForFunction(() => app.manager.batch.receipts.length === 57);
    await p.fill('#group-search', '雪54');
    await p.click('[data-action=copy]:visible');
    assert.match(await p.evaluate(() => copies.at(-1)), /会员：雪54[\s\S]*陪54舞 10/);
    await p.click('[data-view=pay]');
    await p.click('[data-mode=smart]');
    await p.click('#copy-pay');
    assert.match(await p.evaluate(() => copies.at(-1)), /每人5元：[\s\S]*陪54/);
    await p.reload();
    assert.deepEqual(await p.evaluate(async () => {
        await app.ready;
        return [app.manager.head.recordCount, app.manager.batch.receipts.length, app.manager.bosses['雪54'].remaining];
    }), [57, 57, 70]);
    // An incomplete draft must not present a fresh bulk-debit action.
    await p.evaluate(() => transaction(app.manager.store.db, ['meta'], 'readwrite', s => s.meta.delete('orderBatch')));
    await p.reload();
    await p.evaluate(() => app.ready);
    assert.match(await p.textContent('#work-status'), /异常/);
    assert.equal(await p.evaluate(async () => JSON.parse(await app.manager.exportData()).bosses['雪54'].remaining), 70);
    console.log('PASS separate previous single, 57 owners, filtered action guard, 57 receipts, damaged draft isolation');
}

run(async open => {
    await rollback(open);
    await example(open);
    await protectedEdits(open);
    await missingFields(open);
    await parsing(open);
    await scaleAndContinuity(open);
});
