const fs = require('fs');
const vm = require('vm');
const path = require('path');

let oscillators = [];
let gainValues = [];
class FakeAudioContext {
  constructor() {
    this.state = 'running';
    this.currentTime = 10;
    this.destination = {};
  }
  createOscillator() {
    const oscillator = {
      type: null,
      frequency: { setValueAtTime(value, time) { this.value = value; this.time = time; } },
      connect() {}, disconnect() {}, start(time) { this.startedAt = time; },
      stop(time) { this.stoppedAt = time; if (this.onended) this.onended(); },
      onended: null,
    };
    oscillators.push(oscillator);
    return oscillator;
  }
  createGain() {
    return {
      gain: {
        setValueAtTime(value) { gainValues.push(value); },
        linearRampToValueAtTime(value) { gainValues.push(value); },
      },
      connect() {}, disconnect() {},
    };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
}

global.window = {
  __TEMP_DASH_SKIP_BOOT__: true,
  AudioContext: FakeAudioContext,
  setTimeout(fn) { fn(); return 1; },
  location: { href: '' },
};
global.document = {
  getElementById() { return {}; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
};

const source = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
vm.runInThisContext(source, { filename: 'app.js' });
const {
  armAlarmAudio,
  playAlarmBeep,
  playAlarmSound,
  panelLocalControlsHtml,
  localAudioButtonHtml,
  globalAudioButtonHtml,
  alarmSoundOptionsHtml,
  normalizeAlarmSource,
} = window.TempAppDebug;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

armAlarmAudio();
oscillators = [];
gainValues = [];
assert(playAlarmBeep(5000) === true, 'alarm tone must start after audio context is armed');
assert(oscillators.length === 1 && oscillators[0].startedAt === 10, 'classic alarm must start immediately');
assert(oscillators[0].stoppedAt === 15, 'classic alarm must stop exactly 5 seconds later');
assert(oscillators[0].frequency.value === 880, 'classic alarm frequency must be 880 Hz');
assert(gainValues.some((value) => value >= 0.18), 'v1.7 built-in alarm must use the stronger configurable gain baseline');

oscillators = [];
assert(playAlarmSound('builtin:low', 5000, 1.0) === true, 'low preset must be selectable');
assert(oscillators[0].frequency.value === 440, 'low preset must use 440 Hz');

oscillators = [];
assert(playAlarmSound('dual', 5000, 1.0) === true, 'legacy bare dual preset must remain selectable');
assert(oscillators.length === 2, 'dual preset must create two tones');
assert(oscillators.map((item) => item.frequency.value).join(',') === '660,990', 'dual preset frequencies must be 660/990 Hz');

assert(normalizeAlarmSource('classic') === 'builtin:classic', 'v1.6 built-in ids must migrate in the browser');
assert(normalizeAlarmSource('file:alarm.wav') === 'file:alarm.wav', 'real audio source ids must be preserved');

const controls = panelLocalControlsHtml('TEST::SUB');
assert(controls.includes('data-action="toggle-bar-values"'), 'bar-value ON/OFF control must live in graph header');
assert(!controls.includes('alarm-sound-select'), 'audio selection must no longer live in the graph header');

const localAudio = localAudioButtonHtml('TEST::SUB');
assert(localAudio.includes('data-action="toggle-alarm-sound"'), 'local audio icon ON/OFF control must be available per graph');
assert(localAudio.includes('/static/img/audio_on.png'), 'enabled local audio must use the supplied sound icon asset');
assert(localAudio.includes('audio-volume-popup') && localAudio.includes('data-action=\"alarm-volume\"'), 'local speaker icon must expose the hover/focus volume popup');

const globalAudio = globalAudioButtonHtml();
assert(globalAudio.includes('data-action="toggle-global-audio"'), 'main systems view must expose a global audio mute control');
assert(globalAudio.includes('/static/img/audio_on.png'), 'global audio control must use the supplied icon asset');

const soundOptions = alarmSoundOptionsHtml('builtin:classic');
assert(soundOptions.includes('Built-in · Classic') && soundOptions.includes('Built-in · Low') && soundOptions.includes('Built-in · Pulse') && soundOptions.includes('Built-in · Dual Tone'), 'Settings must expose all built-in fallback sounds');

console.log('Alarm audio + local/global controls verification: OK');

const logMenu = window.TempAppDebug.logDownloadMenuHtml();
assert(logMenu.includes('data-action="toggle-log-menu"'), 'LOG must open a dropdown instead of downloading immediately');
assert(logMenu.includes('data-format="csv"') && logMenu.includes('data-format="txt"'), 'LOG dropdown must expose CSV and TXT downloads');
const appSource = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'app.js'), 'utf8');
assert(appSource.includes('home-log-download'), 'Systems landing page must render the LOG control beside audio/display controls');
assert(appSource.includes('secondary-log-download'), 'subsystem-selection view must render the LOG dropdown');
assert(appSource.includes('monitor-log-download'), 'monitor view must render the LOG dropdown');
const templateSource = fs.readFileSync(path.join(__dirname, '..', 'templates', 'index.html'), 'utf8');
assert(!templateSource.includes('DOWNLOAD CSV') && !templateSource.includes('DOWNLOAD TXT'), 'Settings must not contain event-log download buttons');
assert(!templateSource.includes('alarm-audio-gain'), 'Settings must not contain the old alarm gain slider');
assert(templateSource.includes('x-axis-font-size') && templateSource.includes('y-axis-font-size'), 'Settings must expose independent local X/Y axis font sizes');
assert(!templateSource.includes('id="font-scale"'), 'legacy global axis font-size control must be removed');
assert(!templateSource.includes('x-alias-pv') && !templateSource.includes('x-alias-name'), 'Settings must not contain the X-axis PV alias editor');
assert(templateSource.includes('pv-alias-modal') && templateSource.includes('pv-alias-name'), 'a dedicated X-axis alias editor must be available for direct axis-label editing');
assert(appSource.includes('temperature-pv-alias-request'), 'X-axis alias editing must be launched from the chart interaction rather than Settings');
const stylesSource = fs.readFileSync(path.join(__dirname, '..', 'static', 'css', 'styles.css'), 'utf8');
assert(appSource.includes('barValuesIconHtml') && appSource.includes('bar-values-eye-icon'), 'bar-value visibility control must use eye/eye-off iconography');
assert(stylesSource.includes('.panel-local-controls .audio-volume-control') && stylesSource.includes('align-items: center'), 'local audio must align vertically with settings/remove controls');
assert(/\.pv-alias-dialog\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*2;/s.test(stylesSource), 'PV alias dialog must be stacked above its backdrop');
assert(appSource.includes('delete aliases[editor.pvname]') && appSource.includes('Unable to remove the X-axis alias'), 'PV alias CLEAR must delete and verify the persisted alias');
assert(appSource.includes('view.addEventListener(\"wheel\"') && appSource.includes('ArrowUp') && appSource.includes('ArrowDown'), 'local alarm volume must support mouse wheel and keyboard arrow adjustment');
