import test from 'node:test';
import assert from 'node:assert/strict';
import { measure, smooth, median, percentile, cleanViews, upTo, addDays, daysBetween, aligned } from '../src/measure.js';

const series = (views) => ({ start: '2020-01-01', views });
const flat = (n, v) => new Array(n).fill(v);
// a straight climb and a straight fall: quiet 100, peak 1100 on day 140
const triangle = [...flat(100, 100), ...Array.from({ length: 40 }, (_, i) => 100 + (i + 1) * 25),
  ...Array.from({ length: 100 }, (_, i) => 1100 - (i + 1) * 10), ...flat(100, 100)];

test('date helpers cross months and leap years', () => {
  assert.equal(addDays('2020-02-28', 1), '2020-02-29');
  assert.equal(addDays('2020-12-31', 1), '2021-01-01');
  assert.equal(daysBetween('2020-01-01', '2021-01-01'), 366);
});

test('median and nearest-rank percentile', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.2), 2);
});

test('a one or two day blip disappears from the curve', () => {
  const s = smooth([...flat(10, 5), 9000, 9000, ...flat(10, 5)]);
  assert.ok(s.every((v) => v === 5));
});

test('known triangle: peak, rise and half-life', () => {
  const m = measure(series(triangle));
  assert.equal(m.quiet, 100);
  // days 135 to 141 hold 1000 1025 1050 1075 1100 1090 1080, so day 138 reads 1075
  assert.equal(m.peakIndex, 138);
  assert.equal(m.peakDate, addDays('2020-01-01', 138));
  // the 7-day median trims the sharp tip of the triangle
  assert.equal(m.peakViews, 1075);
  // 10% level is 100 + 97.5 = 197.5: last day at or below it before the peak is 100 + 3 * 25
  assert.equal(m.ignitionIndex, 102);
  assert.equal(m.riseDays, 36);
  // half level is 587.5: first falling value at or below it is 580 (day 191)
  assert.equal(m.halfIndex, 191);
  assert.equal(m.halfLifeDays, 53);
  assert.equal(m.revivals.length, 0);
  assert.equal(m.status, 'quiet');
});

test('a comeback must double from its low and reach a quarter of the peak', () => {
  const wave = (h) => [...flat(20, h), ...flat(60, 100)];
  const m = measure(series([...flat(200, 100), ...wave(1100), ...wave(600), ...wave(300)]));
  assert.equal(m.revivals.length, 1);
  assert.ok(Math.abs(m.revivals[0].share - 0.5) < 1e-9);
});

test('a comeback is counted even if the curve never got near quiet', () => {
  // falls to 15% of the peak, then climbs back to 80%
  const m = measure(series([...flat(200, 100), ...flat(20, 1100), ...flat(60, 250), ...flat(20, 900), ...flat(60, 100)]));
  assert.equal(m.revivals.length, 1);
});

test('a slow fall with a small bump is not a comeback', () => {
  const m = measure(series([...flat(200, 100), ...flat(20, 1100), ...flat(30, 500), ...flat(20, 700), ...flat(60, 100)]));
  assert.equal(m.revivals.length, 0);
});

test('a smaller wave before the main one is not a revival', () => {
  const m = measure(series([...flat(200, 100), ...flat(20, 700), ...flat(60, 100), ...flat(20, 1100), ...flat(100, 100)]));
  assert.equal(m.revivals.length, 0);
});

test('half-life is empty while attention stays above half', () => {
  const m = measure(series([...flat(200, 100), ...flat(50, 1000)]));
  assert.equal(m.halfLifeDays, null);
});

test('start of a wave that is already hot is unknown', () => {
  const m = measure(series([...flat(20, 1000), ...flat(200, 100)]));
  assert.equal(m.riseDays, null);
  assert.equal(m.ignitionDate, null);
});

test('steady, tiny and short series are not forced into a wave', () => {
  assert.equal(measure(series(flat(200, 500))).status, 'steady');
  assert.equal(measure(series(flat(200, 500))).wave, false);
  assert.equal(measure(series(flat(200, 3))).reason, 'small');
  assert.equal(measure(series(flat(30, 500))).reason, 'short');
});

test('a jump on one platform only is corrected', () => {
  const d = flat(200, 1000);
  const m = flat(200, 1000);
  for (let i = 100; i < 105; i++) m[i] = 200000;
  const out = cleanViews({ d, m, a: flat(200, 10) });
  assert.deepEqual(out.fixed, [100, 101, 102, 103, 104]);
  assert.equal(out.views[102], 2010);
  assert.equal(out.raw[102], 201010);
  const result = measure({ start: '2020-01-01', d, m, a: flat(200, 10) });
  assert.equal(result.removedViews, 5 * 199000);
  assert.equal(result.wave, false);
});

test('news that moves both platforms is kept', () => {
  const d = flat(200, 1000);
  const m = flat(200, 1000);
  for (let i = 100; i < 110; i++) { d[i] = 8000; m[i] = 20000; }
  const out = cleanViews({ d, m, a: flat(200, 0) });
  assert.equal(out.fixed.length, 0);
  assert.equal(measure({ start: '2020-01-01', d, m, a: flat(200, 0) }).peakViews, 28000);
});

test('cutting at a date keeps exactly the days up to it', () => {
  const item = { start: '2020-01-01', d: flat(10, 1), m: flat(10, 1), a: flat(10, 0) };
  assert.equal(upTo(item, '2020-01-05').d.length, 5);
  assert.equal(upTo(item, '2030-01-01'), item);
  assert.equal(upTo(item, '2019-01-01'), item);
  assert.equal(upTo(item, null), item);
});

test('aligned curves are offsets from the peak and shares of it', () => {
  const pts = aligned(measure(series(triangle)), -2, 2);
  assert.deepEqual(pts.map((p) => p.offset), [-2, -1, 0, 1, 2]);
  assert.equal(pts[2].share, 1);
});
