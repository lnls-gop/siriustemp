(function () {
  "use strict";

  const COLORS = {
    normal: "#2daf35",
    negative: "#5b8fb9",
    low: "#26c6da",
    lolo: "#2979ff",
    warning: "#f0c62f",
    alarm: "#ff1744",
    offline: "#6f7782",
    grid: "#50555e",
    text: "#f4f6f8",
    muted: "#aeb5bf",
    plot: "#252a32",
    zero: "#9aa0a8",
  };

  // Thermal palette is intentionally independent from alarm classification.
  // Alarm thresholds continue to drive counters/registration and reference
  // lines. Bar colours are activated only when the operator configures a
  // complete Thermal Range (Min/Max) around the Setpoint.
  const THERMAL_COLORS = {
    extremeCold: "#0d47a1", // dark blue
    veryCold: "#26c6da",    // cyan
    cold: "#2daf35",        // green
    normal: "#8bc34a",      // light green
    warm: "#f0c62f",        // yellow
    veryHot: "#fb8c00",     // orange
    extremeHot: "#ff1744",  // red
  };

  // IMPORTANT: Number(null) and Number("") are both 0 in JavaScript. Alarm
  // settings intentionally use null for "not configured", so those values
  // must be rejected before numeric conversion. Otherwise every positive PV is
  // classified as HIHI >= 0 and null Top/Bot limits collapse the axis to 0..10.
  function finiteNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "boolean") return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
  }

  function axisDisplayNumber(value) {
    const num = finiteNumber(value);
    if (num === null) return "";
    if (Math.abs(num - Math.round(num)) < 1e-9) return String(Math.round(num));
    // Axis ticks must remain readable after deep vertical zoom. Never expose
    // floating-point tails; display at most three decimal places.
    return num.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  }

  function truncateDecimals(value, places = 2) {
    const num = finiteNumber(value);
    if (num === null) return null;
    const factor = Math.pow(10, places);
    // EPSILON only compensates binary floating-point representation at an exact
    // decimal boundary; Math.trunc still performs truncation toward zero.
    const corrected = num + Math.sign(num || 1) * Number.EPSILON;
    const truncated = Math.trunc(corrected * factor) / factor;
    return Object.is(truncated, -0) ? 0 : truncated;
  }

  function temperatureText(sample) {
    if (!sample || !sample.connected) return null;
    if (typeof sample.value_text === "string" && /^-?\d+(?:\.\d{2})$/.test(sample.value_text)) {
      return sample.value_text;
    }
    const value = truncateDecimals(sample.value, 2);
    return value === null ? null : value.toFixed(2);
  }

  function effectiveAlarmLimits(limits) {
    // Setpoint never suppresses alarm thresholds. In ALARMS mode validation
    // requires SP to remain inside the configured low/high alarm band.
    return { ...(limits || {}) };
  }

  function limitsForOperationMode(limits, operationMode) {
    const source = { ...(limits || {}) };
    const mode = operationMode === "mode_2" ? "mode_2" : "mode_1";
    // The two operating modes are intentionally exclusive at runtime.
    // Stored values from the inactive subsystem are preserved in settings, but
    // are removed from the effective limits before classification/colouring.
    if (mode === "mode_1") {
      source.thermal_min = null;
      source.thermal_max = null;
    } else {
      source.major_low = null;
      source.minor_low = null;
      source.minor_high = null;
      source.major_high = null;
    }
    return source;
  }

  function classify(sample, limits) {
    if (!sample || !sample.connected) return "offline";
    const value = finiteNumber(sample.value);
    if (value === null) return "offline";
    limits = effectiveAlarmLimits(limits || {});
    const hiHi = finiteNumber(limits.major_high);
    const high = finiteNumber(limits.minor_high);
    const low = finiteNumber(limits.minor_low);
    const loLo = finiteNumber(limits.major_low);

    // Dashboard alarm state is based only on active dashboard limits. EPICS
    // severity is retained in the sample as information, but is not used here.
    if (hiHi !== null && value >= hiHi) return "alarm";
    if (loLo !== null && value <= loLo) return "lolo";
    if (high !== null && value >= high) return "warning";
    if (low !== null && value <= low) return "low";
    if (value < 0) return "negative";
    return "normal";
  }

  function classifyForOperationMode(sample, limits, operationMode) {
    const mode = operationMode === "mode_2" ? "mode_2" : "mode_1";
    if (mode === "mode_1") return classify(sample, limits);
    if (!sample || !sample.connected) return "offline";
    const value = finiteNumber(sample.value);
    if (value === null) return "offline";
    const thermalMin = finiteNumber(limits && limits.thermal_min);
    const thermalMax = finiteNumber(limits && limits.thermal_max);
    // THERMAL has only ONLINE / ALARM / OFFLINE semantics. A missing or
    // incomplete TR leaves a connected PV online; only a configured TR can
    // register an alarm. Bounds are exclusive exactly as requested: < Min or > Max.
    if (thermalMin !== null && thermalMax !== null && thermalMin < thermalMax) {
      if (value < thermalMin || value > thermalMax) return "alarm";
    }
    return "normal";
  }

  const THERMAL_MATRIX_STEPS = 301;

  function hexToRgb(hex) {
    const value = String(hex || "").replace("#", "");
    if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
    return {
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16),
    };
  }

  function rgbToHex(rgb) {
    const channel = (value) => Math.max(0, Math.min(255, Math.round(value)))
      .toString(16).padStart(2, "0");
    return `#${channel(rgb.r)}${channel(rgb.g)}${channel(rgb.b)}`;
  }

  function interpolateHex(left, right, t) {
    const a = hexToRgb(left);
    const b = hexToRgb(right);
    const ratio = Math.max(0, Math.min(1, Number(t) || 0));
    if (!a || !b) return THERMAL_COLORS.normal;
    return rgbToHex({
      r: a.r + (b.r - a.r) * ratio,
      g: a.g + (b.g - a.g) * ratio,
      b: a.b + (b.b - a.b) * ratio,
    });
  }

  function relativeLuminance(hex) {
    const rgb = hexToRgb(hex);
    if (!rgb) return 0;
    const channel = (value) => {
      const srgb = value / 255;
      return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
  }

  function readableLabelStyle(fillColor) {
    const luminance = relativeLuminance(fillColor);
    if (luminance >= 0.50) {
      return {
        color: "#0f1720",
        textBorderColor: "rgba(255,255,255,0.68)",
        textBorderWidth: 1.2,
      };
    }
    return {
      color: "#ffffff",
      textBorderColor: "rgba(15,23,32,0.68)",
      textBorderWidth: 1.2,
    };
  }

  function buildThermalMatrix(anchors, steps = THERMAL_MATRIX_STEPS) {
    const count = Math.max(4, Number(steps) || THERMAL_MATRIX_STEPS);
    const last = count - 1;
    const segments = anchors.length - 1;
    const matrix = [];
    for (let index = 0; index < count; index += 1) {
      const position = index / last;
      const scaled = position * segments;
      const segment = Math.min(segments - 1, Math.floor(scaled));
      const local = segment === segments - 1 && position === 1 ? 1 : scaled - segment;
      matrix.push(interpolateHex(anchors[segment], anchors[segment + 1], local));
    }
    return Object.freeze(matrix);
  }

  // The matrix is intentionally dense enough to make adjacent temperature
  // values transition through subtle shades rather than discrete colour jumps.
  // 301 entries means each of the three colour segments has exactly 100
  // interpolation intervals, so the original base colours remain exact at
  // 0%, 33.33%, 66.67% and 100% of each side of the thermal range.
  const THERMAL_COLOR_MATRIX = Object.freeze({
    cold: buildThermalMatrix([
      THERMAL_COLORS.normal,
      THERMAL_COLORS.cold,
      THERMAL_COLORS.veryCold,
      THERMAL_COLORS.extremeCold,
    ]),
    hot: buildThermalMatrix([
      THERMAL_COLORS.normal,
      THERMAL_COLORS.warm,
      THERMAL_COLORS.veryHot,
      THERMAL_COLORS.extremeHot,
    ]),
  });

  function matrixColor(matrix, ratio) {
    const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
    const index = Math.round(clamped * (matrix.length - 1));
    return matrix[index];
  }


  function effectiveAlarmPvLimits(baseLimits, override) {
    const base = { ...(baseLimits || {}) };
    if (!override) return base;
    const values = {
      setpoint: finiteNumber(override.setpoint),
      major_low: finiteNumber(override.major_low),
      minor_low: finiteNumber(override.minor_low),
      minor_high: finiteNumber(override.minor_high),
      major_high: finiteNumber(override.major_high),
    };
    return {
      ...base,
      ...values,
      // ALARMS never uses a stored Colour Range, including dormant graph/PV TR values.
      thermal_min: null,
      thermal_max: null,
    };
  }

  function effectiveThermalLimits(baseLimits, override, operationMode = "mode_2") {
    const base = baseLimits || {};
    if (!override) return base;
    const setpoint = finiteNumber(override.setpoint);
    const thermalMin = finiteNumber(override.thermal_min);
    const thermalMax = finiteNumber(override.thermal_max);
    if (setpoint === null) return base;
    if ((thermalMin === null) !== (thermalMax === null)) return base;
    if (thermalMin !== null && !(thermalMin < setpoint && setpoint < thermalMax)) return base;
    // Null TR values are meaningful for a PV override: they explicitly disable
    // the graph-level Colour Range for that PV while keeping its own Setpoint.
    return { ...base, thermal_min: thermalMin, setpoint, thermal_max: thermalMax };
  }

  function thermalColor(sample, limits) {
    if (!sample || !sample.connected) return COLORS.offline;
    const value = finiteNumber(sample.value);
    if (value === null) return COLORS.offline;

    limits = limits || {};
    const setpoint = finiteNumber(limits.setpoint);
    const thermalMin = finiteNumber(limits.thermal_min);
    const thermalMax = finiteNumber(limits.thermal_max);

    // A complete Colour Range has priority. Without it, configured alarm
    // thresholds provide the bar colours (HIHI/HI/LO/LOLO).
    if (setpoint === null || thermalMin === null || thermalMax === null ||
        !(thermalMin < setpoint && setpoint < thermalMax)) {
      const activeAlarms = effectiveAlarmLimits(limits);
      const alarmsConfigured = [activeAlarms.major_low, activeAlarms.minor_low, activeAlarms.minor_high, activeAlarms.major_high]
        .some((threshold) => finiteNumber(threshold) !== null);
      if (!alarmsConfigured) return THERMAL_COLORS.normal;
      const state = classify(sample, activeAlarms);
      if (state === "alarm") return COLORS.alarm;
      if (state === "warning") return COLORS.warning;
      if (state === "low") return COLORS.low;
      if (state === "lolo") return COLORS.lolo;
      if (state === "negative") return COLORS.negative;
      return COLORS.normal;
    }

    // Each side is normalized independently, preserving asymmetric ranges.
    // The normalized distance selects one shade from the precomputed matrix:
    // Setpoint -> light green, then continuously through the approved base
    // colours until Thermal Min/Max reaches the corresponding extreme colour.
    if (value < setpoint) {
      const ratio = (setpoint - value) / (setpoint - thermalMin);
      return matrixColor(THERMAL_COLOR_MATRIX.cold, ratio);
    }
    if (value > setpoint) {
      const ratio = (value - setpoint) / (thermalMax - setpoint);
      return matrixColor(THERMAL_COLOR_MATRIX.hot, ratio);
    }
    return THERMAL_COLORS.normal;
  }

  // Visual-only normalization. The real EPICS PV name is never modified; only
  // strings shown in the UI have the conventional monitor suffix removed.
  function displayPvName(pvname) {
    return String(pvname == null ? "" : pvname).replace(/-Mon\b/g, "");
  }

  const NATURAL_SORT_SELECTIONS = new Set([
    "SI::DCLINKS DIPOLES",
    "SI::DCLINKS QUADRUPOLES",
    "SI::DCLINKS SEXTUPOLES",
    "SI::MAGNETS",
    "SI::VACUUM CHAMBER",
    "LI::SOLENOIDS",
    "PULSED SYSTEMS",
  ]);

  function shouldNaturalSortSelection(selectionKey) {
    return NATURAL_SORT_SELECTIONS.has(String(selectionKey || "").toUpperCase());
  }

  function naturalPvCompare(left, right) {
    return String(left || "").localeCompare(String(right || ""), undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }

  function compactLabel(pvname) {
    const parts = displayPvName(pvname).split(":");
    if (parts.length >= 3) {
      const device = parts[0];
      const component = parts[parts.length - 2];
      const prop = parts[parts.length - 1].replace(/Temperature/g, "Temp");
      return `${device} · ${component} · ${prop}`;
    }
    if (parts.length === 2) return `${parts[0]} · ${parts[1]}`;
    return displayPvName(pvname);
  }

  function axisPvLabel(pvname, selectedFields) {
    const parts = displayPvName(pvname).split(":");
    const fields = Array.isArray(selectedFields) && selectedFields.length
      ? selectedFields
      : ["first", "middle", "last"];
    const out = [];
    if (fields.includes("first") && parts.length) out.push(parts[0]);
    if (fields.includes("middle") && parts.length > 2) out.push(...parts.slice(1, -1));
    if (fields.includes("last") && parts.length > 1) out.push(parts[parts.length - 1]);
    if (!out.length) return displayPvName(pvname);
    return out.join(" · ");
  }

  function xAxisLabelGap(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 1;
    return Math.max(1, Math.min(100, Math.trunc(numeric)));
  }

  function axisLabelForPv(pvname, selectedFields, aliases) {
    const alias = aliases && typeof aliases === "object" ? aliases[pvname] : null;
    return String(alias || "").trim() || axisPvLabel(pvname, selectedFields);
  }

  function axisBottomGrid(pvnames, selectedFields, gap, fontSize, angleDegrees = 55, aliases = null) {
    const names = Array.isArray(pvnames) ? pvnames : [];
    const step = xAxisLabelGap(gap);
    let maxChars = 0;
    for (let index = 0; index < names.length; index += 1) {
      if (index % step !== 0) continue;
      maxChars = Math.max(maxChars, axisLabelForPv(names[index], selectedFields, aliases).length);
    }
    if (!maxChars) return 52;
    const size = Math.max(6, Number(fontSize) || 11);
    const estimatedTextWidth = maxChars * size * 0.58;
    const projectedHeight = estimatedTextWidth * Math.sin((Number(angleDegrees) || 55) * Math.PI / 180);
    return Math.max(68, Math.min(210, Math.round(projectedHeight + 42)));
  }

  // Rotated category labels are right-aligned at their category anchor.
  // Reserve their horizontal AND vertical projections, including glyph height.
  // Explicit geometry is shared with the bar-reading overlay; ECharts must not
  // silently resize the plot after the label geometry has been calculated.
  function xAxisGeometry(width, height, requestedFont, family, names, fields, gap, aliases) {
    const angle = 55 * Math.PI / 180;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    const pad = 8;
    const bottomBudget = Math.floor(height * 0.45);
    const leftBudget = Math.floor(width * 0.44);
    const Text = window.echarts?.graphic?.Text;
    const step = xAxisLabelGap(gap);
    const labels = names.filter((_, i) => i % step === 0)
      .map(name => axisLabelForPv(name, fields, aliases));
    if (!labels.length) return { show: false, fontSize: requestedFont, margin: 0, width: 0, left: 0, right: 22, bottom: Math.min(30, Math.floor(height * 0.20)) };
    const measure = (text, size) => {
      const rect = Text ? new Text({ style: { text, font: `${size}px ${family}` } }).getBoundingRect() : null;
      return rect && Number.isFinite(rect.width) && Number.isFinite(rect.height)
        ? rect : { width: text.length * size * 0.65, height: size * 1.35 };
    };
    const fit = size => {
      const glyphHeight = Math.max(size * 1.35, measure('Mg', size).height);
      const margin = Math.max(16, Math.round(size * 1.05));
      // Conservative full-height allowance covers font ascenders/descenders
      // and ECharts' native rotated label anchor.
      const maxWidth = Math.floor(Math.min(
        (bottomBudget - margin - glyphHeight * cos - pad) / sin,
        (leftBudget - glyphHeight * sin - pad) / cos
      ));
      const right = Math.max(22, Math.ceil(glyphHeight * sin + pad));
      return { maxWidth, glyphHeight, margin, right,
        fits: maxWidth >= Math.max(12, measure(labels.some(label => label.length > 6) ? 'WWWWWW…' : 'WW', size).width + 2) && right + leftBudget + 12 <= width };
    };
    let size = Math.max(7, Math.floor(requestedFont));
    let geometry = fit(size);
    while (size > 7 && !geometry.fits) geometry = fit(--size);
    if (!geometry.fits) return { show: false, fontSize: size, margin: 0, width: 0, left: 0, right: 22, bottom: Math.min(30, Math.floor(height * 0.20)) };
    const naturalWidth = Math.max(...labels.map(label => measure(label, size).width));
    const labelWidth = Math.min(geometry.maxWidth, Math.max(12, Math.ceil(naturalWidth) + 2));
    return { show: true, fontSize: size, margin: geometry.margin, width: labelWidth,
      left: Math.ceil(labelWidth * cos + geometry.glyphHeight * sin + pad),
      right: geometry.right,
      bottom: Math.ceil(geometry.margin + labelWidth * sin + geometry.glyphHeight * cos + pad) };
  }

  // Fit the rotated title in the actual plot height and reserve separate
  // horizontal lanes for title and tick text. Do not mutate saved typography.
  function yAxisGeometry(width, plotHeight, requestedFont, family, minY, maxY, thermal) {
    const title = "Temperature [°C]";
    const measured = new Map();
    const measure = (text, size) => {
      const key = `${size}:${text}`;
      if (measured.has(key)) return measured.get(key);
      const font = `${size}px ${family}`;
      // ZRender measures the same font used by the visible axis title.
      const Text = window.echarts?.graphic?.Text;
      const rect = Text ? new Text({ style: { text, font } }).getBoundingRect() : null;
      const result = rect && Number.isFinite(rect.width) ? rect.width : text.length * size * 0.65;
      measured.set(key, result);
      return result;
    };
    // Binary search avoids a large number of text measurements on each live
    // update when the requested font is large and the panel is short.
    const maxFittingFont = (upper, fits) => {
      let low = 7, high = Math.max(7, Math.floor(upper)), best = 7;
      while (low <= high) {
        const mid = Math.floor((low + high) / 2);
        if (fits(mid)) { best = mid; low = mid + 1; }
        else high = mid - 1;
      }
      return best;
    };
    const gradient = thermal ? 48 : 0;
    const offset = gradient + (thermal ? 20 : 0);
    const budget = Math.max(0, Math.floor(width * 0.48));
    let titleFont = maxFittingFont(requestedFont, size => measure(title, size) + 12 <= plotHeight);
    let tickFont = requestedFont;
    const tickText = [axisDisplayNumber(minY), axisDisplayNumber(maxY), axisDisplayNumber(0)];
    // Axis formatter may produce up to three fractional digits after zoom.
    const digits = Math.max(1, String(Math.floor(Math.max(Math.abs(minY), Math.abs(maxY)))).length);
    if (maxY - minY < 10 || !Number.isInteger(minY) || !Number.isInteger(maxY)) {
      tickText.push((minY < 0 ? "-" : "") + "8".repeat(digits) + ".888");
    }
    const tickLane = (size = tickFont) => Math.max(24, Math.ceil(Math.max(...tickText.map(text => measure(text, size)))) + 17);
    const titleLane = (size = titleFont) => Math.ceil(size * 1.35) + 12;
    // Preserve the operator's numeric tick font whenever possible. Reduce
    // only the title first; extremely narrow tiles may require both to fit.
    titleFont = maxFittingFont(titleFont, size => offset + titleLane(size) + tickLane() <= budget);
    tickFont = maxFittingFont(tickFont, size => offset + titleLane() + tickLane(size) <= budget);
    const showTitle = measure(title, titleFont) + 8 <= plotHeight && offset + titleLane() + tickLane() <= budget;
    const left = Math.min(budget, offset + (showTitle ? titleLane() : 0) + tickLane());
    // The name anchor is centered in its own lane, not derived from an
    // uncapped tick-width estimate that can push it beyond the canvas.
    const nameGap = showTitle ? left - offset - titleLane() / 2 : 0;
    return { left, nameGap, titleFont, tickFont, showTitle, gradient };
  }

  function formatLimit(value) {
    const number = finiteNumber(value);
    return number === null ? "—" : `${number.toFixed(2)}°C`;
  }

  function escapeHtmlText(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function hoverPvLabel(pvname, mode) {
    const raw = displayPvName(pvname);
    const parts = raw.split(":");
    if (mode === "compact") return compactLabel(raw);
    if (mode === "tail2") return parts.slice(-2).join(":");
    if (mode === "tail1") return parts.slice(-1)[0] || raw;
    if (mode === "hidden") return "";
    return raw;
  }

  // This is intentionally equivalent to the _plot_range() behaviour in the
  // last stable Dash/Plotly application. Positive-only temperatures start at
  // physical 0 °C. Negative readings expand below zero only when necessary.
  // Top/Bot Limit are optional manual overrides; null means automatic.
  function plotRange(samples, limits, visibleIndices) {
    limits = limits || {};
    const source = visibleIndices && visibleIndices.length
      ? visibleIndices.map((idx) => samples[idx]).filter(Boolean)
      : samples;
    const values = source
      .filter((sample) => sample && sample.connected)
      .map((sample) => finiteNumber(sample.value))
      .filter((value) => value !== null);

    let autoBottom;
    let autoTop;

    if (!values.length) {
      autoBottom = 0;
      autoTop = 100;
    } else {
      const vmin = Math.min(...values);
      const vmax = Math.max(...values);

      if (vmin >= 0) {
        autoBottom = 0;
        const upperMargin = Math.max(vmax * 0.10, 2);
        autoTop = Math.ceil((vmax + upperMargin) / 5) * 5;
        autoTop = Math.max(autoTop, 10);
      } else if (vmax <= 0) {
        const lowerMargin = Math.max(Math.abs(vmin) * 0.10, 2);
        autoBottom = Math.floor((vmin - lowerMargin) / 5) * 5;
        autoTop = 0;
      } else {
        const span = Math.max(vmax - vmin, 5);
        const margin = Math.max(span * 0.08, 2);
        autoBottom = Math.floor((vmin - margin) / 5) * 5;
        autoTop = Math.ceil((vmax + margin) / 5) * 5;
      }
    }

    const bottom = finiteNumber(limits.bottom_limit);
    const top = finiteNumber(limits.top_limit);
    let minY = bottom === null ? autoBottom : bottom;
    let maxY = top === null ? autoTop : top;

    // Manual limits are true axis overrides. Unlike the legacy Plotly version,
    // a positive Bot Limit is no longer clamped to 0 °C. If only one bound is
    // supplied and the automatic opposite bound would make the interval
    // degenerate, expand the automatic side while keeping the operator's bound.
    if (bottom !== null && top === null && maxY <= minY) {
      const margin = Math.max(Math.abs(minY) * 0.10, 10);
      maxY = Math.ceil((minY + margin) / 5) * 5;
      if (maxY <= minY) maxY = minY + 5;
    }
    if (top !== null && bottom === null && minY >= maxY) {
      const margin = Math.max(Math.abs(maxY) * 0.10, 10);
      minY = Math.floor((maxY - margin) / 5) * 5;
      if (minY >= maxY) minY = maxY - 5;
    }

    // The backend rejects bottom >= top when both manual limits are supplied.
    // Keep a defensive fallback for corrupt legacy settings.
    if (minY >= maxY) return [autoBottom, autoTop];
    return [minY, maxY];
  }

  function fontSizeFor(count, scale) {
    let size = 14;
    if (count > 10) size = 13;
    if (count > 20) size = 13;
    if (count > 35) size = 11;
    if (count > 60) size = 10;
    if (count > 100) size = 8;
    return Math.max(7, Math.round(size * scale));
  }

  function zoomAwareLabelSize(count, zoomStart = 0, zoomEnd = 100) {
    const total = Math.max(1, Number(count) || 1);
    const fraction = Math.max(0.02, Math.min(1, (Number(zoomEnd) - Number(zoomStart)) / 100 || 1));
    const visible = Math.max(1, Math.ceil(total * fraction));
    const base = fontSizeFor(total, 1);
    const magnification = Math.sqrt(total / visible);
    return Math.max(base, Math.min(20, Math.round(base * magnification)));
  }

  function dynamicBarWidth(count, canvasWidth, zoomStart = 0, zoomEnd = 100) {
    const total = Math.max(1, Number(count) || 1);
    const zoomFraction = Math.max(0.02, Math.min(1, (Number(zoomEnd) - Number(zoomStart)) / 100 || 1));
    const visibleCount = Math.max(1, Math.ceil(total * zoomFraction));
    const width = Number.isFinite(Number(canvasWidth)) && Number(canvasWidth) > 0 ? Number(canvasWidth) : 1200;
    const usableWidth = Math.max(220, width - 96);
    const categoryWidth = usableWidth / visibleCount;

    // Legacy estimate for preferred reading typography only. ECharts itself
    // fills the actual category band, including after horizontal zoom.
    let ratio = 0.50;
    let maxWidth = 42;
    if (visibleCount <= 2) { ratio = 0.78; maxWidth = 160; }
    else if (visibleCount <= 4) { ratio = 0.76; maxWidth = 140; }
    else if (visibleCount <= 8) { ratio = 0.72; maxWidth = 112; }
    else if (visibleCount <= 15) { ratio = 0.68; maxWidth = 86; }
    else if (visibleCount <= 30) { ratio = 0.62; maxWidth = 64; }
    else if (visibleCount <= 50) { ratio = 0.56; maxWidth = 52; }

    return Math.max(10, Math.min(maxWidth, Math.floor(categoryWidth * ratio)));
  }

  function estimateVerticalLabelLength(text, fontSize) {
    if (!text) return 0;
    const size = Number(fontSize) || 12;
    return (String(text).length * size * 0.67) + 8;
  }

  function barLabelGeometry(valueText, value, minY, maxY, plotHeight, fontSize) {
    const numeric = finiteNumber(value);
    if (numeric === null || !valueText) {
      return { show: false, mode: "none", baseline: 0, visibleValue: 0, labelPixels: 0, direction: "top" };
    }
    const span = Number(maxY) - Number(minY);
    if (!Number.isFinite(span) || span <= 0) {
      return { show: false, mode: "none", baseline: 0, visibleValue: 0, labelPixels: 0, direction: "top" };
    }

    // Bars remain physically referenced to 0 °C. When zero is outside the
    // visible range, the nearest axis edge is the visible baseline after clip.
    let baseline = 0;
    if (minY > 0) baseline = minY;
    else if (maxY < 0) baseline = maxY;

    // Clamp only the drawing endpoint. The displayed text still contains the
    // real PV value, even when the complete bar is clipped by a manual range.
    const visibleValue = Math.max(minY, Math.min(maxY, numeric));
    const height = Number.isFinite(Number(plotHeight)) ? Math.max(0, Number(plotHeight)) : 0;
    const barPixels = (Math.abs(visibleValue - baseline) / span) * height;
    const labelPixels = estimateVerticalLabelLength(`${valueText}°C`, fontSize);

    // Position is based exclusively on the visible bar length. Bot/Top Limit
    // do not force insideTop/insideBottom. If the text fits, keep it centered
    // in the visible bar exactly as in the original dashboard. Otherwise the
    // text is rendered outside by a custom label layer with a short guide line.
    const fitsInside = barPixels >= labelPixels + 12;

    // External placement must be relative to the VISIBLE plot, not to the raw
    // value outside the configured range. A value below Bot Limit is anchored
    // to the lower edge and grows upward into the grid. A value above Top Limit
    // is anchored to the upper edge and grows downward into the grid. Values
    // that are inside the range follow the visible bar direction.
    let direction;
    let clippedSide = null;
    if (numeric < minY) {
      direction = "top";
      clippedSide = "low";
    } else if (numeric > maxY) {
      direction = "bottom";
      clippedSide = "high";
    } else {
      direction = visibleValue >= baseline ? "top" : "bottom";
    }

    return {
      show: true,
      mode: fitsInside ? "inside" : "outside",
      baseline,
      visibleValue,
      labelPixels,
      barPixels,
      direction,
      clippedSide,
    };
  }

  // Kept as a small compatibility helper for deterministic tests/debugging.
  // External labels are intentionally hidden from the bar series itself and
  // rendered by an external scatter layer, so they can be kept fully above/below the visible edge.
  function barLabelPlacement(valueText, value, minY, maxY, plotHeight, fontSize) {
    const geometry = barLabelGeometry(valueText, value, minY, maxY, plotHeight, fontSize);
    if (!geometry.show) return { show: false, position: "inside", rotate: 90, distance: 0 };
    if (geometry.mode === "inside") return { show: true, position: "inside", rotate: 90, distance: 0 };
    return { show: false, position: "top", rotate: 90, distance: 0 };
  }

  function alarmLines(limits, minY, maxY, family, axisFontSize) {
    limits = effectiveAlarmLimits(limits || {});
    const defs = [
      ["major_low", "LOLO", COLORS.lolo],
      ["minor_low", "LO", COLORS.low],
      ["minor_high", "HI", COLORS.warning],
      ["major_high", "HIHI", COLORS.alarm],
    ];

    const data = [];

    if (minY <= 0 && maxY >= 0) {
      data.push({
        name: "ZERO",
        yAxis: 0,
        symbol: "none",
        lineStyle: { color: COLORS.zero, width: 1.0, type: "solid" },
        label: { show: false },
      });
    }

    const setpoint = finiteNumber(limits.setpoint);
    if (setpoint !== null && setpoint >= minY && setpoint <= maxY) {
      data.push({
        name: "SETPOINT",
        yAxis: setpoint,
        symbol: "none",
        lineStyle: { color: "rgba(255,255,255,0.82)", width: 0.8, type: "dashed" },
        // Attach the highlighted Setpoint value directly to the markLine.
        // This keeps it locked to the Y axis through zoom, resize and font
        // changes, unlike a separate DOM overlay.
        label: {
          show: true,
          formatter: axisDisplayNumber(setpoint),
          position: "start",
          distance: 5,
          color: "#d32f2f",
          backgroundColor: "#ffffff",
          borderColor: "#d32f2f",
          borderWidth: 1.25,
          borderRadius: 0,
          padding: [3, 6],
          fontFamily: family,
          fontSize: Math.max(8, Number(axisFontSize) || 11),
          fontWeight: 700,
          align: "right",
          verticalAlign: "middle",
        },
      });
    }

    for (const [key, label, color] of defs) {
      const threshold = finiteNumber(limits[key]);
      if (threshold === null) continue;
      data.push({
        name: label,
        yAxis: threshold,
        symbol: "none",
        lineStyle: { color, width: 0.8, type: "solid" },
        label: { show: false },
      });
    }
    return data;
  }

  function zoomIndexVisible(index, count, zoomStart = 0, zoomEnd = 100) {
    const total = Math.max(0, Number(count) || 0);
    const idx = Number(index);
    if (!total || !Number.isFinite(idx) || idx < 0 || idx >= total) return false;
    const start = Math.max(0, Math.min(100, Number(zoomStart) || 0));
    const end = Math.max(start, Math.min(100, Number(zoomEnd) || 100));
    // Treat each category as the interval [index, index + 1). This keeps a
    // partially visible edge category while rejecting every PV outside the
    // current dataZoom window.
    const startPos = (start / 100) * total;
    const endPos = (end / 100) * total;
    return (idx + 1) > startPos && idx < endPos;
  }

  function pixelInsidePlotX(pixelX, chartWidth, gridLeft, gridRight, fontSize = 12) {
    const x = Number(pixelX);
    const width = Number(chartWidth);
    if (!Number.isFinite(x) || !Number.isFinite(width) || width <= 0) return false;
    const left = Math.max(0, Number(gridLeft) || 0);
    const right = Math.max(0, Number(gridRight) || 0);
    // External readings are vertical, so only half a glyph width is needed as
    // horizontal safety margin. This prevents the first/last label from
    // touching the Y-axis or leaving the plot while keeping visible edge PVs.
    const margin = Math.max(3, (Number(fontSize) || 12) * 0.55);
    return x >= (left + margin) && x <= (width - right - margin);
  }

  function externalLabelLayout(point, direction, pixel, family, fontSize, index, plotBounds = null) {
    const x = Array.isArray(pixel) ? Number(pixel[0]) : NaN;
    const rawY = Array.isArray(pixel) ? Number(pixel[1]) : NaN;
    const nominalGuideLength = 14;
    const textGap = 2;
    let size = Math.max(7, Number(fontSize) || 12);
    if (!Number.isFinite(x) || !Number.isFinite(rawY) || !point || !point.valueText) {
      return { visible: false, index };
    }

    let estimatedTextPixels = Math.max(
      size + 4,
      Number(point.labelPixels) || estimateVerticalLabelLength(`${point.valueText}°C`, size),
    );

    const hasBounds = plotBounds
      && Number.isFinite(Number(plotBounds.top))
      && Number.isFinite(Number(plotBounds.bottom))
      && Number(plotBounds.bottom) > Number(plotBounds.top);
    const safePad = Math.max(3, size * 0.18);
    const plotTop = hasBounds ? Number(plotBounds.top) + safePad : -Infinity;
    const plotBottom = hasBounds ? Number(plotBounds.bottom) - safePad : Infinity;
    const y = hasBounds ? Math.max(plotTop, Math.min(plotBottom, rawY)) : rawY;

    // Preferred side follows bar direction, but external labels must never be
    // clipped at the plot limits. If the preferred side cannot contain the
    // complete vertical text + guide, flip the label toward the larger amount
    // of free plot space.
    const required = nominalGuideLength + textGap + estimatedTextPixels;
    const roomAbove = hasBounds ? Math.max(0, y - plotTop) : Infinity;
    const roomBelow = hasBounds ? Math.max(0, plotBottom - y) : Infinity;
    let placeAbove = direction !== "bottom";
    if (hasBounds) {
      if (placeAbove && roomAbove < required && roomBelow > roomAbove) placeAbove = false;
      else if (!placeAbove && roomBelow < required && roomAbove > roomBelow) placeAbove = true;
    }

    // Shorten only the small guide if space is tight; never truncate the
    // temperature reading itself.
    const available = placeAbove ? roomAbove : roomBelow;
    // Shrink only the reading, never the operator-configured axis fonts.
    // When even 7px cannot fit, keep the reading in the hover readout only.
    if (Number.isFinite(available) && available < estimatedTextPixels + textGap + 3) {
      const originalSize = size;
      size = Math.floor(size * (available - textGap - 3) / estimatedTextPixels);
      if (size < 7) return { visible: false, index };
      estimatedTextPixels = Math.ceil(estimatedTextPixels * size / originalSize);
      if (estimatedTextPixels + textGap + 3 > available) return { visible: false, index };
    }
    const maxGuide = Number.isFinite(available)
      ? Math.max(3, available - estimatedTextPixels - textGap)
      : nominalGuideLength;
    const guideLength = Math.min(nominalGuideLength, maxGuide);
    const guideTipY = placeAbove ? y - guideLength : y + guideLength;

    // Every external temperature reading uses the same reading direction:
    // bottom -> top (rotate -90deg), including negative-temperature bars.
    // For a label placed below the bar, put the transform origin at the lower
    // end of the text so the rotated bounding box remains completely below
    // the guide while preserving that same bottom-to-top direction.
    const textLeft = x - size / 2;
    const textTop = placeAbove
      ? guideTipY - textGap
      : guideTipY + textGap + estimatedTextPixels;

    return {
      visible: true,
      index,
      x,
      y,
      top: placeAbove,
      guideLength,
      guideTipY,
      textGap,
      fontSize: size,
      family,
      text: `${point.valueText}°C`,
      textLeft,
      textTop,
      rotation: -90,
      lineTop: placeAbove ? guideTipY : y,
      lineHeight: guideLength,
      labelPixels: estimatedTextPixels,
    };
  }

  function makeExternalLabelElement(layout) {
    if (!layout || !layout.visible || typeof document === "undefined") return null;
    const group = document.createElement("div");
    group.className = `external-reading ${layout.top ? "external-reading-top" : "external-reading-bottom"}`;
    group.dataset.index = String(layout.index);

    const line = document.createElement("span");
    line.className = "external-reading-guide";
    line.style.left = `${layout.x}px`;
    line.style.top = `${layout.lineTop}px`;
    line.style.height = `${layout.lineHeight}px`;
    group.appendChild(line);

    const label = document.createElement("span");
    label.className = "external-reading-text";
    label.textContent = layout.text;
    label.style.left = `${layout.textLeft}px`;
    label.style.top = `${layout.textTop}px`;
    label.style.fontFamily = layout.family;
    label.style.fontSize = `${layout.fontSize}px`;
    label.style.transformOrigin = "0 0";
    label.style.transform = `rotate(${layout.rotation}deg)`;
    group.appendChild(label);
    return group;
  }

  class TemperatureChart {
    constructor(panel, selectionKey, title, pvnames, appearance) {
      if (!window.echarts) throw new Error("ECharts is not loaded. Run scripts/fetch_vendor.py.");
      this.panel = panel;
      this.selectionKey = selectionKey;
      this.title = title;
      this.pvnames = pvnames.slice();
      if (shouldNaturalSortSelection(selectionKey)) this.pvnames.sort(naturalPvCompare);
      this.samples = new Map();
      this.limits = {};
      this.pvThermalOverrides = {};
      this.pvAlarmOverrides = {};
      this.operationMode = "mode_1";
      this.appearance = appearance || { font_family: "Arial, Helvetica, sans-serif", font_scale: 11 };
      this.resolutionScale = 1.0;
      this.display = { axis_pv_fields: ["first", "middle", "last"], axis_label_gap: 1, show_x_axis_labels: true, show_bar_values: true, pv_aliases: {} };
      this.zoomStart = 0;
      this.zoomEnd = 100;
      this.visibleOnlyY = false;
      this.currentYRange = [0, 100];
      this.verticalZoomRange = null;
      this.hoveredPvname = null;
      this._hoverDataIndex = null;

      this.titleNode = panel.querySelector(".chart-panel-title");
      this.hoverNode = panel.querySelector(".hover-info");
      this.thresholdNode = panel.querySelector(".threshold-summary");
      this.canvas = panel.querySelector(".chart-canvas");
      this.externalLabelLayer = panel.querySelector(".external-label-layer");
      this.titleNode.textContent = title;
      this.chart = echarts.init(this.canvas, null, { renderer: "canvas" });
      this._bindToolbar();
      this._bindAxisScaleTrigger();
      this._bindVerticalDrag();
      this._bindChartEvents();
      this._externalLabels = { top: [], bottom: [], family: this.appearance.font_family, fontSize: 12 };
      this._resizeObserver = new ResizeObserver(() => {
        this.resize();
      });
      this._resizeObserver.observe(this.canvas);
      this._render(true);
    }

    dispose() {
      if (this._zoomRenderFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(this._zoomRenderFrame);
      if (this._externalFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(this._externalFrame);
      this._unbindVerticalDrag();
      if (this._resizeObserver) this._resizeObserver.disconnect();
      if (this.externalLabelLayer) this.externalLabelLayer.textContent = "";
      if (this.chart && !this.chart.isDisposed()) {
        const zr = this.chart.getZr && this.chart.getZr();
        if (zr && this._globalOutHandler && typeof zr.off === "function") zr.off("globalout", this._globalOutHandler);
        this.chart.dispose();
      }
    }

    resize() {
      if (this.chart && !this.chart.isDisposed()) {
        this.chart.resize();
        const dimensions = `${this.canvas.clientWidth}x${this.canvas.clientHeight}`;
        if (dimensions !== this._renderDimensions) this._render(false);
        else { this._syncThermalGradientGeometry(); this._scheduleExternalGraphics(); }
      }
    }

    clearHoverHighlight(clearReadout = true) {
      if (this.chart && !this.chart.isDisposed()) {
        try { this.chart.dispatchAction({ type: "downplay", seriesId: "temperature" }); } catch (_err) { /* no-op */ }
      }
      this._hoverDataIndex = null;
      if (clearReadout) {
        this.hoveredPvname = null;
        this._refreshHoverReadout();
      }
    }

    _syncThermalGradientGeometry() {
      if (!this.panel || !this.panel.style || !this.panel.style.setProperty) return;
      const geometry = this._gridGeometry;
      if (!geometry) return;
      const canvasHeight = Number(this.canvas && this.canvas.clientHeight) || 0;
      const top = Math.max(0, Number(geometry.top) || 0);
      const bottom = Math.max(0, Number(geometry.bottom) || 0);
      const height = Math.max(0, canvasHeight - top - bottom);
      this.panel.style.setProperty("--thermal-gradient-top", `${top}px`);
      this.panel.style.setProperty("--thermal-gradient-height", `${height}px`);
    }

    _scheduleExternalGraphics() {
      if (this._externalFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(this._externalFrame);
      this._externalFrame = window.requestAnimationFrame(() => {
        this._externalFrame = null;
        this._refreshExternalGraphics();
      });
    }

    _refreshExternalGraphics() {
      if (!this.chart || this.chart.isDisposed() || !this.externalLabelLayer) return;
      const spec = this._externalLabels || { top: [], bottom: [], family: "Arial", fontSize: 12 };
      const layer = this.externalLabelLayer;
      layer.textContent = "";
      const add = (point, direction) => {
        const index = Number(point && point.value && point.value[0]);
        // dataZoom does not guarantee that convertToPixel() returns an invalid
        // coordinate for filtered categories. Reject hidden PVs by data index
        // before doing any DOM rendering.
        if (!zoomIndexVisible(index, this.pvnames.length, this.zoomStart, this.zoomEnd)) return;

        const pixel = this.chart.convertToPixel({ xAxisIndex: 0, yAxisIndex: 0 }, point.value);
        const geometry = this._gridGeometry || { left: 0, right: 0 };
        const chartWidth = this.chart.getWidth ? this.chart.getWidth() : (this.canvas && this.canvas.clientWidth);
        if (!pixelInsidePlotX(pixel && pixel[0], chartWidth, geometry.left, geometry.right, spec.fontSize)) return;

        const chartHeight = this.chart.getHeight ? this.chart.getHeight() : (this.canvas && this.canvas.clientHeight);
        const plotBounds = {
          top: Number(geometry.top) || 0,
          bottom: Math.max(0, Number(chartHeight) - (Number(geometry.bottom) || 0)),
        };
        const layout = externalLabelLayout(
          point, direction, pixel, spec.family, spec.fontSize, index, plotBounds,
        );
        const element = makeExternalLabelElement(layout);
        if (element) layer.appendChild(element);
      };
      for (const point of spec.top || []) add(point, "top");
      for (const point of spec.bottom || []) add(point, "bottom");
    }

    setAppearance(appearance) {
      this.appearance = appearance || this.appearance;
      this._render(false);
    }

    setResolutionScale(scale) {
      const numeric = Number(scale);
      // FIT SCREEN may legitimately request a scale below 1.0. Normal views
      // continue to pass >=1.0, so only compact Multiview charts shrink.
      this.resolutionScale = Number.isFinite(numeric) ? Math.max(0.45, Math.min(2.0, numeric)) : 1.0;
      this._render(false);
    }

    setDisplay(display) {
      const next = display || {};
      this.display = {
        font_family: typeof next.font_family === "string" && next.font_family.trim()
          ? next.font_family
          : (this.appearance.font_family || "Arial, Helvetica, sans-serif"),
        x_axis_font_size: Number.isFinite(Number(next.x_axis_font_size)) ? Number(next.x_axis_font_size) : null,
        y_axis_font_size: Number.isFinite(Number(next.y_axis_font_size)) ? Number(next.y_axis_font_size) : null,
        axis_pv_fields: Array.isArray(next.axis_pv_fields) && next.axis_pv_fields.length
          ? next.axis_pv_fields.slice()
          : ["first", "middle", "last"],
        axis_label_gap: xAxisLabelGap(next.axis_label_gap),
        show_x_axis_labels: next.show_x_axis_labels !== false,
        show_bar_values: next.show_bar_values !== false,
        fit_screen: Boolean(next.fit_screen),
        pv_aliases: next.pv_aliases && typeof next.pv_aliases === "object" ? { ...next.pv_aliases } : {},
      };
      this._render(false);
    }

    setLimits(limits) {
      this.limits = limits || {};
      this._render(false);
    }

    setOperationMode(mode) {
      this.operationMode = mode === "mode_2" ? "mode_2" : "mode_1";
      const gradient = this.panel && this.panel.querySelector
        ? this.panel.querySelector(".thermal-gradient-scale")
        : null;
      if (gradient && gradient.classList) gradient.classList.toggle("operation-hidden", this.operationMode === "mode_1");
      this._render(false);
    }

    setPvThermalOverrides(overrides) {
      this.pvThermalOverrides = overrides || {};
      this._render(false);
    }

    setPvAlarmOverrides(overrides) {
      this.pvAlarmOverrides = overrides || {};
      this._render(false);
    }

    _activeLimitsForPv(pvname) {
      const activeBase = limitsForOperationMode(this.limits || {}, this.operationMode);
      if (this.operationMode === "mode_1") {
        const override = this.pvAlarmOverrides && this.pvAlarmOverrides[pvname];
        return effectiveAlarmPvLimits(activeBase, override);
      }
      const override = this.pvThermalOverrides && this.pvThermalOverrides[pvname];
      return effectiveThermalLimits(activeBase, override, this.operationMode);
    }

    clearVerticalZoom(renderNow = false) {
      this.verticalZoomRange = null;
      if (renderNow) this._render(false);
    }

    _verticalZoomAt(clientY, deltaY) {
      const rect = this.canvas.getBoundingClientRect();
      const pixelY = Number(clientY) - rect.top;
      const current = this.currentYRange.slice();
      const minY = Number(current[0]);
      const maxY = Number(current[1]);
      const span = maxY - minY;
      if (!(span > 0)) return;
      let anchor = this.chart.convertFromPixel({ yAxisIndex: 0 }, pixelY);
      anchor = finiteNumber(anchor);
      if (anchor === null || anchor < minY || anchor > maxY) anchor = (minY + maxY) / 2;
      const dy = Number(deltaY) || 0;
      const factor = Math.max(0.55, Math.min(1.8, Math.exp(dy * 0.008)));
      const newSpan = Math.max(0.001, span * factor);
      const ratio = (anchor - minY) / span;
      const nextMin = anchor - newSpan * ratio;
      const nextMax = nextMin + newSpan;
      if (!Number.isFinite(nextMin) || !Number.isFinite(nextMax) || !(nextMin < nextMax)) return;
      this.verticalZoomRange = [nextMin, nextMax];
      this._render(false);
    }

    _horizontalZoomAt(clientX, deltaX) {
      const rect = this.canvas.getBoundingClientRect();
      const geom = this._gridGeometry || { left: 100, right: 22 };
      const plotWidth = Math.max(80, rect.width - geom.left - geom.right);
      const localX = Math.max(0, Math.min(plotWidth, Number(clientX) - rect.left - geom.left));
      const anchorRatio = localX / plotWidth;
      const currentWidth = Math.max(2, this.zoomEnd - this.zoomStart);
      // Drag right = zoom in; drag left = zoom out.
      const dx = Number(deltaX) || 0;
      const factor = Math.max(0.55, Math.min(1.8, Math.exp(-dx * 0.008)));
      const nextWidth = Math.max(2, Math.min(100, currentWidth * factor));
      const anchor = this.zoomStart + currentWidth * anchorRatio;
      let start = anchor - nextWidth * anchorRatio;
      let end = start + nextWidth;
      if (start < 0) { end -= start; start = 0; }
      if (end > 100) { start -= end - 100; end = 100; }
      this._setZoom([start, end]);
    }

    _panViewport(deltaX, deltaY) {
      const rect = this.canvas.getBoundingClientRect();
      const geom = this._gridGeometry || { left: 100, right: 22, top: 40, bottom: 100 };
      const plotWidth = Math.max(80, rect.width - geom.left - geom.right);
      const plotHeight = Math.max(80, rect.height - geom.top - geom.bottom);
      const dx = Number(deltaX) || 0;
      const dy = Number(deltaY) || 0;

      if (Math.abs(dx) >= 0.1) {
        const width = Math.max(2, this.zoomEnd - this.zoomStart);
        const shift = -(dx / plotWidth) * width;
        let start = this.zoomStart + shift;
        let end = this.zoomEnd + shift;
        if (start < 0) { end -= start; start = 0; }
        if (end > 100) { start -= end - 100; end = 100; }
        this.zoomStart = Math.max(0, start);
        this.zoomEnd = Math.min(100, end);
        this._suppressDataZoomRender = true;
        this.chart.dispatchAction({ type: "dataZoom", start: this.zoomStart, end: this.zoomEnd });
        this._suppressDataZoomRender = false;
      }

      if (Math.abs(dy) >= 0.1) {
        const current = this.currentYRange.slice();
        const span = Number(current[1]) - Number(current[0]);
        if (span > 0) {
          // Dragging down moves the plotted content down; the visible Y window
          // therefore shifts upward by the corresponding data amount.
          const shiftY = (dy / plotHeight) * span;
          this.verticalZoomRange = [Number(current[0]) + shiftY, Number(current[1]) + shiftY];
        }
      }
      this._render(false);
    }

    _bindVerticalDrag() {
      const canvas = this.canvas;
      if (!canvas || typeof canvas.addEventListener !== "function") return;
      this._verticalDragState = null;
      this._panDragState = null;
      this._verticalDragHandlers = {
        contextmenu: (event) => { event.preventDefault(); },
        auxclick: (event) => { if (event.button === 1) event.preventDefault(); },
        down: (event) => {
          if (event.button === 2) {
            event.preventDefault();
            event.stopPropagation();
            this._verticalDragState = {
              lastX: Number(event.clientX), lastY: Number(event.clientY),
              pendingX: Number(event.clientX), pendingY: Number(event.clientY),
              pendingDx: 0, pendingDy: 0,
            };
            this.panel.classList && this.panel.classList.add("right-zoom-dragging");
          } else if (event.button === 1) {
            event.preventDefault();
            event.stopPropagation();
            this._panDragState = {
              lastX: Number(event.clientX), lastY: Number(event.clientY),
              pendingDx: 0, pendingDy: 0,
            };
            this.panel.classList && this.panel.classList.add("pan-dragging");
          }
        },
        move: (event) => {
          if (this._verticalDragState) {
            const currentX = Number(event.clientX);
            const currentY = Number(event.clientY);
            const dx = currentX - this._verticalDragState.lastX;
            const dy = currentY - this._verticalDragState.lastY;
            if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
              event.preventDefault();
              this._verticalDragState.lastX = currentX;
              this._verticalDragState.lastY = currentY;
              this._verticalDragState.pendingX = currentX;
              this._verticalDragState.pendingY = currentY;
              this._verticalDragState.pendingDx += dx;
              this._verticalDragState.pendingDy += dy;
              if (!this._verticalDragFrame) {
                this._verticalDragFrame = window.requestAnimationFrame(() => {
                  this._verticalDragFrame = null;
                  if (!this._verticalDragState) return;
                  const s = this._verticalDragState;
                  const px = s.pendingX;
                  const py = s.pendingY;
                  const pdx = s.pendingDx || 0;
                  const pdy = s.pendingDy || 0;
                  s.pendingDx = 0; s.pendingDy = 0;
                  // Dominant direction selects the axis. Horizontal right-drag
                  // controls X zoom; vertical right-drag preserves Y zoom.
                  if (Math.abs(pdx) >= Math.abs(pdy)) this._horizontalZoomAt(px, pdx);
                  else this._verticalZoomAt(py, pdy);
                });
              }
            }
          }

          if (this._panDragState) {
            const currentX = Number(event.clientX);
            const currentY = Number(event.clientY);
            const dx = currentX - this._panDragState.lastX;
            const dy = currentY - this._panDragState.lastY;
            if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
              event.preventDefault();
              this._panDragState.lastX = currentX;
              this._panDragState.lastY = currentY;
              this._panDragState.pendingDx += dx;
              this._panDragState.pendingDy += dy;
              if (!this._panDragFrame) {
                this._panDragFrame = window.requestAnimationFrame(() => {
                  this._panDragFrame = null;
                  if (!this._panDragState) return;
                  const dx2 = this._panDragState.pendingDx || 0;
                  const dy2 = this._panDragState.pendingDy || 0;
                  this._panDragState.pendingDx = 0;
                  this._panDragState.pendingDy = 0;
                  this._panViewport(dx2, dy2);
                });
              }
            }
          }
        },
        up: (event) => {
          if (this._verticalDragState && (event.button === undefined || event.button === 2)) {
            this._verticalDragState = null;
            this.panel.classList && this.panel.classList.remove("right-zoom-dragging");
          }
          if (this._panDragState && (event.button === undefined || event.button === 1)) {
            this._panDragState = null;
            this.panel.classList && this.panel.classList.remove("pan-dragging");
          }
        },
      };
      canvas.addEventListener("contextmenu", this._verticalDragHandlers.contextmenu);
      canvas.addEventListener("auxclick", this._verticalDragHandlers.auxclick);
      canvas.addEventListener("mousedown", this._verticalDragHandlers.down);
      const target = typeof window !== "undefined" && window.addEventListener ? window : null;
      if (target) {
        target.addEventListener("mousemove", this._verticalDragHandlers.move);
        target.addEventListener("mouseup", this._verticalDragHandlers.up);
      }
    }

    _unbindVerticalDrag() {
      if (this._verticalDragFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(this._verticalDragFrame);
      if (this._panDragFrame && window.cancelAnimationFrame) window.cancelAnimationFrame(this._panDragFrame);
      this._verticalDragFrame = null;
      this._panDragFrame = null;
      const h = this._verticalDragHandlers;
      const canvas = this.canvas;
      if (!h) return;
      if (canvas && typeof canvas.removeEventListener === "function") {
        canvas.removeEventListener("contextmenu", h.contextmenu);
        canvas.removeEventListener("auxclick", h.auxclick);
        canvas.removeEventListener("mousedown", h.down);
      }
      const target = typeof window !== "undefined" && window.removeEventListener ? window : null;
      if (target) {
        target.removeEventListener("mousemove", h.move);
        target.removeEventListener("mouseup", h.up);
      }
      this._verticalDragHandlers = null;
      this._verticalDragState = null;
      this._panDragState = null;
    }

    updateSamples(samples) {
      for (const sample of samples || []) {
        if (sample && sample.pvname) this.samples.set(sample.pvname, sample);
      }
      this._render(false);
    }

    _refreshHoverReadout() {
      if (!this.hoveredPvname) {
        this.hoverNode.textContent = "";
        return;
      }
      const sample = this.samples.get(this.hoveredPvname);
      const valueText = temperatureText(sample);
      const safeName = escapeHtmlText(this.hoveredPvname);
      const safeValue = valueText !== null ? `${escapeHtmlText(valueText)} °C` : "OFFLINE";
      // Keep the lower readout intentionally minimal: PV name + live value.
      // Individual SP/TR details are shown by the bar-local ECharts popup.
      this.hoverNode.innerHTML = `<span class="hover-pv-name">${safeName}</span><span class="hover-pv-value">${safeValue}</span>`;
    }

    _refreshThresholdSummary() {
      if (!this.thresholdNode) return;
      const l = limitsForOperationMode(this.limits || {}, this.operationMode);
      const activeAlarms = effectiveAlarmLimits(l);
      const groups = [];
      groups.push(`<span class="summary-group summary-mode"><strong>MODE</strong><span>${this.operationMode === "mode_1" ? "ALARMS" : "THERMAL"}</span></span>`);
      const configuredParts = (pairs) => pairs
        .filter(([, value]) => finiteNumber(value) !== null)
        .map(([label, value]) => `<span>${label} ${formatLimit(value)}</span>`);

      const colourParts = configuredParts([
        ["TR Min", l.thermal_min], ["SP", l.setpoint], ["TR Max", l.thermal_max],
      ]);
      if (colourParts.length) {
        groups.push(`<span class="summary-group summary-range"><strong>COLOUR RANGE</strong>${colourParts.join("")}</span>`);
      }

      const activeOverrides = this.operationMode === "mode_1" ? this.pvAlarmOverrides : this.pvThermalOverrides;
      const individualCount = this.pvnames.filter((pvname) => Boolean(activeOverrides && activeOverrides[pvname])).length;
      if (individualCount) {
        groups.push(`<span class="summary-group summary-range summary-individual"><strong>PV REF</strong><span>${individualCount} individual</span></span>`);
      }

      const alarmParts = configuredParts([
        ["LOLO", activeAlarms.major_low], ["LO", activeAlarms.minor_low],
        ["HI", activeAlarms.minor_high], ["HIHI", activeAlarms.major_high],
      ]);
      if (alarmParts.length) {
        groups.push(`<span class="summary-group summary-alarm"><strong>ALARM</strong>${alarmParts.join("")}</span>`);
      }

      const axisParts = configuredParts([["Bot", l.bottom_limit], ["Top", l.top_limit]]);
      if (axisParts.length) {
        groups.push(`<span class="summary-group summary-axis"><strong>TEMP. RANGE</strong>${axisParts.join("")}</span>`);
      }

      this.thresholdNode.innerHTML = groups.length
        ? groups.join("")
        : '<span class="summary-empty">No limits configured</span>';
    }

    counts() {
      const result = { online: 0, warning: 0, alarm: 0, offline: 0 };
      for (const name of this.pvnames) {
        const state = classifyForOperationMode(this.samples.get(name), this._activeLimitsForPv(name), this.operationMode);
        if (state === "offline") result.offline += 1;
        else {
          result.online += 1;
          if (state === "warning" || state === "low") result.warning += 1;
          if (state === "alarm" || state === "lolo") result.alarm += 1;
        }
      }
      return result;
    }

    alarmPvNames() {
      const names = [];
      for (const name of this.pvnames) {
        const state = classifyForOperationMode(this.samples.get(name), this._activeLimitsForPv(name), this.operationMode);
        if (state === "alarm" || state === "lolo") names.push(name);
      }
      return names;
    }

    _visibleIndices() {
      if (!this.visibleOnlyY) return null;
      const count = this.pvnames.length;
      if (!count) return null;
      const start = Math.max(0, Math.floor((this.zoomStart / 100) * count));
      const end = Math.min(count, Math.ceil((this.zoomEnd / 100) * count));
      const out = [];
      for (let idx = start; idx < end; idx += 1) out.push(idx);
      return out;
    }

    _render(initial) {
      const samples = this.pvnames.map((name) => this.samples.get(name) || {
        pvname: name, value: null, connected: false,
      });
      const autoRange = plotRange(samples, this.limits, this._visibleIndices());
      const [minY, maxY] = this.verticalZoomRange || autoRange;
      this.currentYRange = [minY, maxY];
      if (this.panel.dataset) {
        this.panel.dataset.yMin = String(minY);
        this.panel.dataset.yMax = String(maxY);
      }
      const legacyRawFontSize = Number(this.appearance.font_scale);
      const legacyAxisFontSize = Number.isFinite(legacyRawFontSize)
        ? (legacyRawFontSize <= 2 ? legacyRawFontSize * 11 : legacyRawFontSize)
        : 11;
      const rawXFontSize = Number(this.display.x_axis_font_size);
      const rawYFontSize = Number(this.display.y_axis_font_size);
      const configuredXFontSize = Number.isFinite(rawXFontSize) ? rawXFontSize : legacyAxisFontSize;
      const configuredYFontSize = Number.isFinite(rawYFontSize) ? rawYFontSize : legacyAxisFontSize;
      const resolutionScale = Number.isFinite(Number(this.resolutionScale)) ? Number(this.resolutionScale) : 1.0;
      const xAxisFontSize = Math.max(7, Math.round(configuredXFontSize * resolutionScale));
      const yAxisFontSize = Math.max(7, Math.round(configuredYFontSize * resolutionScale));
      const family = this.display.font_family || this.appearance.font_family || "Arial, Helvetica, sans-serif";
      // X and Y axis typography is local to each graph. Temperature labels
      // inside bars keep their independent zoom-aware sizing.
      const baseLabelSize = Math.max(7, Math.round(zoomAwareLabelSize(this.pvnames.length, this.zoomStart, this.zoomEnd) * resolutionScale));
      const axisFields = this.display.axis_pv_fields || ["first", "middle", "last"];
      const axisGap = xAxisLabelGap(this.display.axis_label_gap);
      const wantXAxisLabels = this.display.show_x_axis_labels !== false;
      // FIT SCREEN can suppress PV labels entirely. In that case reserve only
      // the small category-axis lane instead of the rotated-label margin.
      const canvasHeight = Number(this.canvas && this.canvas.clientHeight) || 430;
      const canvasWidth = Number(this.canvas && this.canvas.clientWidth) || 1200;
      this._renderDimensions = `${this.canvas.clientWidth}x${this.canvas.clientHeight}`;
      const plotTop = Math.min(40, Math.floor(canvasHeight * 0.18));
      // Cache font measurements across live sample refreshes. Recompute on
      // resize, typography/alias changes, or a different PV selection.
      const xGeometryKey = JSON.stringify([canvasWidth, canvasHeight, xAxisFontSize, family, axisFields, axisGap, this.display.pv_aliases, this.pvnames]);
      if (wantXAxisLabels && this._xGeometryKey !== xGeometryKey) {
        this._xGeometry = xAxisGeometry(canvasWidth, canvasHeight, xAxisFontSize, family, this.pvnames, axisFields, axisGap, this.display.pv_aliases);
        this._xGeometryKey = xGeometryKey;
      }
      const xGeometry = wantXAxisLabels ? this._xGeometry : {show: false, fontSize: xAxisFontSize, margin: 0, width: 0, left: 0, right: 22, bottom: Math.min(30, Math.floor(canvasHeight * 0.20))};
      const showXAxisLabels = xGeometry.show;
      const xLabelSize = xGeometry.fontSize;
      const bottomGrid = xGeometry.bottom;
      const plotHeight = Math.max(0, canvasHeight - plotTop - bottomGrid);
      const preferredWidth = dynamicBarWidth(this.pvnames.length, canvasWidth, this.zoomStart, this.zoomEnd);
      const naturalLabelSize = Math.max(baseLabelSize, Math.min(22, Math.max(8, Math.round(preferredWidth * 0.48))));
      const layoutProfile = document && document.documentElement && document.documentElement.dataset
        ? String(document.documentElement.dataset.layoutProfile || "")
        : "";
      const isUhdProfile = layoutProfile === "tv_uhd";
      // UHD single graphs and UHD FIT SCREEN tiles can look visually sparse:
      // the bars become much thicker, but the native ECharts bar labels keep
      // the same conservative typography. Apply a modest profile-specific boost
      // so the readings remain as legible as they are on Full HD/WUXGA without
      // overwhelming narrow bars.
      const uhdLabelBoost = isUhdProfile
        ? Math.max(1.14, Math.min(1.28, canvasWidth / 1700))
        : 1;
      // In FIT SCREEN the reading inside each bar follows the actual panel
      // width. This prevents a narrow tile from keeping the oversized label
      // typography that is appropriate for a wide single graph.
      const fitWidthScale = this.display.fit_screen
        ? Math.max(0.45, Math.min(1, canvasWidth / 900))
        : 1;
      const preferredLabelSize = Math.max(isUhdProfile ? 11 : 7, Math.round(naturalLabelSize * fitWidthScale * uhdLabelBoost));

      // Reserve independent horizontal lanes for the vertical thermal gradient,
      // the rotated Y-axis title and the numeric tick labels. The added spacer
      // keeps the gradient visually distinct from the title at large font sizes.
      const thermalMode = this.operationMode === "mode_2";
      const yGeometry = yAxisGeometry(canvasWidth, plotHeight, yAxisFontSize, family, minY, maxY, thermalMode);
      const gradientLaneWidth = yGeometry.gradient;
      const gridLeft = Math.max(yGeometry.left, xGeometry.left);
      const gridRight = xGeometry.right;
      const visibleCount = Math.max(1, this.pvnames.filter((_, i) => zoomIndexVisible(i, this.pvnames.length, this.zoomStart, this.zoomEnd)).length);
      const bandWidth = Math.max(0, canvasWidth - gridLeft - gridRight) / visibleCount;
      const barWidth = bandWidth * 0.90;
      const labelSizeFloor = isUhdProfile ? 11 : 7;
      const labelSize = Math.max(7, Math.min(Math.max(labelSizeFloor, preferredLabelSize), Math.floor(barWidth - 2)));
      const labelsFitWidth = barWidth >= (isUhdProfile ? 11 : 9);
      const yNameGap = yGeometry.nameGap + (yGeometry.showTitle ? gridLeft - yGeometry.left : 0);
      this._gridGeometry = { left: gridLeft, right: gridRight, top: plotTop, bottom: bottomGrid };
      if (this.panel && this.panel.style && this.panel.style.setProperty) {
        this.panel.style.setProperty("--y-axis-zone", `${gridLeft - 2}px`);
        this.panel.style.setProperty("--plot-top", `${plotTop}px`);
        this.panel.style.setProperty("--plot-bottom", `${bottomGrid}px`);
        this.panel.style.setProperty("--plot-left", `${gridLeft}px`);
        this.panel.style.setProperty("--plot-right", `${gridRight}px`);
        this.panel.style.setProperty("--thermal-gradient-left", "10px");
        this.panel.style.setProperty("--thermal-gradient-width", `${Math.max(0, gradientLaneWidth - 8)}px`);
      }
      this._syncThermalGradientGeometry();

      // Internal readings use native bar labels. External readings are stored as
      // explicit [categoryIndex, y] anchors and rendered later by pixel-space
      // graphic groups so marker/text geometry is deterministic after rotation.
      const outsideTopLabelData = [];
      const outsideBottomLabelData = [];
      const data = samples.map((sample, index) => {
        const effectiveLimits = this._activeLimitsForPv(sample.pvname);
        const state = classifyForOperationMode(sample, effectiveLimits, this.operationMode);
        const fillColor = thermalColor(sample, effectiveLimits);
        const insideLabelStyle = readableLabelStyle(fillColor);
        const override = this.operationMode === "mode_1"
          ? (this.pvAlarmOverrides && this.pvAlarmOverrides[sample.pvname])
          : (this.pvThermalOverrides && this.pvThermalOverrides[sample.pvname]);
        const text = temperatureText(sample);
        const value = text === null ? null : Number(text);
        const geometry = barLabelGeometry(text, value, minY, maxY, plotHeight, labelSize);

        const datum = {
          value,
          valueText: text,
          pvname: sample.pvname,
          connected: Boolean(sample.connected),
          state,
          itemStyle: {
            color: fillColor,
            // Individual PV references use a stronger white outline instead
            // of a horizontal SP marker, keeping the reading unobstructed.
            borderColor: override ? "rgba(255,255,255,0.96)" : "rgba(255,255,255,0.12)",
            borderWidth: override ? 6 : 0,
          },
          label: { show: false },
          individualReference: override ? (this.operationMode === "mode_1" ? {
            mode: "ALARMS",
            setpoint: finiteNumber(effectiveLimits.setpoint),
            major_low: finiteNumber(effectiveLimits.major_low),
            minor_low: finiteNumber(effectiveLimits.minor_low),
            minor_high: finiteNumber(effectiveLimits.minor_high),
            major_high: finiteNumber(effectiveLimits.major_high),
          } : {
            mode: "THERMAL",
            setpoint: finiteNumber(effectiveLimits.setpoint),
            thermal_min: finiteNumber(effectiveLimits.thermal_min),
            thermal_max: finiteNumber(effectiveLimits.thermal_max),
          }) : null,
          tooltip: { show: Boolean(override) },
          emphasis: override ? {
            itemStyle: {
              borderColor: "#ffffff",
              borderWidth: 7,
              shadowBlur: 9,
              shadowColor: "rgba(255,255,255,0.30)",
            },
          } : undefined,
        };

        if (this.display.show_bar_values !== false && geometry.show && labelsFitWidth && plotHeight > 0) {
          if (geometry.mode === "inside" && !geometry.clippedSide) {
            datum.label = {
              show: true,
              formatter: `${text}°C`,
              position: "inside",
              rotate: 90,
              distance: 0,
              color: insideLabelStyle.color,
              textBorderColor: insideLabelStyle.textBorderColor,
              textBorderWidth: insideLabelStyle.textBorderWidth,
              fontFamily: family,
              fontSize: labelSize,
              fontWeight: 600,
            };
          } else {
            const labelPoint = {
              valueText: text,
              pvname: sample.pvname,
              clippedSide: geometry.clippedSide,
              labelPixels: geometry.labelPixels,
              value: [index, geometry.visibleValue],
            };
            if (geometry.direction === "bottom") outsideBottomLabelData.push(labelPoint);
            else outsideTopLabelData.push(labelPoint);
          }
        }

        return datum;
      });

      const labelFormatter = (params) => {
        const item = params && params.data;
        return item && item.valueText ? `${item.valueText}°C` : "";
      };
      const commonLabelText = {
        show: true,
        color: "#ffffff",
        fontFamily: family,
        fontSize: labelSize,
        fontWeight: 600,
        formatter: labelFormatter,
      };

      this._externalLabels = {
        top: outsideTopLabelData,
        bottom: outsideBottomLabelData,
        family,
        fontSize: labelSize,
      };

      const option = {
        animation: false,
        backgroundColor: COLORS.plot,
        textStyle: { color: COLORS.text, fontFamily: family },
        // ECharts 6 outerBounds can silently shrink the grid after label sizing.
        // Keep the explicit geometry shared with our clipped HTML reading layer.
        grid: { left: gridLeft, right: gridRight, top: plotTop, bottom: bottomGrid, containLabel: false, outerBoundsMode: "none" },
        tooltip: {
          trigger: "item",
          confine: true,
          appendToBody: false,
          backgroundColor: "rgba(18,22,28,0.96)",
          borderColor: "rgba(255,255,255,0.55)",
          borderWidth: 1,
          textStyle: { color: "#ffffff", fontFamily: family, fontSize: Math.max(11, xAxisFontSize, yAxisFontSize) },
          formatter: (params) => {
            const item = params && params.data;
            const ref = item && item.individualReference;
            if (!ref) return "";
            const lines = [`<strong>INDIVIDUAL PV · ${ref.mode}</strong>`];
            if (finiteNumber(ref.setpoint) !== null) lines.push(`SP ${formatLimit(ref.setpoint)}`);
            if (ref.mode === "ALARMS") {
              if (finiteNumber(ref.major_low) !== null) lines.push(`LOLO ${formatLimit(ref.major_low)}`);
              if (finiteNumber(ref.minor_low) !== null) lines.push(`LO ${formatLimit(ref.minor_low)}`);
              if (finiteNumber(ref.minor_high) !== null) lines.push(`HI ${formatLimit(ref.minor_high)}`);
              if (finiteNumber(ref.major_high) !== null) lines.push(`HIHI ${formatLimit(ref.major_high)}`);
            } else {
              if (finiteNumber(ref.thermal_min) !== null) lines.push(`TR Min ${formatLimit(ref.thermal_min)}`);
              if (finiteNumber(ref.thermal_max) !== null) lines.push(`TR Max ${formatLimit(ref.thermal_max)}`);
            }
            return lines.join("<br>");
          },
        },
        xAxis: {
          type: "category",
          triggerEvent: true,
          // Keep the real EPICS PV name as the category value. The visual
          // label is derived only by axisLabel.formatter so pointer events
          // (including double-click alias editing) always identify the exact PV.
          data: this.pvnames.slice(),
          axisLine: { onZero: false, lineStyle: { color: "#9aa1aa" } },
          axisTick: {
            show: showXAxisLabels,
            alignWithLabel: true,
            inside: false,
            length: 7,
            interval: (index) => (index % axisGap === 0),
            lineStyle: { color: "rgba(244,246,248,0.88)", width: 1 },
          },
          axisLabel: {
            show: showXAxisLabels,
            interval: 0,
            rotate: 55,
            color: "#e7e9ec",
            fontFamily: family,
            fontSize: xLabelSize,
            hideOverlap: true,
            align: "right",
            verticalAlign: "middle",
            width: xGeometry.width,
            overflow: "truncate",
            margin: xGeometry.margin,
            formatter: (value, index) => (showXAxisLabels && index % axisGap === 0
              ? axisLabelForPv(String(value), axisFields, this.display.pv_aliases)
              : ""),
          },
          splitLine: {
            show: true,
            lineStyle: { color: COLORS.grid, width: 0.5, opacity: 0.85 },
          },
        },
        yAxis: {
          type: "value",
          triggerEvent: true,
          name: yGeometry.showTitle ? "Temperature [°C]" : "",
          nameLocation: "middle",
          nameGap: yNameGap,
          nameRotate: 90,
          nameTextStyle: { color: COLORS.text, fontFamily: family, fontSize: yGeometry.titleFont, align: "center", verticalAlign: "middle" },
          min: minY,
          max: maxY,
          axisLine: { show: true, lineStyle: { color: "#9aa1aa" } },
          axisTick: {
            show: true,
            inside: true,
            length: 7,
            lineStyle: { color: "rgba(244,246,248,0.88)", width: 1 },
          },
          axisLabel: {
            color: COLORS.text,
            fontFamily: family,
            fontSize: yGeometry.tickFont,
            formatter: (value) => {
              const sp = finiteNumber(this.limits && this.limits.setpoint);
              if (sp !== null && Math.abs(Number(value) - sp) < 1e-9) return "";
              return axisDisplayNumber(value);
            },
          },
          splitLine: { show: true, lineStyle: { color: COLORS.grid, width: 0.5, opacity: 0.85 } },
        },
        dataZoom: [
          {
            type: "inside",
            xAxisIndex: 0,
            start: this.zoomStart,
            end: this.zoomEnd,
            zoomOnMouseWheel: true,
            moveOnMouseMove: true,
            moveOnMouseWheel: false,
            preventDefaultMouseMove: false,
          },
        ],
        series: [
          {
            id: "temperature",
            type: "bar",
            // Keep the physical zero baseline for the temperature value, but
            // never allow the hidden portion of a bar (for example 0 -> 20 °C
            // when Bot Limit is 20 °C) to overflow below/above the plot grid.
            clip: true,
            data,
            barWidth: "90%",
            barCategoryGap: "10%",
            barGap: "0%",
            // Per-item native labels are enabled only when the complete
            // vertical reading fits in the visible bar. Short/clipped bars use
            // the pixel-space external graphic layer.
            label: { show: false },
            emphasis: {
              focus: "none",
              scale: false,
              itemStyle: {
                borderColor: "#ffffff",
                borderWidth: 2.4,
                shadowBlur: 7,
                shadowColor: "rgba(255,255,255,0.24)",
              },
            },
            select: { disabled: true },
            markLine: {
              silent: true,
              symbol: ["none", "none"],
              animation: false,
              z: 10,
              data: alarmLines(limitsForOperationMode(this.limits, this.operationMode), minY, maxY, family, yAxisFontSize),
            },
          },
        ],
      };

      if (!initial) {
        // Keep the current x-axis zoom/pan state while replacing the complete
        // series, including markLine. This also reliably removes alarm lines
        // when a threshold is cleared in Settings.
        delete option.dataZoom;
        this.chart.setOption(option, {
          notMerge: false,
          lazyUpdate: true,
          replaceMerge: ["series"],
        });
      } else {
        this.chart.setOption(option, { notMerge: true, lazyUpdate: false });
      }
      this._scheduleExternalGraphics();
      this._refreshThresholdSummary();
      this._refreshHoverReadout();
    }

    _requestScaleEdit() {
      const bottom = finiteNumber(this.limits && this.limits.bottom_limit);
      const top = finiteNumber(this.limits && this.limits.top_limit);
      this.panel.dispatchEvent(new CustomEvent("temperature-scale-request", {
        bubbles: true,
        detail: {
          selectionKey: this.selectionKey,
          currentMin: this.currentYRange[0],
          currentMax: this.currentYRange[1],
          configuredMin: bottom,
          configuredMax: top,
        },
      }));
    }

    _bindAxisScaleTrigger() {
      const trigger = this.panel.querySelector(".y-axis-scale-trigger");
      if (!trigger) return;
      trigger.addEventListener("click", () => this._requestScaleEdit());
    }

    _bindChartEvents() {
      this.chart.on("finished", () => {
        this._scheduleExternalGraphics();
      });
      this.chart.on("mouseover", { seriesId: "temperature" }, (params) => {
        const item = params.data || {};
        if (!item.pvname) return;
        // ECharts may keep an emphasized bar when the pointer moves rapidly
        // between canvases or a click opens a modal before native mouseout.
        // Always downplay the previous state first, then explicitly highlight
        // exactly one current bar.
        this.clearHoverHighlight(false);
        this.hoveredPvname = item.pvname;
        this._hoverDataIndex = Number.isInteger(params.dataIndex) ? params.dataIndex : null;
        if (this._hoverDataIndex !== null) {
          try { this.chart.dispatchAction({ type: "highlight", seriesId: "temperature", dataIndex: this._hoverDataIndex }); } catch (_err) { /* no-op */ }
        }
        this._refreshHoverReadout();
        this.panel.dispatchEvent(new CustomEvent("temperature-bar-hover", {
          bubbles: true,
          detail: { selectionKey: this.selectionKey, pvname: item.pvname, dataIndex: this._hoverDataIndex },
        }));
      });
      this.chart.on("mouseout", { seriesId: "temperature" }, () => {
        this.clearHoverHighlight(true);
      });
      const zr = this.chart.getZr && this.chart.getZr();
      if (zr && typeof zr.on === "function") {
        this._globalOutHandler = () => this.clearHoverHighlight(true);
        zr.on("globalout", this._globalOutHandler);
      }
      this.chart.on("dblclick", (params) => {
        if (!params || params.componentType !== "xAxis") return;
        let pvname = typeof params.value === "string" && this.pvnames.includes(params.value)
          ? params.value
          : null;
        if (!pvname && Number.isInteger(params.dataIndex)
            && params.dataIndex >= 0 && params.dataIndex < this.pvnames.length) {
          pvname = this.pvnames[params.dataIndex];
        }
        if (!pvname) return;
        this.panel.dispatchEvent(new CustomEvent("temperature-pv-alias-request", {
          bubbles: true,
          detail: { selectionKey: this.selectionKey, pvname },
        }));
      });
      this.chart.on("click", (params) => {
        if (params && params.componentType === "yAxis") {
          this._requestScaleEdit();
          return;
        }
        if (params && params.componentType === "series" && params.seriesId === "temperature") {
          const item = params.data || {};
          if (!item.pvname) return;
          const sample = this.samples.get(item.pvname);
          this.clearHoverHighlight(true);
          this.panel.dispatchEvent(new CustomEvent("temperature-pv-config-request", {
            bubbles: true,
            detail: {
              selectionKey: this.selectionKey,
              pvname: item.pvname,
              value: sample && sample.connected ? finiteNumber(sample.value) : null,
            },
          }));
        }
      });
      this.chart.on("datazoom", () => {
        const option = this.chart.getOption();
        const dz = option.dataZoom && option.dataZoom[0];
        if (dz) {
          this.zoomStart = Number(dz.start) || 0;
          this.zoomEnd = Number(dz.end) || 100;
          if (this._suppressDataZoomRender) return;
          if (this._zoomRenderFrame) window.cancelAnimationFrame(this._zoomRenderFrame);
          this._zoomRenderFrame = window.requestAnimationFrame(() => {
            this._zoomRenderFrame = null;
            this._render(false);
          });
        }
      });
    }

    _bindToolbar() {
      this.panel.querySelectorAll("[data-chart-action]").forEach((button) => {
        button.addEventListener("click", () => {
          const action = button.dataset.chartAction;
          if (action === "zoom-in") this._setZoom(this._zoomedWindow(0.72));
          else if (action === "zoom-out") this._setZoom(this._zoomedWindow(1.38));
          else if (action === "pan-left") this._pan(-0.22);
          else if (action === "pan-right") this._pan(0.22);
          else if (action === "autoscale") {
            this.panel.dispatchEvent(new CustomEvent("temperature-scale-auto-request", {
              bubbles: true,
              detail: { selectionKey: this.selectionKey },
            }));
          }
          else if (action === "reset") {
            this.visibleOnlyY = false;
            this.verticalZoomRange = null;
            this._setZoom([0, 100]);
            this._render(false);
          }
        });
      });
    }

    _zoomedWindow(factor) {
      const center = (this.zoomStart + this.zoomEnd) / 2;
      const half = Math.max(2, ((this.zoomEnd - this.zoomStart) * factor) / 2);
      return [Math.max(0, center - half), Math.min(100, center + half)];
    }

    _setZoom(range) {
      let [start, end] = range;
      if (end - start < 2) end = Math.min(100, start + 2);
      if (start < 0) { end -= start; start = 0; }
      if (end > 100) { start -= end - 100; end = 100; }
      this.zoomStart = Math.max(0, start);
      this.zoomEnd = Math.min(100, end);
      this.chart.dispatchAction({ type: "dataZoom", start: this.zoomStart, end: this.zoomEnd });
    }

    _pan(direction) {
      const width = this.zoomEnd - this.zoomStart;
      const delta = width * direction;
      this._setZoom([this.zoomStart + delta, this.zoomEnd + delta]);
    }
  }

  window.TempCharts = {
    TemperatureChart,
    classify,
    classifyForOperationMode,
    thermalColor,
    COLORS,
    THERMAL_COLORS,
    THERMAL_COLOR_MATRIX,
    // Exported for deterministic installation/debug verification only.
    _test: {
      finiteNumber, axisDisplayNumber, plotRange, alarmLines, truncateDecimals, temperatureText, effectiveAlarmLimits, limitsForOperationMode, effectiveAlarmPvLimits, effectiveThermalLimits, classifyForOperationMode,
      dynamicBarWidth, fontSizeFor, zoomAwareLabelSize, estimateVerticalLabelLength, barLabelGeometry, barLabelPlacement,
      hexToRgb, rgbToHex, interpolateHex, buildThermalMatrix, matrixColor, relativeLuminance, readableLabelStyle,
      hoverPvLabel, displayPvName, axisPvLabel, axisLabelForPv, xAxisLabelGap, axisBottomGrid, xAxisGeometry, yAxisGeometry, externalLabelLayout,
      zoomIndexVisible, pixelInsidePlotX, naturalPvCompare, shouldNaturalSortSelection,
    },
  };
})();
