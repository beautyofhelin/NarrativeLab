// SVG drawing. Text is only ever set through textContent.
import { aligned, daysBetween, addDays } from './measure.js';
import { day, num } from './format.js';

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
}

export function svg(tag, attrs = {}, text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (text !== undefined) node.textContent = text;
  return node;
}

const f = (n) => Math.round(n * 10) / 10;
export const LIFE = { from: -90, to: 365 };
const SOFT = 0.7; // exponent that keeps small waves visible

/**
 * One narrative as a spindle: thickness is attention relative to its own peak.
 * mode 'date' places it on the shared calendar, mode 'peak' lines up all peaks.
 */
export function spindle(m, { width, height, mode, domain, trueScale }) {
  const root = svg('svg', { width, height, 'aria-hidden': 'true' });
  const mid = height / 2;
  const excess = m.peakViews - m.quiet || 1;
  const n = m.smoothed.length;
  const offset = mode === 'date' ? daysBetween(domain.from, m.start) : -m.peakIndex;
  const lo = mode === 'date' ? 0 : LIFE.from;
  const span = mode === 'date' ? daysBetween(domain.from, domain.to) : LIFE.to - LIFE.from;
  const x = (i) => ((i + offset - lo) / span) * width;
  const thick = (i) => {
    const share = Math.max(0, (m.smoothed[i] - m.quiet) / excess);
    return Math.min(1, share) ** (trueScale ? 1 : SOFT) * (mid - 3) + 0.6;
  };
  const first = Math.max(0, Math.ceil(lo - offset));
  const last = Math.min(n - 1, Math.floor(lo + span - offset));

  // one point per screen pixel, keeping the thickest day in each
  const points = [];
  for (let i = first; i <= last; i++) {
    const px = Math.round(x(i));
    const t = thick(i);
    const prev = points[points.length - 1];
    if (prev && prev[0] === px) prev[1] = Math.max(prev[1], t);
    else points.push([px, t]);
  }
  if (!points.length) return root;
  const outline = (list) =>
    'M' + list.map(([px, t]) => px + ' ' + f(mid - t)).join('L') +
    'L' + [...list].reverse().map(([px, t]) => px + ' ' + f(mid + t)).join('L') + 'Z';

  root.append(svg('line', { class: 'spine', x1: 0, x2: width, y1: mid, y2: mid }));
  root.append(svg('path', { class: 'shape', d: outline(points) }));

  if (m.wave) {
    const end = m.halfIndex ?? n - 1;
    const a = Math.round(x(m.peakIndex));
    const b = Math.max(a + 2, Math.round(x(Math.min(end, last))));
    const half = points.filter(([px]) => px >= a && px <= b);
    if (half.length > 1) root.append(svg('path', { class: 'shape half', d: outline(half) }));
    for (const r of m.revivals) {
      if (r.index >= first && r.index <= last) {
        root.append(svg('circle', { class: 'revive-dot', cx: f(x(r.index)), cy: f(mid - thick(r.index) - 2), r: 3 }));
      }
    }
    root.append(svg('circle', { class: 'peak-dot', cx: f(x(m.peakIndex)), cy: f(mid - thick(m.peakIndex)), r: 4 }));
  }
  if (['peaking', 'rising', 'hot', 'warm'].includes(m.status) && last === n - 1) {
    root.append(svg('circle', { class: 'live-dot', cx: f(x(n - 1)), cy: mid, r: 4 }));
  }
  return root;
}

export function axis({ width, mode, domain }) {
  const root = svg('svg', { width, height: 24, 'aria-hidden': 'true' });
  const ticks = [];
  if (mode === 'date') {
    const span = daysBetween(domain.from, domain.to);
    const step = width < 500 ? 2 : 1;
    for (let y = Number(domain.from.slice(0, 4)) + 1; y <= Number(domain.to.slice(0, 4)); y += step) {
      ticks.push([(daysBetween(domain.from, y + '-01-01') / span) * width, String(y)]);
    }
  } else {
    const at = (d) => ((d - LIFE.from) / (LIFE.to - LIFE.from)) * width;
    for (const [d, label] of [[-90, '−90 d'], [0, 'peak'], [90, '+90 d'], [180, '+180 d'], [365, '+1 year']]) ticks.push([at(d), label]);
  }
  for (const [px, label] of ticks) {
    const anchor = px < 20 ? 'start' : px > width - 25 ? 'end' : 'middle';
    root.append(svg('line', { class: 'grid', x1: f(px), x2: f(px), y1: 18, y2: 24 }));
    root.append(svg('text', { x: f(px), y: 13, 'text-anchor': anchor }, label));
  }
  return root;
}

const short = (n) => (n >= 1e6 ? f(n / 1e6) + 'M' : n >= 1000 ? f(n / 1000) + 'k' : String(Math.round(n)));

function frame(width, height, max, format) {
  const root = svg('svg', { width, height });
  const pad = { l: 40, r: 6, t: 8, b: 22 };
  const w = width - pad.l - pad.r;
  const h = height - pad.t - pad.b;
  const y = (v) => pad.t + h - (v / max) * h;
  for (const share of [0, 0.5, 1]) {
    root.append(svg('line', { class: 'grid', x1: pad.l, x2: width - pad.r, y1: f(y(max * share)), y2: f(y(max * share)) }));
    root.append(svg('text', { x: pad.l - 5, y: f(y(max * share) + 4), 'text-anchor': 'end' }, format(max * share)));
  }
  return { root, pad, w, h, y };
}

const path = (pts) => (pts.length ? 'M' + pts.map((p) => f(p[0]) + ' ' + f(p[1])).join('L') : '');

