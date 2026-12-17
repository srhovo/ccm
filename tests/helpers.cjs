const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve(__dirname, '..');
const baseline = '5fe4a49837da89d2b940e4287e4cef6a2b2fc55a';
const current = readFileSync(resolve(root, 'index.html'), 'utf8');
function original() {
    return process.argv[2] ? readFileSync(process.argv[2], 'utf8')
        : execFileSync('git', ['show', baseline + ':index.html'], { cwd: root, encoding: 'utf8' });
}

async function run(test) {
    const browser = await chromium.launch({
        executablePath: process.env.CHROME || undefined,
        args: ['--disable-gpu']
    });
    const errors = [];
    async function open(html = current, viewport = { width: 1366, height: 768 }) {
        const context = await browser.newContext({ viewport, locale: 'zh-CN', timezoneId: 'Asia/Singapore', reducedMotion: 'reduce' });
        const page = await context.newPage();
        page.setDefaultTimeout(8000);
        page.on('pageerror', e => errors.push(e.message));
        await page.route('**/*', route => route.request().url() === 'https://ccm.test/'
            ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: html }) : route.abort());
        await page.clock.setFixedTime(new Date('2026-06-03T05:07:09Z'));
        await page.addInitScript(() => {
            let seed = 42;
            Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
            window.copies = [];
            Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
                writeText: async text => { window.copies.push(text); },
                readText: async () => window.pasteText || ''
            } });
        });
        await page.goto('https://ccm.test/');
        assert.notEqual(await page.evaluate(() => app.ready), false);
        assert.deepEqual(errors, []);
        return page;
    }
    try {
        await test(open);
        assert.deepEqual(errors, []);
    } finally {
        await browser.close();
    }
}

module.exports = { run, current, original, assert };
