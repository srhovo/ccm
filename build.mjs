// A deterministic, zero-dependency build. The published HTML also works offline.
import { readFileSync, writeFileSync } from 'node:fs';
import { Script } from 'node:vm';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const src = name => read('./src/' + name);
const modules = ['storage', 'data', 'manager', 'receipt', 'scenery', 'poster', 'ui', 'live-receipt', 'receipt-art', 'receipt-designs', 'sharing', 'studio', 'directory', 'schemes', 'matching', 'order-reader', 'batch', 'settlement', 'order-panel', 'workbench', 'orders', 'backup', 'app'];
const script = ["'use strict';", ...modules.map(name => '// ' + name + '.js\n' + src(name + '.js'))].join('\n');
new Script(script);
const styles = ['base', 'workspace', 'dialogs', 'responsive', 'workbench', 'studio'].map(name => src(name + '.css')).join('\n');
const icons = JSON.parse(src('icons.json'));
const symbols = Object.entries(icons).map(([name, path]) =>
    `<symbol id="i-${name}" viewBox="0 0 24 24"><path d="${path}"/></symbol>`
).join('\n');
const blocks = {
    styles, symbols, script,
    studio: src('studio.html'),
    dialogs: src('dialogs.html') + src('workbench.html'),
    art: src('membership.svg'),
    empty: src('directory.svg')
};
const html = src('page.html').replace(/{{(\w+)}}/g, (_, key) => {
    if (!Object.hasOwn(blocks, key)) throw new Error('Unknown include ' + key);
    return blocks[key];
}).replace(/\[icon:([\w-]+)\]/g, (_, name) => {
    if (!icons[name]) throw new Error('Unknown icon ' + name);
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
});
if (process.argv.includes('--check')) {
    if (read('index.html') !== html) throw new Error('Run node build.mjs to refresh index.html');
} else {
    writeFileSync(new URL('index.html', import.meta.url), html);
}