/** Thin a long series to about two points per pixel, keeping each bucket's maximum. */
function thin(values, from, to, x) {
  const out = [];
  let bucket = null;
  for (let i = from; i <= to; i++) {
    const key = Math.round(x(i) * 2);
    if (bucket !== key) { out.push([x(i), values[i]]); bucket = key; }
    else out[out.length - 1][1] = Math.max(out[out.length - 1][1], values[i]);
  }
  return out;
}

/** The full curve of one narrative with a slider to read any day. */
export function curve(m, { width, from, showRaw }) {
  const a = Math.max(0, from);
  const b = m.smoothed.length - 1;
  let max = 1;
  for (let i = a; i <= b; i++) max = Math.max(max, m.smoothed[i], showRaw ? m.raw[i] : 0);
  const { root, pad, w, h, y } = frame(width, width < 500 ? 230 : 320, max, short);
  const x = (i) => pad.l + ((i - a) / Math.max(1, b - a)) * w;
  const base = pad.t + h;
  const line = thin(m.smoothed, a, b, x).map(([px, v]) => [px, y(v)]);
  if (showRaw) root.append(svg('path', { class: 'raw-line', d: path(thin(m.raw, a, b, x).map(([px, v]) => [px, y(v)])) }));
  root.append(svg('path', { class: 'area', d: path(line) + 'L' + f(x(b)) + ' ' + base + 'L' + f(x(a)) + ' ' + base + 'Z' }));
  if (m.wave) {
    const s = Math.max(a, m.peakIndex);
    const e = m.halfIndex ?? b;
    if (e >= s) {
      const part = thin(m.smoothed, s, e, x).map(([px, v]) => [px, y(v)]);
      const right = Math.max(x(e), x(s) + 2);
      root.append(svg('path', { class: 'half-area', d: path(part) + 'L' + f(right) + ' ' + base + 'L' + f(x(s)) + ' ' + base + 'Z' }));
    }
  }
  root.append(svg('path', { class: 'main-line', d: path(line) }));
  root.append(svg('line', { class: 'quiet-line', x1: pad.l, x2: width - pad.r, y1: f(y(m.quiet)), y2: f(y(m.quiet)) }));
  if (m.wave) {
    for (const r of m.revivals) if (r.index >= a) root.append(svg('circle', { class: 'revive-dot', cx: f(x(r.index)), cy: f(y(m.smoothed[r.index]) - 5), r: 4 }));
    if (m.peakIndex >= a) root.append(svg('circle', { class: 'peak-dot', cx: f(x(m.peakIndex)), cy: f(y(m.peakViews)), r: 5 }));
  }
  const startDate = addDays(m.start, a);
  const endDate = addDays(m.start, b);
  root.append(svg('text', { x: pad.l, y: base + 16 }, day(startDate)));
  root.append(svg('text', { x: width - pad.r, y: base + 16, 'text-anchor': 'end' }, day(endDate)));
  const marker = svg('line', { class: 'marker', y1: pad.t, y2: base, x1: -9, x2: -9 });
  root.append(marker);

  const readout = el('p', { class: 'readout', 'aria-live': 'polite' });
  const slider = el('input', { type: 'range', min: a, max: b, value: Math.max(a, m.peakIndex), 'aria-label': 'Read the curve day by day' });
  const show = () => {
    const i = Number(slider.value);
    marker.setAttribute('x1', f(x(i)));
    marker.setAttribute('x2', f(x(i)));
    readout.textContent = day(addDays(m.start, i)) + ': curve ' + num(m.smoothed[i]) + ' a day, that day alone ' + num(m.views[i]) +
      (m.raw[i] !== m.views[i] ? ' (reported ' + num(m.raw[i]) + ', corrected)' : '') + '.';
  };
  slider.addEventListener('input', show);
  root.addEventListener('pointermove', (e) => {
    const px = e.clientX - root.getBoundingClientRect().left;
    slider.value = Math.round(a + ((px - pad.l) / w) * (b - a));
    show();
  });
  slider.value = Math.max(a, m.peakIndex);
  show();
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'Daily readers from ' + day(startDate) + ' to ' + day(endDate) + ', highest around ' + day(m.peakDate));
  return [root, slider, readout];
}

/** Several narratives lined up on their peak day. */
export function comparison(list, { width, from, to }) {
  const { root, pad, w, h, y } = frame(width, width < 500 ? 250 : 340, 1, (v) => Math.round(v * 100) + '%');
  const x = (d) => pad.l + ((d - from) / (to - from)) * w;
  list.forEach(({ m }, k) => {
    const pts = aligned(m, from, to);
    const out = [];
    for (const p of pts) {
      const px = Math.round(x(p.offset) * 2) / 2;
      const prev = out[out.length - 1];
      if (prev && prev[0] === px) prev[1] = Math.min(prev[1], y(Math.min(1, p.share)));
      else out.push([px, y(Math.min(1, p.share))]);
    }
    root.append(svg('path', { class: 'cmp s' + k, d: path(out) }));
  });
  root.append(svg('line', { class: 'quiet-line', x1: f(x(0)), x2: f(x(0)), y1: pad.t, y2: pad.t + h }));
  for (const [d, label, anchor] of [[from, num(from) + ' d', 'start'], [0, 'peak', 'middle'], [to, '+' + num(to) + ' d', 'end']]) {
    root.append(svg('text', { x: f(x(d)), y: pad.t + h + 16, 'text-anchor': anchor }, label));
  }
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', 'Attention curves lined up on their peak days');
  return root;
}
