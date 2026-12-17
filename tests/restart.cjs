// Reuse one disposable on-disk browser profile across two browser processes.
const { chromium } = require('playwright');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { current, assert } = require('./helpers.cjs');

async function visit(profile, test) {
    const context = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROME || undefined,
        args: ['--disable-gpu']
    });
    try {
        const page = context.pages()[0] || await context.newPage();
        await page.route('**/*', r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: current }));
        await page.goto('https://ccm.test/');
        assert.ok(await page.evaluate(() => app.ready));
        return await page.evaluate(test);
    } finally {
        await context.close();
    }
}

(async () => {
    const profile = await mkdtemp(join(tmpdir(), 'ccm-restart-'));
    try {
        const first = await visit(profile, async () => {
            const m = app.manager;
            await m.addBoss('重启测试', '会员', 10);
            m.selectBoss('重启测试');
            await m.recharge(77.28);
            await m.consume({ amount: '14.09', project: '测试消费' });
            await m.updateClubName('测试·俱乐部');
            return JSON.parse(await m.exportData());
        });
        const second = await visit(profile, async () => JSON.parse(await app.manager.exportData()));
        assert.deepEqual(second.config, first.config);
        assert.deepEqual(second.bosses, first.bosses);
        assert.equal(second.bosses['重启测试'].remaining, 73.19);
        assert.equal(second.bosses['重启测试'].records.length, 2);
        console.log('PASS balances, transactions and settings survived browser process restart');
    } finally {
        await rm(profile, { recursive: true, force: true });
    }
})();
