const fs = require('fs');
const vm = require('vm');
const path = require('path');

global.window = { __TEMP_DASH_SKIP_BOOT__: true };
global.document = {
  getElementById() { return {}; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
vm.runInThisContext(source, { filename: 'app.js' });
const { modalShortcutAction } = window.TempAppDebug;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(modalShortcutAction({ key: 'Enter' }) === 'apply', 'Enter must map to Apply');
assert(modalShortcutAction({ key: 'Escape' }) === 'close', 'Escape must map to Close/Cancel');
assert(modalShortcutAction({ key: 'F4', altKey: true }) === 'close', 'Alt+F4 must map to Close/Cancel');
assert(modalShortcutAction({ key: 'F4', altKey: false }) === null, 'plain F4 must not close dialogs');
assert(modalShortcutAction({ key: 'Enter', altKey: true }) === null, 'Alt+Enter must not Apply');
assert(modalShortcutAction({ key: 'a' }) === null, 'unrelated keys must be ignored');

console.log('Modal keyboard shortcut verification: OK');
