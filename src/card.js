// The downloadable image card, drawn on a canvas in the browser.
import { facts, day, percent } from './format.js';
import { aligned } from './measure.js';

const W = 1200;
const H = 675;
const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const COLORS = ['#c2410c', '#0f766e', '#6d28d9'];

function fit(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let s = text;
  while (s && ctx.measureText(s + '…').width > width) s = s.slice(0, -1);
  return s + '…';
}

/** @param {{name: string, m: object}[]} list one narrative, or two to three to compare */
export function drawCard(list) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const text = (s, x, y, font, color = '#1c1a16', width = W - x - 50) => {
    c.font = font;
    c.fillStyle = color;
    c.fillText(fit(c, s, width), x, y);
  };
  c.fillStyle = '#f5f0e5';
  c.fillRect(0, 0, W, H);
  c.fillStyle = '#1c1a16';
  c.fillRect(50, 72, W - 100, 2);
  text('NarrativeLab', 50, 56, '700 30px ' + SERIF);
  text('How long does a narrative live?', 270, 56, '20px ' + SANS, '#625c50');

  const one = list.length === 1;
  const box = { x: 50, y: one ? 150 : 110, w: W - 100, h: one ? 250 : 320 };
  const from = -60;
  const to = 240;
  if (one) text(list[0].name, 50, 126, '700 44px ' + SERIF);
  c.fillStyle = '#fffcf5';
  c.fillRect(box.x, box.y, box.w, box.h);
  const x = (d) => box.x + ((d - from) / (to - from)) * box.w;
  list.forEach(({ m }, k) => {
    const pts = aligned(m, from, to);
    c.beginPath();
    pts.forEach((p, i) => {
      const py = box.y + box.h - 12 - Math.min(1, p.share) * (box.h - 28);
      if (i) c.lineTo(x(p.offset), py);
      else c.moveTo(x(p.offset), py);
    });
    c.strokeStyle = COLORS[k];
    c.lineWidth = 3;
    c.stroke();
  });
  c.fillStyle = '#625c50';
  c.fillRect(x(0), box.y, 1, box.h);
  text('peak day', x(0) + 16, box.y + 20, '15px ' + SANS, '#625c50');
  text('60 days before', box.x, box.y + box.h + 20, '15px ' + SANS, '#625c50');
  c.textAlign = 'right';
  text('240 days after', box.x + box.w, box.y + box.h + 20, '15px ' + SANS, '#625c50', 200);
  c.textAlign = 'left';

  if (one) {
    const { m } = list[0];
    const all = facts(m);
    const step = (W - 100) / all.length;
    all.forEach((item, i) => {
      const px = 50 + i * step;
      text(item.key.toUpperCase(), px, 475, '600 14px ' + SANS, '#625c50', step - 14);
      let size = 30;
      do { c.font = '700 ' + size + 'px ' + SERIF; size -= 1; } while (size > 17 && c.measureText(item.value).width > step - 14);
      text(item.value, px, 515, c.font, '#1c1a16', step - 14);
    });
    if (m.wave) text('Now: ' + percent(m.nowShare) + ' of the peak’s extra attention (last 28 days).', 50, 560, '18px ' + SANS);
  } else {
    list.forEach(({ name, m }, k) => {
      const py = 500 + k * 36;
      c.fillStyle = COLORS[k];
      c.fillRect(50, py - 11, 28, 6);
      const half = m.halfLifeDays === null ? 'not yet' : m.halfLifeDays + ' days';
      text(name + '  ·  peak ' + day(m.peakDate) + (m.wave ? '  ·  half-life ' + half : '  ·  no clear wave'), 92, py, '22px ' + SANS);
    });
  }
  const through = list.map((i) => i.m.end).sort()[0];
  text('English Wikipedia readership, a proxy for public attention. Not price or volume. Not financial advice.', 50, 624, '17px ' + SANS, '#625c50');
  text('Data through ' + day(through) + '  ·  Wikimedia Pageviews API  ·  beautyofhelin.github.io/NarrativeLab', 50, 650, '17px ' + SANS, '#625c50');
  return canvas;
}

export function download(canvas, filename) {
  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}
