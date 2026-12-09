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
const {
  planPanelItems, calculateMultiviewFitScale, calculateMultiviewFit,
  fitDensityClass, fitRowPattern, balancedFitPanelPlan, applyFitManualOverrides, calculateBalancedMultiviewFit,
  minimumFitSpanTracks,
  resolveAutoLayoutProfile, typographyScalesForLayout, statusDecorationsVisibleForModes,
} = window.TempAppDebug;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function plan(counts) {
  return planPanelItems(counts.map((pvCount, index) => ({ key: `K${index}`, pvCount, index })));
}
function planForProfile(counts, profile) {
  return planPanelItems(counts.map((pvCount, index) => ({ key: `K${index}`, pvCount, index })), profile);
}
function wideCounts(counts) {
  return plan(counts).filter((item) => item.wide).map((item) => item.pvCount);
}

let p = plan([20]);
assert(p.length === 1 && p[0].wide, 'single chart must be full width');

p = plan([20, 40]);
assert(p.every((item) => !item.wide), 'two compact charts should share one row');

p = plan([20, 40, 30]);
assert(p[0].wide && p[0].pvCount === 40, 'odd compact selection must promote the largest chart');
assert(p.filter((item) => !item.wide).length === 2, 'remaining odd compact set must become an even pair');

p = plan([40, 30, 20, 10]);
assert(p.filter((item) => item.wide).map((item) => item.pvCount).join(',') === '40,30',
  'four compact charts must promote the two largest so the remainder stays paired');

p = plan([60, 20, 40]);
assert(p[0].wide && p[0].pvCount === 60, '>50 PV chart must be full width');
assert(p.filter((item) => !item.wide).length === 2, 'two smaller charts remain paired');

p = plan([150, 20, 40, 30]);
const wides = p.filter((item) => item.wide);
assert(wides.length === 2, 'one dense + three compact must promote one compact to avoid an orphan');
assert(wides[0].pvCount === 150 && wides[1].pvCount === 40, 'wide charts should prioritize data density');
assert(p.filter((item) => !item.wide).length === 2, 'remaining compact charts should be paired');

p = plan([80, 70, 20, 30, 40]);
assert(p.filter((item) => item.wide).map((item) => item.pvCount).join(',') === '80,70,40',
  'all dense charts plus largest orphan compact chart must be full width');
assert(p.filter((item) => !item.wide).length === 2, 'remaining small charts should be paired');

p = plan([100, 45, 35, 25, 20, 15, 10]);
assert(p.filter((item) => item.wide).map((item) => item.pvCount).join(',') === '100,45,35',
  'every compact trio must promote the largest charts before the remaining panels are paired');
assert(p.filter((item) => !item.wide).map((item) => item.pvCount).join(',') === '25,20,15,10',
  'after trio promotions the remaining compact charts must stay paired');

p = planForProfile([40, 30, 20], 'tv_uhd');
assert(p.every((item) => !item.wide) && p.every((item) => item.gridSpan === 2),
  'UHD compact-only odd selection must use one row with three equal columns');

p = planForProfile([40, 30, 20, 10, 5], 'tv_uhd');
assert(p.map((item) => item.gridSpan).join(',') === '3,3,2,2,2',
  'five UHD compact charts must decompose into one 2-column row and one 3-column row');

p = planForProfile([40, 30, 20, 10, 5, 4, 3], 'tv_uhd');
assert(p.map((item) => item.gridSpan).join(',') === '3,3,3,3,2,2,2',
  'seven UHD compact charts must decompose into two 2-column rows and one 3-column row');

p = planForProfile([40, 35, 30, 25, 20, 15], 'tv_uhd');
assert(p.map((item) => item.gridSpan).join(',') === '3,3,3,3,3,3',
  'even UHD compact selections must use only 2-column rows');

p = planForProfile([40, 38, 36, 34, 32, 30, 28, 26, 24, 22, 20], 'tv_uhd');
assert(p.map((item) => item.gridSpan).join(',') === '3,3,2,2,2,2,2,2,2,2,2',
  'eleven UHD compact charts must use one 2-column row followed by three 3-column rows');

let layout = resolveAutoLayoutProfile(1920, 1200);
assert(layout.profile === 'monitor_1920x1200', '1920x1200 must select the monitor profile');
assert(layout.max_columns === 2 && layout.chart_height === 480 && layout.ui_scale === 1.08, '1920x1200 monitor defaults must be stable');

layout = resolveAutoLayoutProfile(1920, 1080, { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040 }, 1);
assert(layout.profile === 'full_hd_1920x1080', '1920x1080 must select the FULL HD profile');
assert(layout.max_columns === 2 && layout.chart_height === 430 && layout.ui_scale === 1.00, 'FULL HD defaults must be stable');

layout = resolveAutoLayoutProfile(3840, 1200);
assert(layout.profile === 'responsive_wide', '3840x1200 must select the automatic wide-workspace layout');
assert(layout.max_columns === 4, 'wide automatic layout should allow four compact columns');

