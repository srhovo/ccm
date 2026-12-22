const $ = id => document.getElementById(id);
function showValue(id, value) {
    const node = $(id), text = String(value);
    if (node.textContent !== text) node.textContent = text;
}
function reportFailure(error) {
    const message = storageMessage(error);
    $('storage-state').textContent = message;
    $('storage-state').classList.add('danger');
    notify(message, true);
}
function handled(handler) {
    return event => {
        try {
            const result = handler(event);
            if (result?.then) Promise.resolve(result).catch(reportFailure);
        } catch (error) { reportFailure(error); }
    };
}
const on = (id, type, handler) => $(id).addEventListener(type, handled(handler));
function bind(actions) {
    for (const [id, handler] of Object.entries(actions)) on(id, 'click', handler);
}
function escapeHTML(value) {
    return String(value ?? '').replace(/[&<>'"]/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[char]));
}
function icon(name) {
    return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}
function renderLock(id, locked) {
    $(id).innerHTML = locked ? icon('unlock') + '解锁' : icon('lock') + '锁定';
    $(id).classList.toggle('locked', locked);
}

// Native dialogs own focus containment, Escape and focus restoration.
// Keep feedback in the top layer, including during nested confirmations.
const dialogs = [];
let noticeTimer;
function notify(message, error = false) {
    const bar = $('status-bar');
    clearTimeout(noticeTimer);
    bar.hidden = false;
    bar.classList.toggle('error', error);
    bar.textContent = message;
    noticeTimer = setTimeout(() => { bar.hidden = true; }, error ? 5200 : 2900);
}
function moveNotice() {
    const bar = $('status-bar');
    bar.hidden = true;
    (dialogs.at(-1) || document.body).append(bar);
    document.body.classList.toggle('modal-open', dialogs.length > 0);
}
function openDialog(id, focusId) {
    const dialog = $(id);
    if (dialog.open) return;
    dialogs.push(dialog);
    moveNotice();
    dialog.showModal();
    dialog.querySelector('.body').scrollTop = 0;
    if (focusId) $(focusId).focus({ preventScroll: true });
}
function closeDialog(dialog = dialogs.at(-1)) {
    if (!dialog || dialog !== dialogs.at(-1)) return;
    dialogs.pop();
    dialog.close();
    moveNotice();
    dialog.dispatchEvent(new Event('dismiss'));
}
function initDialogs() {
    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.addEventListener('cancel', e => {
            e.preventDefault();
            closeDialog(dialog);
        });
        let backdropStart = false;
        const outside = e => {
            if (e.target !== dialog) return false;
            const b = dialog.getBoundingClientRect();
            return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
        };
        dialog.addEventListener('pointerdown', e => { backdropStart = outside(e); });
        dialog.addEventListener('click', e => {
            if (e.target.closest('[data-close]') || (backdropStart && outside(e))) closeDialog(dialog);
        });
    }
    on('scheme-name', 'keydown', e => {
        if (e.key === 'Enter' && !e.isComposing) $('confirm-yes-btn').click();
    });
    on('confirm-modal', 'dismiss', () => { $('confirm-yes-btn').onclick = null; });
}
function confirmAction(message, accept, { value, label = '确定删除' } = {}) {
    const editing = value !== undefined;
    const input = $('scheme-name');
    input.hidden = !editing;
    input.value = value ?? '';
    $('confirm-title').textContent = editing ? '方案名称' : '确认操作';
    $('confirm-message').textContent = message;
    const yes = $('confirm-yes-btn');
    yes.className = editing ? 'primary' : 'destructive';
    yes.textContent = label;
    yes.onclick = () => {
        const name = input.value;
        closeDialog();
        if (!editing || name.trim()) handled(accept)(name);
    };
    openDialog('confirm-modal', editing ? 'scheme-name' : 'confirm-no-btn');
    if (editing) input.select();
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        // Older webviews may only expose the selection-based copy command.
        const previous = document.activeElement;
        const area = document.createElement('textarea');
        area.className = 'sr-only';
        area.value = text;
        area.readOnly = true;
        (dialogs.at(-1) || document.body).append(area);
        try {
            area.focus({ preventScroll: true });
            area.select();
            return document.execCommand('copy');
        } catch {
            return false;
        } finally {
            area.remove();
            previous?.focus({ preventScroll: true });
        }
    }
}

// Safari may require a clipboard call during the tap itself. Resolve the
// deferred content only after commit. A failed transaction supplies no receipt.
function prepareClipboard(type = 'text/plain') {
    try {
        if (!navigator.clipboard?.write || !window.ClipboardItem) return null;
    } catch { return null; }
    let deliver, cancel;
    const content = new Promise((resolve, reject) => { deliver = resolve; cancel = reject; });
    content.catch(() => {});
    try {
        const task = navigator.clipboard.write([new ClipboardItem({ [type]: content })])
            .then(() => true, () => false);
        return {
            cancel: () => cancel(new Error('未扣款')),
            async finish(value) {
                if (type === 'text/plain') {
                    deliver(new Blob([value], { type }));
                    return await task || copyText(value);
                }
                deliver(value);
                return task;
            }
        };
    } catch {
        cancel(new Error('当前浏览器不支持延迟复制'));
        return null;
    }
}
