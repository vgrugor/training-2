import { bandColor } from './objects.js';

// Small SVG charts. Every mark carries data-tip; app.js shows it on tap, hover and focus.
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const W = 340;
const H = 170;
const PAD = { top: 18, right: 14, bottom: 24, left: 40 };
const plotW = W - PAD.left - PAD.right;
const plotH = H - PAD.top - PAD.bottom;

function niceTicks(min, max) {
  if (min === max) { min = Math.max(0, min - 1); max += 1; }
  const raw = (max - min) / 3;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const ticks = [];
  for (let v = Math.floor(min / step) * step; v < max + step * 0.999; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

const axis = (ticks, y, left = PAD.left) => ticks.map(({ value, label }) =>
  `<line class="grid" x1="${left}" x2="${W - PAD.right}" y1="${y(value)}" y2="${y(value)}"/>
   <text class="tick" x="${left - 6}" y="${y(value) + 4}" text-anchor="end">${esc(label)}</text>`).join('');

const svg = (label, body) => `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(label)}">${body}</svg>`;

// points: [{ x: days, value, label, tip, end }]; ticks are optional, for named levels.
export function lineChart({ label, points, ticks }) {
  const start = ticks ? 66 : PAD.left; // named levels need more room than numbers
  const values = points.map((p) => p.value);
  const scale = ticks || niceTicks(Math.min(...values), Math.max(...values)).map((value) => ({ value, label: String(value).replace('.', ',') }));
  const low = Math.min(...scale.map((t) => t.value));
  const high = Math.max(...scale.map((t) => t.value));
  const y = (v) => PAD.top + plotH * (high === low ? 0.5 : 1 - (v - low) / (high - low));
  const first = points[0].x;
  const span = points[points.length - 1].x - first;
  const x = (v) => start + 8 + (W - PAD.right - start - 16) * (span ? (v - first) / span : 0.5);
  const xs = points.map((p) => x(p.x));
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${xs[i]} ${y(p.value)}`).join('');
  const last = points.length - 1;
  const marks = points.map((p, i) => {
    const left = i ? (xs[i - 1] + xs[i]) / 2 : start;
    const right = i < last ? (xs[i] + xs[i + 1]) / 2 : W - PAD.right;
    return `<g class="mark" tabindex="0" role="img" data-tip="${esc(p.tip)}" aria-label="${esc(p.tip)}">
      <rect class="hit" x="${left}" y="${PAD.top}" width="${right - left}" height="${plotH}"/>
      <line class="cross" x1="${xs[i]}" x2="${xs[i]}" y1="${PAD.top}" y2="${PAD.top + plotH}"/>
      <circle class="dot ${p.open ? 'open' : ''}" cx="${xs[i]}" cy="${y(p.value)}" r="4.5"/></g>`;
  }).join('');
  const endLabel = `<text class="value" x="${Math.min(xs[last], W - PAD.right)}" y="${y(points[last].value) - 9}" text-anchor="${last ? 'end' : 'middle'}">${esc(points[last].end)}</text>`;
  const dates = `<text class="tick" x="${xs[0]}" y="${H - 6}" text-anchor="${last ? 'start' : 'middle'}">${esc(points[0].label)}</text>` +
    (last && span ? `<text class="tick" x="${xs[last]}" y="${H - 6}" text-anchor="end">${esc(points[last].label)}</text>` : '');
  return svg(label, `${axis(scale, y, start)}<path class="line" d="${path}"/>${marks}${endLabel}${dates}`);
}

// weeks: [{ label, ride, walk, total, tip }]
export function cardioChart({ label, weeks, target }) {
  const high = Math.max(200, ...niceTicks(0, Math.max(...weeks.map((w) => w.total), 1)));
  const ticks = niceTicks(0, high).map((value) => ({ value, label: String(value) }));
  const top = ticks[ticks.length - 1].value;
  const y = (v) => PAD.top + plotH * (1 - v / top);
  const band = plotW / weeks.length;
  const width = Math.min(24, band - 8);
  const rounded = (x, from, to) => {
    const r = Math.min(4, to - from);
    return `M${x} ${to}V${from + r}q0 ${-r} ${r} ${-r}h${width - 2 * r}q${r} 0 ${r} ${r}V${to}Z`;
  };
  const square = (x, from, to) => `M${x} ${to}V${from}h${width}V${to}Z`;
  const bars = weeks.map((w, i) => {
    const x = PAD.left + band * i + (band - width) / 2;
    const middle = y(w.ride);
    const ride = w.ride ? `<path class="ride" d="${(w.walk ? square : rounded)(x, middle, y(0))}"/>` : '';
    const walkBottom = w.ride ? middle - 2 : y(0);
    const walk = w.walk && walkBottom > y(w.total) ? `<path class="walk" d="${rounded(x, y(w.total), walkBottom)}"/>` : '';
    return `<g class="mark" tabindex="0" role="img" data-tip="${esc(w.tip)}" aria-label="${esc(w.tip)}">
      <rect class="hit" x="${PAD.left + band * i}" y="${PAD.top}" width="${band}" height="${plotH}"/>${ride}${walk}</g>
      ${i % 2 === (weeks.length - 1) % 2 ? `<text class="tick" x="${x + width / 2}" y="${H - 6}" text-anchor="middle">${esc(w.label)}</text>` : ''}`;
  }).join('');
  const line = (v) => `<line class="target" x1="${PAD.left}" x2="${W - PAD.right}" y1="${y(v)}" y2="${y(v)}"/>`;
  return svg(label, `${axis(ticks, y)}${bars}${line(target.min)}${line(target.max)}
    <text class="value" x="${W - PAD.right}" y="${y(target.max) - 5}" text-anchor="end">ціль ${target.min}–${target.max}</text>`);
}

const STEP_X = 52;
const scroller = (label, width, height, body) =>
  `<div class="scroller" tabindex="0" role="group" aria-label="${esc(label)}"><svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg></div>`;
const column = (i, height, tip, body) => `<g class="mark" tabindex="0" role="img" data-tip="${esc(tip)}" aria-label="${esc(tip)}">
  <rect class="hit" x="${i * STEP_X + 4}" y="0" width="${STEP_X}" height="${height}"/>${body}</g>`;

// The weight as a stack of plates, one plate per weight step. points: [{ value, label, tip, end }]
export function plateChart({ label, points, step }) {
  const most = Math.max(...points.map((p) => p.value), step);
  const plate = step * Math.ceil(most / step / 9); // keep tall stacks readable
  const size = 22;
  const floor = 30 + Math.ceil(most / plate) * size;
  const width = points.length * STEP_X + 12;
  const stacks = points.map((p, i) => {
    const x = i * STEP_X + 10;
    const count = Math.ceil(p.value / plate - 1e-9);
    const top = floor - (p.value / plate) * size;
    const plates = Array.from({ length: count }, (_, j) => {
      const y = Math.max(top, floor - (j + 1) * size);
      const height = Math.max(3, floor - j * size - y - 3);
      return `<rect x="${x}" y="${y}" width="40" height="${height}" rx="${Math.min(6, height / 2)}" fill="url(#${i === points.length - 1 ? 'hot' : 'iron'})"/>`;
    }).join('');
    return column(i, floor, p.tip, `${plates}<text class="value" x="${x + 20}" y="${top - 8}" text-anchor="middle">${esc(p.end)}</text>`) +
      `<text class="tick" x="${x + 20}" y="${floor + 24}" text-anchor="middle">${esc(p.label)}</text>`;
  }).join('');
  return scroller(label, width, floor + 32, `<rect x="4" y="${floor}" width="${width - 8}" height="6" rx="3" fill="url(#steel)"/>${stacks}`);
}

// Bands hang from a steel bar: the less they help, the higher they hang.
// points: [{ id, label, tip }]; levels: [{ id, name }] from least help to most.
export function bandChart({ label, points, levels }) {
  const y = (id) => 46 + levels.findIndex((l) => l.id === id) * 34;
  const height = 46 + levels.length * 34 + 14;
  const width = points.length * STEP_X + 12;
  const loops = points.map((p, i) => {
    const x = i * STEP_X + 30;
    const color = p.id === 'none' ? 'url(#steel)' : bandColor(p.id);
    return column(i, height - 24, p.tip, `<path d="M${x} 8V${y(p.id) - 14}" stroke="#5c5e65" stroke-width="3"/>
      <circle cx="${x}" cy="${y(p.id)}" r="12" fill="none" stroke="${color}" stroke-width="7"/>
      <circle cx="${x}" cy="${y(p.id)}" r="14" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="1.2"/>`) +
      `<text class="tick" x="${x}" y="${height - 6}" text-anchor="middle">${esc(p.label)}</text>`;
  }).join('');
  const lines = levels.map((l) => `<line class="grid" x1="0" x2="${width}" y1="${y(l.id)}" y2="${y(l.id)}"/>`).join('');
  const names = levels.map((l) => `<span style="top:${y(l.id) - 10}px">${esc(l.name)}</span>`).join('');
  return `<div class="hanging"><div class="names" aria-hidden="true">${names}</div>${scroller(label, width, height, `${lines}<rect x="0" y="3" width="${width}" height="7" rx="3" fill="url(#steel)"/>${loops}`)}</div>`;
}