layout = resolveAutoLayoutProfile(3840, 2160);
assert(layout.profile === 'tv_uhd', '3840x2160 must select the UHD TV profile');
assert(layout.ui_scale === 1.55 && layout.max_columns === 3, 'UHD profile must enlarge the HMI and use three columns');
const uhdTypography = typographyScalesForLayout(layout);
assert(uhdTypography.chartText === 1.65 && uhdTypography.chartMeta === 1.75 && uhdTypography.hover === 1.60,
  'UHD profile must scale chart text, metadata and hover independently');
const monitorTypography = typographyScalesForLayout({ profile: 'monitor_1920x1200', ui_scale: 1.08 });
assert(monitorTypography.chartText === 1 && monitorTypography.chartMeta === 1.18 && monitorTypography.hover === 1,
  '1920x1200 must keep chart text stable while enlarging metadata proportionally');

layout = resolveAutoLayoutProfile(1920, 1080, { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040 }, 2);
assert(layout.profile === 'full_hd_1920x1080', 'DPR alone must not promote a 1920-class desktop to WUXGA or UHD');

layout = resolveAutoLayoutProfile(1280, 800, { width: 2560, height: 800, availWidth: 2560, availHeight: 780 }, 1.5);
assert(layout.profile === 'responsive_wide', 'scaled wide desktop must use the automatic wide-workspace layout');

layout = resolveAutoLayoutProfile(1920, 1050, { width: 3840, height: 1200, availWidth: 3840, availHeight: 1160 }, 1);
assert(layout.profile === 'responsive_wide', 'wide screen geometry must select the automatic wide-workspace layout even with a narrower viewport');

layout = resolveAutoLayoutProfile(1920, 1050, { width: 3840, height: 1200, availWidth: 3840, availHeight: 1160 }, 2);
assert(layout.profile === 'responsive_wide', 'already-wide CSS screen geometry must remain an automatic wide workspace even with DPR/browser zoom');

layout = resolveAutoLayoutProfile(1366, 768);
assert(layout.profile === 'responsive', 'smaller viewports must use the responsive fallback');


assert(statusDecorationsVisibleForModes(['mode_2']) === false,
  'single THERMAL graph must hide WARNING and HIHI/HI/LO/LOLO legend');
assert(statusDecorationsVisibleForModes(['mode_2', 'mode_2']) === false,
  'all-THERMAL MultiView must hide WARNING and alarm legend');
assert(statusDecorationsVisibleForModes(['mode_2', 'mode_1']) === true,
  'mixed MultiView must keep WARNING and alarm legend for the ALARMS graph');


let fitScale = calculateMultiviewFitScale(900, 900);
assert(fitScale === 1, 'Fit Screen must not enlarge a Multiview that already fits');

fitScale = calculateMultiviewFitScale(1200, 600);
assert(Math.abs(fitScale - 0.5) < 1e-9, 'Fit Screen must uniformly scale the existing layout to the available height');

fitScale = calculateMultiviewFitScale(2400, 600);
assert(Math.abs(fitScale - 0.25) < 1e-9, 'dense Multiviews must retain the same panel layout and use proportional scaling');


let fitMatrix = calculateMultiviewFit(5, 1620, 670, 6);
assert(fitMatrix.columns === 3 && fitMatrix.rows === 2,
  'five-panel FULL HD Fit Screen should use a 3x2 matrix to exploit horizontal space');
fitMatrix = calculateMultiviewFit(6, 3300, 1600, 6);
assert(fitMatrix.columns >= 3 && fitMatrix.rows <= 2,
  'wide UHD Fit Screen should use at least three columns for six panels');



assert(fitDensityClass(51).name === 'high', 'more than 50 PVs must be high density');
assert(fitDensityClass(50).name === 'medium', '50 PVs must remain medium density');
assert(fitDensityClass(21).name === 'medium', '21 PVs must be medium density');
assert(fitDensityClass(20).name === 'low', '20 PVs must be low density');

function fitItems(counts) {
  return counts.map((pvCount, index) => ({ key: `F${index}`, index, pvCount }));
}
function pattern(counts) {
  return fitRowPattern(fitItems(counts)).join('+');
}

assert(pattern([20, 10]) === '2', 'two panels must share one complete row');
assert(pattern([80, 70, 20]) === '2+1', 'three panels must use 2+1 for dense-pair readability');
assert(pattern([80, 70, 20, 10]) === '2+2', 'four panels must use a balanced 2x2 layout');
assert(pattern([80, 70, 20, 10, 5]) === '3+2', 'five panels must use 3+2 with no orphan cell');
assert(pattern([40, 35, 30, 25, 20, 15]) === '3+3', 'six non-dense panels should use two three-panel rows');
assert(pattern([80, 35, 30, 25, 20, 15]) === '2+2+2', 'six panels with a dense graph should keep two-panel rows');
assert(pattern([150, 106, 39, 26, 20, 13, 7]) === '3+2+2', 'seven-panel Full-HD example must use 3+2+2');
assert(pattern([150, 106, 39, 26, 20, 13, 7, 6]) === '3+3+2', 'eight panels with two dense graphs must use 3+3+2');
assert(pattern([40, 35, 30, 25, 20, 15, 10, 8, 6]) === '3+3+3', 'nine non-dense panels should use a complete 3x3 grid');
assert(pattern([80, 35, 30, 25, 20, 15, 10, 8, 6]) === '3+2+2+2', 'nine panels with a dense graph must reserve a two-panel row');

