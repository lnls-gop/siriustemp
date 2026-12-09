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
const template = fs.readFileSync(path.join(__dirname, '..', 'templates', 'index.html'), 'utf8');
const styles = fs.readFileSync(path.join(__dirname, '..', 'static', 'css', 'styles.css'), 'utf8');
vm.runInThisContext(source, { filename: 'app.js' });

const {
  collectMonitorableSelections,
  multiViewSummary,
  monitorTitleForSelections,
} = window.TempAppDebug;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const systems = [
  {
    name: 'LINAC', pv_count: 30, direct_key: null,
    secondaries: [
      { name: 'RF', key: 'LINAC::RF', pv_count: 10 },
      { name: 'VACUUM', key: 'LINAC::VACUUM', pv_count: 20 },
    ],
  },
  {
    name: 'BOOSTER', pv_count: 15, direct_key: 'BOOSTER',
    secondaries: [],
  },
  {
    name: 'STORAGE RING', pv_count: 40, direct_key: null,
    secondaries: [
      { name: 'RF', key: 'STORAGE RING::RF', pv_count: 40 },
    ],
  },
];

const items = collectMonitorableSelections(systems);
assert(items.length === 4, 'global selector must enumerate every monitorable subsystem/direct selection');
assert(items.some((item) => item.key === 'BOOSTER' && item.direct && item.name === 'Direct monitoring'),
  'systems without secondary blocks must remain globally monitorable');
assert(items.find((item) => item.key === 'LINAC::RF').system === 'LINAC',
  'each global item must keep its parent system identity');

const summary = multiViewSummary(['LINAC::RF', 'STORAGE RING::RF'], systems);
assert(summary.selectionCount === 2, 'summary must count selected subsystems');
assert(summary.pvCount === 50, 'summary must total selected PV counts');
assert(summary.systemCount === 2, 'summary must count distinct parent systems');

assert(monitorTitleForSelections(['LINAC::RF'], 'global', null) === 'LINAC · RF',
  'single-panel global selection must keep the normal selection title');
assert(monitorTitleForSelections(['LINAC::RF', 'STORAGE RING::RF'], 'global', null) === 'MULTIVIEW · 2 SUBSYSTEMS',
  'mixed global Multiview must use a neutral global title');
assert(monitorTitleForSelections(['LINAC::RF', 'LINAC::VACUUM'], 'local', 'LINAC') === 'LINAC · 2 SUBSYSTEMS',
  'existing local Multiview title must remain unchanged');

assert(template.includes('id="global-multiview-modal"'), 'Global Multiview modal must exist');
assert(template.includes('id="global-multiview-search"'), 'Global Multiview search field must exist');
assert(template.includes('id="global-multiview-clear"'), 'Global Multiview Clear All control must exist');
assert(template.includes('id="global-multiview-open"'), 'Global Multiview Open control must exist');
assert(source.includes('data-action="global-multiview"'), 'Home must expose the Global Multiview launcher');
assert(source.includes('${monitorModeIcon(true)}') && source.includes('${monitorModeIcon(false)}'), 'Multiview and Screen Cycle must share the vector monitor frame');

assert(styles.includes('.multiview-launcher-button,') && styles.includes('border: 0 !important;')
  && styles.includes('background: transparent !important;') && styles.includes('box-shadow: none !important;'),
  'Multiview launcher icon must render without a surrounding visual button box');
assert(source.includes('data-action="panel-more"') && source.includes('panel-secondary-actions'),
  'FIT SCREEN graph panels must expose a three-dot overflow control for secondary graph actions');
assert(styles.includes('.monitor-grid.multi.fit-screen .panel-header-actions > .panel-secondary-actions')
  && styles.includes('.monitor-panel.panel-controls-open .panel-secondary-actions'),
  'FIT SCREEN must hide secondary graph controls until the three-dot pop-up is opened');
assert(source.includes('openGlobalMultiview(state.activeSelections)'),
  'EDIT MULTIVIEW must reopen the global selector with the active panels selected');
assert(source.includes('stats.selectionCount >= 8 || stats.pvCount >= 450'),
  'large selections must warn instead of being blocked');
assert(styles.includes('.global-multiview-dialog'), 'Global Multiview dialog must have dedicated responsive styling');
assert(source.includes('data-action=\"toggle-fit-screen\"') && source.includes('fit-screen-icon-button'), 'Multiview must expose the FIT SCREEN icon control');
assert(source.includes('state.fitScreenEnabled: false') === false, 'Fit Screen state is initialized separately from the default layout');
assert(source.includes('fitScreenEnabled: false'), 'Fit Screen must be disabled by default');
assert(source.includes('keys.length > 1 ? \"multi\" : \"single\"'), 'default Multiview grid must remain the v1.10.0 multi layout');
assert(styles.includes('.monitor-grid.multi.fit-screen'), 'optional Fit Screen must have dedicated viewport styling');
const fitBlock = styles.split('/* Optional MultiView Fit Screen', 2)[1] || '';
assert(source.includes('panel.style.setProperty("grid-column"'), 'Fit Screen must assign explicit balanced grid spans to each panel');
assert(source.includes('calculateBalancedMultiviewFit(monitorRawItems()'), 'Fit Screen must calculate a PV-density-aware balanced rows x columns matrix');


console.log('Global MultiView verification: OK');
