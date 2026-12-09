const fs = require('fs');
const vm = require('vm');
const path = require('path');

global.window = {};
const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'charts.js'), 'utf8');
vm.runInThisContext(source, { filename: 'charts.js' });

const { classify, classifyForOperationMode, thermalColor, THERMAL_COLORS, THERMAL_COLOR_MATRIX, _test } = window.TempCharts;
const {
  finiteNumber, axisDisplayNumber, plotRange, alarmLines, truncateDecimals, temperatureText, effectiveAlarmLimits, limitsForOperationMode, effectiveAlarmPvLimits, effectiveThermalLimits,
  dynamicBarWidth, estimateVerticalLabelLength, barLabelGeometry, barLabelPlacement,
  hexToRgb, interpolateHex, matrixColor, relativeLuminance, readableLabelStyle, hoverPvLabel, displayPvName, axisPvLabel, axisLabelForPv, xAxisLabelGap, axisBottomGrid, externalLabelLayout, zoomAwareLabelSize, zoomIndexVisible, pixelInsidePlotX,
} = _test;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
function eq(actual, expected, message) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${message}: expected ${e}, got ${a}`);
}

// Regression: Number(null) === 0 must never leak into alarm/axis logic.
assert(finiteNumber(null) === null, 'null must stay unconfigured');
assert(finiteNumber(undefined) === null, 'undefined must stay unconfigured');
assert(finiteNumber('') === null, 'empty string must stay unconfigured');
assert(finiteNumber('0') === 0, 'explicit numeric zero must remain valid');
assert(axisDisplayNumber(41.280882514504825) === '41.281', 'axis display must cap zoomed ticks at three decimals');
assert(axisDisplayNumber(4.380882514504826) === '4.381', 'axis display must suppress floating-point tails');

// Regression: external readings must never render for PVs filtered
// out by horizontal dataZoom, and their pixel anchors must remain inside the
// visible ECharts plot rectangle.
assert(zoomIndexVisible(0, 100, 0, 10) === true, 'first PV is visible in first 10% window');
assert(zoomIndexVisible(9, 100, 0, 10) === true, 'edge PV remains visible in first 10% window');
assert(zoomIndexVisible(10, 100, 0, 10) === false, 'PV outside dataZoom window must be rejected');
assert(zoomIndexVisible(50, 100, 45, 55) === true, 'center PV must be visible in zoomed window');
assert(zoomIndexVisible(5, 100, 45, 55) === false, 'hidden left PV must not create an external label');
assert(pixelInsidePlotX(200, 1000, 150, 20, 14) === true, 'pixel inside plot must be accepted');
assert(pixelInsidePlotX(80, 1000, 150, 20, 14) === false, 'pixel over Y-axis/gradient must be rejected');
assert(pixelInsidePlotX(990, 1000, 150, 20, 14) === false, 'pixel beyond right plot edge must be rejected');

// Display precision is exactly two decimals, truncated toward zero (never rounded).
assert(truncateDecimals(23.129, 2) === 23.12, 'positive values must truncate, not round');
assert(truncateDecimals(-7.899, 2) === -7.89, 'negative values must truncate toward zero');
assert(temperatureText({ connected: true, value: 23.129, value_text: '23.12' }) === '23.12',
  'backend value_text must be used verbatim');
assert(temperatureText({ connected: true, value: 23.129 }) === '23.12',
  'frontend fallback must also truncate to two decimals');

const noLimits = {
  major_high: null,
  minor_high: null,
  minor_low: null,
  major_low: null,
  top_limit: null,
  bottom_limit: null,
  setpoint: null,
  thermal_min: null,
  thermal_max: null,
};

assert(classify({ connected: true, value: 25, severity: 2 }, noLimits) === 'normal',
  'EPICS severity and null limits must not create a dashboard alarm');
assert(classify({ connected: true, value: -2, severity: 2 }, noLimits) === 'negative',
  'negative normal values use the cold normal palette');
assert(classify({ connected: false, value: 25 }, noLimits) === 'offline', 'disconnected PV must be offline');

const configured = { ...noLimits, major_low: 5, minor_low: 10, minor_high: 30, major_high: 40 };
assert(classify({ connected: true, value: 45 }, configured) === 'alarm', 'HIHI classification');
assert(classify({ connected: true, value: 35 }, configured) === 'warning', 'HIGH classification');
assert(classify({ connected: true, value: 7 }, configured) === 'low', 'LOW classification');
assert(classify({ connected: true, value: 2 }, configured) === 'lolo', 'LOLO classification');
assert(classify({ connected: true, value: 25 }, configured) === 'normal', 'normal band classification');

const setpointKeepsAlarms = effectiveAlarmLimits({ ...configured, setpoint: 20 });
assert(setpointKeepsAlarms.minor_high === 30 && setpointKeepsAlarms.major_high === 40,
  'Setpoint must never inhibit HI or HIHI thresholds at runtime');
assert(setpointKeepsAlarms.major_low === 5 && setpointKeepsAlarms.minor_low === 10,
  'Setpoint must never inhibit low alarm thresholds either');
assert(classify({ connected: true, value: 45 }, { ...configured, setpoint: 20 }) === 'alarm',
  'configured HIHI must remain active even when an invalid low Setpoint reaches the renderer');
const mode1Limits = limitsForOperationMode({ ...configured, setpoint: 25, thermal_min: 5, thermal_max: 65 }, 'mode_1');
assert(mode1Limits.thermal_min === null && mode1Limits.thermal_max === null && mode1Limits.major_high === 40,
  'ALARMS mode must fully inhibit stored Thermal Range values while keeping alarms active');
const mode2Limits = limitsForOperationMode({ ...configured, setpoint: 25, thermal_min: 5, thermal_max: 65 }, 'mode_2');
assert(mode2Limits.major_low === null && mode2Limits.major_high === null && mode2Limits.thermal_min === 5 && mode2Limits.thermal_max === 65,
  'THERMAL mode must fully inhibit alarms while preserving Thermal Range');
assert(classifyForOperationMode({ connected: true, value: 4 }, mode2Limits, 'mode_2') === 'alarm',
  'THERMAL mode must register ALARM below TR Min');
assert(classifyForOperationMode({ connected: true, value: 66 }, mode2Limits, 'mode_2') === 'alarm',
  'THERMAL mode must register ALARM above TR Max');
assert(classifyForOperationMode({ connected: true, value: 5 }, mode2Limits, 'mode_2') === 'normal',
  'THERMAL mode must keep equality at TR Min online');
assert(classifyForOperationMode({ connected: true, value: 65 }, mode2Limits, 'mode_2') === 'normal',
  'THERMAL mode must keep equality at TR Max online');
assert(classifyForOperationMode({ connected: true, value: 35 }, mode2Limits, 'mode_2') === 'normal',
  'THERMAL mode must never expose HI/LO WARNING states');

// Thermal colour is independent from alarm state and requires a complete
// operator-defined Thermal Range around the Setpoint. Setpoint alone must NOT
// activate the colour scale.
const setpointOnly = { ...noLimits, setpoint: 25 };
assert(thermalColor({ connected: true, value: -100 }, setpointOnly) === THERMAL_COLORS.normal,
  'without Thermal Range every connected PV must stay light green');
assert(thermalColor({ connected: true, value: 100 }, setpointOnly) === THERMAL_COLORS.normal,
  'setpoint alone must not activate thermal colours');

assert(thermalColor({ connected: true, value: 45 }, configured) === '#ff1744',
  'without Colour Range an active HIHI threshold must colour the bar red');
assert(thermalColor({ connected: true, value: 35 }, configured) === '#f0c62f',
  'without Colour Range an active HI threshold must colour the bar yellow');
assert(thermalColor({ connected: true, value: 7 }, configured) === '#26c6da',
  'without Colour Range an active LO threshold must colour the bar cyan');
assert(thermalColor({ connected: true, value: 2 }, configured) === '#2979ff',
  'without Colour Range an active LOLO threshold must colour the bar blue');

// Smooth thermal matrix: each side contains 301 shades, preserving the approved
// base colours exactly at 0%, 33.33%, 66.67% and 100% of the distance from
// Setpoint to the corresponding Thermal Range limit.
assert(THERMAL_COLOR_MATRIX.cold.length === 301, 'cold matrix must have 301 shades');
assert(THERMAL_COLOR_MATRIX.hot.length === 301, 'hot matrix must have 301 shades');
assert(THERMAL_COLOR_MATRIX.cold[0] === THERMAL_COLORS.normal, 'cold matrix starts at normal light green');
assert(THERMAL_COLOR_MATRIX.cold[100] === THERMAL_COLORS.cold, 'cold matrix preserves green anchor');
assert(THERMAL_COLOR_MATRIX.cold[200] === THERMAL_COLORS.veryCold, 'cold matrix preserves cyan anchor');
assert(THERMAL_COLOR_MATRIX.cold[300] === THERMAL_COLORS.extremeCold, 'cold matrix ends dark blue');
assert(THERMAL_COLOR_MATRIX.hot[0] === THERMAL_COLORS.normal, 'hot matrix starts at normal light green');
assert(THERMAL_COLOR_MATRIX.hot[100] === THERMAL_COLORS.warm, 'hot matrix preserves yellow anchor');
assert(THERMAL_COLOR_MATRIX.hot[200] === THERMAL_COLORS.veryHot, 'hot matrix preserves orange anchor');
assert(THERMAL_COLOR_MATRIX.hot[300] === THERMAL_COLORS.extremeHot, 'hot matrix ends red');
assert(/^#[0-9a-f]{6}$/.test(interpolateHex('#000000', '#ffffff', 0.5)), 'interpolated colour must be valid hex');
assert(matrixColor(THERMAL_COLOR_MATRIX.cold, 0.15) !== THERMAL_COLORS.normal, 'matrix must create a cold-side nuance near setpoint');
assert(matrixColor(THERMAL_COLOR_MATRIX.cold, 0.15) !== THERMAL_COLORS.cold, 'cold-side nuance must be intermediate, not a discrete anchor');
assert(matrixColor(THERMAL_COLOR_MATRIX.hot, 0.15) !== THERMAL_COLORS.normal, 'matrix must create a hot-side nuance near setpoint');
assert(matrixColor(THERMAL_COLOR_MATRIX.hot, 0.15) !== THERMAL_COLORS.warm, 'hot-side nuance must be intermediate, not a discrete anchor');

// Asymmetric range proves that each side is normalized independently.
// Min=5, SP=25 => lower span 20 °C. Max=65 => upper span 40 °C.
const thermalBase = { ...noLimits, setpoint: 25, thermal_min: 5, thermal_max: 65 };
assert(thermalColor({ connected: true, value: 25 }, thermalBase) === THERMAL_COLORS.normal, 'setpoint is exactly normal');
assert(thermalColor({ connected: true, value: 25 - (20 / 3) }, thermalBase) === THERMAL_COLORS.cold, 'one-third cold distance hits green anchor');
assert(thermalColor({ connected: true, value: 25 - (40 / 3) }, thermalBase) === THERMAL_COLORS.veryCold, 'two-thirds cold distance hits cyan anchor');
assert(thermalColor({ connected: true, value: 5 }, thermalBase) === THERMAL_COLORS.extremeCold, 'thermal minimum is extreme cold');
assert(thermalColor({ connected: true, value: -10 }, thermalBase) === THERMAL_COLORS.extremeCold, 'below thermal minimum stays extreme cold');
assert(thermalColor({ connected: true, value: 25 + (40 / 3) }, thermalBase) === THERMAL_COLORS.warm, 'one-third hot distance hits yellow anchor');
assert(thermalColor({ connected: true, value: 25 + (80 / 3) }, thermalBase) === THERMAL_COLORS.veryHot, 'two-thirds hot distance hits orange anchor');
assert(thermalColor({ connected: true, value: 65 }, thermalBase) === THERMAL_COLORS.extremeHot, 'thermal maximum is extreme hot');
assert(thermalColor({ connected: true, value: 90 }, thermalBase) === THERMAL_COLORS.extremeHot, 'above thermal maximum stays extreme hot');
const coldNuance = thermalColor({ connected: true, value: 22 }, thermalBase);
const hotNuance = thermalColor({ connected: true, value: 31 }, thermalBase);
assert(coldNuance !== THERMAL_COLORS.normal && coldNuance !== THERMAL_COLORS.cold, 'cold temperature must use intermediate matrix shade');
assert(hotNuance !== THERMAL_COLORS.normal && hotNuance !== THERMAL_COLORS.warm, 'hot temperature must use intermediate matrix shade');

const alarmButNormalThermal = { ...configured, setpoint: 45, thermal_min: 5, thermal_max: 85 };
assert(classify({ connected: true, value: 45 }, alarmButNormalThermal) === 'alarm', 'HIHI still registers alarm');
assert(thermalColor({ connected: true, value: 45 }, alarmButNormalThermal) === THERMAL_COLORS.normal,
  'HIHI must not override thermal colour at setpoint');
assert(thermalColor({ connected: false, value: 25 }, thermalBase) === '#6f7782', 'offline remains grey');

const inheritedThermal = effectiveThermalLimits(thermalBase, null);
assert(inheritedThermal === thermalBase, 'PV without override must inherit the graph thermal defaults');
const pvOverride = effectiveThermalLimits(thermalBase, { thermal_min: 10, setpoint: 30, thermal_max: 50 });
assert(pvOverride.thermal_min === 10 && pvOverride.setpoint === 30 && pvOverride.thermal_max === 50,
  'complete per-PV thermal override must replace only the thermal reference values');
assert(pvOverride.major_high === thermalBase.major_high, 'per-PV thermal override must preserve graph alarm thresholds');
const pvSetpointOnly = effectiveThermalLimits(thermalBase, { thermal_min: null, setpoint: 30, thermal_max: null });
assert(pvSetpointOnly.setpoint === 30 && pvSetpointOnly.thermal_min === null && pvSetpointOnly.thermal_max === null,
  'setpoint-only PV override must explicitly disable inherited graph Colour Range');
const badPvOverride = effectiveThermalLimits(thermalBase, { thermal_min: 40, setpoint: 30, thermal_max: 50 });
assert(badPvOverride === thermalBase, 'invalid per-PV override must fall back to graph defaults');
assert(thermalColor({ connected: true, value: 30 }, pvOverride) === THERMAL_COLORS.normal,
  'per-PV setpoint must drive the bar thermal colour independently');
const alarmPvOverride = effectiveAlarmPvLimits(mode1Limits, {
  setpoint: 20, major_low: 4, minor_low: 9, minor_high: 24, major_high: 29,
});
assert(alarmPvOverride.thermal_min === null && alarmPvOverride.thermal_max === null,
  'individual ALARMS override must never re-enable Thermal Range');
assert(alarmPvOverride.minor_high === 24 && alarmPvOverride.major_high === 29,
  'individual ALARMS override must replace graph alarm thresholds for that PV');

function samples(values) {
  return values.map((value, index) => ({ pvname: `PV${index}`, connected: true, value }));
}
eq(plotRange(samples([25]), noLimits, null), [0, 30], 'positive dynamic range');
eq(plotRange(samples([25]), { ...noLimits, setpoint: 25, thermal_min: 5, thermal_max: 65 }, null), [0, 30], 'thermal color range must not alter Y-axis AUTO range');
eq(plotRange(samples([400]), noLimits, null), [0, 440], 'large positive dynamic range');
eq(plotRange(samples([-8, -3]), noLimits, null), [-10, 0], 'negative dynamic range');
eq(plotRange(samples([-8, 24]), noLimits, null), [-15, 30], 'mixed dynamic range');
eq(plotRange([], noLimits, null), [0, 100], 'empty/offline placeholder range');
eq(plotRange(samples([25]), { ...noLimits, bottom_limit: -20, top_limit: 80 }, null), [-20, 80], 'manual axis override');
eq(plotRange(samples([25]), { ...noLimits, bottom_limit: 20, top_limit: 80 }, null), [20, 80], 'positive Bot Limit is a true manual minimum');
eq(plotRange(samples([25]), { ...noLimits, bottom_limit: 40 }, null), [40, 50], 'single Bot Limit remains authoritative when auto maximum is below it');

const noAlarmRefs = alarmLines(noLimits, 0, 30, 'Arial', 1);
assert(noAlarmRefs.length === 1 && noAlarmRefs[0].name === 'ZERO', 'no phantom alarm lines for null limits');
const alarmRefs = alarmLines(configured, 0, 50, 'Arial', 1);
eq(alarmRefs.map((line) => line.name), ['ZERO', 'LOLO', 'LO', 'HI', 'HIHI'], 'configured alarm reference lines');
assert(alarmRefs.filter((line) => line.name !== 'ZERO').every((line) => line.label.show === false),
  'alarm reference lines must not show inline text');
assert(alarmRefs.filter((line) => line.name !== 'ZERO').every((line) => line.lineStyle.width <= 1),
  'alarm reference lines must be thin');


// Few-PV charts should use materially wider bars while preserving category gaps.
assert(dynamicBarWidth(2, 1200, 0, 100) >= 80, 'two-PV chart should use wide bars');
assert(dynamicBarWidth(6, 1200, 0, 100) >= 70, 'six-PV chart should use wider bars');
assert(dynamicBarWidth(80, 1200, 0, 100) <= 38, 'dense chart must keep narrow bars');
assert(dynamicBarWidth(80, 1200, 45, 55) > dynamicBarWidth(80, 1200, 0, 100),
  'zoomed dense chart should widen visible bars');

assert(relativeLuminance('#f0c62f') > relativeLuminance('#0d47a1'),
  'luminance helper must distinguish light and dark thermal colours');
assert(readableLabelStyle('#f0c62f').color === '#0f1720',
  'light bar colours must switch internal label text to a dark readable tone');
assert(readableLabelStyle('#0d47a1').color === '#ffffff',
  'dark bar colours must keep internal label text white');

assert(estimateVerticalLabelLength('25.12°C', 14) > 50, 'vertical label estimator sanity check');
let geom = barLabelGeometry('2.00', 2, 0, 30, 300, 14);
assert(geom.show && geom.mode === 'outside' && geom.direction === 'top',
  'short positive bar label must use the external top layer');
geom = barLabelGeometry('25.00', 25, 0, 30, 300, 14);
assert(geom.show && geom.mode === 'inside', 'tall bar label should stay centered inside');
geom = barLabelGeometry('50.00', 50, 20, 80, 600, 14);
assert(geom.show && geom.mode === 'inside',
  'positive Bot Limit must not force insideTop when the visible bar can contain the label');
geom = barLabelGeometry('20.00', 20, 20, 80, 600, 14);
assert(geom.show && geom.mode === 'outside' && geom.visibleValue === 20 && geom.baseline === 20,
  'zero-height visible bar must keep its value in the external top layer');
geom = barLabelGeometry('10.00', 10, 20, 80, 600, 14);
assert(geom.show && geom.mode === 'outside' && geom.visibleValue === 20,
  'value below Bot Limit must remain visible above the lower axis, not disappear');
assert(barLabelPlacement('50.00', 50, 20, 80, 600, 14).position === 'inside',
  'compatibility placement must stay centered and independent of Bot Limit when the text fits');

const topLayout = externalLabelLayout({ valueText: '18.68' }, 'top', [120, 300], 'Arial', 14, 0);
assert(topLayout.visible && topLayout.x === 120 && topLayout.y === 300, 'external DOM label must be anchored at the PV pixel coordinate');
assert(topLayout.guideTipY === 286 && topLayout.rotation === -90, 'top guide/text must extend upward from the endpoint');
assert(topLayout.textTop < topLayout.guideTipY, 'external text origin must sit just above the guide tip');
const negativeBottomLayout = externalLabelLayout(
  { valueText: '-83.33', labelPixels: 58 }, 'bottom', [160, 300], 'Arial', 14, 1,
  { top: 20, bottom: 500 },
);
assert(negativeBottomLayout.visible && negativeBottomLayout.top === false,
  'negative external reading with enough lower room must remain below its bar endpoint');
assert(negativeBottomLayout.rotation === -90,
  'negative external reading must use the same bottom-to-top orientation as all other temperature readings');
assert(negativeBottomLayout.textTop > negativeBottomLayout.guideTipY,
  'bottom external reading must place its complete rotated text below the guide tip');
const lowerEdgeLayout = externalLabelLayout(
  { valueText: '-190.62', labelPixels: 66 }, 'bottom', [200, 494], 'Arial', 14, 2,
  { top: 20, bottom: 500 },
);
assert(lowerEdgeLayout.top === true && lowerEdgeLayout.rotation === -90,
  'external reading near the lower Y limit must flip inward instead of being clipped');
const upperEdgeLayout = externalLabelLayout(
  { valueText: '69.95', labelPixels: 58 }, 'top', [240, 24], 'Arial', 14, 3,
  { top: 20, bottom: 500 },
);
assert(upperEdgeLayout.top === false && upperEdgeLayout.rotation === -90,
  'external reading near the upper Y limit must flip inward instead of being clipped');
assert(zoomAwareLabelSize(100, 45, 55) > zoomAwareLabelSize(100, 0, 100),
  'temperature label font must increase when horizontal zoom shows fewer PVs');
assert(hoverPvLabel('SI-11C2:MA-PT100-B2Coil:Temp-Mon', 'tail2') === 'MA-PT100-B2Coil:Temp',
  'displayed PV text must remove -Mon globally');
assert(displayPvName('SI-11C2:MA-PT100-B2Coil:Temp-Mon') === 'SI-11C2:MA-PT100-B2Coil:Temp',
  'global visual PV name normalization must remove -Mon without changing the real PV key');
assert(axisPvLabel('SI-11C2:MA-PT100-B2Coil:Temp-Mon', ['first', 'last']) === 'SI-11C2 · Temp',
  'axis field selection must compose the display-only PV name');
assert(xAxisLabelGap(0) === 1 && xAxisLabelGap(3) === 3, 'axis label gap must be a positive integer');
assert(axisLabelForPv('TEST:DEVICE:Temperature-Mon', ['first', 'last'], {'TEST:DEVICE:Temperature-Mon': 'Cooling inlet'}) === 'Cooling inlet', 'operator alias must override only the X-axis label');
assert(hoverPvLabel('TEST:DEVICE:Temperature-Mon') === displayPvName('TEST:DEVICE:Temperature-Mon'), 'X-axis alias must not change the hover PV identity');
assert(axisBottomGrid(['LONG-FIRST:MIDDLE:VERY-LONG-LAST-Mon'], ['last'], 1, 11) <
       axisBottomGrid(['LONG-FIRST:MIDDLE:VERY-LONG-LAST-Mon'], ['first','middle','last'], 1, 11),
  'shorter local X-axis labels must reserve less bottom margin and enlarge the plot');

console.log('Frontend logic verification: OK');

// Component-level option generation with a lightweight ECharts mock.
function fakeElement() {
  return {
    className: '', dataset: {}, style: {}, children: [], textContent: '',
    appendChild(child) { this.children.push(child); return child; },
  };
}
global.document = { createElement() { return fakeElement(); } };
function fakeLayer() {
  const layer = fakeElement();
  Object.defineProperty(layer, 'textContent', {
    get() { return ''; },
    set(_value) { this.children = []; },
    configurable: true,
  });
  return layer;
}
const optionCalls = [];
const chartEvents = {};
const chartActions = [];
const chartMock = {
  setOption(option, opts) { optionCalls.push({ option, opts }); },
  on(name, query, handler) {
    if (typeof query === 'function') chartEvents[name] = query;
    else chartEvents[name] = handler;
  },
  resize() {},
  isDisposed() { return false; },
  dispose() {},
  dispatchAction(action) { chartActions.push(action); },
  getOption() { return { dataZoom: [{ start: 0, end: 100 }] }; },
  convertToPixel(_finder, value) { return [220 + Number(value[0]) * 100, 500 - Number(value[1]) * 10]; },
  convertFromPixel(_finder, value) { return (500 - Number(value)) / 10; },
};
window.requestAnimationFrame = (fn) => { fn(); return 1; };
window.cancelAnimationFrame = () => {};
const windowEvents = {};
window.addEventListener = (name, handler) => { windowEvents[name] = handler; };
window.removeEventListener = (name) => { delete windowEvents[name]; };
global.echarts = { init() { return chartMock; } };
window.echarts = global.echarts;
global.ResizeObserver = class { observe() {} disconnect() {} };
const titleNode = { textContent: '' };
const hoverNode = { textContent: '', innerHTML: '' };
const thresholdNode = { textContent: '', innerHTML: '' };
const canvasEvents = {};
const canvas = {
  clientWidth: 1200, clientHeight: 600,
  getBoundingClientRect() { return { top: 0, left: 0, width: 1200, height: 600 }; },
  addEventListener(name, handler) { canvasEvents[name] = handler; },
  removeEventListener(name) { delete canvasEvents[name]; },
};
const externalLayer = fakeLayer();
const dispatchedPanelEvents = [];
global.CustomEvent = class {
  constructor(type, init) { this.type = type; this.detail = init && init.detail; this.bubbles = Boolean(init && init.bubbles); }
};
const panel = {
  dispatchEvent(event) { dispatchedPanelEvents.push(event); return true; },
  querySelector(selector) {
    if (selector === '.chart-panel-title') return titleNode;
    if (selector === '.hover-info') return hoverNode;
    if (selector === '.threshold-summary') return thresholdNode;
    if (selector === '.chart-canvas') return canvas;
    if (selector === '.external-label-layer') return externalLayer;
    return null;
  },
  querySelectorAll() { return []; },
};
function lastChartOption(calls) {
  for (let i = calls.length - 1; i >= 0; i -= 1) {
    if (calls[i].option && calls[i].option.yAxis) return calls[i].option;
  }
  throw new Error('no chart option found');
}

const chart = new window.TempCharts.TemperatureChart(
  panel,
  'TEST::BLOCK',
  'TEST BLOCK',
  ['TEST:PV:Temp-Mon'],
  { font_family: 'Arial', font_scale: 11 },
);
chart.setDisplay({ axis_pv_fields: ['first', 'last'], axis_label_gap: 1 });
chart.setLimits(noLimits);
chart.updateSamples([{ pvname: 'TEST:PV:Temp-Mon', connected: true, value: 25.129, value_text: '25.12', severity: 2 }]);
let rendered = lastChartOption(optionCalls);
eq([rendered.yAxis.min, rendered.yAxis.max], [0, 30], 'rendered dynamic y axis');
assert(rendered.xAxis.data[0] === 'TEST:PV:Temp-Mon', 'X-axis categories must keep the real PV name as the event identity');
assert(rendered.xAxis.axisLabel.formatter('TEST:PV:Temp-Mon', 0) === 'TEST · Temp', 'chart-local X-axis fields must be applied only by the visual formatter');
assert(rendered.xAxis.triggerEvent === true, 'X-axis labels must emit pointer events so double-click can edit a PV alias');
assert(typeof chartEvents.dblclick === 'function', 'chart must register a double-click handler for X-axis alias editing');
chartEvents.dblclick({ componentType: 'xAxis', value: 'TEST:PV:Temp-Mon' });
assert(dispatchedPanelEvents.some((event) => event.type === 'temperature-pv-alias-request'
  && event.detail.selectionKey === 'TEST::BLOCK' && event.detail.pvname === 'TEST:PV:Temp-Mon'),
  'double-clicking an X-axis label must request alias editing for the exact real PV');
assert(rendered.xAxis.axisTick.show === true && rendered.xAxis.axisTick.inside === false,
  'X-axis ticks must be visible as external ticks for every PV');
assert(rendered.xAxis.axisTick.interval(0) === true && rendered.xAxis.axisTick.interval(1) === true,
  'gap=1 must keep the external tick visible for every PV');
assert(rendered.yAxis.axisTick.show === true && rendered.yAxis.axisTick.inside === true,
  'Y-axis ticks must be visible and cross inward toward the plot');
assert(rendered.series[0].data[0].itemStyle.color === '#8bc34a', 'without setpoint the neutral bar must be light green');
assert(rendered.series[0].data[0].value === 25.12, 'bar geometry uses truncated two-decimal display value');
assert(rendered.series[0].data[0].valueText === '25.12', 'bar data stores exact two-decimal text');
assert(rendered.series[0].barWidth === '90%' && rendered.series[0].barCategoryGap === '10%' && rendered.series[0].barGap === '0%', 'bars occupy 90% of each category, leaving 10% gap');
assert(rendered.series[0].clip === true, 'bars must be clipped to the visible plot grid');
assert(rendered.series[0].emphasis && rendered.series[0].emphasis.itemStyle.borderColor === '#ffffff'
  && rendered.series[0].emphasis.itemStyle.borderWidth >= 2
  && rendered.series[0].emphasis.focus === 'none'
  && !rendered.series[0].blur,
  'hover emphasis must highlight the hovered PV bar with a white outline without dimming the other bars');
assert(rendered.series[0].label.show === false,
  'series default label stays off; tall bars enable native labels per data item');
assert(rendered.series[0].data[0].label.show === true && rendered.series[0].data[0].label.position === 'inside',
  'tall AUTO bar must use its native vertical inside label');
assert(rendered.series[0].data[0].label.rotate === 90, 'native inside reading must stay vertical');
assert(!rendered.series.some((series) => String(series.id || '').includes('temperature-labels')),
  'external temperature labels must no longer depend on scatter label series');
assert(!rendered.series.some((series) => series.type === 'custom'),
  'manual custom-series label transforms must not be used');
assert(rendered.series[0].markLine.data.filter((line) => line.name !== 'ZERO').length === 0,
  'unconfigured thresholds must not render alarm lines');

chart.setAppearance({ font_family: 'Arial', font_scale: 18 });
rendered = lastChartOption(optionCalls);

chart.setDisplay({
  font_family: 'Verdana',
  x_axis_font_size: 14,
  y_axis_font_size: 20,
  axis_pv_fields: ['first', 'last'],
  axis_label_gap: 2,
});
rendered = lastChartOption(optionCalls);
assert(rendered.xAxis.axisTick.interval(0) === true && rendered.xAxis.axisTick.interval(1) === false && rendered.xAxis.axisTick.interval(2) === true,
  'PV ticks must follow the configured label gap cadence');
assert(rendered.xAxis.axisLabel.fontSize === 14, 'local X-axis font size must apply only to X-axis PV labels');
assert(rendered.yAxis.axisLabel.fontSize === 20 && rendered.yAxis.nameTextStyle.fontSize === 20,
  'local Y-axis font size must apply to Y-axis values/title independently');
assert(rendered.xAxis.axisLabel.fontFamily === 'Verdana' && rendered.yAxis.axisLabel.fontFamily === 'Verdana',
  'local chart font family must apply without changing other graphs');
assert(rendered.series[0].data[0].label.fontSize !== 14 && rendered.series[0].data[0].label.fontSize !== 20,
  'axis font sizes must not resize temperature readings inside bars');
chart.setDisplay({
  font_family: 'Verdana',
  x_axis_font_size: 14,
  y_axis_font_size: 20,
  axis_pv_fields: ['first', 'last'],
  axis_label_gap: 5,
  show_x_axis_labels: false,
});
rendered = lastChartOption(optionCalls);
assert(rendered.xAxis.axisLabel.show === false && rendered.xAxis.axisTick.show === false,
  'FIT SCREEN display policy must hide X-axis PV labels and their label ticks');
const normalReadingSize = rendered.series[0].data[0].label.fontSize;
canvas.clientWidth = 420;
chart.setResolutionScale(0.6);
chart.setDisplay({
  font_family: 'Verdana', x_axis_font_size: 14, y_axis_font_size: 20,
  axis_pv_fields: ['first', 'last'], axis_label_gap: 5, show_x_axis_labels: false, fit_screen: true,
});
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].label.fontSize < normalReadingSize,
  'FIT SCREEN bar-reading font must shrink proportionally when the graph window becomes narrow');
canvas.clientWidth = 1200;
chart.setDisplay({
  font_family: 'Verdana', x_axis_font_size: 14, y_axis_font_size: 20,
  axis_pv_fields: ['first', 'last'], axis_label_gap: 2, show_x_axis_labels: true,
});
chart.setResolutionScale(1.65);
rendered = lastChartOption(optionCalls);
assert(rendered.xAxis.axisLabel.fontSize === 23 && rendered.yAxis.axisLabel.fontSize === 33,
  'UHD resolution scale must enlarge local X/Y axis typography independently of browser zoom');
assert(rendered.series[0].data[0].label.fontSize >= 20,
  'UHD resolution scale must enlarge temperature readings inside bars');
chart.setAppearance({ font_family: 'Arial', font_scale: 11 });
chart.setResolutionScale(1);
chart.setDisplay({ axis_pv_fields: ['last'], axis_label_gap: 2 });
rendered = lastChartOption(optionCalls);
assert(rendered.xAxis.data[0] === 'TEST:PV:Temp-Mon', 'local display update must keep the real PV category identity');
assert(rendered.xAxis.axisLabel.formatter('TEST:PV:Temp-Mon', 0) === 'Temp' && rendered.xAxis.axisLabel.formatter('TEST:PV:Temp-Mon', 1) === '',
  'local gap 2 must show one PV label every two categories');
assert(rendered.xAxis.axisTick.interval(0) === true && rendered.xAxis.axisTick.interval(1) === false && rendered.xAxis.axisTick.interval(2) === true,
  'gap 2 must apply the same cadence to the external X-axis ticks');
chart.setDisplay({ axis_pv_fields: ['first', 'last'], axis_label_gap: 1 });

chart.setLimits({ ...noLimits, bottom_limit: 20, top_limit: 80 });
rendered = lastChartOption(optionCalls);
eq([rendered.yAxis.min, rendered.yAxis.max], [20, 80], 'manual 20..80 range must be applied exactly');
assert(thresholdNode.innerHTML.includes('<strong>TEMP. RANGE</strong>')
  && thresholdNode.innerHTML.includes('Bot 20.00°C') && thresholdNode.innerHTML.includes('Top 80.00°C'),
  'summary must rename Y AXIS to TEMP. RANGE and show only configured limits');
assert(rendered.series[0].clip === true, 'manual positive minimum must clip hidden 0..Bot portion');
assert(rendered.series[0].label.show === false,
  'series default label stays off under a manual positive minimum');

// For 25.12 °C in a 20..80 °C range the visible bar is intentionally short;
// the reading must be retained in the external-label model and DOM overlay.
assert(chart._externalLabels.top.length === 1, 'short visible bar must have one external top label');
eq(chart._externalLabels.top[0].value, [0, 25.12], 'external label must keep explicit PV-index/Y coordinates');
assert(externalLayer.children.length === 1, 'DOM overlay must render the external label independently from ECharts series replacement');

chart.updateSamples([{ pvname: 'TEST:PV:Temp-Mon', connected: true, value: 20.0, value_text: '20.00', severity: 0 }]);
rendered = lastChartOption(optionCalls);
assert(chart._externalLabels.top.length === 1, 'zero-height visible bar must still retain an external reading');
eq(chart._externalLabels.top[0].value, [0, 20], 'zero-height reading remains anchored at the lower axis');
assert(externalLayer.children.length === 1, 'zero-height label remains visible in DOM overlay');

chart.setLimits(configured);
rendered = lastChartOption(optionCalls);
eq(rendered.series[0].markLine.data.map((line) => line.name), ['ZERO', 'LOLO', 'LO', 'HI', 'HIHI'],
  'rendered alarm lines');
assert(rendered.series[0].data[0].itemStyle.color === '#2daf35', 'without Colour Range configured alarm thresholds must activate the alarm palette');

chart.setLimits({ ...configured, setpoint: 20 });
assert(thresholdNode.innerHTML.includes('<strong>COLOUR RANGE</strong>') && thresholdNode.innerHTML.includes('SP 20.00°C'),
  'summary must show the configured Setpoint');
assert(!thresholdNode.innerHTML.includes('TR Min') && !thresholdNode.innerHTML.includes('TR Max'),
  'summary must omit Thermal Range values when they are not configured');
assert(thresholdNode.innerHTML.includes('LOLO 5.00°C') && thresholdNode.innerHTML.includes('LO 10.00°C')
  && thresholdNode.innerHTML.includes('HI 30.00°C') && thresholdNode.innerHTML.includes('HIHI 40.00°C'),
  'MODE 1 must keep every configured alarm threshold visible');
chart.updateSamples([{ pvname: 'TEST:PV:Temp-Mon', connected: true, value: 45.0, value_text: '45.00', severity: 2 }]);
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].state === 'alarm', 'MODE 1 must keep HIHI active for counters');
assert(rendered.series[0].data[0].itemStyle.color === '#ff1744',
  'MODE 1 must use the active alarm palette');
chart.setLimits({ ...configured, setpoint: 20, thermal_min: 0, thermal_max: 40 });
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].state === 'alarm', 'ALARMS mode must keep HIHI active even when dormant Thermal Range values are stored');
assert(!thresholdNode.innerHTML.includes('TR Min') && !thresholdNode.innerHTML.includes('TR Max'),
  'ALARMS mode summary must hide dormant Thermal Range values');
assert(rendered.series[0].data[0].itemStyle.color === '#ff1744',
  'ALARMS mode must use the alarm palette even when TR Min/TR Max remain stored');
chart.setOperationMode('mode_2');
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].state === 'alarm', 'THERMAL mode must register ALARM above TR Max');
assert(rendered.series[0].data[0].itemStyle.color === THERMAL_COLORS.extremeHot,
  'THERMAL mode must activate the stored Thermal Range colouring');
assert(!thresholdNode.innerHTML.includes('<strong>ALARM</strong>'), 'THERMAL summary must hide inhibited alarm thresholds');
chart.setLimits({ ...configured, setpoint: 45, thermal_min: 5, thermal_max: 85 });
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].state === 'normal', 'THERMAL mode must remain normal inside TR Min/TR Max');
assert(rendered.series[0].data[0].itemStyle.color === THERMAL_COLORS.normal,
  'same sample must be light green when equal to Setpoint inside a valid Thermal Range');

console.log('ECharts option generation verification: OK');

// Hover readout must keep following live samples while the pointer stays on a bar.
chartEvents.mouseover({ data: rendered.series[0].data[0], dataIndex: 0 });
assert(hoverNode.innerHTML.includes('45.00 °C'), 'mouseover must populate hover readout');
assert(chartActions.some((action) => action && action.type === 'downplay' && action.seriesId === 'temperature'),
  'mouseover must explicitly downplay any previous emphasized temperature bar');
assert(chartActions.some((action) => action && action.type === 'highlight' && action.seriesId === 'temperature' && action.dataIndex === 0),
  'mouseover must explicitly highlight exactly the current temperature bar');
assert(dispatchedPanelEvents.some((event) => event.type === 'temperature-bar-hover' && event.detail.selectionKey === 'TEST::BLOCK'),
  'hover must notify the application so other chart canvases can clear stale emphasis');
assert(hoverNode.innerHTML.includes('-Mon'), 'hover must preserve the complete EPICS PV name including -Mon');
assert(!hoverNode.innerHTML.includes('INDIVIDUAL') && !hoverNode.innerHTML.includes('TR Min') && !hoverNode.innerHTML.includes('Thermal'),
  'lower hover readout must contain only PV name and live value');
chart.updateSamples([{ pvname: 'TEST:PV:Temp-Mon', connected: true, value: 25.989, value_text: '25.98', severity: 0 }]);
assert(hoverNode.innerHTML.includes('25.98 °C'), 'hover readout must update on subsequent snapshots without mouse movement');
const downplayCountBeforeMouseout = chartActions.filter((action) => action && action.type === 'downplay').length;
chartEvents.mouseout();
assert(hoverNode.textContent === '', 'mouseout must clear hover readout');
assert(chartActions.filter((action) => action && action.type === 'downplay').length > downplayCountBeforeMouseout,
  'mouseout must explicitly downplay the previously emphasized bar');

chart.setDisplay({ axis_pv_fields: ['first', 'middle', 'last'], axis_label_gap: 1, show_bar_values: false });
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].label.show === false, 'local display switch must hide numeric bar readings');
assert(chart._externalLabels.top.length === 0 && chart._externalLabels.bottom.length === 0,
  'local display switch must suppress external numeric readings too');
chart.setDisplay({ axis_pv_fields: ['first', 'middle', 'last'], axis_label_gap: 1, show_bar_values: true });

chart.setOperationMode('mode_1');
chart.setPvThermalOverrides({ 'TEST:PV:Temp-Mon': { setpoint: 23, thermal_min: 20, thermal_max: 26 } });
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].itemStyle.borderWidth === 0,
  'dormant individual Thermal override must not mark the bar in ALARMS mode');
assert(rendered.series[0].data[0].tooltip.show === false,
  'dormant individual Thermal override must not expose a popup in ALARMS mode');

chart.setPvAlarmOverrides({
  'TEST:PV:Temp-Mon': { setpoint: 23, major_low: 5, minor_low: 10, minor_high: 24, major_high: 25 },
});
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].itemStyle.borderWidth >= 5.5
  && rendered.series[0].data[0].itemStyle.borderColor.includes('255,255,255'),
  'active individual ALARMS reference must be identified by the strong white outline');
assert(rendered.series[0].data[0].tooltip.show === true,
  'active individual ALARMS reference must enable its local popup');
let individualPopup = rendered.tooltip.formatter({ data: rendered.series[0].data[0] });
assert(individualPopup.includes('INDIVIDUAL PV · ALARMS') && individualPopup.includes('SP 23.00°C')
  && individualPopup.includes('HI 24.00°C') && individualPopup.includes('HIHI 25.00°C')
  && !individualPopup.includes('TR Min'),
  'ALARMS popup must show only the individual SP/alarm thresholds');
assert(rendered.series[0].data[0].itemStyle.color === '#ff1744',
  'individual ALARMS thresholds must drive the bar colour');

chart.setOperationMode('mode_2');
rendered = lastChartOption(optionCalls);
assert(rendered.series[0].data[0].state === 'normal', 'switching to THERMAL must deactivate the individual alarm layer');
assert(rendered.series[0].data[0].itemStyle.borderWidth >= 5.5,
  'stored individual Thermal reference must become active again in THERMAL mode');
individualPopup = rendered.tooltip.formatter({ data: rendered.series[0].data[0] });
assert(individualPopup.includes('INDIVIDUAL PV · THERMAL') && individualPopup.includes('SP 23.00°C')
  && individualPopup.includes('TR Min 20.00°C') && individualPopup.includes('TR Max 26.00°C')
  && !individualPopup.includes('HIHI'),
  'THERMAL popup must show only SP/TR and hide dormant individual alarms');
chart.setPvThermalOverrides({});
chart.setPvAlarmOverrides({});

chart.setLimits({ ...noLimits, setpoint: 25 });
rendered = lastChartOption(optionCalls);
const setpointLine = rendered.series[0].markLine.data.find((line) => line.name === 'SETPOINT');
assert(setpointLine && setpointLine.lineStyle.type === 'dashed' && setpointLine.lineStyle.width <= 0.8,
  'setpoint must render a thin dashed horizontal reference line');
assert(setpointLine.label.show === true && setpointLine.label.formatter === '25',
  'setpoint value must be attached directly to the markLine at the Y axis');
assert(setpointLine.label.backgroundColor === '#ffffff' && setpointLine.label.color === '#d32f2f' && setpointLine.label.borderColor === '#d32f2f',
  'setpoint axis label must use white background with red text/border');
chart.setDisplay({
  font_family: 'Arial', x_axis_font_size: 11, y_axis_font_size: 18,
  axis_pv_fields: ['first', 'middle', 'last'], axis_label_gap: 1, show_bar_values: true,
});
rendered = lastChartOption(optionCalls);
const scaledSetpointLine = rendered.series[0].markLine.data.find((line) => line.name === 'SETPOINT');
assert(scaledSetpointLine.label.fontSize === 18, 'setpoint label font must follow the selected graph Y-axis font size');

chart.setLimits({ ...noLimits, bottom_limit: 20, top_limit: 30 });
chart.clearVerticalZoom();
chart._verticalZoomAt(250, -40);
assert(Array.isArray(chart.verticalZoomRange) && chart.verticalZoomRange[1] - chart.verticalZoomRange[0] < 10,
  'upward right-drag vertical zoom must reduce the visible Y span');
chart.clearVerticalZoom();
assert(chart.verticalZoomRange === null, 'vertical zoom must be clearable by AUTO/reset actions');
assert(typeof canvasEvents.contextmenu === 'function' && typeof canvasEvents.mousedown === 'function',
  'chart canvas must bind right-button drag handlers for vertical zoom');

// Navigation regression: right-button horizontal motion zooms X,
// while middle-button panning can shift both X and Y.
chart.zoomStart = 0; chart.zoomEnd = 100;
chart._horizontalZoomAt(600, 30);
assert(chart.zoomEnd - chart.zoomStart < 100, 'right-drag horizontal zoom must reduce the visible X window');
chart.setLimits({ ...noLimits, bottom_limit: 20, top_limit: 30 });
const panRangeBefore = chart.currentYRange.slice();
chart._panViewport(25, 20);
assert(Array.isArray(chart.verticalZoomRange) && chart.verticalZoomRange[0] !== panRangeBefore[0],
  'middle-button 2D pan must shift the Y window');
assert(typeof canvasEvents.auxclick === 'function', 'chart canvas must suppress middle-button browser autoscroll');

// Natural alphanumeric ordering is opt-in only for the operator-requested screens.
const natural = window.TempCharts._test.naturalPvCompare;
const shouldSort = window.TempCharts._test.shouldNaturalSortSelection;
assert(shouldSort('LI::SOLENOIDS') && shouldSort('SI::MAGNETS') && shouldSort('PULSED SYSTEMS'),
  'requested monitor screens must enable natural PV ordering');
eq(['PV10','PV2','PV1'].sort(natural), ['PV1','PV2','PV10'], 'natural PV ordering must sort 1,2,10 numerically');
assert(!shouldSort('LI::KLYSTRONS'), 'non-requested screens must preserve configured PV order');

console.log('Hover/readout, setpoint axis marker, directional right-drag zoom and 2D pan verification: OK');

// Regression: repeated manual range changes must never detach, rotate or drop
// external labels. This reproduces the ranges shown in the operator screenshots.
const multiOptionCalls = [];
const multiMock = {
  setOption(option, opts) { multiOptionCalls.push({ option, opts }); },
  on() {}, resize() {}, isDisposed() { return false; }, dispose() {}, dispatchAction() {},
  getOption() { return { dataZoom: [{ start: 0, end: 100 }] }; },
  convertToPixel(_finder, value) { return [220 + Number(value[0]) * 100, 500 - Number(value[1]) * 10]; },
  convertFromPixel(_finder, value) { return (500 - Number(value)) / 10; },
};
window.requestAnimationFrame = (fn) => { fn(); return 1; };
window.cancelAnimationFrame = () => {};
global.echarts = { init() { return multiMock; } };
window.echarts = global.echarts;
const multiChart = new window.TempCharts.TemperatureChart(
  panel, 'TEST::MULTI-RANGE', 'MULTI RANGE', ['PV:A', 'PV:B', 'PV:C'],
  { font_family: 'Arial', font_scale: 11 },
);
multiChart.updateSamples([
  { pvname: 'PV:A', connected: true, value: 25.629, value_text: '25.62' },
  { pvname: 'PV:B', connected: true, value: 26.319, value_text: '26.31' },
  { pvname: 'PV:C', connected: true, value: 25.569, value_text: '25.56' },
]);
multiChart.setLimits({ ...noLimits, bottom_limit: 27, top_limit: 30 });
let multiRendered = lastChartOption(multiOptionCalls);
assert(multiChart._externalLabels.top.length === 3,
  'all fully clipped PV readings must remain externally visible');
eq(multiChart._externalLabels.top.map((item) => item.value[0]), [0,1,2],
  'external labels must remain anchored to the corresponding X categories');

multiChart.setLimits({ ...noLimits, bottom_limit: 19, top_limit: 30 });
multiChart.updateSamples([
  { pvname: 'PV:A', connected: true, value: 19.609, value_text: '19.60' },
  { pvname: 'PV:B', connected: true, value: 19.489, value_text: '19.48' },
  { pvname: 'PV:C', connected: true, value: 19.739, value_text: '19.73' },
]);
assert(multiChart._externalLabels.top.length === 3,
  'short bars after a second range change must keep all external labels');

// Critical regression: returning to AUTO must remove stale external graphics and
// restore native labels on tall bars.
multiChart.updateSamples([
  { pvname: 'PV:A', connected: true, value: 30.879, value_text: '30.87' },
  { pvname: 'PV:B', connected: true, value: 29.849, value_text: '29.84' },
  { pvname: 'PV:C', connected: true, value: 30.189, value_text: '30.18' },
]);
multiChart.setLimits(noLimits);
multiRendered = lastChartOption(multiOptionCalls);
eq([multiRendered.yAxis.min, multiRendered.yAxis.max], [0, 35],
  'AUTO must restore the dynamic range after manual limits');
assert(multiRendered.series[0].data.every((item) => item.label && item.label.show === true && item.label.position === 'inside'),
  'AUTO must restore native inside labels on all tall bars');
assert(multiChart._externalLabels.top.length === 0 && multiChart._externalLabels.bottom.length === 0,
  'AUTO tall bars must remove all stale external labels');

multiChart.setLimits({ ...noLimits, bottom_limit: 29, top_limit: 40 });
assert(multiChart._externalLabels.top.length + multiChart._externalLabels.bottom.length > 0,
  'manual close Bot Limit must externalize short-bar readings');
multiChart.setLimits(noLimits);
multiRendered = lastChartOption(multiOptionCalls);
assert(multiRendered.series[0].data.every((item) => item.label && item.label.show === true && item.label.position === 'inside'),
  'second AUTO transition must restore every native inside label again');
console.log('Repeated manual/AUTO range-change label anchoring verification: OK');

// v1.10.12: never allocate a reading outside a tiny plot.
const impossible = externalLabelLayout({valueText:'43.59'},'top',[100,26],'Arial',22,0,{top:20,bottom:32});
assert(!impossible.visible,'tiny plot must not render an overflowing reading');
const constrained = externalLabelLayout({valueText:'43.59'},'top',[100,94],'Arial',22,0,{top:20,bottom:100});
assert(constrained.visible && constrained.fontSize < 22,'short plot should shrink a reading before hiding it');
assert(constrained.textTop <= 100 && constrained.textTop-constrained.labelPixels>=20,'rotated text stays inside plot');
console.log('Bounded reading layout verification: OK');

// v1.10.13: title anchor must stay inside its own left-hand lane.
for (const thermal of [false,true]) {
  for (const [w,h,f] of [[1920,500,72],[1100,250,48],[450,170,72],[180,100,72]]) {
    const g = _test.yAxisGeometry(w,h,f,'Arial',-10,50,thermal);
    assert(g.left <= w*0.48, 'Y-axis lane must preserve horizontal plot area');
    assert(g.titleFont <= f && g.tickFont <= f, 'effective font cannot exceed operator selection');
    if (g.showTitle) {
      assert(g.left-g.nameGap >= g.gradient + g.titleFont/2, 'title must remain inside left lane and clear the thermal gradient');
      assert(16*g.titleFont*0.65 + 8 <= h, 'estimated rotated title fits vertically');
    }
  }
}

// v1.10.14: horizontal and vertical projections of rotated labels fit
// the explicit geometry; the configured font is never increased by fitting.
for (const [w,h,f] of [[1920,600,24],[1920,600,72],[450,210,36],[100,90,72]]) {
  const g = _test.xAxisGeometry(w,h,f,'Arial',['BO-01U:VA-PT100-BG:Temperature-Mon'],['first','middle','last'],1,{});
  assert(g.fontSize <= f, 'X-axis fitting cannot increase the requested font');
  assert(g.bottom <= Math.ceil(h*0.45)+1, 'X-axis labels must leave room for the data area');
  if (g.show) {
    assert(g.width > 0 && g.left >= g.width*Math.cos(55*Math.PI/180), 'left margin must contain the rotated horizontal text projection');
    assert(g.left+g.right<w, 'X-axis margins must leave room for bars');
  }
}
console.log('X-axis clipping geometry verification: OK');
