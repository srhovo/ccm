// Reproduce the unsafe path only inside a fresh disposable profile, then
// open the new file at the same origin. Never open a user's browser profile.
const { chromium } = require('playwright');
const { mkdtemp, rm, readFile } = require('node:fs/promises');
const { execFileSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { current, assert } = require('./helpers.cjs');
const pairs = require('./orders-fixture.cjs');
const previous = '385e54debacb729c75b6408eb1a3ebd96c65a9cc';

async function visit(profile, html, check) {
    const ctx = await chromium.launchPersistentContext(profile, {
        executablePath: process.env.CHROME || undefined, args: ['--disable-gpu'],
        reducedMotion: 'reduce', viewport: { width:390, height:844 }
    });
    try {
        const page = ctx.pages()[0] || await ctx.newPage();
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        page.setDefaultTimeout(6000);
        await page.route('**/*', r => r.request().url() === 'https://ccm.test/'
            ? r.fulfill({ contentType:'text/html; charset=utf-8', body:html }) : r.abort());
        await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async text => { window.card = text; } }
        }));
        await page.goto('https://ccm.test/');
        assert.ok(await page.evaluate(() => app.ready));
        const result = await check(page);
        assert.deepEqual(errors, []);
        return result;
    } finally {
        await ctx.close();
    }
}

const exportBosses = p => p.evaluate(async () => JSON.parse(await app.manager.exportData()).bosses);
const amounts = p => p.evaluate(() => ['嘟嘟', '小1'].map(name => app.manager.bosses[name].remaining));

async function checkUpgrade(html, wrongCharge) {
    const profile = await mkdtemp(join(tmpdir(), 'ccm-upgrade-'));
    try {
        const before = await visit(profile, html, async p => {
            await p.evaluate(async () => {
                for (const name of ['嘟嘟', '小1']) await app.manager.addBoss(name, '无', 500);
                app.directory.refresh();
            });
            if (wrongCharge) {
                for (const [i, raw] of pairs.split('\n\n').entries()) {
                    await p.evaluate(text => {
                        const data = new DataTransfer();
                        data.setData('text/plain', text);
                        $('operation-project').dispatchEvent(new ClipboardEvent('paste',
                            { bubbles:true, cancelable:true, clipboardData:data }));
                    }, raw);
                    await p.click('#apply-order-extract-btn');
                    if (i) await p.click('#confirm-yes-btn');
                }
                assert.equal(await p.inputValue('#operation-amount'), '290.4');
                assert.match(await p.innerText('#debit-target'), /小1/);
                await p.click('#copy-and-consume-btn');
                await p.waitForFunction(() => !app.manager.busy && window.card);
                assert.deepEqual(await amounts(p), [500,209.6]);
            } else {
                await p.click('#work-entry');
                await p.fill('#extract-order-input', pairs);
                await p.click('#apply-order-extract-btn');
                await p.locator('[data-action=debit]').first().click();
                await p.waitForFunction(() => !app.manager.busy && app.manager.batch.receipts.length === 1);
                assert.deepEqual(await amounts(p), [368,500]);
            }
            return exportBosses(p);
        });
        await visit(profile, current, async p => {
            assert.deepEqual(await exportBosses(p), before);
            if (wrongCharge) {
                assert.equal(before['小1'].records[0].amount, 290.4);
                assert.equal(await p.locator('.home-group').count(), 0);
                console.log('PASS reproduced 385e54d cross-owner charge and confirmed no retroactive rewrite');
                return;
            }
            const controls = p.locator('.home-group [data-home-action]');
            assert.deepEqual(await controls.allTextContents(), ['复制文字', '复制并扣款']);
            assert.match(await p.innerText('#home-pay-info'), /217\.8.*14\.52/);
            await controls.first().click();
            await p.waitForFunction(() => window.card?.includes('嘟嘟'));
            assert.deepEqual(await exportBosses(p), before);
            await controls.last().click();
            await p.waitForFunction(() => !app.manager.busy && window.card?.includes('小1'));
            assert.deepEqual(await amounts(p), [368,341.6]);
            assert.equal(await p.evaluate(() => app.manager.batch.receipts.length), 2);
            console.log('PASS resumed 385e54d partially paid batch across browser restart, only the unpaid order charged');
        });
    } finally {
        await rm(profile, {recursive:true, force:true});
    }
}

(async () => {
    const html = process.argv[2] ? await readFile(process.argv[2], 'utf8')
        : execFileSync('git', ['show', previous + ':index.html'], { cwd:join(__dirname,'..'), encoding:'utf8' });
    await checkUpgrade(html, true);
    await checkUpgrade(html, false);
})();
