(function () {
  "use strict";

  const state = {
    config: null,
    settings: null,
    view: "home",
    currentMain: null,
    activeSelections: [],
    multiMode: false,
    multiScope: "local",
    fitScreenEnabled: false,
    fitManualOrder: [],
    fitManualSpans: {},
    selectedForMulti: new Set(),
    globalMultiDraft: new Set(),
    socket: null,
    reconnectTimer: null,
    reconnectDelay: 600,
    socketConnected: false,
    data: new Map(),
    charts: new Map(),
    scaleEditorKey: null,
    pvThermalEditor: null,
    pvAlarmEditor: null,
    initialDisplayGeometry: null,
    alarmAudioContext: null,
    alarmAudioNodes: new Set(),
    activeAlarmKeys: new Set(),
    pendingAlarmSelections: new Set(),
    alarmAudioBuffers: new Map(),
    audioLibrary: [],
    alarmVolumeTimers: new Map(),
    pvAliasEditor: null,
  };

  const view = document.getElementById("view");
  const modal = document.getElementById("settings-modal");
  const globalMultiviewModal = document.getElementById("global-multiview-modal");
  const displayModal = document.getElementById("display-modal");
  const helpModal = document.getElementById("help-modal");
  const pvThermalModal = document.getElementById("pv-thermal-modal");
  const pvAlarmModal = document.getElementById("pv-alarm-modal");
  const pvAliasModal = document.getElementById("pv-alias-modal");
  const fatal = document.getElementById("fatal-error");

  const WORD_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
  const LAYOUT_PRESETS = Object.freeze({
    full_hd_1920x1080: Object.freeze({ ui_scale: 1.00, max_columns: 2, panel_min_width: 560, chart_height: 430 }),
    monitor_1920x1200: Object.freeze({ ui_scale: 1.08, max_columns: 2, panel_min_width: 620, chart_height: 480 }),
    tv_uhd: Object.freeze({ ui_scale: 1.55, max_columns: 3, panel_min_width: 820, chart_height: 720 }),
  });
  const LAYOUT_PROFILE_LABELS = Object.freeze({
    full_hd_1920x1080: "FULL HD (1920 × 1080)",
    monitor_1920x1200: "WUXGA (1920 × 1200)",
    responsive_wide: "Automatic wide workspace",
    tv_uhd: "UHD (3840 × 2160)",
    responsive: "Responsive fallback",
    custom: "Custom",
  });
  const DEFAULT_LAYOUT = Object.freeze({
    mode: "auto",
    profile: "monitor_1920x1200",
    ...LAYOUT_PRESETS.monitor_1920x1200,
  });
  const LAYOUT_RUNTIME_CSS_VARS = Object.freeze([
    "--ui-scale",
    "--font-scale",
    "--layout-panel-min-width",
    "--layout-home-width",
    "--layout-selector-width",
    "--layout-system-button-height",
    "--layout-secondary-tile-height",
    "--layout-chart-height-compact",
    "--layout-chart-height-wide",
    "--layout-chart-height-single",
    "--chart-meta-scale",
    "--chart-text-scale",
    "--hover-scale",
    "--multiview-fit-scale",
    "--multiview-fit-gap",
  ]);
  const HELP_CONTENT = {
    layout: {
      title: "DISPLAY / RESOLUTION",
      html: "<p><strong>Automatic — recommended</strong> adapts the interface to the browser viewport and available screen geometry. It also recognizes wide workspaces, FULL HD, WUXGA and UHD displays without requiring a special operator profile.</p><p><strong>Manual</strong> lets the operator force a <strong>FULL HD (1920×1080)</strong>, <strong>WUXGA (1920×1200)</strong> or <strong>UHD (3840×2160)</strong> profile. Choose <strong>Custom</strong> only when you need to tune interface scale, graph columns or graph dimensions explicitly.</p>",
    },
    thermal: {
      title: "TEMPERATURE SP / THERMAL COLOURS",
      html: "<p><strong>THERMAL</strong> activates Setpoint and TR Min / TR Max for colour calculation. A complete range must satisfy <strong>TR Min &lt; Setpoint &lt; TR Max</strong>.</p><p><strong>ALARMS</strong> preserves stored Thermal Range values but keeps them inactive, so bar colours come only from HIHI / HI / LO / LOLO.</p><p>Click a temperature bar in THERMAL mode to configure the individual PV Setpoint and Colour Range.</p>",
    },
    alarms: {
      title: "ALARM THRESHOLDS",
      html: "<p><strong>ALARMS</strong> activates Setpoint plus HIHI / HI / LO / LOLO for bar colours, alarm registration, counters and reference lines. Stored Thermal Range values are ignored while this mode is active.</p><p>The Setpoint is blocked when it falls below a configured LO/LOLO threshold or above a configured HI/HIHI threshold. Equality is allowed.</p><p><strong>THERMAL</strong> preserves the alarm thresholds but keeps them inactive. Click a temperature bar in ALARMS mode to configure an individual PV Setpoint and alarm thresholds.</p>",
    },
    axis: {
      title: "TEMPERATURE RANGE",
      html: "<p><strong>Bot</strong> and <strong>Top</strong> control only the visible Y-axis temperature range. Alarm thresholds may use exactly the same Bot/Top values.</p><p>Leave them empty to use the automatic dynamic scale. The toolbar <strong>A</strong> button performs the same AUTO action.</p><p><strong>Right-button drag:</strong> predominantly left/right changes horizontal zoom; predominantly up/down changes vertical zoom. <strong>Middle-button drag:</strong> pans the graph freely in both axes.</p><p>These temporary navigation controls do not affect thermal colour calculations or alarm classification.</p>",
    },
    typography: {
      title: "CHART EDIT / PV LABELS",
      html: "<p><strong>Font family</strong>, <strong>X-axis font size</strong> and <strong>Y-axis font size</strong> are local to the graph selected in <em>Apply settings to</em>; editing one subsystem does not change another graph.</p><p><strong>PV fields shown on X-axis</strong> and <strong>PV label gap</strong> are also local. In Multiview, the automatic PV-label gap starts at <strong>5</strong> only for graphs with more than <strong>40 PVs</strong>; otherwise it starts at <strong>1</strong>. The operator can edit and persist the Multiview gap independently.</p><p>Temperature values inside bars are controlled directly by the eye icon in each graph header. The visual suffix <strong>-Mon</strong> is removed only from displayed PV names; the real EPICS PV names are unchanged.</p>",
    },
    audio: {
      title: "ALARM AUDIO",
      html: "<p>Select a built-in tone or upload a real WAV/MP3/OGG/M4A/AAC file for the graph selected in <em>Apply settings to</em>. Volume is adjusted directly from the local speaker icon: hover or focus the icon, then use the popup slider, arrow keys or mouse wheel.</p><p>If a real audio file cannot be decoded or is missing, the selected <strong>Fallback tone</strong> is used. The speaker icon mutes only that graph; the speaker icon on the main Systems page is the global master mute.</p>",
    },
  };
  const VIEW_STATE_STORAGE_KEY = "sirius.temperature_dashboard.view_state";
  const OPERATION_MODES = Object.freeze({
    mode_1: Object.freeze({
      label: "ALARMS",
      hint: "ALARMS · Setpoint, Alarm Thresholds, Temperature Range and Chart Edit are active. Stored Thermal Range values are preserved but fully inactive.",
    }),
    mode_2: Object.freeze({
      label: "THERMAL",
      hint: "THERMAL · Setpoint, Thermal Range, Temperature Range and Chart Edit are active. Stored Alarm Thresholds are preserved but fully inactive.",
    }),
  });

  const ALARM_SOUND_PRESETS = Object.freeze({
    classic: "Classic",
    low: "Low",
    pulse: "Pulse",
    dual: "Dual Tone",
  });

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  // Screen rotation is independent of MultiView and uses single-monitor subscriptions.
  const ROTATION_STORAGE_KEY = "sirius.temperature_dashboard.screen_rotation";
  const rotation = createScreenRotation();
  let rotationTimer = null, rotationDraft = {seconds:30, items:[]}, rotationOpener = null;
  let rotationControlsOpen = false;
  function validRotationSeconds(value) {
    return value !== null && value !== undefined && String(value).trim() !== "" && Number.isInteger(Number(value)) && Number(value) >= 5 && Number(value) <= 3600;
  }
  function createScreenRotation(now = () => performance.now()) {
    let items=[], index=0, mode="stopped", deadline=0, remaining=0;
    const current=()=>items[index] || null;
    function reset(){remaining=current().seconds*1000; deadline=now()+remaining;}
    function step(delta){if(mode==="stopped")return false; index=((index+delta)%items.length+items.length)%items.length; reset(); return true;}
    return {snapshot:()=>({mode,index,count:items.length,key:current()?.key||null,seconds:current()?.seconds||0,remainingMs:mode==="running"?Math.max(0,deadline-now()):remaining}),
      start(entries){if(!Array.isArray(entries)||entries.length<2||entries.some(e=>!e||typeof e.key!=="string"||!e.key||!validRotationSeconds(e.seconds))||new Set(entries.map(e=>e.key)).size!==entries.length)return false;items=entries.map(e=>({key:e.key,seconds:Number(e.seconds)}));index=0;mode="running";reset();return true;},
      step,tick(){return mode==="running"&&now()>=deadline?step(1):false;},
      pause(){if(mode!=="running")return false;remaining=Math.max(0,deadline-now());mode="paused";return true;},
      resume(){if(mode!=="paused")return false;deadline=now()+remaining;mode="running";return true;},
      stop(){items=[];index=0;mode="stopped";deadline=remaining=0;}};
  }
  function monitorModeIcon(multiview) {
    const content = multiview
      ? '<path d="M12 5v10M4 10h16"/><path d="M5.5 8V7m2.5 1V6m7 2V6m2.5 2V7M5.5 14v-2m2.5 2v-1m7 1v-1m2.5 1v-2"/>'
      : '<path d="M9 6l7 4.25L9 14.5z"/>';
    return `<svg class="monitor-mode-icon${multiview ? " multiview-launcher-icon" : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="1.5" y="2.5" width="21" height="15.5" rx="2"/><path d="M6.5 22h11M12 18v4"/>${content}</svg>`;
  }
  function rotationButtonHtml(){return `<button type="button" class="rotation-launcher" data-action="screen-rotation" aria-label="Screen Cycle" title="Screen Cycle — automatic slideshow">${monitorModeIcon(false)}</button>`;}
  function rotationModalNode(){return document.getElementById("screen-rotation-modal");}
  function rotationModalOpen(){const n=rotationModalNode();return Boolean(n&&n.classList&&!n.classList.contains("hidden"));}
  function loadRotationDraft(){let saved;try{saved=JSON.parse(window.sessionStorage.getItem(ROTATION_STORAGE_KEY));}catch(_){} const keys=new Set(allMonitorableSelections().map(e=>e.key)), seen=new Set();return {seconds:validRotationSeconds(saved?.seconds)?Number(saved.seconds):30,items:(Array.isArray(saved?.items)?saved.items:[]).filter(e=>e&&keys.has(e.key)&&!seen.has(e.key)&&seen.add(e.key)).map(e=>({key:e.key,seconds:validRotationSeconds(e.seconds)?Number(e.seconds):""}))};}
  function saveRotationDraft(){try{window.sessionStorage.setItem(ROTATION_STORAGE_KEY,JSON.stringify(rotationDraft));}catch(_){}}
  function renderRotationChoices(){const q=document.getElementById("rotation-search").value.trim().toLowerCase();const selected=new Set(rotationDraft.items.map(e=>e.key));document.getElementById("rotation-choices").innerHTML=globalMultiviewGroups().map(({system,items})=>{const visible=items.filter(e=>`${e.system} ${e.name}`.toLowerCase().includes(q));return visible.length?`<details open class="global-multiview-system"><summary><span class="global-multiview-system-name">${escapeHtml(system)}</span></summary><div class="rotation-options">${visible.map(e=>`<label class="global-multiview-option"><span class="global-multiview-option-main"><input type="checkbox" data-rotation-key="${escapeHtml(e.key)}" ${selected.has(e.key)?"checked":""}> <span>${escapeHtml(e.name)}</span></span><span>${e.pvCount} PVs</span></label>`).join("")}</div></details>`:"";}).join("")||"No subsystem matches this search.";}
  function updateRotationValidation(){const ok=validRotationSeconds(rotationDraft.seconds)&&rotationDraft.items.every(e=>e.seconds===""||validRotationSeconds(e.seconds));const count=rotationDraft.items.length;document.getElementById("rotation-start").disabled=!ok||count<2;document.getElementById("rotation-summary").textContent=`${count} screens selected`;document.getElementById("rotation-error").textContent=!ok?"Enter a whole number from 5 to 3600 seconds.":count<2?"Select at least two subsystems.":"";const total=rotationDraft.items.reduce((s,e)=>s+Number(e.seconds===""?rotationDraft.seconds:e.seconds),0);document.getElementById("rotation-cycle").textContent=ok&&count?`Cycle: ${Math.floor(total/60)} min ${total%60} s`:"";}
  function renderRotationOrder(){document.getElementById("rotation-order").innerHTML=rotationDraft.items.map((e,i)=>`<div class="rotation-order-item"><span class="rotation-order-name">${i+1}. <strong>${escapeHtml(selectionTitle(e.key))}</strong></span><label><input type="number" min="5" max="3600" step="1" placeholder="Default" aria-label="Duration for ${escapeHtml(selectionTitle(e.key))}" value="${escapeHtml(e.seconds)}" data-rotation-seconds="${i}"> s</label><button type="button" data-rotation-move="up" data-index="${i}" aria-label="Move up" ${i===0?"disabled":""}>↑</button><button type="button" data-rotation-move="down" data-index="${i}" aria-label="Move down" ${i===rotationDraft.items.length-1?"disabled":""}>↓</button></div>`).join("")||"Select subsystems to build the cycle sequence.";updateRotationValidation();}
  function openRotationSettings(){pauseScreenRotation();rotationOpener=document.activeElement;rotationDraft=loadRotationDraft();document.getElementById("rotation-search").value="";document.getElementById("rotation-period").value=rotationDraft.seconds;renderRotationChoices();renderRotationOrder();rotationModalNode().classList.remove("hidden");document.getElementById("rotation-search").focus();}
  function closeRotationSettings(restore=true){rotationModalNode().classList.add("hidden");if(restore&&rotationOpener?.isConnected)rotationOpener.focus();rotationOpener=null;}
  function rotationSkipIcon(previous){return `<svg class="rotation-skip-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${previous?'<path d="M19 5 8 12l11 7z"/><rect x="4" y="5" width="3" height="14" rx=".6"/>':'<path d="M5 5l11 7-11 7z"/><rect x="17" y="5" width="3" height="14" rx=".6"/>'}</svg>`;}
  function rotationPauseIcon(paused) {
    return `<svg class="rotation-pause-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paused ? '<path d="M7 4l13 8-13 8z"/>' : '<rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/>'}</svg><span>${paused ? 'RESUME' : 'PAUSE'}</span>`;
  }
  function rotationStatusHtml() {
    return `<div class="rotation-status" data-controls-open="${rotationControlsOpen}"><strong id="rotation-position" aria-label="Current screen and total"></strong><button type="button" id="rotation-progress-toggle" class="rotation-progress-toggle" data-rotation-action="toggle-controls" aria-controls="rotation-playback" aria-expanded="${rotationControlsOpen}" aria-label="${rotationControlsOpen ? "Hide" : "Show"} Screen Cycle controls" title="Click to ${rotationControlsOpen ? "hide" : "show"} Screen Cycle controls"><progress id="rotation-progress" max="100" value="0" aria-label="Time elapsed on current screen"></progress></button><div id="rotation-playback" class="rotation-playback" role="group" aria-label="Screen Cycle controls"${rotationControlsOpen ? "" : " hidden"}><button type="button" data-rotation-action="previous" title="Previous screen" aria-label="Previous screen">${rotationSkipIcon(true)}</button><button type="button" data-rotation-action="pause" title="Pause cycle" aria-label="Pause cycle" aria-pressed="false">${rotationPauseIcon(false)}</button><button type="button" data-rotation-action="next" title="Next screen" aria-label="Next screen">${rotationSkipIcon(false)}</button><button type="button" data-rotation-action="stop" title="Stop cycle" aria-label="Stop cycle">■</button><button type="button" data-rotation-action="edit" title="Edit cycle" aria-label="Edit cycle">⚙</button></div></div>`;
  }
  function setRotationControlsOpen(open, restoreFocus = false) {
    rotationControlsOpen = Boolean(open);
    const toggle = document.getElementById("rotation-progress-toggle");
    const controls = document.getElementById("rotation-playback");
    if (!toggle || !controls) return;
    controls.hidden = !rotationControlsOpen;
    controls.closest(".rotation-status").dataset.controlsOpen = String(rotationControlsOpen);
    toggle.setAttribute("aria-expanded", String(rotationControlsOpen));
    toggle.setAttribute("aria-label", `${rotationControlsOpen ? "Hide" : "Show"} Screen Cycle controls`);
    toggle.title = `Click to ${rotationControlsOpen ? "hide" : "show"} Screen Cycle controls`;
    if (restoreFocus) toggle.focus({preventScroll:true});
  }
  function updateRotationStatus() {
    const s=rotation.snapshot(), p=document.getElementById("rotation-position");
    if(s.mode==="stopped"||!p)return;
    p.textContent=`${s.index+1}/${s.count}`;
    p.setAttribute("aria-label", `Screen ${s.index+1} of ${s.count}`);
    const progress=document.getElementById("rotation-progress");
    progress.value=Math.max(0,Math.min(100,100*(1-s.remainingMs/(s.seconds*1000))));
    progress.dataset.paused=String(s.mode==="paused");
    progress.setAttribute("aria-valuetext", `${Math.round(progress.value)}% elapsed${s.mode==="paused" ? " (paused)" : ""}`);
    const b=$('[data-rotation-action="pause"]',view);
    if(b){const paused=s.mode==="paused";const pressed=String(paused);if(b.getAttribute("aria-pressed")!==pressed){b.innerHTML=rotationPauseIcon(paused);b.setAttribute("aria-pressed",pressed);}b.title=paused?"Resume cycle":"Pause cycle";b.setAttribute("aria-label",b.title);}
  }
  function stopScreenRotation(){if(rotationTimer!==null){window.clearInterval(rotationTimer);rotationTimer=null;}rotation.stop();rotationControlsOpen=false;}
  function pauseScreenRotation(){if(rotation.pause())updateRotationStatus();}
  function showRotationScreen(){const s=rotation.snapshot();if(!s.key)return;const focusedAction=document.activeElement?.closest?.("[data-rotation-action]")?.dataset.rotationAction;state.data.delete(s.key);state.currentMain=selectionSystemName(s.key);openMonitor([s.key],{rotation:true,multiScope:"local"});updateRotationStatus();if(focusedAction&&/^(toggle-controls|previous|pause|next|stop|edit)$/.test(focusedAction)){$(`[data-rotation-action="${focusedAction}"]`,view)?.focus({preventScroll:true});}}
  function startScreenRotation(){updateRotationValidation();if(document.getElementById("rotation-start").disabled)return;const entries=rotationDraft.items.map(e=>({key:e.key,seconds:Number(e.seconds===""?rotationDraft.seconds:e.seconds)}));stopScreenRotation();if(!rotation.start(entries))return;saveRotationDraft();closeRotationSettings(false);showRotationScreen();rotationTimer=window.setInterval(()=>{if(rotation.tick())showRotationScreen();else updateRotationStatus();},200);}
  function bindRotationActions(){const n=rotationModalNode(),period=document.getElementById("rotation-period");if(!n)return;document.getElementById("rotation-search").addEventListener("input",renderRotationChoices);period.addEventListener("input",()=>{rotationDraft.seconds=period.value;updateRotationValidation();});document.getElementById("rotation-start").addEventListener("click",startScreenRotation);document.getElementById("rotation-clear").addEventListener("click",()=>{rotationDraft.items=[];renderRotationChoices();renderRotationOrder();});n.addEventListener("input",e=>{const b=e.target.closest("[data-rotation-seconds]");if(b){rotationDraft.items[Number(b.dataset.rotationSeconds)].seconds=b.validity.badInput?"invalid":b.value;updateRotationValidation();}});n.addEventListener("change",e=>{const b=e.target.closest("[data-rotation-key]");if(!b)return;const k=b.dataset.rotationKey;if(b.checked&&!rotationDraft.items.some(i=>i.key===k))rotationDraft.items.push({key:k,seconds:""});else if(!b.checked)rotationDraft.items=rotationDraft.items.filter(i=>i.key!==k);renderRotationOrder();});n.addEventListener("click",e=>{if(e.target.closest('[data-action="close-rotation"]'))return closeRotationSettings();const p=e.target.closest("[data-rotation-preset]");if(p){period.value=p.dataset.rotationPreset;rotationDraft.seconds=period.value;updateRotationValidation();return;}const b=e.target.closest("[data-rotation-move]");if(b){const i=Number(b.dataset.index),j=i+(b.dataset.rotationMove==="up"?-1:1);if(j>=0&&j<rotationDraft.items.length){[rotationDraft.items[i],rotationDraft.items[j]]=[rotationDraft.items[j],rotationDraft.items[i]];renderRotationOrder();}}});view.addEventListener("click",e=>{if(e.target.closest('[data-action="screen-rotation"]'))return openRotationSettings();const b=e.target.closest("[data-rotation-action]");if(!b)return;switch(b.dataset.rotationAction){case "toggle-controls":setRotationControlsOpen(!rotationControlsOpen);break;case "stop":renderHome();break;case "edit":openRotationSettings();break;case "pause":if(rotation.snapshot().mode==="paused")rotation.resume();else rotation.pause();updateRotationStatus();break;case "previous":case "next":if(rotation.step(b.dataset.rotationAction==="previous"?-1:1))showRotationScreen();break;}});document.addEventListener("click",e=>{if(rotationControlsOpen&&!e.composedPath().some(node=>node.classList?.contains("rotation-status")))setRotationControlsOpen(false);});view.addEventListener("keydown",e=>{if(e.key==="Escape"&&rotationControlsOpen&&e.target.closest(".rotation-status")){e.preventDefault();setRotationControlsOpen(false,true);}});document.addEventListener("visibilitychange",()=>{if(document.hidden)pauseScreenRotation();});window.addEventListener("pagehide",pauseScreenRotation);}

  function systemByName(name) {
    return state.config.systems.find((item) => item.name === name);
  }

  function collectMonitorableSelections(systems) {
    const result = [];
    for (const system of systems || []) {
      const secondaries = Array.isArray(system.secondaries) ? system.secondaries : [];
      if (secondaries.length) {
        for (const secondary of secondaries) {
          if (!secondary || !secondary.key) continue;
          result.push({
            system: String(system.name || ""),
            name: String(secondary.name || secondary.key),
            key: String(secondary.key),
            pvCount: Number(secondary.pv_count) || 0,
            direct: false,
          });
        }
      } else if (system.direct_key) {
        result.push({
          system: String(system.name || ""),
          name: "Direct monitoring",
          key: String(system.direct_key),
          pvCount: Number(system.pv_count) || 0,
          direct: true,
        });
      }
    }
    return result;
  }

  function allMonitorableSelections() {
    return collectMonitorableSelections(state.config && state.config.systems);
  }

  function selectionSystemName(key) {
    const match = allMonitorableSelections().find((item) => item.key === key);
    if (match) return match.system;
    return String(key || "").split("::", 1)[0];
  }

  function multiViewSummary(keys, systems = null) {
    const items = collectMonitorableSelections(systems || (state.config && state.config.systems));
    const wanted = new Set(keys || []);
    const selected = items.filter((item) => wanted.has(item.key));
    return {
      selectionCount: selected.length,
      pvCount: selected.reduce((total, item) => total + item.pvCount, 0),
      systemCount: new Set(selected.map((item) => item.system)).size,
    };
  }

  function monitorTitleForSelections(keys, multiScope = "local", currentMain = null) {
    if (!keys || !keys.length) return "MULTIVIEW";
    if (keys.length === 1) return selectionTitle(keys[0]);
    if (multiScope === "global") return `MULTIVIEW · ${keys.length} SUBSYSTEMS`;
    return `${currentMain || String(keys[0]).split("::", 1)[0]} · ${keys.length} SUBSYSTEMS`;
  }

  function selectionPvCount(key) {
    for (const system of state.config.systems || []) {
      if (system.direct_key === key) return Number(system.pv_count) || 0;
      const secondary = (system.secondaries || []).find((item) => item.key === key);
      if (secondary) return Number(secondary.pv_count) || 0;
    }
    const cached = state.data.get(key);
    return cached && cached.pvnames ? cached.pvnames.length : 0;
  }

  function selectionPvNames(key) {
    for (const system of state.config.systems || []) {
      if (system.direct_key === key) return Array.isArray(system.direct_pvnames) ? system.direct_pvnames.slice() : [];
      const secondary = (system.secondaries || []).find((item) => item.key === key);
      if (secondary) return Array.isArray(secondary.pvnames) ? secondary.pvnames.slice() : [];
    }
    const cached = state.data.get(key);
    return cached && Array.isArray(cached.pvnames) ? cached.pvnames.slice() : [];
  }

  function compactTripleRowPattern(count) {
    if (count <= 0) return [];
    if (count === 1) return [1];
    // UHD compact-only rule: even selections are paired; odd selections use
    // as many 3-column rows as possible, but never leave a single graph alone.
    // 3 -> [3], 5 -> [2,3], 7 -> [2,2,3], 11 -> [2,3,3,3].
    if (count % 2 === 0) return Array(count / 2).fill(2);
    const triples = Math.floor(count / 3);
    const remainder = count % 3;
    if (remainder === 0) return Array(triples).fill(3);
    if (remainder === 2) return [2].concat(Array(triples).fill(3));
    return [2, 2].concat(Array(Math.max(0, triples - 1)).fill(3));
  }

  function planPanelItems(rawItems, layoutProfile = null) {
    const items = rawItems.map((raw, index) => ({
      key: raw.key,
      index: raw.index === undefined ? index : raw.index,
      pvCount: Number(raw.pvCount) || 0,
      wide: rawItems.length === 1,
      gridSpan: null,
    }));
    if (items.length <= 1) return items;

    // UHD compact-only MultiView uses a 6-column matrix so rows can be
    // decomposed into 2 or 3 panels without ever leaving a single orphan row.
    if (layoutProfile === "tv_uhd" && items.every((item) => item.pvCount < 50)) {
      const rows = compactTripleRowPattern(items.length);
      let cursor = 0;
      for (const size of rows) {
        const span = size === 3 ? 2 : 3;
        for (let i = 0; i < size && cursor < items.length; i += 1, cursor += 1) {
          items[cursor].wide = false;
          items[cursor].gridSpan = span;
        }
      }
      return items;
    }

    // Dense charts (>50 PVs) always receive the full monitor width. Remaining
    // compact charts follow the operator rule-set: for every three compact
    // charts, promote the most data-dense one to full width; after that, if an
    // orphan compact chart would remain, promote the largest orphan too.
    for (const item of items) item.wide = item.pvCount > 50;
    const compact = items
      .filter((item) => !item.wide)
      .sort((a, b) => (b.pvCount - a.pvCount) || (a.index - b.index));
    const basePromotions = Math.floor(compact.length / 3);
    for (const item of compact.slice(0, basePromotions)) item.wide = true;

    const leftovers = items.filter((item) => !item.wide);
    if (leftovers.length % 2 === 1) {
      const promoted = leftovers.reduce((best, item) => {
        if (!best || item.pvCount > best.pvCount) return item;
        if (item.pvCount === best.pvCount && item.index < best.index) return item;
        return best;
      }, null);
      if (promoted) promoted.wide = true;
    }

    const wide = items
      .filter((item) => item.wide)
      .sort((a, b) => (b.pvCount - a.pvCount) || (a.index - b.index));
    const paired = items.filter((item) => !item.wide).sort((a, b) => a.index - b.index);
    return wide.concat(paired);
  }

  function planMonitorPanels(keys) {
    const layout = effectiveLayoutSettings();
    return planPanelItems(keys.map((key, index) => ({
      key,
      index,
      pvCount: selectionPvCount(key),
    })), layout.profile);
  }

  function calculateMultiviewFitScale(naturalHeight, availableHeight) {
    const natural = Math.max(1, Number(naturalHeight) || 1);
    const available = Math.max(1, Number(availableHeight) || natural);
    return Math.max(0.08, Math.min(1, available / natural));
  }

  function fitDensityClass(pvCount) {
    const count = Math.max(0, Number(pvCount) || 0);
    if (count > 50) return { name: "high", rank: 2, rowWeight: 1.15 };
    if (count > 20) return { name: "medium", rank: 1, rowWeight: 1.00 };
    return { name: "low", rank: 0, rowWeight: 0.85 };
  }

  function fitRowPattern(rawItems) {
    const items = Array.isArray(rawItems) ? rawItems : [];
    const count = items.length;
    if (count <= 1) return count ? [1] : [];
    if (count === 2) return [2];
    // Three graphs are intentionally 2 + 1: the least-dense graph receives
    // the full-width lower row while the denser pair keeps useful X-axis room.
    if (count === 3) return [2, 1];

    const highCount = items.filter((item) => fitDensityClass(item.pvCount).name === "high").length;
    const candidates = [];
    for (let pairs = 0; pairs <= Math.floor(count / 2); pairs += 1) {
      const remaining = count - (pairs * 2);
      if (remaining < 0 || remaining % 3 !== 0) continue;
      const triples = remaining / 3;
      const rows = triples + pairs;
      if (!rows) continue;
      const highCapacity = pairs * 2;
      const highOverflow = Math.max(0, highCount - highCapacity);
      // Readability dominates: a >50-PV graph should not be forced into one
      // third of a Full-HD row merely to save a row. Once all dense graphs can
      // occupy two-panel rows, fewer rows wins for visual economy.
      const score = (highOverflow * 1000) + (rows * 20) + (pairs * 0.05);
      candidates.push({
        pattern: Array(triples).fill(3).concat(Array(pairs).fill(2)),
        score,
        rows,
        pairs,
      });
    }
    if (!candidates.length) return Array(count).fill(1);
    candidates.sort((a, b) => (a.score - b.score) || (a.rows - b.rows) || (a.pairs - b.pairs));
    return candidates[0].pattern;
  }

  function balancedFitPanelPlan(rawItems) {
    const items = (Array.isArray(rawItems) ? rawItems : []).map((raw, index) => ({
      key: raw.key,
      index: raw.index === undefined ? index : raw.index,
      pvCount: Math.max(0, Number(raw.pvCount) || 0),
    }));
    const pattern = fitRowPattern(items);
    if (!items.length) return { pattern: [], rows: [], items: [] };

    const tripleSlots = pattern.filter((size) => size === 3).reduce((sum, size) => sum + size, 0);
    const singleSlots = pattern.filter((size) => size === 1).length;
    const tripleCandidates = items
      .slice()
      .sort((a, b) => {
        const da = fitDensityClass(a.pvCount);
        const db = fitDensityClass(b.pvCount);
        return (da.rank - db.rank) || (a.pvCount - b.pvCount) || (a.index - b.index);
      });
    const tripleKeys = new Set(tripleCandidates.slice(0, tripleSlots).map((item) => item.key));

    const remainingAfterTriples = items.filter((item) => !tripleKeys.has(item.key));
    // A single full-width row is only used by the N=3 policy. Choose the least
    // dense graph; on equal density choose the latest item so the first pair
    // remains in the operator's original order whenever possible.
    const singleCandidates = remainingAfterTriples
      .slice()
      .sort((a, b) => {
        const da = fitDensityClass(a.pvCount);
        const db = fitDensityClass(b.pvCount);
        return (da.rank - db.rank) || (a.pvCount - b.pvCount) || (b.index - a.index);
      });
    const singleKeys = new Set(singleCandidates.slice(0, singleSlots).map((item) => item.key));

    const triples = items.filter((item) => tripleKeys.has(item.key)).sort((a, b) => a.index - b.index);
    const singles = items.filter((item) => singleKeys.has(item.key)).sort((a, b) => a.index - b.index);
    const pairs = items
      .filter((item) => !tripleKeys.has(item.key) && !singleKeys.has(item.key))
      .sort((a, b) => a.index - b.index);

    let tripleCursor = 0;
    let pairCursor = 0;
    let singleCursor = 0;
    const rows = [];
    const flattened = [];
    pattern.forEach((size, rowIndex) => {
      let rowItems;
      if (size === 3) {
        rowItems = triples.slice(tripleCursor, tripleCursor + 3);
        tripleCursor += 3;
      } else if (size === 2) {
        rowItems = pairs.slice(pairCursor, pairCursor + 2);
        pairCursor += 2;
      } else {
        rowItems = singles.slice(singleCursor, singleCursor + 1);
        singleCursor += 1;
      }
      const span = Math.max(1, Math.round(6 / size));
      const row = {
        index: rowIndex,
        size,
        // v1.10.7: every MultiView graph has the same vertical allocation.
        // Density influences horizontal placement only.
        weight: 1.0,
        items: rowItems.map((item) => ({
          ...item,
          fitRow: rowIndex,
          fitRowSize: size,
          fitSpan: span,
          density: fitDensityClass(item.pvCount).name,
        })),
      };
      rows.push(row);
      flattened.push(...row.items);
    });
    return { pattern: pattern.slice(), rows, items: flattened };
  }

  const FIT_GRID_TRACKS = 96;
  const FIT_LEGACY_TRACKS = 6;
  const FIT_GRID_COLUMN_GAP = 2;
  const CSS_PIXELS_PER_CM = 96 / 2.54;

  function normalizeFitManualLayout(keys = null) {
    const source = Array.isArray(keys) ? keys.slice() : state.activeSelections.slice();
    const allowed = new Set(source);
    const order = [];
    for (const key of state.fitManualOrder || []) {
      if (allowed.has(key) && !order.includes(key)) order.push(key);
    }
    for (const key of source) if (!order.includes(key)) order.push(key);
    const spans = {};
    const storedUnits = Number(state.fitManualSpanUnits) || FIT_LEGACY_TRACKS;
    for (const key of source) {
      let value = Math.round(Number(state.fitManualSpans && state.fitManualSpans[key]));
      if (!Number.isFinite(value)) continue;
      // Seamless migration from v1.10.7's six-track localStorage values.
      if (storedUnits !== FIT_GRID_TRACKS) value = Math.round(value * (FIT_GRID_TRACKS / FIT_LEGACY_TRACKS));
      if (value >= 1 && value <= FIT_GRID_TRACKS) spans[key] = value;
    }
    state.fitManualOrder = order;
    state.fitManualSpans = spans;
    state.fitManualSpanUnits = FIT_GRID_TRACKS;
    return { order, spans, units: FIT_GRID_TRACKS };
  }

  function defaultFitTrackSpans(rowSize) {
    if (rowSize <= 1) return [FIT_GRID_TRACKS];
    if (rowSize === 2) return [FIT_GRID_TRACKS / 2, FIT_GRID_TRACKS / 2];
    return [FIT_GRID_TRACKS / 3, FIT_GRID_TRACKS / 3, FIT_GRID_TRACKS / 3];
  }

  function normalizeFitRowSpans(items, manualSpans, defaults) {
    if (!items.length) return [];
    if (items.length === 1) return [FIT_GRID_TRACKS];
    const raw = items.map((item, index) => {
      const requested = Number(manualSpans && manualSpans[item.key]);
      if (Number.isFinite(requested) && requested >= 1) return requested;
      return Number(defaults[index]) || (FIT_GRID_TRACKS / items.length);
    });
    const totalRaw = raw.reduce((sum, value) => sum + value, 0) || FIT_GRID_TRACKS;
    const scaled = raw.map((value) => Math.max(1, (value / totalRaw) * FIT_GRID_TRACKS));
    const floors = scaled.map((value) => Math.max(1, Math.floor(value)));
    let remaining = FIT_GRID_TRACKS - floors.reduce((sum, value) => sum + value, 0);
    const order = scaled
      .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
      .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
    let cursor = 0;
    while (remaining > 0 && order.length) {
      floors[order[cursor % order.length].index] += 1;
      remaining -= 1;
      cursor += 1;
    }
    while (remaining < 0) {
      const candidate = floors
        .map((value, index) => ({ value, index }))
        .filter((entry) => entry.value > 1)
        .sort((a, b) => b.value - a.value || a.index - b.index)[0];
      if (!candidate) break;
      floors[candidate.index] -= 1;
      remaining += 1;
    }
    return floors;
  }

  function applyFitManualOverrides(plan, manualLayout = null) {
    if (!plan || !Array.isArray(plan.items)) return plan;
    const manual = manualLayout || normalizeFitManualLayout(plan.items.map((item) => item.key));
    const byKey = new Map(plan.items.map((item) => [item.key, { ...item }]));
    const manualOrder = Array.isArray(manual.order) ? manual.order : [];
    const ordered = manualOrder.map((key) => byKey.get(key)).filter(Boolean);
    for (const item of plan.items) if (!ordered.some((entry) => entry.key === item.key)) ordered.push({ ...item });
    const spans = manual.spans || {};
    const rows = [];
    const flattened = [];
    let cursor = 0;
    for (let rowIndex = 0; rowIndex < (plan.pattern || []).length; rowIndex += 1) {
      const size = Math.max(1, Math.min(3, Number(plan.pattern[rowIndex]) || 1));
      const rowBase = ordered.slice(cursor, cursor + size);
      cursor += size;
      const defaults = defaultFitTrackSpans(size);
      const rowSpans = normalizeFitRowSpans(rowBase, spans, defaults);
      const rowItems = rowBase.map((item, itemIndex) => ({
        ...item,
        fitRow: rowIndex,
        fitRowSize: size,
        fitSpan: rowSpans[itemIndex],
      }));
      const row = { index: rowIndex, size, weight: 1.0, used: FIT_GRID_TRACKS, items: rowItems };
      rows.push(row);
      flattened.push(...rowItems);
    }
    return { pattern: rows.map((row) => row.size), rows, items: flattened };
  }

  function calculateBalancedMultiviewFit(rawItems, availableWidth, availableHeight, gap = 6) {
    const plan = applyFitManualOverrides(balancedFitPanelPlan(rawItems));
    const width = Math.max(240, Number(availableWidth) || 1920);
    const height = Math.max(160, Number(availableHeight) || 900);
    const spacing = Math.max(0, Number(gap) || 0);
    if (!plan.rows.length) {
      return { ...plan, columns: 1, panelWidth: width, panelHeight: height, scale: 1 };
    }

    const rowGapTotal = spacing * Math.max(0, plan.rows.length - 1);
    const usableHeight = Math.max(1, height - rowGapTotal);
    const rowHeight = usableHeight / plan.rows.length;
    let minPanelWidth = width;
    const minPanelHeight = rowHeight;
    for (const row of plan.rows) {
      for (const item of row.items) {
        const span = Math.max(1, Math.min(FIT_GRID_TRACKS, Number(item.fitSpan) || FIT_GRID_TRACKS));
        const trackWidth = Math.max(1, (width - (FIT_GRID_COLUMN_GAP * (FIT_GRID_TRACKS - 1))) / FIT_GRID_TRACKS);
        const panelWidth = Math.max(1, (trackWidth * span) + (FIT_GRID_COLUMN_GAP * Math.max(0, span - 1)));
        minPanelWidth = Math.min(minPanelWidth, panelWidth);
      }
    }
    // Full-HD readability targets from the approved design discussion.
    const scale = Math.max(0.52, Math.min(1, minPanelWidth / 600, minPanelHeight / 270));
    return {
      ...plan,
      columns: FIT_GRID_TRACKS,
      panelWidth: minPanelWidth,
      panelHeight: minPanelHeight,
      scale,
    };
  }

  // Compatibility helper retained for external tests/tools that only know a
  // panel count. The real FIT SCREEN path uses PV-aware balanced planning.
  function calculateMultiviewFit(panelCount, availableWidth, availableHeight, gap = 6) {
    const count = Math.max(1, Math.floor(Number(panelCount) || 1));
    const synthetic = Array.from({ length: count }, (_, index) => ({ key: `P${index}`, index, pvCount: 21 }));
    const fit = calculateBalancedMultiviewFit(synthetic, availableWidth, availableHeight, gap);
    return {
      columns: Math.max(...fit.pattern),
      rows: fit.rows.length,
      panelWidth: fit.panelWidth,
      panelHeight: fit.panelHeight,
      scale: fit.scale,
      pattern: fit.pattern,
    };
  }

  function currentChartResolutionScale(layout = null) {
    const activeLayout = layout || effectiveLayoutSettings();
    const typography = typographyScalesForLayout(activeLayout);
    const grid = document.getElementById("monitor-grid");
    if (grid && grid.classList.contains("fit-screen") && state.fitScreenEnabled) {
      const fitScale = Number(grid.dataset.fitScale);
      if (Number.isFinite(fitScale)) return Math.max(0.52, typography.chartText * fitScale);
    }
    return typography.chartText;
  }

  function setFitScreenEnabled(enabled) {
    state.fitScreenEnabled = Boolean(enabled);
    const active = state.activeSelections.length > 1 && state.fitScreenEnabled;
    const monitorView = view.querySelector ? view.querySelector(".monitor-view") : null;
    const grid = document.getElementById("monitor-grid");
    if (monitorView && monitorView.classList) monitorView.classList.toggle("multiview-fit-screen", active);
    if (grid && grid.classList) grid.classList.toggle("fit-screen", active);
    const toggle = view.querySelector ? view.querySelector('[data-action="toggle-fit-screen"]') : null;
    if (toggle) {
      toggle.setAttribute("aria-pressed", state.fitScreenEnabled ? "true" : "false");
      toggle.classList.toggle("is-active", state.fitScreenEnabled);
      toggle.title = state.fitScreenEnabled ? "Disable Fit Screen" : "Enable Fit Screen";
    }
    persistViewState();
    applyLayoutSettings();
    window.requestAnimationFrame(() => {
      for (const [key, chart] of state.charts) {
        chart.setDisplay(effectiveDisplayForKey(key));
        chart.resize();
      }
    });
  }

  function refreshChartsAfterFitEdit() {
    applyLayoutSettings();
    window.requestAnimationFrame(() => {
      for (const chart of state.charts.values()) chart.resize();
    });
  }

  function swapFitPanelOrder(sourceKey, targetKey) {
    if (!sourceKey || !targetKey || sourceKey === targetKey) return;
    const manual = normalizeFitManualLayout(state.activeSelections);
    const order = manual.order.slice();
    const a = order.indexOf(sourceKey);
    const b = order.indexOf(targetKey);
    if (a < 0 || b < 0) return;
    [order[a], order[b]] = [order[b], order[a]];
    state.fitManualOrder = order;
    persistViewState();
    refreshChartsAfterFitEdit();
  }

  function setFitPanelSpans(patch) {
    const next = { ...(state.fitManualSpans || {}) };
    for (const [key, value] of Object.entries(patch || {})) {
      if (!key) continue;
      const bounded = Math.max(1, Math.min(FIT_GRID_TRACKS, Math.round(Number(value) || 1)));
      next[key] = bounded;
    }
    state.fitManualSpans = next;
    state.fitManualSpanUnits = FIT_GRID_TRACKS;
    persistViewState();
  }

  function minimumFitSpanTracks(gridWidth, columnGap = FIT_GRID_COLUMN_GAP) {
    const width = Math.max(1, Number(gridWidth) || 1);
    const gap = Math.max(0, Number(columnGap) || 0);
    const trackWidth = Math.max(1, (width - (gap * (FIT_GRID_TRACKS - 1))) / FIT_GRID_TRACKS);
    for (let span = 1; span <= FIT_GRID_TRACKS; span += 1) {
      const projectedWidth = (trackWidth * span) + (gap * Math.max(0, span - 1));
      if (projectedWidth >= CSS_PIXELS_PER_CM) return span;
    }
    return FIT_GRID_TRACKS;
  }

  function bindFitScreenPanelInteractions(grid) {
    if (!grid || grid.dataset.fitInteractionsBound === "1") return;
    grid.dataset.fitInteractionsBound = "1";

    grid.addEventListener("pointerdown", (event) => {
      if (!state.fitScreenEnabled || state.activeSelections.length <= 1) return;
      const resizeHandle = event.target.closest && event.target.closest(".panel-resize-handle");
      if (resizeHandle) {
        const panel = resizeHandle.closest(".monitor-panel");
        if (!panel) return;
        event.preventDefault();
        event.stopPropagation();
        const edge = resizeHandle.dataset.resizeEdge === "left" ? "left" : "right";
        const startX = event.clientX;
        const startSpan = Math.max(1, Math.min(FIT_GRID_TRACKS, Number(panel.dataset.fitSpan) || FIT_GRID_TRACKS));
        const gridWidth = Math.max(1, grid.getBoundingClientRect().width || grid.clientWidth || 1);
        const computedGap = Number.parseFloat(window.getComputedStyle ? window.getComputedStyle(grid).columnGap : "") || FIT_GRID_COLUMN_GAP;
        const trackWidth = Math.max(1, (gridWidth - (computedGap * (FIT_GRID_TRACKS - 1))) / FIT_GRID_TRACKS);
        const minTracks = minimumFitSpanTracks(gridWidth, computedGap);
        const row = String(panel.dataset.fitRow || "0");
        const rowPanels = Array.from(grid.querySelectorAll(".monitor-panel"))
          .filter((candidate) => String(candidate.dataset.fitRow || "0") === row);
        const panelIndex = rowPanels.indexOf(panel);
        let neighbor = null;
        if (edge === "left") neighbor = rowPanels[panelIndex - 1] || rowPanels[panelIndex + 1] || null;
        else neighbor = rowPanels[panelIndex + 1] || rowPanels[panelIndex - 1] || null;
        if (!neighbor) return;
        const neighborStartSpan = Math.max(1, Math.min(FIT_GRID_TRACKS, Number(neighbor.dataset.fitSpan) || 1));
        const combinedSpan = startSpan + neighborStartSpan;
        if (resizeHandle.setPointerCapture && event.pointerId !== undefined) {
          try { resizeHandle.setPointerCapture(event.pointerId); } catch (_err) { /* best effort */ }
        }
        panel.classList.add("fit-resizing");
        document.body.classList.add("fit-panel-editing");

        const onMove = (moveEvent) => {
          const deltaPx = edge === "left" ? startX - moveEvent.clientX : moveEvent.clientX - startX;
          const deltaTracks = Math.round(deltaPx / trackWidth);
          const maxPanelSpan = Math.max(minTracks, combinedSpan - minTracks);
          const nextSpan = Math.max(minTracks, Math.min(maxPanelSpan, startSpan + deltaTracks));
          const nextNeighborSpan = Math.max(minTracks, combinedSpan - nextSpan);
          panel.dataset.fitSpan = String(nextSpan);
          neighbor.dataset.fitSpan = String(nextNeighborSpan);
          panel.style.setProperty("grid-column", `span ${nextSpan}`, "important");
          neighbor.style.setProperty("grid-column", `span ${nextNeighborSpan}`, "important");
        };
        const onUp = () => {
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerup", onUp);
          window.removeEventListener("pointercancel", onUp);
          panel.classList.remove("fit-resizing");
          document.body.classList.remove("fit-panel-editing");
          setFitPanelSpans({
            [panel.dataset.panelKey]: Number(panel.dataset.fitSpan) || startSpan,
            [neighbor.dataset.panelKey]: Number(neighbor.dataset.fitSpan) || neighborStartSpan,
          });
          refreshChartsAfterFitEdit();
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp, { once: true });
        window.addEventListener("pointercancel", onUp, { once: true });
        return;
      }

      const title = event.target.closest && event.target.closest(".panel-title");
      const panel = title && title.closest(".monitor-panel");
      if (!panel) return;
      event.preventDefault();
      const sourceKey = panel.dataset.panelKey;
      const startX = event.clientX;
      const startY = event.clientY;
      let dragging = false;
      let targetPanel = null;
      panel.classList.add("fit-drag-source");

      const clearTarget = () => {
        if (targetPanel) targetPanel.classList.remove("fit-drop-target");
        targetPanel = null;
      };
      const onMove = (moveEvent) => {
        if (!dragging && Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY) < 6) return;
        dragging = true;
        document.body.classList.add("fit-panel-editing");
        const node = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY);
        const candidate = node && node.closest ? node.closest(".monitor-panel") : null;
        if (candidate === panel || candidate === targetPanel) return;
        clearTarget();
        if (candidate && grid.contains(candidate)) {
          targetPanel = candidate;
          targetPanel.classList.add("fit-drop-target");
        }
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        panel.classList.remove("fit-drag-source");
        document.body.classList.remove("fit-panel-editing");
        const targetKey = targetPanel && targetPanel.dataset.panelKey;
        clearTarget();
        if (dragging && targetKey) swapFitPanelOrder(sourceKey, targetKey);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp, { once: true });
      window.addEventListener("pointercancel", onUp, { once: true });
    });
  }

  function selectionTitle(key) {
    const [main, secondary] = key.split("::", 2);
    return secondary ? `${main} · ${secondary}` : main;
  }

  function selectionExists(key) {
    return Boolean(selectionPvNames(key).length || selectionPvCount(key));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function multiviewEditButtonHtml() {
    return `<button type="button" class="multiview-mode-icon-button" data-action="edit-multiview"
      aria-label="Edit Multiview" title="Edit Multiview">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <rect x="3.5" y="4" width="8" height="7" rx="1.3"></rect>
        <rect x="16.5" y="4" width="8" height="7" rx="1.3"></rect>
        <rect x="3.5" y="16.5" width="8" height="7" rx="1.3"></rect>
        <path d="m16.2 22.8 1-3.5 5.7-5.7 2.4 2.4-5.7 5.7-3.4 1.1Z"></path>
        <path d="m21.8 14.7 2.4 2.4"></path>
      </svg>
    </button>`;
  }

  function fitScreenButtonHtml() {
    const active = Boolean(state.fitScreenEnabled);
    return `<button type="button" class="multiview-mode-icon-button fit-screen-icon-button${active ? " is-active" : ""}"
      data-action="toggle-fit-screen" aria-pressed="${active ? "true" : "false"}"
      aria-label="Fit Screen" title="${active ? "Disable" : "Enable"} Fit Screen">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <rect x="4" y="4" width="20" height="20" rx="2"></rect>
        <path d="M10 7H7v3M18 7h3v3M10 21H7v-3M18 21h3v-3"></path>
        <path d="m7.5 7.5 4 4M20.5 7.5l-4 4M7.5 20.5l4-4M20.5 20.5l-4-4"></path>
      </svg>
    </button>`;
  }

  function displayControlButtonHtml(extraClass = "") {
    return `
      <button type="button" class="display-control-button ${extraClass}" data-action="display" aria-label="Display / Resolution" title="Display / Resolution">
        <svg class="display-control-icon" viewBox="0 0 28 28" aria-hidden="true">
          <rect x="3.5" y="4.5" width="21" height="15" rx="2"></rect>
          <path d="M10 23.5h8M14 19.5v4"></path>
          <path d="M8.5 9.5 6.5 11.5l2 2M19.5 9.5l2 2-2 2M6.8 11.5h14.4"></path>
        </svg>
      </button>`;
  }

  function globalAudioEnabled() {
    return !(state.settings && state.settings.audio && state.settings.audio.global_enabled === false);
  }

  function audioStateIconHtml(enabled, extraClass = "") {
    const file = enabled ? "audio_on.png" : "audio_mute.png";
    const label = enabled ? "Audio enabled" : "Audio muted";
    return `<img class="audio-state-icon ${extraClass}" src="/static/img/${file}" alt="${label}">`;
  }

  function globalAudioIconHtml(enabled) {
    return `${audioStateIconHtml(enabled)}<span class="global-audio-scope"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg><span>GLOBAL</span></span>`;
  }

  function globalAudioButtonHtml(extraClass = "") {
    const enabled = globalAudioEnabled();
    return `<button type="button" class="audio-state-button global-audio-button ${enabled ? "is-on" : "is-off"} ${extraClass}"
      data-action="toggle-global-audio" aria-pressed="${enabled ? "true" : "false"}"
      aria-label="Global audio: ${enabled ? "enabled" : "muted"}" title="${enabled ? "Mute" : "Enable"} alarm audio globally">${globalAudioIconHtml(enabled)}</button>`;
  }

  function localAudioButtonHtml(key, extraClass = "") {
    const localEnabled = displayForKey(key).alarm_sound_enabled !== false;
    const globalMuted = !globalAudioEnabled();
    const volume = Math.round(alarmGainForKey(key) * 100);
    const title = globalMuted && localEnabled
      ? "Local audio enabled; global master mute is active"
      : `${localEnabled ? "Mute" : "Enable"} alarm audio for this graph`;
    return `<div class="audio-volume-control ${extraClass}" data-audio-key="${escapeHtml(key)}">
      <button type="button" class="audio-state-button local-audio-button ${localEnabled ? "is-on" : "is-off"}${globalMuted ? " global-muted" : ""}"
        data-action="toggle-alarm-sound" data-key="${escapeHtml(key)}" aria-pressed="${localEnabled ? "true" : "false"}"
        aria-label="Local graph audio: ${localEnabled ? "enabled" : "muted"}${globalMuted ? "; global master mute active" : ""}" title="${title}">${audioStateIconHtml(localEnabled)}</button>
      <div class="audio-volume-popup" role="group" aria-label="Alarm volume">
        <div class="audio-volume-title"><span>VOLUME</span><output data-volume-output>${volume}%</output></div>
        <input type="range" min="25" max="200" step="5" value="${volume}" data-action="alarm-volume" data-key="${escapeHtml(key)}" aria-label="Alarm volume for ${escapeHtml(selectionTitle(key))}">
        <div class="audio-volume-hint">↑ ↓ or mouse wheel</div>
      </div>
    </div>`;
  }

  function logDownloadMenuHtml(extraClass = "") {
    return `
      <div class="log-download-menu ${extraClass}">
        <button type="button" class="log-download-button" data-action="toggle-log-menu" aria-haspopup="menu" aria-expanded="false" title="Alarm / warning / offline event log">
          <svg class="log-download-icon" viewBox="0 0 28 28" aria-hidden="true">
            <path d="M7 3.5h10l4 4V24.5H7z"></path>
            <path d="M17 3.5v5h4"></path>
            <path d="M10 13h8M10 17h8M10 21h5"></path>
          </svg>
          <span class="log-download-label">LOG</span>
          <span class="log-download-chevron" aria-hidden="true">▾</span>
        </button>
        <div class="log-download-options" role="menu">
          <div class="log-download-row" role="group" aria-label="Alarm/ Events">
            <span class="log-download-kind">Alarm/ Events</span>
            <span class="log-download-formats">
              <button type="button" class="log-format-button" role="menuitem" data-action="download-log" data-format="csv">CSV</button>
              <button type="button" class="log-format-button" role="menuitem" data-action="download-log" data-format="txt">TXT</button>
            </span>
          </div>
          <div class="log-download-row" role="group" aria-label="Sensor Faults">
            <span class="log-download-kind">Sensor Faults</span>
            <span class="log-download-formats">
              <button type="button" class="log-format-button" role="menuitem" data-action="download-problem-log" data-format="csv">CSV</button>
              <button type="button" class="log-format-button" role="menuitem" data-action="download-problem-log" data-format="txt">TXT</button>
            </span>
          </div>
          <div class="log-download-progress" data-log-progress hidden aria-live="polite">
            <div class="log-download-progress-meta">
              <span data-log-progress-label>Preparing...</span>
              <span data-log-progress-value></span>
            </div>
            <div class="log-download-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuetext="Preparing download">
              <span class="log-download-progress-bar" data-log-progress-bar></span>
            </div>
          </div>
        </div>
      </div>`;
  }

  function closeLogDownloadMenus(except = null) {
    $$('.log-download-menu.open', view).forEach((menu) => {
      if (menu === except) return;
      menu.classList.remove('open');
      const button = $('[data-action="toggle-log-menu"]', menu);
      if (button) button.setAttribute('aria-expanded', 'false');
    });
  }

  function toggleLogDownloadMenu(button) {
    pauseScreenRotation();
    const menu = button && button.closest ? button.closest('.log-download-menu') : null;
    if (!menu) return;
    const opening = !menu.classList.contains('open');
    closeLogDownloadMenus(menu);
    menu.classList.toggle('open', opening);
    button.setAttribute('aria-expanded', opening ? 'true' : 'false');
  }

  function formatDownloadBytes(bytes) {
    const value = Number(bytes || 0);
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value < 1024) return `${value} B`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  }

  function setLogDownloadProgress(menu, options = {}) {
    if (!menu) return;
    const box = menu.querySelector('[data-log-progress]');
    const label = menu.querySelector('[data-log-progress-label]');
    const value = menu.querySelector('[data-log-progress-value]');
    const bar = menu.querySelector('[data-log-progress-bar]');
    const track = menu.querySelector('.log-download-progress-track');
    if (!box || !bar || !track) return;

    const visible = options.visible !== false;
    box.hidden = !visible;
    if (!visible) {
      bar.classList.remove('indeterminate');
      bar.style.width = '0%';
      if (label) label.textContent = '';
      if (value) value.textContent = '';
      track.removeAttribute('aria-valuenow');
      track.setAttribute('aria-valuetext', 'Download idle');
      return;
    }

    const hasPercent = options.percent !== null && options.percent !== undefined && options.percent !== "";
    const percent = hasPercent ? Number(options.percent) : NaN;
    const determinate = hasPercent && Number.isFinite(percent);
    if (label && options.label != null) label.textContent = String(options.label);
    if (value) value.textContent = options.valueText != null ? String(options.valueText) : (determinate ? `${Math.max(0, Math.min(100, Math.round(percent)))}%` : '');
    bar.classList.toggle('indeterminate', !determinate);
    if (determinate) {
      const bounded = Math.max(0, Math.min(100, percent));
      bar.style.width = `${bounded}%`;
      track.setAttribute('aria-valuenow', String(Math.round(bounded)));
      track.setAttribute('aria-valuetext', `${Math.round(bounded)} percent`);
    } else {
      bar.style.width = '';
      track.removeAttribute('aria-valuenow');
      track.setAttribute('aria-valuetext', options.label || 'Downloading');
    }
  }

  function setLogMenuBusy(menu, busy) {
    if (!menu) return;
    const toggle = menu.querySelector('[data-action="toggle-log-menu"]');
    if (toggle) toggle.disabled = !!busy;
    menu.querySelectorAll('.log-format-button').forEach((button) => { button.disabled = !!busy; });
    menu.classList.toggle('busy', !!busy);
  }

  async function readResponseBlobWithProgress(response, menu) {
    const contentType = response.headers.get('Content-Type') || 'application/octet-stream';
    const total = Number(response.headers.get('Content-Length')) || 0;
    if (!response.body || !response.body.getReader) {
      setLogDownloadProgress(menu, { visible: true, label: 'Downloading...', percent: null });
      const blob = await response.blob();
      setLogDownloadProgress(menu, { visible: true, label: 'Download ready', percent: 100, valueText: formatDownloadBytes(blob.size) });
      return blob;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    setLogDownloadProgress(menu, {
      visible: true,
      label: 'Downloading...',
      percent: total ? 0 : null,
      valueText: total ? '0%' : '',
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.byteLength;
      if (total > 0) {
        const percent = Math.min(99, (received / total) * 100);
        setLogDownloadProgress(menu, { visible: true, label: 'Downloading...', percent });
      } else {
        setLogDownloadProgress(menu, {
          visible: true,
          label: 'Downloading...',
          percent: null,
          valueText: formatDownloadBytes(received),
        });
      }
    }

    const blob = new Blob(chunks, { type: contentType });
    setLogDownloadProgress(menu, {
      visible: true,
      label: 'Download ready',
      percent: 100,
      valueText: formatDownloadBytes(blob.size),
    });
    return blob;
  }

  async function downloadLogFile(kind, formatName = "csv", sourceButton = null) {
    const format = String(formatName || "csv").toLowerCase() === "txt" ? "txt" : "csv";
    const sensorFaults = kind === 'sensor-faults';
    const endpoint = sensorFaults
      ? `/api/problems/download?format=${format}`
      : `/api/events/download?format=${format}`;
    const fallbackName = sensorFaults
      ? `sirius_temperature_sensor_faults.${format}`
      : `sirius_temperature_events.${format}`;
    const menu = sourceButton && sourceButton.closest ? sourceButton.closest('.log-download-menu') : null;
    const controller = new AbortController();
    const timeoutMs = sensorFaults ? 45000 : 90000;
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

    setLogMenuBusy(menu, true);
    setLogDownloadProgress(menu, {
      visible: true,
      label: sensorFaults ? 'Generating Sensor Faults...' : 'Preparing Alarm/ Events...',
      percent: null,
    });
    document.body.style.cursor = 'progress';

    try {
      const response = await fetch(endpoint, { cache: 'no-store', signal: controller.signal });
      if (!response.ok) {
        let message = sensorFaults
          ? 'Unable to generate Sensor Faults report.'
          : 'Unable to download Alarm/ Events log.';
        try {
          const payload = await response.json();
          if (payload && payload.error) message = payload.error;
        } catch (_err) { /* keep fallback message */ }
        throw new Error(message);
      }

      const blob = await readResponseBlobWithProgress(response, menu);
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^";]+)"?/i);
      const filename = match ? match[1] : fallbackName;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      await new Promise((resolve) => window.setTimeout(resolve, 650));
    } catch (err) {
      const message = err && err.name === 'AbortError'
        ? (sensorFaults
          ? 'Sensor Faults generation exceeded 45 seconds and was cancelled. Check the dashboard server log for Archiver/getPVStatus/Channel Access timeouts.'
          : 'Alarm/ Events download exceeded 90 seconds and was cancelled.')
        : String(err && err.message ? err.message : err);
      setLogDownloadProgress(menu, { visible: true, label: 'Download failed', percent: 0, valueText: '' });
      window.alert(message);
      await new Promise((resolve) => window.setTimeout(resolve, 900));
    } finally {
      window.clearTimeout(timeoutId);
      document.body.style.cursor = '';
      setLogMenuBusy(menu, false);
      setLogDownloadProgress(menu, { visible: false });
      closeLogDownloadMenus();
    }
  }

  function displayForKey(key) {
    return (state.settings && state.settings.display && state.settings.display[key])
      || {
        font_family: "Arial, Helvetica, sans-serif",
        x_axis_font_size: 11,
        y_axis_font_size: 11,
        axis_pv_fields: ["first", "middle", "last"],
        axis_label_gap: 1,
        show_bar_values: true,
        alarm_sound_enabled: true,
        alarm_sound: "builtin:classic",
        alarm_fallback: "classic",
        alarm_gain: 1.0,
        pv_aliases: {},
      };
  }

  function multiviewDisplayForKey(key) {
    return (state.settings && state.settings.multiview_display && state.settings.multiview_display[key])
      || {
        font_family: "Arial, Helvetica, sans-serif",
        x_axis_font_size: 11,
        y_axis_font_size: 11,
        axis_label_gap: null,
      };
  }

  function effectiveDisplayForKey(key) {
    const display = { ...displayForKey(key), show_x_axis_labels: true };
    if (state.activeSelections.length > 1) {
      // MultiView typography is a separate local profile. Single-graph axis
      // font changes never leak into MultiView and MultiView edits never alter
      // the single-graph profile.
      const multiDisplay = multiviewDisplayForKey(key);
      Object.assign(display, multiDisplay);
      // MultiView's automatic cadence is density-based only until the operator
      // explicitly edits the local MultiView gap for this graph.
      const savedGap = Number(multiDisplay.axis_label_gap);
      display.axis_label_gap = Number.isFinite(savedGap) && savedGap >= 1
        ? Math.trunc(savedGap)
        : (selectionPvCount(key) > 40 ? 5 : 1);
      // FIT SCREEN intentionally suppresses PV labels on X to preserve the
      // data area. The configured gap remains editable/persisted and returns
      // immediately when FIT SCREEN is disabled.
      display.show_x_axis_labels = !state.fitScreenEnabled;
      display.fit_screen = Boolean(state.fitScreenEnabled);
    }
    return display;
  }

  function boundedLayoutNumber(value, fallback, low, high, integer = false) {
    let numeric = Number(value);
    if (!Number.isFinite(numeric)) numeric = Number(fallback);
    if (integer) numeric = Math.trunc(numeric);
    return Math.max(low, Math.min(high, numeric));
  }

  function detectDisplayGeometry(
    viewportWidth = window.innerWidth,
    viewportHeight = window.innerHeight,
    screenInfo = window.screen,
    devicePixelRatio = window.devicePixelRatio
  ) {
    const viewportW = Math.max(1, Math.round(Number(viewportWidth) || 1920));
    const viewportH = Math.max(1, Math.round(Number(viewportHeight) || 1200));
    const dpr = boundedLayoutNumber(devicePixelRatio, 1, 0.5, 4.0);
    const sw = Math.max(1, Math.round(Number(screenInfo && screenInfo.width) || viewportW));
    const sh = Math.max(1, Math.round(Number(screenInfo && screenInfo.height) || viewportH));
    const aw = Math.max(1, Math.round(Number(screenInfo && screenInfo.availWidth) || sw));
    const ah = Math.max(1, Math.round(Number(screenInfo && screenInfo.availHeight) || sh));
    const desktopCssW = Math.max(sw, aw);
    const desktopCssH = Math.max(sh, ah);
    return {
      viewportW,
      viewportH,
      dpr,
      screenCssW: sw,
      screenCssH: sh,
      availCssW: aw,
      availCssH: ah,
      physicalViewportW: Math.round(viewportW * dpr),
      physicalViewportH: Math.round(viewportH * dpr),
      physicalScreenW: Math.round(desktopCssW * dpr),
      physicalScreenH: Math.round(desktopCssH * dpr),
    };
  }

  function resolveAutoLayoutProfile(
    width = window.innerWidth,
    height = window.innerHeight,
    screenInfo = window.screen,
    devicePixelRatio = window.devicePixelRatio
  ) {
    const geo = detectDisplayGeometry(width, height, screenInfo, devicePixelRatio);
    const rawW = Math.max(geo.screenCssW, geo.availCssW);
    const rawH = Math.max(geo.screenCssH, geo.availCssH);
    const physicalW = Math.max(geo.physicalScreenW, geo.physicalViewportW);
    const physicalH = Math.max(geo.physicalScreenH, geo.physicalViewportH);

    const classify = (w, h) => {
      if (w >= 3200 && h >= 1700) return "tv_uhd";
      // Wide workspaces are detected from their reported CSS geometry/aspect
      // ratio, never by multiplying a normal screen by DPR. This still covers
      // 3840×1200 side-by-side desktops and ultrawide workspaces.
      if ((w >= 3200 && h >= 900 && h < 1700) ||
          (w >= 2400 && h >= 700 && (w / h) >= 2.2)) return "responsive_wide";
      if (w >= 1700 && h >= 1140) return "monitor_1920x1200";
      if (w >= 1700 && h >= 900) return "full_hd_1920x1080";
      return null;
    };

    // Classify from CSS screen/available geometry, not DPR-multiplied values.
    // devicePixelRatio describes browser/OS scaling and is not a reliable way
    // to infer the physical monitor resolution. Using it for classification
    // could make a 1920×1200 monitor at 200% scaling look like an UHD display
    // and prevented operators from reliably returning to the 1920×1200 preset.
    let profile = classify(rawW, rawH);
    if (!profile && geo.viewportW >= 3200) {
      profile = classify(geo.viewportW, geo.viewportH);
    }

    if (profile === "responsive_wide") {
      return {
        profile,
        ui_scale: 1.10,
        max_columns: 4,
        panel_min_width: 720,
        chart_height: 460,
        geometry: geo,
      };
    }
    if (profile && LAYOUT_PRESETS[profile]) {
      return { profile, ...LAYOUT_PRESETS[profile], geometry: geo };
    }

    const compact = geo.viewportW < 1200;
    return {
      profile: "responsive",
      ui_scale: compact ? 0.90 : (geo.viewportW < 1600 ? 0.98 : 1.05),
      max_columns: compact ? 1 : 2,
      panel_min_width: compact ? 360 : 520,
      chart_height: geo.viewportH >= 900 ? 450 : 380,
      geometry: geo,
    };
  }

  function storedLayoutSettings() {
    return (state.settings && state.settings.layout) || DEFAULT_LAYOUT;
  }

  function effectiveLayoutSettings() {
    const stored = storedLayoutSettings();
    if (stored.mode !== "manual") {
      return { mode: "auto", ...resolveAutoLayoutProfile() };
    }

    const profile = stored.profile || DEFAULT_LAYOUT.profile;
    if (LAYOUT_PRESETS[profile]) {
      return { mode: "manual", profile, ...LAYOUT_PRESETS[profile] };
    }
    return {
      mode: "manual",
      profile: "custom",
      ui_scale: boundedLayoutNumber(stored.ui_scale, 1.0, 0.70, 2.00),
      max_columns: boundedLayoutNumber(stored.max_columns, 2, 1, 6, true),
      panel_min_width: boundedLayoutNumber(stored.panel_min_width, 620, 320, 1800, true),
      chart_height: boundedLayoutNumber(stored.chart_height, 480, 300, 1800, true),
    };
  }

  function layoutProfileLabel(profile) {
    return LAYOUT_PROFILE_LABELS[profile] || String(profile || "Unknown");
  }

  function typographyScalesForLayout(layout) {
    const profile = layout && layout.profile;
    const uiScale = boundedLayoutNumber(layout && layout.ui_scale, 1.0, 0.70, 2.00);
    if (profile === "tv_uhd") {
      return { chartText: 1.65, chartMeta: 1.75, hover: 1.60 };
    }
    if (profile === "full_hd_1920x1080") {
      return { chartText: 0.96, chartMeta: 1.08, hover: 0.96 };
    }
    if (profile === "monitor_1920x1200") {
      return { chartText: 1.0, chartMeta: 1.18, hover: 1.0 };
    }
    if (profile === "responsive_wide") {
      return { chartText: 1.12, chartMeta: 1.18, hover: 1.10 };
    }
    if (profile === "custom") {
      const relative = Math.max(1, Math.min(1.80, uiScale / 1.08));
      return { chartText: relative, chartMeta: relative, hover: relative };
    }
    return { chartText: 1.0, chartMeta: 1.0, hover: 1.0 };
  }

  function snapshotViewState() {
    return {
      view: state.view,
      currentMain: state.currentMain,
      activeSelections: state.activeSelections.slice(),
      multiMode: Boolean(state.multiMode),
      multiScope: state.multiScope === "global" ? "global" : "local",
      fitScreenEnabled: Boolean(state.fitScreenEnabled),
      fitManualOrder: state.fitManualOrder.slice(),
      fitManualSpans: { ...state.fitManualSpans },
      fitManualSpanUnits: FIT_GRID_TRACKS,
      selectedForMulti: Array.from(state.selectedForMulti),
    };
  }

  function persistViewState() {
    try {
      if (!window.sessionStorage) return;
      window.sessionStorage.setItem(VIEW_STATE_STORAGE_KEY, JSON.stringify(snapshotViewState()));
    } catch (_) {
      // Best-effort only; navigation still works without session persistence.
    }
  }

  function restoreViewState() {
    try {
      if (!window.sessionStorage) return false;
      const raw = window.sessionStorage.getItem(VIEW_STATE_STORAGE_KEY);
      if (!raw) return false;
      const saved = JSON.parse(raw);
      state.currentMain = typeof saved.currentMain === "string" && systemByName(saved.currentMain)
        ? saved.currentMain
        : null;
      state.multiMode = Boolean(saved.multiMode);
      state.multiScope = saved.multiScope === "global" ? "global" : "local";
      state.fitScreenEnabled = Boolean(saved.fitScreenEnabled);
      state.fitManualOrder = Array.isArray(saved.fitManualOrder)
        ? saved.fitManualOrder.filter((key) => typeof key === "string")
        : [];
      state.fitManualSpans = saved.fitManualSpans && typeof saved.fitManualSpans === "object"
        ? { ...saved.fitManualSpans }
        : {};
      state.fitManualSpanUnits = Number(saved.fitManualSpanUnits) || FIT_LEGACY_TRACKS;
      state.selectedForMulti.clear();
      for (const key of Array.isArray(saved.selectedForMulti) ? saved.selectedForMulti : []) {
        if (typeof key === "string" && selectionExists(key)) state.selectedForMulti.add(key);
      }
      if (saved.view === "monitor") {
        const keys = (Array.isArray(saved.activeSelections) ? saved.activeSelections : [])
          .filter((key) => typeof key === "string" && selectionExists(key));
        if (keys.length) {
          openMonitor(keys, { multiScope: state.multiScope });
          return true;
        }
      }
      if (saved.view === "system" && state.currentMain) {
        renderSubsystems();
        return true;
      }
    } catch (_) {
      // Invalid session data falls back to Home.
    }
    return false;
  }

  function monitorRawItems(keys = null) {
    const sourceKeys = Array.isArray(keys) ? keys : state.activeSelections;
    return sourceKeys.map((key, index) => ({
      key,
      index,
      pvCount: selectionPvCount(key),
    }));
  }

  function syncPanelDomPlan(grid, planItems, fitMode = false) {
    if (!grid || !grid.querySelectorAll) return;
    const panels = new Map();
    grid.querySelectorAll(".monitor-panel").forEach((panel) => {
      panels.set(panel.dataset.panelKey, panel);
    });
    for (const item of planItems || []) {
      const panel = panels.get(item.key);
      if (!panel) continue;
      panel.classList.remove("panel-wide", "panel-compact");
      if (fitMode) {
        panel.classList.add("panel-compact");
        const fitSpan = Number(item.fitSpan) || 6;
        panel.style.setProperty("grid-column", `span ${fitSpan}`, "important");
        panel.dataset.fitSpan = String(fitSpan);
        panel.dataset.fitRow = String(Number(item.fitRow) || 0);
        panel.dataset.fitRowSize = String(Number(item.fitRowSize) || 1);
        panel.dataset.fitDensity = String(item.density || "medium");
      } else {
        panel.classList.add(item.wide ? "panel-wide" : "panel-compact");
        if (Number(item.gridSpan)) panel.style.setProperty("grid-column", `span ${Number(item.gridSpan)}`, "");
        else panel.style.removeProperty("grid-column");
        delete panel.dataset.fitSpan;
        delete panel.dataset.fitRow;
        delete panel.dataset.fitRowSize;
        delete panel.dataset.fitDensity;
      }
      grid.appendChild(panel);
    }
  }

  function isCompactUhdPlan(plan, layoutProfile) {
    return layoutProfile === "tv_uhd"
      && Array.isArray(plan)
      && plan.length > 1
      && plan.every((item) => !item.wide && Number(item.pvCount) < 50);
  }

  function resetLayoutRuntimeState() {
    const root = document.documentElement;
    for (const name of LAYOUT_RUNTIME_CSS_VARS) root.style.removeProperty(name);
    if (root.dataset) {
      delete root.dataset.layoutMode;
      delete root.dataset.layoutProfile;
    }
    const grid = document.getElementById("monitor-grid");
    if (grid) {
      grid.style.removeProperty("grid-template-columns");
      grid.style.removeProperty("grid-template-rows");
      grid.style.removeProperty("transform");
      if (grid.dataset) {
        delete grid.dataset.layoutColumns;
        delete grid.dataset.layoutRows;
        delete grid.dataset.fitScale;
        delete grid.dataset.fitPattern;
      }
    }
  }

  function applyLayoutSettings() {
    // Keep the v1.10.0 MultiView positioning as the default. FIT SCREEN is
    // optional and, only while enabled, replaces panel spans with an optimized
    // viewport matrix so horizontal and vertical screen space are both used.
    resetLayoutRuntimeState();
    const layout = effectiveLayoutSettings();
    const root = document.documentElement;
    const scale = boundedLayoutNumber(layout.ui_scale, 1.0, 0.70, 2.00);
    const panelMin = boundedLayoutNumber(layout.panel_min_width, 620, 320, 1800, true);
    let compactHeight = boundedLayoutNumber(layout.chart_height, 480, 300, 1800, true);
    const viewportW = Math.max(1, Number(window.innerWidth) || 1920);
    const viewportH = Math.max(1, Number(window.innerHeight) || 1200);

    const homeCap = layout.profile === "responsive_wide" ? 2400
      : (layout.profile === "tv_uhd" ? 2100 : 1380);
    const selectorCap = layout.profile === "responsive_wide" ? 2700
      : (layout.profile === "tv_uhd" ? 2350 : 1480);
    const homeWidth = Math.max(720, Math.min(homeCap, viewportW * 0.72));
    const selectorWidth = Math.max(720, Math.min(selectorCap, viewportW * 0.76));
    const systemButtonHeight = Math.max(108, Math.min(185, viewportH * 0.115));
    const secondaryTileHeight = Math.max(92, Math.min(160, viewportH * 0.10));

    let wideHeight = Math.min(1800, Math.round(compactHeight * 1.15));
    let singleHeight = Math.min(1800, Math.round(compactHeight * 1.35));

    root.dataset.layoutMode = layout.mode;
    root.dataset.layoutProfile = layout.profile;
    root.style.setProperty("--ui-scale", String(scale));
    root.style.setProperty("--font-scale", String(scale));
    root.style.setProperty("--layout-panel-min-width", `${panelMin}px`);
    root.style.setProperty("--layout-home-width", `${Math.round(homeWidth)}px`);
    root.style.setProperty("--layout-selector-width", `${Math.round(selectorWidth)}px`);
    root.style.setProperty("--layout-system-button-height", `${Math.round(systemButtonHeight)}px`);
    root.style.setProperty("--layout-secondary-tile-height", `${Math.round(secondaryTileHeight)}px`);
    const typography = typographyScalesForLayout(layout);
    root.style.setProperty("--chart-meta-scale", String(typography.chartMeta));
    root.style.setProperty("--chart-text-scale", String(typography.chartText));
    root.style.setProperty("--hover-scale", String(typography.hover));

    const grid = document.getElementById("monitor-grid");
    if (grid) {
      if (grid.classList.contains("single")) {
        grid.classList.remove("compact-uhd-grid");
        grid.style.gridTemplateColumns = "minmax(0, 1fr)";
        grid.dataset.layoutColumns = "1";

        const panel = grid.querySelector(".monitor-panel");
        if (panel) {
          const panelTop = panel.getBoundingClientRect().top;
          const header = panel.querySelector(".panel-header");
          const readout = panel.querySelector(".hover-readout");
          const headerH = header ? header.getBoundingClientRect().height : 0;
          const readoutH = readout ? readout.getBoundingClientRect().height : 0;
          const bottomGap = Math.max(18, 22 * scale);
          const availableCanvas = Math.floor(viewportH - panelTop - headerH - readoutH - bottomGap);
          if (availableCanvas > 0) singleHeight = Math.max(compactHeight, Math.min(1800, availableCanvas));
        }
      } else if (grid.classList.contains("fit-screen") && state.fitScreenEnabled) {
        grid.classList.remove("compact-uhd-grid");
        delete grid.dataset.uhdRows;
        const gridRect = grid.getBoundingClientRect ? grid.getBoundingClientRect() : { top: 210, width: viewportW };
        const availableWidth = Math.max(240, Number(grid.clientWidth) || Number(gridRect.width) || viewportW);
        const bottomGap = Math.max(4, Math.round(8 * Math.min(1, scale)));
        const availableHeight = Math.max(160, viewportH - Math.max(0, Number(gridRect.top) || 0) - bottomGap);
        const fit = calculateBalancedMultiviewFit(monitorRawItems(), availableWidth, availableHeight, 6);
        syncPanelDomPlan(grid, fit.items, true);
        grid.style.gridTemplateColumns = `repeat(${FIT_GRID_TRACKS}, minmax(0, 1fr))`;
        grid.style.gridTemplateRows = `repeat(${Math.max(1, fit.rows.length)}, minmax(0, 1fr))`;
        grid.dataset.layoutColumns = String(FIT_GRID_TRACKS);
        grid.dataset.layoutRows = String(fit.rows.length);
        grid.dataset.fitPattern = fit.pattern.join("+");
        grid.dataset.fitScale = String(fit.scale);
        root.style.setProperty("--multiview-fit-scale", String(fit.scale));
        root.style.setProperty("--multiview-fit-gap", `${Math.max(3, Math.round(6 * fit.scale))}px`);
      } else {
        const defaultPlan = planMonitorPanels(state.activeSelections);
        syncPanelDomPlan(grid, defaultPlan, false);
        const compactUhdGrid = isCompactUhdPlan(defaultPlan, layout.profile);
        grid.classList.toggle("compact-uhd-grid", compactUhdGrid);
        if (compactUhdGrid) {
          const rows = compactTripleRowPattern(defaultPlan.length);
          grid.dataset.uhdRows = String(rows.length);
          grid.style.gridTemplateColumns = "repeat(6, minmax(0, 1fr))";
          grid.dataset.layoutColumns = "6";
          if (rows.length > 1) {
            const gridTop = grid.getBoundingClientRect ? grid.getBoundingClientRect().top : 220;
            const usable = Math.max(720, viewportH - gridTop - Math.max(24, 30 * scale));
            const perRow = Math.floor(usable / rows.length);
            compactHeight = Math.max(340, Math.min(compactHeight, perRow - Math.round(82 * scale)));
          }
        } else {
          delete grid.dataset.uhdRows;
          const available = Number(grid.clientWidth) || viewportW;
          const fittingColumns = Math.max(1, Math.floor(available / panelMin));
          const requested = boundedLayoutNumber(layout.max_columns, 2, 1, 6, true);
          const columns = Math.max(1, Math.min(requested, fittingColumns));
          grid.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
          grid.dataset.layoutColumns = String(columns);
          // MultiView panels use one common chart height regardless of width.
          // The v1.10.0 wide/compact positioning remains unchanged horizontally.
          wideHeight = compactHeight;
        }
      }
    }

    if (grid && grid.classList.contains("multi")) wideHeight = compactHeight;
    root.style.setProperty("--layout-chart-height-compact", `${compactHeight}px`);
    root.style.setProperty("--layout-chart-height-wide", `${wideHeight}px`);
    root.style.setProperty("--layout-chart-height-single", `${singleHeight}px`);

    const chartResolutionScale = currentChartResolutionScale(layout);
    for (const chart of state.charts.values()) {
      if (typeof chart.setResolutionScale === "function") chart.setResolutionScale(chartResolutionScale);
      else chart.resize();
    }
    return layout;
  }

  let layoutResizeFrame = null;
  function scheduleLayoutRefresh() {
    if (layoutResizeFrame !== null) window.cancelAnimationFrame(layoutResizeFrame);
    layoutResizeFrame = window.requestAnimationFrame(() => {
      layoutResizeFrame = null;
      applyLayoutSettings();
    });
  }

  function bindLayoutResize() {
    window.addEventListener("resize", scheduleLayoutRefresh);
  }

  function applyAppearance() {
    const appearance = state.settings && state.settings.appearance
      ? state.settings.appearance
      : { font_family: "Arial, Helvetica, sans-serif", font_scale: 11 };
    document.documentElement.style.setProperty("--font-family", appearance.font_family);
    for (const [key, chart] of state.charts) {
      chart.setAppearance(appearance);
      chart.setDisplay(effectiveDisplayForKey(key));
    }
  }


  function multiviewLauncherButtonHtml(action, active = false, title = "Multiview") {
    return `<button type="button" class="multiview-launcher-button${active ? " is-active" : ""}"
      data-action="${escapeHtml(action)}" aria-pressed="${active ? "true" : "false"}"
      aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}">
      ${monitorModeIcon(true)}
    </button>`;
  }

  function renderHome() {
    stopScreenRotation();
    disposeCharts();
    unsubscribeAll();
    state.view = "home";
    state.currentMain = null;
    state.activeSelections = [];
    state.multiMode = false;
    state.multiScope = "local";
    state.selectedForMulti.clear();
    persistViewState();
    const projectYear = escapeHtml(state.config.project_year || new Date().getFullYear());
    const projectVersion = escapeHtml((state.config && state.config.version) || "1.0");
    view.innerHTML = `
      <section class="landing-view">
        <div class="landing-utility-actions">

          ${multiviewLauncherButtonHtml("global-multiview", false, "Open Global Multiview")}
          ${rotationButtonHtml()}
          ${globalAudioButtonHtml("home-global-audio")}${logDownloadMenuHtml("home-log-download")}${displayControlButtonHtml("home-display-control")}
          <button type="button"
                  class="install-app-utility-button"
                  data-action="install-app"
                  aria-label="Install App"
                  title="Install App">
            <svg viewBox="0 0 24 24"
                 fill="none"
                 stroke="currentColor"
                 stroke-width="1.8"
                 stroke-linecap="round"
                 stroke-linejoin="round"
                 aria-hidden="true">
              <path d="M12 3v12"/>
              <path d="m7 10 5 5 5-5"/>
              <path d="M4 16v5h16v-5"/>
            </svg>
          </button>

        </div>
        <div class="landing-panel">
          <div class="landing-branding">
            <div class="landing-logo-wrap siriustemp-logo-wrap" aria-hidden="true">
              <img class="landing-logo siriustemp-logo" src="/static/img/siriustemp.svg" alt="">
            </div>
            <div class="landing-title-block">
              <h1 class="landing-title siriustemp-wordmark">Sirius<span>Temp</span></h1>
              <div class="landing-subtitle siriustemp-tagline">Real-time Temperature Monitoring</div>
            </div>
          </div>
          <div class="system-grid">
            ${state.config.systems.map((system) => `
              <button type="button" class="system-button" data-main="${escapeHtml(system.name)}">
                <span class="system-button-title">${escapeHtml(system.name)}</span>
                <span class="system-button-count">${system.secondary_count ? `${system.secondary_count} subsystems · ` : ""}${system.pv_count} PVs</span>
              </button>
            `).join("")}
          </div>
          <div class="backend-badge">
            <span class="muted">Configured PVs:</span><strong>${state.config.pv_count}</strong>
            <span class="muted"> · Source:</span><strong>${escapeHtml(state.config.backend)}</strong>
          </div>
          <div class="landing-watermark siriustemp-signature" aria-label="Project signature"><span>${projectYear} · OPA Group · v${projectVersion}</span></div>
        </div>
      </section>`;

    $$("[data-main]", view).forEach((button) => {
      button.addEventListener("click", () => openMain(button.dataset.main));
    });
    const globalMultiButton = $('[data-action="global-multiview"]', view);
    if (globalMultiButton) globalMultiButton.addEventListener("click", () => openGlobalMultiview());
  }

  function openMain(mainName) {
    const system = systemByName(mainName);
    if (!system) return;
    state.currentMain = mainName;
    persistViewState();
    if (!system.secondary_count && system.direct_key) {
      openMonitor([system.direct_key]);
      return;
    }
    renderSubsystems();
  }

  function renderSubsystems() {
    stopScreenRotation();
    disposeCharts();
    unsubscribeAll();
    state.view = "system";
    state.activeSelections = [];
    const system = systemByName(state.currentMain);
    if (!system) return renderHome();
    persistViewState();

    view.innerHTML = `
      <section class="secondary-view">
        <div class="secondary-utility-actions">
          ${globalAudioButtonHtml("secondary-global-audio")}
          ${logDownloadMenuHtml("secondary-log-download")}
          ${displayControlButtonHtml("secondary-display-control")}
        </div>
        <div class="secondary-panel">
          <h1 class="secondary-view-title">${escapeHtml(system.name)} · Temperature</h1>
          <div class="secondary-view-subtitle"><span class="siriustemp-inline-brand">SiriusTemp</span> · ${system.secondary_count} subsystems · ${system.pv_count} PVs</div>
          <div class="selector-actions">
            ${multiviewLauncherButtonHtml("multi", state.multiMode, state.multiMode ? "Cancel Multiview selection" : "Select subsystems for Multiview")}
            ${rotationButtonHtml()}
          </div>
          <div class="secondary-selector" data-item-count="${system.secondaries.length}">
            ${system.secondaries.map((secondary) => `
              <button type="button" class="secondary-tile ${state.selectedForMulti.has(secondary.key) ? "secondary-tile-selected" : ""}" data-key="${escapeHtml(secondary.key)}">
                <span class="secondary-tile-name">${escapeHtml(secondary.name)}</span>
                <span class="secondary-tile-count">${secondary.pv_count} PVs</span>
                ${state.multiMode ? '<span class="secondary-tile-select-mark">+</span>' : ''}
              </button>
            `).join("")}
          </div>
          <div class="secondary-footer-actions">
            <button type="button" class="back-button inline-back nav-home-button" data-action="home" aria-label="Home" title="Home">
              <svg class="nav-home-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 10.25 12 4l8 6.25"/>
                <path d="M6.25 9.75V20h11.5V9.75"/>
                <path d="M10 20v-4.5h4V20"/>
              </svg>
            </button>
            ${state.multiMode ? `<button type="button" class="open-selected-button" data-action="open-selected" ${state.selectedForMulti.size ? "" : "disabled"}>OPEN ${state.selectedForMulti.size} SELECTED</button>` : ""}
          </div>
        </div>
      </section>`;

    $('[data-action="home"]', view).addEventListener("click", renderHome);
    $('[data-action="multi"]', view).addEventListener("click", () => {
      state.multiMode = !state.multiMode;
      state.multiScope = "local";
      state.selectedForMulti.clear();
      renderSubsystems();
    });
    const openSelected = $('[data-action="open-selected"]', view);
    if (openSelected) openSelected.addEventListener("click", () => {
      if (state.selectedForMulti.size) openMonitor(Array.from(state.selectedForMulti), { multiScope: "local" });
    });

    $$("[data-key]", view).forEach((tile) => {
      tile.addEventListener("click", () => {
        const key = tile.dataset.key;
        if (!state.multiMode) {
          openMonitor([key]);
          return;
        }
        if (state.selectedForMulti.has(key)) state.selectedForMulti.delete(key);
        else state.selectedForMulti.add(key);
        renderSubsystems();
      });
    });
  }

  function globalMultiviewGroups() {
    const groups = new Map();
    for (const item of allMonitorableSelections()) {
      if (!groups.has(item.system)) groups.set(item.system, []);
      groups.get(item.system).push(item);
    }
    return Array.from(groups, ([system, items]) => ({ system, items }));
  }

  function globalMultiviewOrderedKeys() {
    const selected = state.globalMultiDraft;
    return allMonitorableSelections()
      .filter((item) => selected.has(item.key))
      .map((item) => item.key);
  }

  function updateGlobalMultiviewSummary() {
    if (!globalMultiviewModal) return;
    const keys = globalMultiviewOrderedKeys();
    const stats = multiViewSummary(keys);
    const summary = document.getElementById("global-multiview-summary");
    const warning = document.getElementById("global-multiview-warning");
    const openButton = document.getElementById("global-multiview-open");
    if (summary) summary.textContent = `${stats.selectionCount} subsystems selected · ${stats.pvCount} PVs · ${stats.systemCount} systems`;
    if (warning) {
      const large = stats.selectionCount >= 8 || stats.pvCount >= 450;
      warning.classList.toggle("hidden", !large);
      warning.textContent = large
        ? "Large Multiview: readability and browser performance may be reduced."
        : "";
    }
    if (openButton) {
      openButton.disabled = !stats.selectionCount;
      openButton.textContent = stats.selectionCount ? `OPEN MULTIVIEW (${stats.selectionCount})` : "OPEN MULTIVIEW";
    }
    updateGlobalMultiviewGroupCheckboxes();
  }

  function updateGlobalMultiviewGroupCheckboxes() {
    if (!globalMultiviewModal) return;
    $$('[data-global-multi-system]', globalMultiviewModal).forEach((checkbox) => {
      const system = checkbox.dataset.globalMultiSystem;
      const items = allMonitorableSelections().filter((item) => item.system === system);
      const selectedCount = items.filter((item) => state.globalMultiDraft.has(item.key)).length;
      checkbox.checked = Boolean(items.length) && selectedCount === items.length;
      checkbox.indeterminate = selectedCount > 0 && selectedCount < items.length;
    });
  }

  function renderGlobalMultiviewList() {
    if (!globalMultiviewModal) return;
    const target = document.getElementById("global-multiview-list");
    const search = document.getElementById("global-multiview-search");
    if (!target) return;
    const query = String(search ? search.value : "").trim().toLowerCase();
    const groups = globalMultiviewGroups();
    target.innerHTML = groups.map(({ system, items }) => {
      const systemMatches = String(system).toLowerCase().includes(query);
      const visible = !query || systemMatches
        ? items
        : items.filter((item) => String(item.name).toLowerCase().includes(query));
      if (!visible.length) return "";
      const totalPvs = items.reduce((total, item) => total + item.pvCount, 0);
      return `
        <details class="global-multiview-system" ${query ? "open" : ""}>
          <summary>
            <span class="global-multiview-system-name">${escapeHtml(system)}</span>
            <span class="global-multiview-system-meta">${items.length} subsystems · ${totalPvs} PVs</span>
          </summary>
          <div class="global-multiview-system-tools">
            <label class="global-multiview-select-all">
              <input type="checkbox" data-global-multi-system="${escapeHtml(system)}">
              <span>Select all in ${escapeHtml(system)}</span>
            </label>
          </div>
          <div class="global-multiview-options">
            ${visible.map((item) => `
              <label class="global-multiview-option" data-search-text="${escapeHtml(`${system} ${item.name}`.toLowerCase())}">
                <input type="checkbox" data-global-multi-key="${escapeHtml(item.key)}" ${state.globalMultiDraft.has(item.key) ? "checked" : ""}>
                <span class="global-multiview-option-main">
                  <span class="global-multiview-option-name">${escapeHtml(item.name)}</span>
                  ${item.direct ? '<span class="global-multiview-option-direct">DIRECT</span>' : ''}
                </span>
                <span class="global-multiview-option-count">${item.pvCount} PVs</span>
              </label>`).join("")}
          </div>
        </details>`;
    }).join("") || '<div class="global-multiview-empty">No subsystem matches this search.</div>';
    updateGlobalMultiviewSummary();
  }

  function openGlobalMultiview(initialKeys = null) {
    if (!globalMultiviewModal) return;
    const seed = Array.isArray(initialKeys) ? initialKeys : [];
    state.globalMultiDraft = new Set(seed.filter((key) => selectionExists(key)));
    const search = document.getElementById("global-multiview-search");
    if (search) search.value = "";
    renderGlobalMultiviewList();
    globalMultiviewModal.classList.remove("hidden");
    if (search) window.setTimeout(() => search.focus(), 0);
  }

  function closeGlobalMultiview() {
    if (!globalMultiviewModal) return;
    globalMultiviewModal.classList.add("hidden");
    state.globalMultiDraft.clear();
  }

  function clearGlobalMultiviewSelection() {
    state.globalMultiDraft.clear();
    renderGlobalMultiviewList();
  }

  function applyGlobalMultiview() {
    const keys = globalMultiviewOrderedKeys();
    if (!keys.length) return;
    state.currentMain = null;
    state.multiMode = keys.length > 1;
    state.multiScope = "global";
    state.selectedForMulti = new Set(keys);
    closeGlobalMultiview();
    openMonitor(keys, { multiScope: "global" });
  }

  function metricHtml(label, id, color) {
    return `<div class="metric-card" style="--accent:${color}"><div class="metric-label">${label}</div><div id="${id}" class="metric-value">0</div></div>`;
  }

  function panelTitle(key) {
    const parts = key.split("::", 2);
    return parts.length > 1 ? parts[1] : parts[0];
  }

  function panelDisplayTitle(key) {
    if (state.multiScope === "global" && state.activeSelections.length > 1) return selectionTitle(key);
    return panelTitle(key);
  }

  function alarmLegendHtml() {
    return `
      <div class="alarm-line-legend" aria-label="Alarm limit line legend">
        <span class="alarm-legend-item"><i class="alarm-legend-line legend-hihi"></i>HIHI</span>
        <span class="alarm-legend-item"><i class="alarm-legend-line legend-hi"></i>HI</span>
        <span class="alarm-legend-item"><i class="alarm-legend-line legend-lo"></i>LO</span>
        <span class="alarm-legend-item"><i class="alarm-legend-line legend-lolo"></i>LOLO</span>
      </div>`;
  }

  function normalizeAlarmSource(source) {
    const text = String(source || "").trim();
    if (Object.prototype.hasOwnProperty.call(ALARM_SOUND_PRESETS, text)) return `builtin:${text}`;
    if (text.startsWith("builtin:")) {
      const preset = text.slice(8);
      return ALARM_SOUND_PRESETS[preset] ? `builtin:${preset}` : "builtin:classic";
    }
    if (text.startsWith("file:") && text.slice(5).trim()) return `file:${text.slice(5).trim()}`;
    return "builtin:classic";
  }

  function alarmSoundOptionsHtml(selected) {
    const normalized = normalizeAlarmSource(selected);
    const builtins = Object.entries(ALARM_SOUND_PRESETS)
      .map(([value, label]) => `<option value="builtin:${value}"${normalized === `builtin:${value}` ? " selected" : ""}>Built-in · ${label}</option>`);
    const files = (state.audioLibrary || []).map((item) => {
      const source = `file:${item.name}`;
      return `<option value="${escapeHtml(source)}"${normalized === source ? " selected" : ""}>File · ${escapeHtml(item.name)}</option>`;
    });
    if (normalized.startsWith("file:") && !(state.audioLibrary || []).some((item) => `file:${item.name}` === normalized)) {
      files.unshift(`<option value="${escapeHtml(normalized)}" selected>Missing file · ${escapeHtml(normalized.slice(5))}</option>`);
    }
    return builtins.concat(files).join("");
  }

  function barValuesIconHtml(valuesOn) {
    return valuesOn
      ? `<svg class="bar-values-eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"></path><circle cx="12" cy="12" r="2.8"></circle></svg>`
      : `<svg class="bar-values-eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4.5 21 19.5"></path><path d="M9.8 6.3A10.2 10.2 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15 15 0 0 1-2.5 3.2M14.2 17.7A10.5 10.5 0 0 1 12 18c-6.1 0-9.5-6-9.5-6a15.5 15.5 0 0 1 2.5-3.2"></path><path d="M9.7 9.7a3.2 3.2 0 0 0 4.6 4.6"></path></svg>`;
  }

  function panelLocalControlsHtml(key) {
    const display = displayForKey(key);
    const valuesOn = display.show_bar_values !== false;
    const audioControl = state.activeSelections.length > 1 ? localAudioButtonHtml(key) : "";
    return `<div class="panel-local-controls" aria-label="Local graph controls">
      <button type="button" class="panel-local-toggle values-toggle${valuesOn ? " is-on" : ""}"
        data-action="toggle-bar-values" data-key="${escapeHtml(key)}" aria-pressed="${valuesOn ? "true" : "false"}"
        aria-label="${valuesOn ? "Hide" : "Show"} temperature values inside bars"
        title="${valuesOn ? "Hide" : "Show"} temperature values inside PV bars">${barValuesIconHtml(valuesOn)}</button>
      ${audioControl}
    </div>`;
  }

  function panelHtml(item) {
    const key = item.key;
    const widthClass = item.wide ? "panel-wide" : "panel-compact";
    const panelStyle = Number(item.gridSpan) ? ` style="grid-column: span ${Number(item.gridSpan)};"` : "";
    const removeAction = state.activeSelections.length > 1
      ? `<button type="button" class="panel-remove-button" data-action="remove-panel" data-key="${escapeHtml(key)}" aria-label="Remove graph" title="Remove graph">✕</button>`
      : "";
    const settingsAction = state.activeSelections.length > 1
      ? `<button type="button" class="panel-settings-button" data-action="panel-settings" data-key="${escapeHtml(key)}" aria-label="Graph settings" title="Graph settings">
          <svg class="panel-settings-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="3.1"></circle>
            <path d="M19.2 13.3a7.8 7.8 0 0 0 0-2.6l2-1.5-2-3.4-2.5 1a8.5 8.5 0 0 0-2.2-1.3L14.2 3h-4.4l-.4 2.5a8.5 8.5 0 0 0-2.2 1.3l-2.4-1-2.1 3.4 2.1 1.5a7.8 7.8 0 0 0 0 2.6l-2.1 1.5 2.1 3.4 2.4-1a8.5 8.5 0 0 0 2.2 1.3l.4 2.5h4.4l.4-2.5a8.5 8.5 0 0 0 2.2-1.3l2.4 1 2.1-3.4-2.1-1.5Z"></path>
          </svg>
        </button>`
      : "";
    const moreAction = state.activeSelections.length > 1
      ? `<button type="button" class="panel-more-button" data-action="panel-more" data-key="${escapeHtml(key)}"
          aria-label="More graph controls" title="More graph controls" aria-expanded="false" aria-haspopup="true">
          <svg class="panel-more-icon" viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="5" r="1.6"></circle><circle cx="12" cy="12" r="1.6"></circle><circle cx="12" cy="19" r="1.6"></circle>
          </svg>
        </button>`
      : "";
    return `
      <section class="monitor-panel chart-panel ${widthClass}" data-panel-key="${escapeHtml(key)}" data-pv-count="${item.pvCount}"${panelStyle}>
        <div class="panel-header">
          <div class="panel-title chart-panel-title">${escapeHtml(panelDisplayTitle(key))}</div>
          <div class="threshold-summary" aria-label="Configured temperature thresholds"></div>
          <div class="panel-header-actions">
            <div class="panel-secondary-actions" role="group" aria-label="Graph controls">${panelLocalControlsHtml(key)}${settingsAction}</div>
            ${moreAction}${removeAction}
          </div>
        </div>
        <span class="panel-resize-handle panel-resize-tl" data-resize-edge="left" aria-hidden="true"></span>
        <span class="panel-resize-handle panel-resize-tr" data-resize-edge="right" aria-hidden="true"></span>
        <span class="panel-resize-handle panel-resize-bl" data-resize-edge="left" aria-hidden="true"></span>
        <span class="panel-resize-handle panel-resize-br" data-resize-edge="right" aria-hidden="true"></span>
        <div class="chart-stage">
          <div class="thermal-gradient-scale" aria-label="Temperature colour gradient">
            <span class="thermal-gradient-icon thermal-gradient-hot" aria-hidden="true">☀</span>
            <span class="thermal-gradient-bar" aria-hidden="true"></span>
            <span class="thermal-gradient-icon thermal-gradient-cold" aria-hidden="true">❄</span>
          </div>
          <button type="button" class="y-axis-scale-trigger" title="Click to edit Y limits" aria-label="Adjust temperature Y axis"></button>
          <div class="chart-toolbar" aria-label="Chart controls">
            <button type="button" class="toolbar-button" title="Zoom In" aria-label="Zoom In" data-chart-action="zoom-in">＋</button>
            <button type="button" class="toolbar-button" title="Zoom Out" aria-label="Zoom Out" data-chart-action="zoom-out">−</button>
            <button type="button" class="toolbar-button" title="Pan Left" aria-label="Pan Left" data-chart-action="pan-left">←</button>
            <button type="button" class="toolbar-button" title="Pan Right" aria-label="Pan Right" data-chart-action="pan-right">→</button>
            <button type="button" class="toolbar-button toolbar-letter" title="Auto Y Scale" aria-label="Auto Y Scale" data-chart-action="autoscale">A</button>
            <button type="button" class="toolbar-button" title="Reset Axes" aria-label="Reset Axes" data-chart-action="reset">⌂</button>
          </div>
          <div class="chart-canvas temperature-chart"></div>
          <div class="external-label-layer" aria-hidden="true"></div>
        </div>
        <div class="hover-readout hover-info"></div>
      </section>`;
  }

  function closePanelControlMenus(exceptPanel = null) {
    $$(".monitor-panel.panel-controls-open", view).forEach((panel) => {
      if (panel === exceptPanel) return;
      panel.classList.remove("panel-controls-open");
      const button = $('[data-action="panel-more"]', panel);
      if (button) button.setAttribute("aria-expanded", "false");
    });
  }

  function togglePanelControlMenu(button) {
    const panel = button && button.closest ? button.closest(".monitor-panel") : null;
    if (!panel) return;
    const opening = !panel.classList.contains("panel-controls-open");
    closePanelControlMenus(opening ? panel : null);
    panel.classList.toggle("panel-controls-open", opening);
    button.setAttribute("aria-expanded", opening ? "true" : "false");
  }

  function openMonitor(keys, options = {}) {
    if (!options.rotation) stopScreenRotation();
    disposeCharts();
    state.view = "monitor";
    state.activeSelections = keys.slice();
    state.multiScope = keys.length > 1
      ? (options.multiScope || state.multiScope || "local")
      : (options.multiScope || "local");
    if (keys.length > 1) {
      state.multiMode = true;
      state.selectedForMulti = new Set(keys);
    } else {
      state.multiMode = false;
    }
    persistViewState();
    const title = monitorTitleForSelections(keys, state.multiScope, state.currentMain);
    const panelPlan = planMonitorPanels(keys);
    const compactUhdGrid = panelPlan.length > 1
      && panelPlan.every((item) => !item.wide && Number(item.pvCount) < 50)
      && effectiveLayoutSettings().profile === "tv_uhd";
    const compactUhdRows = compactUhdGrid ? compactTripleRowPattern(panelPlan.length).length : 0;

    view.innerHTML = `
      <section class="monitor-view${keys.length > 1 && state.fitScreenEnabled ? " multiview-fit-screen" : ""}">
        <div class="monitor-topbar">
          <button type="button" class="back-button monitor-back-button nav-home-button" data-action="back" aria-label="Home" title="Home">
            <svg class="nav-home-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 10.25 12 4l8 6.25"/>
                <path d="M6.25 9.75V20h11.5V9.75"/>
                <path d="M10 20v-4.5h4V20"/>
              </svg>
          </button>
          <div class="monitor-heading">
            <div class="monitor-title">${escapeHtml(title)} - Temperature</div>
            <div class="monitor-subtitle"><span class="siriustemp-inline-brand">SiriusTemp</span> · Real-time EPICS Channel Access monitoring</div>
          </div>
          <div class="monitor-top-actions">
            ${keys.length > 1 ? multiviewEditButtonHtml() : ""}
            ${keys.length > 1 ? fitScreenButtonHtml() : ""}
            ${globalAudioButtonHtml("monitor-global-audio")}
            ${keys.length === 1 ? localAudioButtonHtml(keys[0], "monitor-audio-control") : ""}
            ${logDownloadMenuHtml("monitor-log-download")}
            ${displayControlButtonHtml("monitor-display-control")}
            <button type="button" class="settings-button monitor-settings" data-action="settings" aria-label="Settings" title="Settings">⚙</button>
          </div>
        </div>
        ${options.rotation ? rotationStatusHtml() : ""}
        <div class="metrics-row">
          ${metricHtml("ONLINE", "metric-online", "#2daf35")}
          ${metricHtml("WARNING", "metric-warning", "#f0c62f")}
          ${metricHtml("ALARM", "metric-alarm", "#ff1744")}
          ${metricHtml("OFFLINE", "metric-offline", "#6f7782")}
        </div>
        <div class="alarm-global-legend">${alarmLegendHtml()}</div>
        <div id="monitor-grid" class="monitor-grid ${keys.length > 1 ? "multi" : "single"}${keys.length > 1 && state.fitScreenEnabled ? " fit-screen" : ""}${compactUhdGrid ? " compact-uhd-grid" : ""}"${compactUhdGrid ? ` data-uhd-rows="${compactUhdRows}"` : ""}>
          ${panelPlan.map(panelHtml).join("")}
        </div>
      </section>`;

    applyLayoutSettings();
    bindFitScreenPanelInteractions(document.getElementById("monitor-grid"));

    $('[data-action="back"]', view).addEventListener("click", () => {
      if (rotation.snapshot().mode !== "stopped") renderHome();
      else if (state.multiScope === "global") renderHome();
      else if (state.currentMain && systemByName(state.currentMain)?.secondary_count) renderSubsystems();
      else renderHome();
    });
    $('[data-action="settings"]', view).addEventListener("click", () => openSettings());
    $$('[data-action="panel-settings"]', view).forEach((button) => {
      button.addEventListener("click", () => { closePanelControlMenus(); openSettings(button.dataset.key); });
    });
    $$('[data-action="toggle-bar-values"]', view).forEach((button) => {
      button.addEventListener("click", () => { toggleBarValues(button.dataset.key, button); closePanelControlMenus(); });
    });
    $$('[data-action="toggle-alarm-sound"]', view).forEach((button) => {
      button.addEventListener("click", () => toggleAlarmSound(button.dataset.key, button));
    });
    $$('[data-action="panel-more"]', view).forEach((button) => {
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        togglePanelControlMenu(button);
      });
    });
    const editMulti = $('[data-action="edit-multiview"]', view);
    if (editMulti) {
      editMulti.addEventListener("click", () => {
        openGlobalMultiview(state.activeSelections);
      });
    }
    const fitScreenToggle = $('[data-action="toggle-fit-screen"]', view);
    if (fitScreenToggle) {
      fitScreenToggle.addEventListener("click", () => setFitScreenEnabled(!state.fitScreenEnabled));
    }
    $$('[data-action="remove-panel"]', view).forEach((button) => {
      button.addEventListener("click", () => {
        const key = button.dataset.key;
        const remaining = state.activeSelections.filter((item) => item !== key);
        state.selectedForMulti = new Set(remaining);
        if (remaining.length) openMonitor(remaining, { multiScope: state.multiScope });
        else if (state.multiScope === "global") renderHome();
        else if (state.currentMain && systemByName(state.currentMain)?.secondary_count) {
          state.multiMode = true;
          state.multiScope = "local";
          renderSubsystems();
        } else renderHome();
      });
    });

    // MultiView must not depend on the arrival order of WebSocket snapshots.
    // /api/config carries the PV list for every monitorable selection, so create
    // every ECharts instance now. WebSocket snapshots only populate values.
    for (const key of keys) {
      const cached = state.data.get(key);
      const configured = selectionPvNames(key);
      const pvnames = cached && cached.pvnames && cached.pvnames.length
        ? cached.pvnames.slice()
        : configured;
      createChart(key, pvnames);
    }
    // The grid may change width after all panels are inserted. Resize on the next
    // frames so each independent ECharts canvas measures its final grid cell.
    requestAnimationFrame(() => {
      for (const chart of state.charts.values()) chart.resize();
      requestAnimationFrame(() => {
        for (const chart of state.charts.values()) chart.resize();
      });
    });
    subscribe(keys);
    renderConnectionState();
    updateGlobalMetrics();
  }

  function createChart(key, pvnames) {
    if (state.charts.has(key)) return state.charts.get(key);
    const panel = $$("[data-panel-key]", view).find((node) => node.dataset.panelKey === key);
    if (!panel) return null;
    const appearance = state.settings.appearance;
    const chart = new window.TempCharts.TemperatureChart(panel, key, selectionTitle(key), pvnames, appearance);
    if (typeof chart.setResolutionScale === "function") chart.setResolutionScale(currentChartResolutionScale());
    chart.setDisplay(effectiveDisplayForKey(key));
    chart.setLimits((state.settings.limits && state.settings.limits[key]) || {});
    if (typeof chart.setOperationMode === "function") chart.setOperationMode(currentOperationMode(key));
    if (typeof chart.setPvThermalOverrides === "function") chart.setPvThermalOverrides(state.settings.pv_thermal || {});
    if (typeof chart.setPvAlarmOverrides === "function") chart.setPvAlarmOverrides(state.settings.pv_alarms || {});
    const cached = state.data.get(key);
    if (cached) chart.updateSamples(Array.from(cached.samples.values()));
    state.charts.set(key, chart);
    return chart;
  }

  function disposeCharts() {
    for (const chart of state.charts.values()) chart.dispose();
    state.charts.clear();
  }

  function statusDecorationsVisibleForModes(modes) {
    const normalized = Array.from(modes || []);
    return !normalized.length || normalized.some((mode) => mode !== "mode_2");
  }

  function allActiveGraphsThermal() {
    return Boolean(state.activeSelections.length)
      && state.activeSelections.every((key) => currentOperationMode(key) === "mode_2");
  }

  function syncOperationModeDecorations() {
    const modes = state.activeSelections.map((key) => currentOperationMode(key));
    const showAlarmDecorations = statusDecorationsVisibleForModes(modes);
    const thermalOnly = !showAlarmDecorations;
    const warningValue = document.getElementById("metric-warning");
    const warningCard = warningValue && warningValue.closest ? warningValue.closest(".metric-card") : null;
    if (warningCard) warningCard.classList.toggle("hidden", thermalOnly);
    const metricsRow = warningCard && warningCard.parentElement ? warningCard.parentElement : null;
    if (metricsRow && metricsRow.classList) metricsRow.classList.toggle("thermal-only", thermalOnly);
    const alarmLegend = view.querySelector ? view.querySelector(".alarm-global-legend") : null;
    if (alarmLegend) alarmLegend.classList.toggle("hidden", thermalOnly);
  }

  function localAlarmSoundEnabledForKey(key) {
    return displayForKey(key).alarm_sound_enabled !== false;
  }

  function alarmSoundEnabledForKey(key) {
    return globalAudioEnabled() && localAlarmSoundEnabledForKey(key);
  }

  function alarmSoundForKey(key) {
    return normalizeAlarmSource(displayForKey(key).alarm_sound);
  }

  function alarmFallbackForKey(key) {
    const fallback = String(displayForKey(key).alarm_fallback || "classic").toLowerCase();
    return ALARM_SOUND_PRESETS[fallback] ? fallback : "classic";
  }

  function alarmGainForKey(key) {
    const value = Number(displayForKey(key).alarm_gain);
    return Number.isFinite(value) ? Math.max(0.05, Math.min(2.0, value)) : 1.0;
  }

  function alarmSelectionFromKey(token) {
    const text = String(token || "");
    const index = text.indexOf("\u0000");
    return index >= 0 ? text.slice(0, index) : text;
  }

  function selectionHasActiveAlarm(selectionKey) {
    for (const token of state.activeAlarmKeys) {
      if (alarmSelectionFromKey(token) === selectionKey) return true;
    }
    return false;
  }

  function armAlarmAudio() {
    const flushPending = () => {
      for (const key of Array.from(state.pendingAlarmSelections)) {
        if (!selectionHasActiveAlarm(key) || !alarmSoundEnabledForKey(key)) {
          state.pendingAlarmSelections.delete(key);
          continue;
        }
        if (playAlarmSound(alarmSoundForKey(key), 5000, alarmGainForKey(key), alarmFallbackForKey(key))) {
          state.pendingAlarmSelections.delete(key);
        }
      }
    };
    if (state.alarmAudioContext) {
      if (state.alarmAudioContext.state === "suspended" && state.alarmAudioContext.resume) {
        state.alarmAudioContext.resume().then(flushPending).catch(() => {});
      } else {
        flushPending();
      }
      return;
    }
    const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextCtor) return;
    try {
      state.alarmAudioContext = new AudioContextCtor();
      if (state.alarmAudioContext.state === "suspended" && state.alarmAudioContext.resume) {
        state.alarmAudioContext.resume().then(flushPending).catch(() => {});
      } else {
        flushPending();
      }
    } catch (_) {
      state.alarmAudioContext = null;
    }
  }

  function registerAudioNode(node) {
    if (!node) return;
    state.alarmAudioNodes.add(node);
    const previousEnded = node.onended;
    node.onended = () => {
      state.alarmAudioNodes.delete(node);
      if (typeof previousEnded === "function") previousEnded();
      try { node.disconnect(); } catch (_) {}
    };
  }

  function configureAlarmEnvelope(gain, preset, now, duration, gainLevel = 1.0) {
    const g = gain.gain;
    const level = Math.max(0.01, Math.min(0.42, 0.18 * Number(gainLevel || 1)));
    g.setValueAtTime(0.0001, now);
    if (preset === "pulse") {
      const step = 0.50;
      for (let t = 0; t < duration; t += step) {
        const onStart = now + t;
        const offStart = Math.min(now + duration, onStart + 0.25);
        g.setValueAtTime(0.0001, onStart);
        g.linearRampToValueAtTime(level, Math.min(offStart, onStart + 0.025));
        g.setValueAtTime(level, Math.max(onStart + 0.025, offStart - 0.025));
        g.linearRampToValueAtTime(0.0001, offStart);
      }
      return;
    }
    g.linearRampToValueAtTime(level, now + 0.03);
    g.setValueAtTime(level, Math.max(now + 0.03, now + duration - 0.06));
    g.linearRampToValueAtTime(0.0001, now + duration);
  }

  function playBuiltInAlarmSound(preset = "classic", durationMs = 5000, gainLevel = 1.0) {
    const context = state.alarmAudioContext;
    if (!context || context.state !== "running") return false;
    const selected = ALARM_SOUND_PRESETS[preset] ? preset : "classic";
    try {
      const now = context.currentTime;
      const duration = Math.max(0.2, Number(durationMs) / 1000 || 5);
      const gain = context.createGain();
      configureAlarmEnvelope(gain, selected, now, duration, gainLevel);
      gain.connect(context.destination);

      const frequencies = selected === "dual" ? [660, 990]
        : [selected === "low" ? 440 : 880];
      for (const frequency of frequencies) {
        const oscillator = context.createOscillator();
        oscillator.type = selected === "low" ? "triangle" : "sine";
        oscillator.frequency.setValueAtTime(frequency, now);
        oscillator.connect(gain);
        registerAudioNode(oscillator);
        oscillator.start(now);
        oscillator.stop(now + duration);
      }
      const schedule = window.setTimeout || (typeof setTimeout === "function" ? setTimeout : null);
      if (schedule) schedule(() => { try { gain.disconnect(); } catch (_) {} }, Math.ceil(duration * 1000) + 100);
      return true;
    } catch (_) {
      return false;
    }
  }

  async function loadRealAlarmAudioBuffer(filename) {
    const context = state.alarmAudioContext;
    if (!context || !context.decodeAudioData) throw new Error("Audio decoding is unavailable.");
    if (state.alarmAudioBuffers.has(filename)) return state.alarmAudioBuffers.get(filename);
    const response = await fetch(`/api/alarm-audio/file/${encodeURIComponent(filename)}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Unable to load alarm audio ${filename}`);
    const bytes = await response.arrayBuffer();
    const buffer = await context.decodeAudioData(bytes.slice(0));
    state.alarmAudioBuffers.set(filename, buffer);
    return buffer;
  }

  async function playRealAlarmAudio(filename, durationMs, gainLevel, fallback) {
    const context = state.alarmAudioContext;
    try {
      const buffer = await loadRealAlarmAudioBuffer(filename);
      if (!context || context.state !== "running") return;
      const duration = Math.max(0.2, Number(durationMs) / 1000 || 5);
      const now = context.currentTime;
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffer;
      source.loop = Boolean(buffer && buffer.duration && buffer.duration < duration);
      gain.gain.setValueAtTime(Math.max(0.05, Math.min(2.0, Number(gainLevel) || 1.0)), now);
      source.connect(gain);
      gain.connect(context.destination);
      registerAudioNode(source);
      source.start(now);
      source.stop(now + duration);
    } catch (err) {
      console.warn("Real alarm audio failed; using fallback tone.", err);
      playBuiltInAlarmSound(fallback, durationMs, gainLevel);
    }
  }

  function playAlarmSound(source = "builtin:classic", durationMs = 5000, gainLevel = 1.0, fallback = "classic") {
    const context = state.alarmAudioContext;
    if (!context || context.state !== "running") return false;
    const normalized = normalizeAlarmSource(source);
    if (normalized.startsWith("file:")) {
      playRealAlarmAudio(normalized.slice(5), durationMs, gainLevel, fallback);
      return true;
    }
    return playBuiltInAlarmSound(normalized.slice(8), durationMs, gainLevel);
  }

  // Compatibility wrapper retained for regression tests/debug API.
  function playAlarmBeep(durationMs = 5000) {
    return playAlarmSound("builtin:classic", durationMs, 1.0, "classic");
  }

  function updateAlarmSound(currentAlarmKeys) {
    const current = currentAlarmKeys instanceof Set ? currentAlarmKeys : new Set(currentAlarmKeys || []);
    const newSelections = new Set();
    for (const token of current) {
      if (!state.activeAlarmKeys.has(token)) newSelections.add(alarmSelectionFromKey(token));
    }
    state.activeAlarmKeys = current;

    for (const key of Array.from(state.pendingAlarmSelections)) {
      if (!selectionHasActiveAlarm(key) || !alarmSoundEnabledForKey(key)) state.pendingAlarmSelections.delete(key);
    }
    for (const key of newSelections) {
      if (!alarmSoundEnabledForKey(key)) continue;
      if (!playAlarmSound(alarmSoundForKey(key), 5000, alarmGainForKey(key), alarmFallbackForKey(key))) {
        state.pendingAlarmSelections.add(key);
      }
    }
  }

  function syncAudioButtons() {
    $$('[data-action="toggle-global-audio"]', view).forEach((button) => {
      const enabled = globalAudioEnabled();
      button.classList.toggle("is-on", enabled);
      button.classList.toggle("is-off", !enabled);
      button.setAttribute("aria-pressed", enabled ? "true" : "false");
      button.title = `${enabled ? "Mute" : "Enable"} alarm audio globally`;
      button.setAttribute("aria-label", `Global audio: ${enabled ? "enabled" : "muted"}`);
      button.innerHTML = globalAudioIconHtml(enabled);
    });
    $$('[data-action="toggle-alarm-sound"]', view).forEach((button) => {
      const key = button.dataset.key;
      const localEnabled = localAlarmSoundEnabledForKey(key);
      const globalMuted = !globalAudioEnabled();
      button.classList.toggle("is-on", localEnabled);
      button.classList.toggle("is-off", !localEnabled);
      button.classList.toggle("global-muted", globalMuted);
      button.setAttribute("aria-pressed", localEnabled ? "true" : "false");
      button.title = globalMuted && localEnabled
        ? "Local audio enabled; global master mute is active"
        : `${localEnabled ? "Mute" : "Enable"} alarm audio for this graph`;
      button.setAttribute("aria-label", `Local graph audio: ${localEnabled ? "enabled" : "muted"}${globalMuted ? "; global master mute active" : ""}`);
      button.innerHTML = audioStateIconHtml(localEnabled);
    });
  }

  async function updateLocalDisplaySetting(selectionKey, patch) {
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: selectionKey, display: patch }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to save local graph setting.");
    state.settings = data;
    const chart = state.charts.get(selectionKey);
    if (chart) chart.setDisplay(effectiveDisplayForKey(selectionKey));
    return displayForKey(selectionKey);
  }

  async function toggleBarValues(selectionKey, button) {
    const enabled = displayForKey(selectionKey).show_bar_values === false;
    try {
      const display = await updateLocalDisplaySetting(selectionKey, { show_bar_values: enabled });
      if (button) {
        button.classList.toggle("is-on", display.show_bar_values !== false);
        button.setAttribute("aria-pressed", display.show_bar_values !== false ? "true" : "false");
        button.title = `${display.show_bar_values !== false ? "Hide" : "Show"} temperature values inside PV bars`;
        button.setAttribute("aria-label", `${display.show_bar_values !== false ? "Hide" : "Show"} temperature values inside bars`);
        button.innerHTML = barValuesIconHtml(display.show_bar_values !== false);
      }
    } catch (err) {
      console.error(err);
    }
  }

  async function toggleAlarmSound(selectionKey, button) {
    const enabled = displayForKey(selectionKey).alarm_sound_enabled === false;
    try {
      await updateLocalDisplaySetting(selectionKey, { alarm_sound_enabled: enabled });
      if (!enabled) state.pendingAlarmSelections.delete(selectionKey);
      else armAlarmAudio();
      syncAudioButtons();
    } catch (err) {
      console.error(err);
    }
  }

  function clampAlarmVolumePercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 100;
    return Math.max(25, Math.min(200, Math.round(numeric / 5) * 5));
  }

  function updateAlarmVolumePopup(control, percent) {
    if (!control) return;
    const value = clampAlarmVolumePercent(percent);
    const input = control.querySelector('[data-action="alarm-volume"]');
    const output = control.querySelector('[data-volume-output]');
    if (input) input.value = String(value);
    if (output) output.textContent = `${value}%`;
  }

  function queueAlarmVolumeSave(selectionKey, percent, control = null) {
    const value = clampAlarmVolumePercent(percent);
    updateAlarmVolumePopup(control, value);
    const previous = state.alarmVolumeTimers.get(selectionKey);
    if (previous) window.clearTimeout(previous);
    const timer = window.setTimeout(() => {
      state.alarmVolumeTimers.delete(selectionKey);
      updateLocalDisplaySetting(selectionKey, { alarm_gain: value / 100 }).catch((err) => console.error(err));
    }, 180);
    state.alarmVolumeTimers.set(selectionKey, timer);
  }

  function adjustAlarmVolume(control, deltaSteps) {
    if (!control) return;
    const key = control.dataset.audioKey;
    if (!key) return;
    const input = control.querySelector('[data-action="alarm-volume"]');
    const current = input ? Number(input.value) : Math.round(alarmGainForKey(key) * 100);
    const next = clampAlarmVolumePercent(current + Number(deltaSteps || 0) * 5);
    queueAlarmVolumeSave(key, next, control);
  }

  async function toggleGlobalAudio() {
    const enabled = !globalAudioEnabled();
    try {
      const response = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio: { global_enabled: enabled } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update global audio setting.");
      state.settings = data;
      if (!enabled) state.pendingAlarmSelections.clear();
      else armAlarmAudio();
      syncAudioButtons();
    } catch (err) {
      console.error(err);
    }
  }


  function updateGlobalMetrics() {
    const totals = { online: 0, warning: 0, alarm: 0, offline: 0 };
    const alarmKeys = new Set();
    for (const key of state.activeSelections) {
      const chart = state.charts.get(key);
      if (!chart) continue;
      const c = chart.counts();
      Object.keys(totals).forEach((name) => { totals[name] += c[name]; });
      if (typeof chart.alarmPvNames === "function") {
        for (const pvname of chart.alarmPvNames()) alarmKeys.add(`${key}\u0000${pvname}`);
      }
    }
    const setText = (id, value) => { const node = document.getElementById(id); if (node) node.textContent = value; };
    setText("metric-online", totals.online);
    setText("metric-warning", totals.warning);
    setText("metric-alarm", totals.alarm);
    setText("metric-offline", totals.offline);
    syncOperationModeDecorations();
    updateAlarmSound(alarmKeys);
  }

  function cacheSamples(key, pvnames, samples) {
    let entry = state.data.get(key);
    if (!entry) {
      entry = { pvnames: pvnames ? pvnames.slice() : [], samples: new Map() };
      state.data.set(key, entry);
    }
    if (pvnames && pvnames.length) entry.pvnames = pvnames.slice();
    for (const sample of samples || []) {
      if (sample && sample.pvname) entry.samples.set(sample.pvname, sample);
    }
    if (state.view === "monitor" && state.activeSelections.includes(key)) {
      const chart = state.charts.get(key) || createChart(key, entry.pvnames);
      if (chart) {
        chart.setLimits((state.settings.limits && state.settings.limits[key]) || {});
        chart.updateSamples(samples || []);
      }
      updateGlobalMetrics();
    }
  }

  function websocketUrl() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    return `${scheme}://${location.host}/ws`;
  }

  function connectSocket() {
    clearTimeout(state.reconnectTimer);
    const ws = new WebSocket(websocketUrl());
    state.socket = ws;
    ws.addEventListener("open", () => {
      state.socketConnected = true;
      state.reconnectDelay = 600;
      renderConnectionState();
      if (state.activeSelections.length) subscribe(state.activeSelections);
    });
    ws.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (msg.type === "snapshot") cacheSamples(msg.selection, msg.pvnames || [], msg.samples || []);
      else if (msg.type === "update") cacheSamples(msg.selection, null, msg.samples || []);
    });
    ws.addEventListener("close", () => {
      state.socketConnected = false;
      renderConnectionState();
      const delay = state.reconnectDelay;
      state.reconnectDelay = Math.min(state.reconnectDelay * 1.7, 8000);
      state.reconnectTimer = setTimeout(connectSocket, delay);
    });
    ws.addEventListener("error", () => ws.close());
  }

  function sendSocket(payload) {
    if (state.socket && state.socket.readyState === WebSocket.OPEN) {
      state.socket.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  function subscribe(keys) {
    sendSocket({ action: "subscribe", selections: keys });
  }

  function unsubscribeAll() {
    if (state.socketConnected) sendSocket({ action: "unsubscribe" });
  }

  function renderConnectionState() {
    document.documentElement.dataset.dataLink = state.socketConnected ? "connected" : "reconnecting";
  }

  function pvThermalNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  }

  function graphThermalDefaults(selectionKey) {
    const limits = (state.settings.limits && state.settings.limits[selectionKey]) || {};
    return {
      thermal_min: pvThermalNumber(limits.thermal_min),
      setpoint: pvThermalNumber(limits.setpoint),
      thermal_max: pvThermalNumber(limits.thermal_max),
    };
  }

  function pvThermalOverride(pvname) {
    return (state.settings.pv_thermal && state.settings.pv_thermal[pvname]) || null;
  }

  function graphAlarmDefaults(selectionKey) {
    const limits = (state.settings.limits && state.settings.limits[selectionKey]) || {};
    return {
      setpoint: pvThermalNumber(limits.setpoint),
      major_high: pvThermalNumber(limits.major_high),
      minor_high: pvThermalNumber(limits.minor_high),
      minor_low: pvThermalNumber(limits.minor_low),
      major_low: pvThermalNumber(limits.major_low),
    };
  }

  function pvAlarmOverride(pvname) {
    return (state.settings.pv_alarms && state.settings.pv_alarms[pvname]) || null;
  }

  function pvThermalInputValue(id) {
    const raw = document.getElementById(id).value.trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  function refreshChartsAfterPvReferenceChange() {
    for (const chart of state.charts.values()) {
      if (typeof chart.setPvThermalOverrides === "function") chart.setPvThermalOverrides(state.settings.pv_thermal || {});
      if (typeof chart.setPvAlarmOverrides === "function") chart.setPvAlarmOverrides(state.settings.pv_alarms || {});
    }
  }

  function openPvThermalEditor(detail) {
    pauseScreenRotation();
    if (!detail || !detail.selectionKey || !detail.pvname || !pvThermalModal) return;
    const override = pvThermalOverride(detail.pvname);
    const defaults = graphThermalDefaults(detail.selectionKey);
    const source = override || defaults;
    state.pvThermalEditor = { selectionKey: detail.selectionKey, pvname: detail.pvname };

    document.getElementById("pv-thermal-pvname").textContent = detail.pvname;
    document.getElementById("pv-thermal-current").textContent = detail.value === null || detail.value === undefined
      ? "Current reading: OFFLINE"
      : `Current reading: ${Number(detail.value).toFixed(2)} °C`;
    const operationMode = currentOperationMode(detail.selectionKey);
    document.getElementById("pv-thermal-mode").textContent = `${operationMode === "mode_1" ? "ALARMS" : "THERMAL"} · ${override
      ? "INDIVIDUAL OVERRIDE"
      : "GRAPH DEFAULT · APPLY creates an individual override"}`;
    setNumberField("pv-thermal-min", source.thermal_min);
    setNumberField("pv-setpoint", source.setpoint);
    setNumberField("pv-thermal-max", source.thermal_max);
    document.getElementById("pv-thermal-error").textContent = "";
    pvThermalModal.classList.remove("hidden");
    window.setTimeout(() => document.getElementById("pv-setpoint").focus(), 0);
  }

  function closePvThermalEditor() {
    if (pvThermalModal) pvThermalModal.classList.add("hidden");
    state.pvThermalEditor = null;
  }

  async function savePvThermalEditor() {
    const editor = state.pvThermalEditor;
    if (!editor) return;
    const operationMode = currentOperationMode(editor.selectionKey);
    const setpoint = pvThermalInputValue("pv-setpoint");
    const thermalMin = pvThermalInputValue("pv-thermal-min");
    const thermalMax = pvThermalInputValue("pv-thermal-max");
    const error = document.getElementById("pv-thermal-error");
    if (setpoint === null) {
      error.textContent = "Setpoint must be numeric. Use RESET TO GRAPH DEFAULT to remove the individual reference.";
      return;
    }
    if ((thermalMin === null) !== (thermalMax === null)) {
      error.textContent = "TR Min and TR Max must both be configured or both left empty.";
      return;
    }
    if (thermalMin !== null && !(thermalMin < setpoint && setpoint < thermalMax)) {
      error.textContent = "Colour Range must satisfy: TR Min < Setpoint < TR Max.";
      return;
    }
    if (operationMode === "mode_1") {
      const graphLimits = (state.settings.limits && state.settings.limits[editor.selectionKey]) || {};
      const conflicts = configuredAlarmConflicts(setpoint, graphLimits);
      if (conflicts.length) {
        error.textContent = setpointBlockedMessage(conflicts);
        return;
      }
    }

    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        selection: editor.selectionKey,
        pvname: editor.pvname,
        pv_thermal: { thermal_min: thermalMin, setpoint, thermal_max: thermalMax },
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      error.textContent = data.error || "Unable to save individual PV thermal reference.";
      return;
    }
    state.settings = data;
    refreshChartsAfterPvReferenceChange();
    closePvThermalEditor();
  }

  async function resetPvThermalEditor() {
    const editor = state.pvThermalEditor;
    if (!editor) return;
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: editor.selectionKey, pvname: editor.pvname, clear_pv_thermal: true }),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById("pv-thermal-error").textContent = data.error || "Unable to restore graph defaults.";
      return;
    }
    state.settings = data;
    refreshChartsAfterPvReferenceChange();
    closePvThermalEditor();
  }

  function openPvAlarmEditor(detail) {
    pauseScreenRotation();
    if (!detail || !detail.selectionKey || !detail.pvname || !pvAlarmModal) return;
    const override = pvAlarmOverride(detail.pvname);
    const defaults = graphAlarmDefaults(detail.selectionKey);
    const source = override || defaults;
    state.pvAlarmEditor = { selectionKey: detail.selectionKey, pvname: detail.pvname };

    document.getElementById("pv-alarm-pvname").textContent = detail.pvname;
    document.getElementById("pv-alarm-current").textContent = detail.value === null || detail.value === undefined
      ? "Current reading: OFFLINE"
      : `Current reading: ${Number(detail.value).toFixed(2)} °C`;
    document.getElementById("pv-alarm-mode").textContent = `ALARMS · ${override
      ? "INDIVIDUAL OVERRIDE"
      : "GRAPH DEFAULT · APPLY creates an individual override"}`;
    setNumberField("pv-alarm-setpoint", source.setpoint);
    setNumberField("pv-alarm-major-high", source.major_high);
    setNumberField("pv-alarm-minor-high", source.minor_high);
    setNumberField("pv-alarm-minor-low", source.minor_low);
    setNumberField("pv-alarm-major-low", source.major_low);
    document.getElementById("pv-alarm-error").textContent = "";
    pvAlarmModal.classList.remove("hidden");
    window.setTimeout(() => document.getElementById("pv-alarm-setpoint").focus(), 0);
  }

  function closePvAlarmEditor() {
    if (pvAlarmModal) pvAlarmModal.classList.add("hidden");
    state.pvAlarmEditor = null;
  }

  function individualAlarmValues() {
    return {
      setpoint: pvThermalInputValue("pv-alarm-setpoint"),
      major_high: pvThermalInputValue("pv-alarm-major-high"),
      minor_high: pvThermalInputValue("pv-alarm-minor-high"),
      minor_low: pvThermalInputValue("pv-alarm-minor-low"),
      major_low: pvThermalInputValue("pv-alarm-major-low"),
    };
  }

  function individualAlarmValidation(values) {
    if (values.setpoint === null) return "Setpoint must be numeric. Use RESET TO GRAPH DEFAULT to remove the individual reference.";
    const ordered = [
      ["LOLO", values.major_low], ["LO", values.minor_low],
      ["HI", values.minor_high], ["HIHI", values.major_high],
    ].filter(([, value]) => value !== null);
    for (let index = 0; index < ordered.length - 1; index += 1) {
      if (!(ordered[index][1] < ordered[index + 1][1])) {
        return `${ordered[index][0]} must be lower than ${ordered[index + 1][0]}.`;
      }
    }
    const conflicts = configuredAlarmConflicts(values.setpoint, values);
    return conflicts.length ? setpointBlockedMessage(conflicts) : "";
  }

  async function savePvAlarmEditor() {
    const editor = state.pvAlarmEditor;
    if (!editor) return;
    const values = individualAlarmValues();
    const error = document.getElementById("pv-alarm-error");
    const validationError = individualAlarmValidation(values);
    if (validationError) {
      error.textContent = validationError;
      return;
    }
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        selection: editor.selectionKey,
        pvname: editor.pvname,
        pv_alarms: values,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      error.textContent = data.error || "Unable to save individual PV alarm reference.";
      return;
    }
    state.settings = data;
    refreshChartsAfterPvReferenceChange();
    closePvAlarmEditor();
  }

  async function resetPvAlarmEditor() {
    const editor = state.pvAlarmEditor;
    if (!editor) return;
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: editor.selectionKey, pvname: editor.pvname, clear_pv_alarms: true }),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById("pv-alarm-error").textContent = data.error || "Unable to restore graph defaults.";
      return;
    }
    state.settings = data;
    refreshChartsAfterPvReferenceChange();
    closePvAlarmEditor();
  }

  function openPvModeEditor(detail) {
    if (!detail || !detail.selectionKey) return;
    if (currentOperationMode(detail.selectionKey) === "mode_1") openPvAlarmEditor(detail);
    else openPvThermalEditor(detail);
  }

  function openScaleEditor(detail) {
    pauseScreenRotation();
    if (!detail || !detail.selectionKey) return;
    state.scaleEditorKey = detail.selectionKey;
    const scaleModal = document.getElementById("scale-modal");
    document.getElementById("scale-target-name").textContent = selectionTitle(detail.selectionKey);
    const minInput = document.getElementById("scale-min");
    const maxInput = document.getElementById("scale-max");
    minInput.value = detail.configuredMin === null || detail.configuredMin === undefined
      ? detail.currentMin
      : detail.configuredMin;
    maxInput.value = detail.configuredMax === null || detail.configuredMax === undefined
      ? detail.currentMax
      : detail.configuredMax;
    const auto = detail.configuredMin === null && detail.configuredMax === null;
    document.getElementById("scale-mode").textContent = auto
      ? `AUTO · current range ${Number(detail.currentMin).toFixed(1)} to ${Number(detail.currentMax).toFixed(1)} °C`
      : "MANUAL · stored as Bot / Top";
    document.getElementById("scale-error").textContent = "";
    scaleModal.classList.remove("hidden");
    window.setTimeout(() => minInput.focus(), 0);
  }

  function closeScaleEditor() {
    document.getElementById("scale-modal").classList.add("hidden");
    state.scaleEditorKey = null;
  }

  function scaleFieldNumber(id) {
    const raw = document.getElementById(id).value.trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  async function saveScaleEditor(useAuto) {
    const key = state.scaleEditorKey;
    if (!key) return;
    const existing = { ...((state.settings.limits && state.settings.limits[key]) || {}) };
    if (useAuto) {
      existing.bottom_limit = null;
      existing.top_limit = null;
    } else {
      const minValue = scaleFieldNumber("scale-min");
      const maxValue = scaleFieldNumber("scale-max");
      if (minValue === null || maxValue === null) {
        document.getElementById("scale-error").textContent = "Minimum and maximum must both be numeric. Use AUTO to return to dynamic scaling.";
        return;
      }
      if (!(minValue < maxValue)) {
        document.getElementById("scale-error").textContent = "Minimum must be lower than maximum.";
        return;
      }
      existing.bottom_limit = minValue;
      existing.top_limit = maxValue;
    }

    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: key, limits: existing }),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById("scale-error").textContent = data.error || "Unable to save scale.";
      return;
    }
    state.settings = data;
    const chart = state.charts.get(key);
    if (chart) {
      chart.clearVerticalZoom();
      chart.setLimits((state.settings.limits && state.settings.limits[key]) || {});
    }
    updateGlobalMetrics();
    closeScaleEditor();
  }

  async function applyAutoScale(selectionKey) {
    const key = selectionKey;
    if (!key) return;
    const existing = { ...((state.settings.limits && state.settings.limits[key]) || {}) };
    existing.bottom_limit = null;
    existing.top_limit = null;

    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ selection: key, limits: existing }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to enable automatic Y scale.");

    state.settings = data;
    const chart = state.charts.get(key);
    if (chart) {
      chart.clearVerticalZoom();
      chart.setLimits((state.settings.limits && state.settings.limits[key]) || {});
    }
    updateGlobalMetrics();
  }

  function nearestWordFontSize(value) {
    let numeric = Number(value);
    if (!Number.isFinite(numeric)) numeric = 11;
    if (numeric <= 2) numeric *= 11;
    return WORD_FONT_SIZES.reduce((best, candidate) =>
      Math.abs(candidate - numeric) < Math.abs(best - numeric) ? candidate : best, WORD_FONT_SIZES[0]);
  }

  function openHelp(key) {
    pauseScreenRotation();
    const content = HELP_CONTENT[key];
    if (!content || !helpModal) return;
    document.getElementById("help-title").textContent = content.title;
    document.getElementById("help-content").innerHTML = content.html;
    helpModal.classList.remove("hidden");
  }

  function closeHelp() {
    if (helpModal) helpModal.classList.add("hidden");
  }

  function writeLayoutNumericFields(layout) {
    document.getElementById("layout-ui-scale").value = Number(layout.ui_scale).toFixed(2);
    document.getElementById("layout-max-columns").value = String(Math.trunc(Number(layout.max_columns)));
    document.getElementById("layout-panel-min-width").value = String(Math.trunc(Number(layout.panel_min_width)));
    document.getElementById("layout-chart-height").value = String(Math.trunc(Number(layout.chart_height)));
  }

  function refreshLayoutControls() {
    const mode = document.getElementById("layout-mode").value;
    const profileNode = document.getElementById("layout-profile");
    const customFields = document.getElementById("layout-custom-fields");
    const hint = document.getElementById("layout-mode-hint");
    const numericIds = [
      "layout-ui-scale",
      "layout-max-columns",
      "layout-panel-min-width",
      "layout-chart-height",
    ];
    const detected = resolveAutoLayoutProfile();
    const geo = detected.geometry || detectDisplayGeometry();
    const dprText = Number(geo.dpr).toFixed(2).replace(/\.00$/, "");
    document.getElementById("layout-detected").innerHTML =
      `<strong>Detected:</strong> viewport ${geo.viewportW} × ${geo.viewportH} px` +
      ` · screen ≈ ${geo.physicalScreenW} × ${geo.physicalScreenH} px` +
      ` · DPR ${dprText}<br><strong>Automatic layout:</strong> ${escapeHtml(layoutProfileLabel(detected.profile))}`;

    if (mode === "auto") {
      profileNode.disabled = true;
      writeLayoutNumericFields(detected);
      numericIds.forEach((id) => { document.getElementById(id).disabled = true; });
      customFields.classList.add("hidden");
      hint.textContent = "Automatic mode uses the available browser/screen area and is recommended for normal operation.";
      return;
    }

    profileNode.disabled = false;
    const profile = profileNode.value;
    if (LAYOUT_PRESETS[profile]) {
      writeLayoutNumericFields(LAYOUT_PRESETS[profile]);
      numericIds.forEach((id) => { document.getElementById(id).disabled = true; });
      customFields.classList.add("hidden");
      hint.textContent = `Manual profile: ${layoutProfileLabel(profile)}. The preset dimensions are applied automatically.`;
    } else {
      numericIds.forEach((id) => { document.getElementById(id).disabled = false; });
      customFields.classList.remove("hidden");
      hint.textContent = "Custom mode exposes advanced sizing values. Use it only when a standard profile does not fit the installation.";
    }
  }

  function handleLayoutModeChange() {
    const mode = document.getElementById("layout-mode").value;
    const profile = document.getElementById("layout-profile").value;
    const stored = storedLayoutSettings();
    if (mode === "manual" && profile === "custom" && stored.profile === "custom") {
      writeLayoutNumericFields(stored);
    }
    refreshLayoutControls();
  }

  function openDisplaySettings() {
    pauseScreenRotation();
    const storedLayout = storedLayoutSettings();
    document.getElementById("layout-mode").value = storedLayout.mode === "manual" ? "manual" : "auto";
    const storedProfile = storedLayout.profile === "dual_1920x1200" ? "custom" : storedLayout.profile;
    document.getElementById("layout-profile").value = (LAYOUT_PRESETS[storedProfile] || storedProfile === "custom")
      ? storedProfile
      : DEFAULT_LAYOUT.profile;
    writeLayoutNumericFields(storedLayout);
    refreshLayoutControls();
    document.getElementById("display-error").textContent = "";
    displayModal.classList.remove("hidden");
  }

  function closeDisplaySettings() {
    if (displayModal) displayModal.classList.add("hidden");
  }

  function currentOperationMode(selectionKey, source = null) {
    const key = selectionKey || (document.getElementById("settings-target") && document.getElementById("settings-target").value);
    const stored = state.settings && state.settings.operation_modes && key
      ? state.settings.operation_modes[key]
      : null;
    const value = source || stored;
    return OPERATION_MODES[value] ? value : "mode_1";
  }

  function setModeDisabled(root, disabled) {
    if (!root) return;
    root.classList.toggle("mode-inhibited", Boolean(disabled));
    root.querySelectorAll("input, select, button").forEach((control) => { control.disabled = Boolean(disabled); });
  }

  function refreshOperationModeControls() {
    const selector = document.getElementById("operation-mode");
    if (!selector) return;
    const selectionKey = document.getElementById("settings-target")?.value || null;
    const mode = currentOperationMode(selectionKey, selector.value);
    const spec = OPERATION_MODES[mode];
    const hint = document.getElementById("operation-mode-hint");
    if (hint) hint.textContent = spec.hint;

    // Setpoint stays available in both modes. The mode-specific subsystems are
    // mutually exclusive: ALARMS inhibits TR Min/Max; THERMAL inhibits alarms.
    setModeDisabled(document.getElementById("thermal-range-controls"), mode === "mode_1");
    setModeDisabled(document.getElementById("alarm-settings-card"), mode === "mode_2");
  }

  function configuredAlarmConflicts(setpoint, limits) {
    const sp = Number(setpoint);
    if (!Number.isFinite(sp)) return [];
    const lowPairs = [["LOLO", limits && limits.major_low], ["LO", limits && limits.minor_low]];
    const highPairs = [["HI", limits && limits.minor_high], ["HIHI", limits && limits.major_high]];
    const normalize = ([label, raw]) => [label, raw === null || raw === undefined || raw === "" ? null : Number(raw)];
    return [
      ...lowPairs.map(normalize).filter(([, value]) => Number.isFinite(value) && sp < value),
      ...highPairs.map(normalize).filter(([, value]) => Number.isFinite(value) && sp > value),
    ];
  }

  function setpointBlockedMessage(conflicts) {
    if (!conflicts.length) return "";
    const details = conflicts.map(([label, value]) => `${label} ${value} °C`).join(", ");
    return `Setpoint blocked: SP must be >= configured LO/LOLO and <= configured HI/HIHI. Conflict(s): ${details}.`;
  }

  async function loadAudioLibrary() {
    try {
      const response = await fetch("/api/alarm-audio", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load alarm audio library.");
      state.audioLibrary = Array.isArray(data.files) ? data.files : [];
      return state.audioLibrary;
    } catch (err) {
      console.error(err);
      state.audioLibrary = [];
      return [];
    }
  }

  function refreshAlarmAudioSettings(selectionKey) {
    const key = selectionKey || document.getElementById("settings-target")?.value;
    if (!key) return;
    const display = displayForKey(key);
    const source = normalizeAlarmSource(display.alarm_sound);
    const sourceSelect = document.getElementById("alarm-audio-source");
    if (sourceSelect) {
      sourceSelect.innerHTML = alarmSoundOptionsHtml(source);
      sourceSelect.value = source;
    }
    const fallback = document.getElementById("alarm-audio-fallback");
    if (fallback) fallback.value = alarmFallbackForKey(key);
  }

  async function uploadAlarmAudio() {
    const input = document.getElementById("alarm-audio-file");
    const file = input && input.files && input.files[0];
    if (!file) throw new Error("Select an audio file to upload.");
    const form = new FormData();
    form.append("file", file, file.name);
    const response = await fetch("/api/alarm-audio", { method: "POST", body: form });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to upload alarm audio.");
    state.audioLibrary = Array.isArray(data.files) ? data.files : [];
    state.alarmAudioBuffers.delete(file.name);
    const select = document.getElementById("alarm-audio-source");
    if (select) {
      select.innerHTML = alarmSoundOptionsHtml(data.selected || `file:${file.name}`);
      select.value = data.selected || `file:${file.name}`;
    }
    if (input) input.value = "";
    return data.selected;
  }

  function previewAlarmAudioFromSettings() {
    const source = document.getElementById("alarm-audio-source")?.value || "builtin:classic";
    const fallback = document.getElementById("alarm-audio-fallback")?.value || "classic";
    const key = document.getElementById("settings-target")?.value;
    const gain = alarmGainForKey(key);
    armAlarmAudio();
    const schedule = window.setTimeout || ((fn) => fn());
    schedule(() => playAlarmSound(source, 1800, gain, fallback), 0);
  }

  function closePvAliasEditor() {
    if (pvAliasModal) pvAliasModal.classList.add("hidden");
    state.pvAliasEditor = null;
  }

  function openPvAliasEditor(detail) {
    pauseScreenRotation();
    if (!detail || !detail.selectionKey || !detail.pvname || !pvAliasModal) return;
    const selectionKey = detail.selectionKey;
    const pvname = detail.pvname;
    if (!selectionPvNames(selectionKey).includes(pvname)) return;
    const aliases = displayForKey(selectionKey).pv_aliases || {};
    state.pvAliasEditor = { selectionKey, pvname };
    document.getElementById("pv-alias-pvname").textContent = pvname;
    const input = document.getElementById("pv-alias-name");
    input.value = String(aliases[pvname] || "");
    document.getElementById("pv-alias-error").textContent = "";
    pvAliasModal.classList.remove("hidden");
    window.setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  async function savePvAliasEditor(clear = false) {
    const editor = state.pvAliasEditor;
    if (!editor) return;
    const input = document.getElementById("pv-alias-name");
    const alias = clear ? "" : String(input.value || "").trim().slice(0, 120);
    const aliases = { ...(displayForKey(editor.selectionKey).pv_aliases || {}) };
    if (alias) aliases[editor.pvname] = alias;
    else delete aliases[editor.pvname];
    document.getElementById("pv-alias-error").textContent = "";
    try {
      const display = await updateLocalDisplaySetting(editor.selectionKey, { pv_aliases: aliases });
      const savedAliases = display && display.pv_aliases && typeof display.pv_aliases === "object"
        ? display.pv_aliases
        : {};
      if (clear && Object.prototype.hasOwnProperty.call(savedAliases, editor.pvname)) {
        throw new Error("Unable to remove the X-axis alias. The server still reports an alias for this PV.");
      }
      if (clear) input.value = "";
      closePvAliasEditor();
    } catch (err) {
      document.getElementById("pv-alias-error").textContent = String(err && err.message ? err.message : err);
    }
  }

  function openSettings(preferredKey = null) {
    pauseScreenRotation();
    if (!state.activeSelections.length) return;
    const target = document.getElementById("settings-target");
    target.innerHTML = state.activeSelections
      .map((key) => `<option value="${escapeHtml(key)}">${escapeHtml(selectionTitle(key))}</option>`)
      .join("");
    target.value = preferredKey && state.activeSelections.includes(preferredKey)
      ? preferredKey
      : state.activeSelections[0];
    target.onchange = loadSettingsFields;
    const operationMode = document.getElementById("operation-mode");
    operationMode.onchange = refreshOperationModeControls;

    loadSettingsFields();
    loadAudioLibrary().then(() => refreshAlarmAudioSettings()).catch(() => {});
    document.getElementById("settings-error").textContent = "";
    modal.classList.remove("hidden");
  }

  function closeSettings() { modal.classList.add("hidden"); }

  function setNumberField(id, value) {
    document.getElementById(id).value = value === null || value === undefined ? "" : value;
  }

  function loadSettingsFields() {
    const key = document.getElementById("settings-target").value;
    const limits = (state.settings.limits && state.settings.limits[key]) || {};
    document.getElementById("operation-mode").value = currentOperationMode(key);
    setNumberField("setpoint", limits.setpoint);
    setNumberField("thermal-min", limits.thermal_min);
    setNumberField("thermal-max", limits.thermal_max);
    setNumberField("major-low", limits.major_low);
    setNumberField("minor-low", limits.minor_low);
    setNumberField("minor-high", limits.minor_high);
    setNumberField("major-high", limits.major_high);
    setNumberField("bottom-limit", limits.bottom_limit);
    setNumberField("top-limit", limits.top_limit);

    const display = displayForKey(key);
    const isMultiview = state.activeSelections.length > 1;
    const typography = isMultiview ? multiviewDisplayForKey(key) : display;
    document.getElementById("font-family").value = typography.font_family || state.settings.appearance.font_family;
    document.getElementById("x-axis-font-size").value = String(nearestWordFontSize(typography.x_axis_font_size || 11));
    document.getElementById("y-axis-font-size").value = String(nearestWordFontSize(typography.y_axis_font_size || 11));
    const axisFields = new Set(display.axis_pv_fields || ["first", "middle", "last"]);
    document.getElementById("x-field-first").checked = axisFields.has("first");
    document.getElementById("x-field-middle").checked = axisFields.has("middle");
    document.getElementById("x-field-last").checked = axisFields.has("last");
    const gapInput = document.getElementById("x-label-gap");
    const effectiveGap = isMultiview
      ? effectiveDisplayForKey(key).axis_label_gap
      : Math.max(1, Number(display.axis_label_gap) || 1);
    gapInput.value = String(effectiveGap);
    gapInput.disabled = false;
    gapInput.title = isMultiview
      ? "MultiView gap is local to this graph. Automatic default: 5 only above 40 PVs; otherwise 1."
      : "";
    refreshAlarmAudioSettings(key);
    refreshOperationModeControls();
  }

  function fieldNumber(id) {
    const raw = document.getElementById(id).value.trim();
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }

  async function saveSettings() {
    const selection = document.getElementById("settings-target").value;
    const operationMode = currentOperationMode(selection, document.getElementById("operation-mode").value);
    const isMultiview = state.activeSelections.length > 1;
    const displayPatch = {
      axis_pv_fields: [
        document.getElementById("x-field-first").checked ? "first" : null,
        document.getElementById("x-field-middle").checked ? "middle" : null,
        document.getElementById("x-field-last").checked ? "last" : null,
      ].filter(Boolean),
      alarm_sound: normalizeAlarmSource(document.getElementById("alarm-audio-source").value),
      alarm_fallback: document.getElementById("alarm-audio-fallback").value,
    };
    if (!isMultiview) {
      displayPatch.font_family = document.getElementById("font-family").value;
      displayPatch.x_axis_font_size = Number(document.getElementById("x-axis-font-size").value);
      displayPatch.y_axis_font_size = Number(document.getElementById("y-axis-font-size").value);
      displayPatch.axis_label_gap = Math.max(1, Math.trunc(Number(document.getElementById("x-label-gap").value) || 1));
    }
    const payload = {
      selection,
      operation_mode: operationMode,
      limits: {
        setpoint: fieldNumber("setpoint"),
        thermal_min: fieldNumber("thermal-min"),
        thermal_max: fieldNumber("thermal-max"),
        major_low: fieldNumber("major-low"),
        minor_low: fieldNumber("minor-low"),
        minor_high: fieldNumber("minor-high"),
        major_high: fieldNumber("major-high"),
        bottom_limit: fieldNumber("bottom-limit"),
        top_limit: fieldNumber("top-limit"),
      },
      display: displayPatch,
      multiview_display: isMultiview ? {
        font_family: document.getElementById("font-family").value,
        x_axis_font_size: Number(document.getElementById("x-axis-font-size").value),
        y_axis_font_size: Number(document.getElementById("y-axis-font-size").value),
        axis_label_gap: Math.max(1, Math.trunc(Number(document.getElementById("x-label-gap").value) || 1)),
      } : undefined,
    };
    if (!payload.display.axis_pv_fields.length) {
      document.getElementById("settings-error").textContent = "Select at least one PV field for the X-axis labels.";
      return;
    }
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById("settings-error").textContent = data.error || "Unable to save settings.";
      return;
    }
    state.settings = data;
    applyAppearance();
    for (const [key, chart] of state.charts) {
      chart.setDisplay(effectiveDisplayForKey(key));
      chart.clearVerticalZoom();
      chart.setLimits((state.settings.limits && state.settings.limits[key]) || {});
      if (typeof chart.setOperationMode === "function") chart.setOperationMode(currentOperationMode(key));
      if (typeof chart.setPvThermalOverrides === "function") chart.setPvThermalOverrides(state.settings.pv_thermal || {});
      if (typeof chart.setPvAlarmOverrides === "function") chart.setPvAlarmOverrides(state.settings.pv_alarms || {});
    }
    syncOperationModeDecorations();
    updateGlobalMetrics();
    closeSettings();
  }

  async function saveDisplaySettings(closeAfter = true) {
    const mode = document.getElementById("layout-mode").value;
    const profile = document.getElementById("layout-profile").value;
    const preset = mode === "manual" ? LAYOUT_PRESETS[profile] : null;
    const requestedLayout = preset
      ? { mode, profile, ...preset }
      : {
          mode,
          profile,
          ui_scale: Number(document.getElementById("layout-ui-scale").value),
          max_columns: Number(document.getElementById("layout-max-columns").value),
          panel_min_width: Number(document.getElementById("layout-panel-min-width").value),
          chart_height: Number(document.getElementById("layout-chart-height").value),
        };
    const payload = { layout: requestedLayout };
    const response = await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      document.getElementById("display-error").textContent = data.error || "Unable to save display settings.";
      return false;
    }
    state.settings = data;
    // Two reflows are intentional: the first removes the previous profile and
    // applies the new canonical settings; the second measures the resulting DOM
    // before ECharts resizes. This makes profile reversal deterministic.
    applyLayoutSettings();
    requestAnimationFrame(() => {
      applyLayoutSettings();
      requestAnimationFrame(() => {
        applyLayoutSettings();
        for (const chart of state.charts.values()) chart.resize();
      });
    });
    if (closeAfter) closeDisplaySettings();
    return true;
  }


  function clearSettingsFields(ids) {
    for (const id of ids) {
      const node = document.getElementById(id);
      if (node) node.value = "";
    }
    document.getElementById("settings-error").textContent = "";
  }

  function clearChartEditFields() {
    // Reset only local graph typography; PV-field composition and gap remain
    // local to the selected graph and are intentionally preserved.
    document.getElementById("font-family").value = "Arial, Helvetica, sans-serif";
    document.getElementById("x-axis-font-size").value = "11";
    document.getElementById("y-axis-font-size").value = "11";
    document.getElementById("settings-error").textContent = "";
  }

  async function autoScaleFromSettings() {
    const key = document.getElementById("settings-target").value;
    if (!key) return;
    await applyAutoScale(key);
    setNumberField("bottom-limit", null);
    setNumberField("top-limit", null);
    document.getElementById("settings-error").textContent = "";
  }

  function modalShortcutAction(event) {
    if (!event) return null;
    const key = String(event.key || "");
    if (key === "Escape" || (event.altKey && key.toUpperCase() === "F4")) return "close";
    if (key === "Enter" && !event.altKey && !event.ctrlKey && !event.metaKey) return "apply";
    return null;
  }

  function handleModalKeyboardShortcut(event) {
    const action = modalShortcutAction(event);
    if (!action) return;
    if (rotationModalOpen()) { if (action === "close") {event.preventDefault(); closeRotationSettings();} return; }

    const scaleModal = document.getElementById("scale-modal");
    const globalMultiviewOpen = globalMultiviewModal && !globalMultiviewModal.classList.contains("hidden");
    const helpOpen = helpModal && !helpModal.classList.contains("hidden");
    const pvThermalOpen = pvThermalModal && !pvThermalModal.classList.contains("hidden");
    const pvAlarmOpen = pvAlarmModal && !pvAlarmModal.classList.contains("hidden");
    const pvAliasOpen = pvAliasModal && !pvAliasModal.classList.contains("hidden");
    const scaleOpen = scaleModal && !scaleModal.classList.contains("hidden");
    const displayOpen = displayModal && !displayModal.classList.contains("hidden");
    const settingsOpen = modal && !modal.classList.contains("hidden");
    if (!globalMultiviewOpen && !helpOpen && !pvThermalOpen && !pvAlarmOpen && !pvAliasOpen && !scaleOpen && !displayOpen && !settingsOpen) return;

    if (helpOpen) {
      if (action === "close") {
        event.preventDefault();
        closeHelp();
      }
      return;
    }

    if (action === "close") {
      event.preventDefault();
      if (globalMultiviewOpen) closeGlobalMultiview();
      else if (pvThermalOpen) closePvThermalEditor();
      else if (pvAlarmOpen) closePvAlarmEditor();
      else if (pvAliasOpen) closePvAliasEditor();
      else if (scaleOpen) closeScaleEditor();
      else if (displayOpen) closeDisplaySettings();
      else if (settingsOpen) closeSettings();
      return;
    }

    const tag = event.target && event.target.tagName ? event.target.tagName.toUpperCase() : "";
    if (tag === "BUTTON" || tag === "A") return;
    event.preventDefault();
    if (globalMultiviewOpen) {
      applyGlobalMultiview();
    } else if (pvThermalOpen) {
      savePvThermalEditor().catch((err) => {
        document.getElementById("pv-thermal-error").textContent = String(err);
      });
    } else if (pvAlarmOpen) {
      savePvAlarmEditor().catch((err) => {
        document.getElementById("pv-alarm-error").textContent = String(err);
      });
    } else if (pvAliasOpen) {
      savePvAliasEditor(false);
    } else if (scaleOpen) {
      saveScaleEditor(false).catch((err) => {
        document.getElementById("scale-error").textContent = String(err);
      });
    } else if (displayOpen) {
      saveDisplaySettings().catch((err) => {
        document.getElementById("display-error").textContent = String(err);
      });
    } else if (settingsOpen) {
      saveSettings().catch((err) => {
        document.getElementById("settings-error").textContent = String(err);
      });
    }
  }

  function bindStaticActions() {
    // SiriusTemp desktop shortcut installer
    const installModal =
        document.getElementById("install-app-modal");

    if (installModal) {

      let installPreviousFocus = null;

      const closeInstallModal = () => {

        installModal.classList.add("hidden");

        if (installPreviousFocus &&
            installPreviousFocus.isConnected) {
          installPreviousFocus.focus();
        }

      };

      document.addEventListener("click", (event) => {

        const target = event.target;

        if (!(target instanceof Element)) return;

        const openButton = target.closest(
          '[data-action="install-app"]'
        );

        if (openButton) {

          installPreviousFocus = openButton;

          installModal.classList.remove("hidden");

          const closeButton =
            installModal.querySelector(".install-app-close");

          if (closeButton) closeButton.focus();

          return;
        }

        if (target.closest(
            '[data-action="close-install-app"]'
        )) {
          closeInstallModal();
        }

      });

      document.addEventListener("keydown", (event) => {

        if (installModal.classList.contains("hidden")) {
          return;
        }

        if (event.key === "Escape") {

          event.preventDefault();
          event.stopImmediatePropagation();

          closeInstallModal();

          return;
        }

        if (event.key === "Tab") {

          const items = installModal.querySelectorAll(
            "button:not([disabled]), a[href]"
          );

          if (!items.length) return;

          const first = items[0];
          const last = items[items.length - 1];

          if (event.shiftKey &&
              document.activeElement === first) {

            event.preventDefault();
            last.focus();

          } else if (!event.shiftKey &&
                     document.activeElement === last) {

            event.preventDefault();
            first.focus();

          }

        }

      }, true);

    }


    bindRotationActions();
    // Browsers require a user gesture before Web Audio can start. Arm the
    // context silently on the first operator interaction; alarm tones can then
    // play immediately when a new ALARM state is registered.
    document.addEventListener("pointerdown", armAlarmAudio, { capture: true, once: true });
    document.addEventListener("keydown", armAlarmAudio, { capture: true, once: true });
    if (globalMultiviewModal) {
      $$('[data-action="close-global-multiview"]', globalMultiviewModal).forEach((node) => node.addEventListener("click", closeGlobalMultiview));
      const search = document.getElementById("global-multiview-search");
      if (search) search.addEventListener("input", renderGlobalMultiviewList);
      const clear = document.getElementById("global-multiview-clear");
      if (clear) clear.addEventListener("click", clearGlobalMultiviewSelection);
      const open = document.getElementById("global-multiview-open");
      if (open) open.addEventListener("click", applyGlobalMultiview);
      globalMultiviewModal.addEventListener("change", (event) => {
        const node = event.target;
        if (!node || !node.matches) return;
        if (node.matches('[data-global-multi-key]')) {
          const key = node.dataset.globalMultiKey;
          if (node.checked) state.globalMultiDraft.add(key);
          else state.globalMultiDraft.delete(key);
          updateGlobalMultiviewSummary();
          return;
        }
        if (node.matches('[data-global-multi-system]')) {
          const system = node.dataset.globalMultiSystem;
          for (const item of allMonitorableSelections().filter((entry) => entry.system === system)) {
            if (node.checked) state.globalMultiDraft.add(item.key);
            else state.globalMultiDraft.delete(item.key);
          }
          renderGlobalMultiviewList();
        }
      });
    }
    view.addEventListener("temperature-bar-hover", (event) => {
      const activeKey = event && event.detail ? event.detail.selectionKey : null;
      for (const [key, chart] of state.charts) {
        if (key !== activeKey && chart && typeof chart.clearHoverHighlight === "function") chart.clearHoverHighlight();
      }
    });
    $$('[data-action="close-settings"]', modal).forEach((node) => node.addEventListener("click", closeSettings));
    $$('[data-action="close-display"]', displayModal).forEach((node) => node.addEventListener("click", closeDisplaySettings));
    document.getElementById("layout-mode").addEventListener("change", handleLayoutModeChange);
    document.getElementById("layout-profile").addEventListener("change", refreshLayoutControls);
    $$("[data-help]", modal).forEach((node) => node.addEventListener("click", () => openHelp(node.dataset.help)));
    $$("[data-help]", displayModal).forEach((node) => node.addEventListener("click", () => openHelp(node.dataset.help)));
    view.addEventListener("click", (event) => {
      if (!event.target || !event.target.closest) return;
      const displayButton = event.target.closest('[data-action="display"]');
      if (displayButton) { openDisplaySettings(); return; }
      const globalAudioButton = event.target.closest('[data-action="toggle-global-audio"]');
      if (globalAudioButton) { toggleGlobalAudio(); return; }
      const logMenuButton = event.target.closest('[data-action="toggle-log-menu"]');
      if (logMenuButton) { toggleLogDownloadMenu(logMenuButton); return; }
      const logButton = event.target.closest('[data-action="download-log"]');
      if (logButton) {
        downloadLogFile("events", logButton.dataset.format || "csv", logButton);
        return;
      }
      const problemLogButton = event.target.closest('[data-action="download-problem-log"]');
      if (problemLogButton) {
        downloadLogFile("sensor-faults", problemLogButton.dataset.format || "csv", problemLogButton);
        return;
      }
      if (!event.target.closest('.panel-header-actions')) closePanelControlMenus();
      if (!event.target.closest('.log-download-menu')) closeLogDownloadMenus();
    });
    view.addEventListener("input", (event) => {
      const slider = event.target && event.target.closest ? event.target.closest('[data-action="alarm-volume"]') : null;
      if (!slider) return;
      const control = slider.closest('.audio-volume-control');
      const key = slider.dataset.key || (control && control.dataset.audioKey);
      if (key) queueAlarmVolumeSave(key, slider.value, control);
    });
    view.addEventListener("wheel", (event) => {
      const control = event.target && event.target.closest ? event.target.closest('.audio-volume-control') : null;
      if (!control || !control.querySelector('[data-action="alarm-volume"]')) return;
      event.preventDefault();
      adjustAlarmVolume(control, event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    view.addEventListener("keydown", (event) => {
      if (!["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft"].includes(event.key)) return;
      const control = event.target && event.target.closest ? event.target.closest('.audio-volume-control') : null;
      if (!control || !control.querySelector('[data-action="alarm-volume"]')) return;
      event.preventDefault();
      adjustAlarmVolume(control, (event.key === "ArrowUp" || event.key === "ArrowRight") ? 1 : -1);
    });
    const audioUpload = document.getElementById("alarm-audio-upload");
    if (audioUpload) audioUpload.addEventListener("click", () => {
      uploadAlarmAudio().catch((err) => { document.getElementById("settings-error").textContent = String(err); });
    });
    const audioPreview = document.getElementById("alarm-audio-preview");
    if (audioPreview) audioPreview.addEventListener("click", previewAlarmAudioFromSettings);
    const clearThermal = $('[data-action="clear-thermal"]', modal);
    if (clearThermal) clearThermal.addEventListener("click", () => {
      const selection = document.getElementById("settings-target").value;
      const mode = currentOperationMode(selection, document.getElementById("operation-mode").value);
      // In ALARMS, TR is dormant and must remain preserved; CLEAR affects only
      // the shared Setpoint. THERMAL clears the complete active thermal reference.
      clearSettingsFields(mode === "mode_1" ? ["setpoint"] : ["setpoint", "thermal-min", "thermal-max"]);
    });
    const clearAlarms = $('[data-action="clear-alarms"]', modal);
    if (clearAlarms) clearAlarms.addEventListener("click", () => clearSettingsFields(["major-high", "minor-high", "minor-low", "major-low"]));
    const clearChartEdit = $('[data-action="clear-chart-edit"]', modal);
    if (clearChartEdit) clearChartEdit.addEventListener("click", clearChartEditFields);
    const settingsAutoScale = $('[data-action="settings-auto-scale"]', modal);
    if (settingsAutoScale) settingsAutoScale.addEventListener("click", () => {
      autoScaleFromSettings().catch((err) => {
        document.getElementById("settings-error").textContent = String(err);
      });
    });
    if (helpModal) {
      $$('[data-action="close-help"]', helpModal).forEach((node) => node.addEventListener("click", closeHelp));
    }
    const scaleModal = document.getElementById("scale-modal");
    $$('[data-action="close-scale"]', scaleModal).forEach((node) => node.addEventListener("click", closeScaleEditor));
    if (pvThermalModal) {
      $$('[data-action="close-pv-thermal"]', pvThermalModal).forEach((node) => node.addEventListener("click", closePvThermalEditor));
      document.getElementById("pv-thermal-apply").addEventListener("click", () => {
        savePvThermalEditor().catch((err) => {
          document.getElementById("pv-thermal-error").textContent = String(err);
        });
      });
      document.getElementById("pv-thermal-reset").addEventListener("click", () => {
        resetPvThermalEditor().catch((err) => {
          document.getElementById("pv-thermal-error").textContent = String(err);
        });
      });
    }
    if (pvAliasModal) {
      $$('[data-action="close-pv-alias"]', pvAliasModal).forEach((node) => node.addEventListener("click", closePvAliasEditor));
      document.getElementById("pv-alias-save").addEventListener("click", () => savePvAliasEditor(false));
      document.getElementById("pv-alias-clear").addEventListener("click", () => savePvAliasEditor(true));
    }
    if (pvAlarmModal) {
      $$('[data-action="close-pv-alarm"]', pvAlarmModal).forEach((node) => node.addEventListener("click", closePvAlarmEditor));
      document.getElementById("pv-alarm-apply").addEventListener("click", () => {
        savePvAlarmEditor().catch((err) => {
          document.getElementById("pv-alarm-error").textContent = String(err);
        });
      });
      document.getElementById("pv-alarm-reset").addEventListener("click", () => {
        resetPvAlarmEditor().catch((err) => {
          document.getElementById("pv-alarm-error").textContent = String(err);
        });
      });
    }
    document.getElementById("scale-apply").addEventListener("click", () => {
      saveScaleEditor(false).catch((err) => {
        document.getElementById("scale-error").textContent = String(err);
      });
    });
    document.getElementById("scale-auto").addEventListener("click", () => {
      saveScaleEditor(true).catch((err) => {
        document.getElementById("scale-error").textContent = String(err);
      });
    });
    view.addEventListener("temperature-pv-config-request", (event) => openPvModeEditor(event.detail));
    view.addEventListener("temperature-pv-alias-request", (event) => openPvAliasEditor(event.detail));
    view.addEventListener("temperature-scale-request", (event) => openScaleEditor(event.detail));
    view.addEventListener("temperature-scale-auto-request", (event) => {
      applyAutoScale(event.detail && event.detail.selectionKey).catch((err) => {
        console.error("Auto Y scale failed", err);
      });
    });
    document.getElementById("settings-apply").addEventListener("click", () => {
      saveSettings().catch((err) => {
        document.getElementById("settings-error").textContent = String(err);
      });
    });
    document.getElementById("display-apply").addEventListener("click", () => {
      saveDisplaySettings().catch((err) => {
        document.getElementById("display-error").textContent = String(err);
      });
    });
    document.addEventListener("keydown", handleModalKeyboardShortcut);
  }

  function showFatal(error) {
    fatal.textContent = `Unable to start SiriusTemp.\n\n${error}`;
    fatal.classList.remove("hidden");
  }

  async function boot() {
    if (!window.echarts || !window.TempCharts) {
      throw new Error("ECharts vendor file is missing. Run: python3 scripts/fetch_vendor.py");
    }
    const [configResponse, settingsResponse] = await Promise.all([
      fetch("/api/config", { cache: "no-store" }),
      fetch("/api/settings", { cache: "no-store" }),
    ]);
    if (!configResponse.ok || !settingsResponse.ok) throw new Error("Backend configuration request failed.");
    state.config = await configResponse.json();
    state.settings = await settingsResponse.json();
    state.initialDisplayGeometry = detectDisplayGeometry();
    bindStaticActions();
    bindLayoutResize();
    applyAppearance();
    applyLayoutSettings();
    if (!restoreViewState()) renderHome();
    connectSocket();
  }

  window.TempAppDebug = {
    createScreenRotation, validRotationSeconds, rotationSkipIcon, rotationPauseIcon, monitorModeIcon,
    planMonitorPanels,
    planPanelItems,
    calculateMultiviewFitScale,
    calculateMultiviewFit,
    fitDensityClass,
    fitRowPattern,
    balancedFitPanelPlan,
    applyFitManualOverrides,
    calculateBalancedMultiviewFit,
    minimumFitSpanTracks,
    selectionPvCount,
    selectionPvNames,
    displayForKey,
    multiviewDisplayForKey,
    effectiveDisplayForKey,
    collectMonitorableSelections,
    multiViewSummary,
    monitorTitleForSelections,
    resolveAutoLayoutProfile,
    detectDisplayGeometry,
    effectiveLayoutSettings,
    LAYOUT_PRESETS,
    modalShortcutAction,
    typographyScalesForLayout,
    allActiveGraphsThermal,
    statusDecorationsVisibleForModes,
    armAlarmAudio,
    playAlarmBeep,
    playAlarmSound,
    panelLocalControlsHtml,
    localAudioButtonHtml,
    globalAudioButtonHtml,
    logDownloadMenuHtml,
    alarmSoundOptionsHtml,
    normalizeAlarmSource,
  };
  if (!window.__TEMP_DASH_SKIP_BOOT__) boot().catch(showFatal);
})();