let balanced = balancedFitPanelPlan(fitItems([150, 106, 26, 20, 13, 7, 39]));
assert(balanced.pattern.join('+') === '3+2+2', 'seven-panel example must retain the approved row pattern');
assert(balanced.rows[0].items.map((item) => item.pvCount).join(',') === '20,13,7',
  'the three-panel row must receive the least-dense graphs while preserving their original order');
assert(balanced.rows[1].items.map((item) => item.pvCount).join(',') === '150,106',
  'the first two-panel row must keep the dense graphs wide');
assert(balanced.rows[2].items.map((item) => item.pvCount).join(',') === '26,39',
  'remaining medium graphs must stay in original operator order');
assert(balanced.rows.every((row) => Math.abs(row.weight - 1.0) < 1e-9),
  'all FIT SCREEN rows must use equal height regardless of PV density');

balanced = balancedFitPanelPlan(fitItems([150, 21, 21]));
assert(balanced.pattern.join('+') === '2+1', 'three-panel BO example must use 2+1');
assert(balanced.rows[0].items.map((item) => item.pvCount).join(',') === '150,21',
  'equal-density tie must keep the earliest medium graph beside the dense graph');
assert(balanced.rows[1].items[0].pvCount === 21,
  'the later equal-density medium graph should become the full-width lower row');

const balancedGeometry = calculateBalancedMultiviewFit(
  fitItems([150, 106, 26, 20, 13, 7, 39]), 1900, 720, 6,
);
assert(balancedGeometry.rows.length === 3 && balancedGeometry.pattern.join('+') === '3+2+2',
  'Full-HD seven-panel geometry must remain a complete three-row balanced grid');
assert(balancedGeometry.scale >= 0.52 && balancedGeometry.scale <= 1,
  'balanced fit typography scale must stay inside the readability floor');


const appSourceText = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
assert(appSourceText.includes('(selectionPvCount(key) > 40 ? 5 : 1)'), 'MultiView must default to gap 5 only above 40 PVs');
assert(appSourceText.includes('gapInput.disabled = false'), 'MultiView PV label gap must remain operator-editable');
assert(appSourceText.includes('panel-resize-handle') && appSourceText.includes('swapFitPanelOrder'),
  'FIT SCREEN must expose corner resize handles and mouse-driven panel repositioning');
assert(appSourceText.includes('fitManualSpans') && appSourceText.includes('fitManualOrder'),
  'manual FIT SCREEN layout must be session-persistent');



let manualBase = balancedFitPanelPlan(fitItems([150, 106, 26, 20, 13, 7, 39]));
let draggedPlan = applyFitManualOverrides(manualBase, {
  order: ['F6', 'F1', 'F2', 'F3', 'F4', 'F5', 'F0'],
  spans: {},
});
assert(draggedPlan.pattern.join('+') === '3+2+2',
  'drag-only reordering must preserve the Balanced Density Grid row pattern');
assert(draggedPlan.rows.every((row) => row.items.reduce((sum, item) => sum + item.fitSpan, 0) === 96),
  'every row must be repacked to 100% width after a panel drag');
assert(draggedPlan.rows.filter((row) => row.size === 2).every((row) => row.items.map((item) => item.fitSpan).join(',') === '48,48'),
  'drag without resize must preserve equal 50/50 widths on two-panel rows');

let resizedPlan = applyFitManualOverrides(manualBase, {
  order: manualBase.items.map((item) => item.key),
  spans: { F0: 64, F1: 32 },
});
assert(resizedPlan.rows.every((row) => row.items.reduce((sum, item) => sum + item.fitSpan, 0) === 96),
  'manual horizontal resize must never leave blank tracks in a FIT SCREEN row');
const resizedF0 = resizedPlan.items.find((item) => item.key === 'F0');
assert(resizedF0 && resizedF0.fitSpan === 64,
  'manual resize preference must be honored when a complementary sibling width can fill the row');

assert(appSourceText.includes('const FIT_GRID_TRACKS = 96') && appSourceText.includes('CSS_PIXELS_PER_CM = 96 / 2.54'),
  'FIT SCREEN manual resize must use a fine grid with a one-centimetre CSS-pixel lower bound');
assert(minimumFitSpanTracks(1920, 2) >= 2,
  'Full-HD fine grid must stop before a panel becomes narrower than one centimetre');
assert(appSourceText.includes('show_x_axis_labels = !state.fitScreenEnabled'),
  'FIT SCREEN must hide X-axis PV labels while default MultiView keeps them visible');
assert(appSourceText.includes('multiview_display'),
  'MultiView typography must use its own persisted display profile');
assert(appSourceText.includes('multiview-mode-icon-button') && !appSourceText.includes('>EDIT MULTIVIEW</button>'),
  'Edit Multiview and Fit Screen must use icon controls instead of text/button+checkbox controls');

console.log('MultiView + display profile verification: OK');
