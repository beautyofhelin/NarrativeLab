// Pure measurement code: no DOM, no network. Dates are "YYYY-MM-DD" strings in UTC.

export const RULES = Object.freeze({
  smoothingDays: 7,     // centred rolling median
  quietPercentile: 0.2, // the "quiet level"
  ignitionShare: 0.1,   // share of the peak's rise above quiet
  halfShare: 0.5,
  revivalShare: 0.25,
  nowDays: 28,
  freshPeakDays: 30,
  minPeakViews: 50,     // below this the counts are too small to read
  minWaveRatio: 2,      // peak must be at least this many times the quiet level
  minDays: 60,
  // One-platform spikes (see cleanViews)
  typicalWindow: 60,    // days on each side
  typicalFloor: 10,
  spikeTimes: 4,        // a platform is this many times its typical day ...
  spikeGap: 5,          // ... and this many times further up than the other one
  spikeMinViews: 500,
});

const DAY = 86400000;
export const toDay = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / DAY);
export const fromDay = (n) => new Date(n * DAY).toISOString().slice(0, 10);
export const addDays = (iso, n) => fromDay(toDay(iso) + n);
export const daysBetween = (a, b) => toDay(b) - toDay(a);

export function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Total daily views with one-platform spikes corrected.
 *
 * The API reports desktop, mobile web and app readers separately. News that
 * reaches people moves desktop and mobile web together. A count that jumps on
 * one of them while the other stays flat is very likely automated traffic that
 * was labelled as human. On such a day the jumping platform is replaced by what
 * it would have been had it moved like the other one.
 *
 * @param {{d: number[], m: number[], a?: number[]}} p desktop, mobile web, app
 */
export function cleanViews(p) {
  const typical = (list, i) =>
    Math.max(RULES.typicalFloor, median(list.slice(Math.max(0, i - RULES.typicalWindow), i + RULES.typicalWindow + 1)));
  const views = [];
  const raw = [];
  const fixed = [];
  for (let i = 0; i < p.d.length; i++) {
    let d = p.d[i];
    let m = p.m[i];
    const app = p.a ? p.a[i] : 0;
    raw.push(d + m + app);
    if (Math.max(d, m) > RULES.spikeMinViews) {
      const td = typical(p.d, i);
      const tm = typical(p.m, i);
      const rd = d / td;
      const rm = m / tm;
      const other = Math.max(1, Math.min(rd, rm));
      if (Math.max(rd, rm) >= RULES.spikeTimes && Math.max(rd, rm) / other >= RULES.spikeGap) {
        if (rd > rm) d = Math.round(td * other);
        else m = Math.round(tm * other);
        fixed.push(i);
      }
    }
    views.push(d + m + app);
  }
  return { views, raw, fixed };
}

/** Centred rolling median. The window is cut short at both ends of the series. */
export function smooth(views, width = RULES.smoothingDays) {
  const half = width >> 1;
  return views.map((_, i) => median(views.slice(Math.max(0, i - half), i + half + 1)));
}

/** Nearest-rank percentile, p between 0 and 1. */
export function percentile(values, p) {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

/**
 * Comebacks after the peak. `x` is extra attention as a share of the peak's.
 * A comeback needs the curve to have fallen under half, then to at least double
 * from its lowest point and reach RULES.revivalShare. It is over once it has
 * lost half of its own height. Each is dated at its highest day.
 */
function revivalsAfter(x, peak) {
  const found = [];
  let low = x[peak];
  let best = null;
  for (let i = peak + 1; i < x.length; i++) {
    if (best === null) {
      low = Math.min(low, x[i]);
      if (low <= RULES.halfShare && x[i] >= RULES.revivalShare && x[i] >= 2 * low) best = i;
    } else {
      if (x[i] > x[best]) best = i;
      if (x[i] <= x[best] / 2) { found.push(best); best = null; low = x[i]; }
    }
  }
  if (best !== null) found.push(best);
  return found;
}

/**
 * Measure one daily series.
 * @param {{start: string, views?: number[], d?: number[], m?: number[], a?: number[]}} series
 *   one number per day from `start`: either `views`, or the platform counts
 *   `d`, `m`, `a`, which are cleaned first.
 */
export function measure(series) {
  const { start } = series;
  const cleaned = series.views ? { views: series.views, raw: series.views, fixed: [] } : cleanViews(series);
  const { views, raw, fixed } = cleaned;
  if (!views || views.length < RULES.minDays) return { ok: false, reason: 'short' };
  const s = smooth(views);
  const date = (i) => addDays(start, i);

  let peak = 0;
  for (let i = 1; i < s.length; i++) if (s[i] > s[peak]) peak = i;
  if (s[peak] < RULES.minPeakViews) return { ok: false, reason: 'small', smoothed: s };

  const quiet = percentile(s, RULES.quietPercentile);
  const excess = s[peak] - quiet;
  const level = (share) => quiet + share * excess;
  const low = level(RULES.ignitionShare);

  let ignition = null;
  for (let i = peak - 1; i >= 0; i--) if (s[i] <= low) { ignition = i; break; }

  let half = null;
  for (let i = peak + 1; i < s.length; i++) if (s[i] <= level(RULES.halfShare)) { half = i; break; }

  const shares = s.map((v) => (excess > 0 ? Math.max(0, v - quiet) / excess : 0));
  const revivals = revivalsAfter(shares, peak);

  const recent = s.slice(-RULES.nowDays);
  const nowViews = median(recent);
  const nowShare = excess > 0 ? Math.max(0, (nowViews - quiet) / excess) : 0;
  const before = s.slice(-RULES.nowDays - 90, -RULES.nowDays);
  const rising = before.length >= 30 && nowViews >= 1.5 * median(before) && nowShare >= RULES.ignitionShare;
  const age = s.length - 1 - peak;

  const wave = s[peak] >= RULES.minWaveRatio * Math.max(quiet, 1);
  let status;
  if (!wave) status = 'steady';
  else if (age < RULES.freshPeakDays) status = 'peaking';
  else if (rising) status = 'rising';
  else if (nowShare >= RULES.halfShare) status = 'hot';
  else if (nowShare >= RULES.revivalShare) status = 'warm';
  else if (nowShare >= RULES.ignitionShare) status = 'embers';
  else status = 'quiet';

  return {
    ok: true,
    wave,
    views,
    raw,
    fixed,
    removedViews: fixed.reduce((sum, i) => sum + raw[i] - views[i], 0),
    totalViews: raw.reduce((sum, n) => sum + n, 0),
    smoothed: s,
    start,
    end: date(s.length - 1),
    quiet,
    peakIndex: peak,
    peakDate: date(peak),
    peakViews: s[peak],
    peakRawViews: views[peak],
    timesQuiet: quiet > 0 ? s[peak] / quiet : null,
    ignitionIndex: ignition,
    ignitionDate: ignition === null ? null : date(ignition),
    riseDays: ignition === null ? null : peak - ignition,
    halfIndex: half,
    halfDate: half === null ? null : date(half),
    halfLifeDays: half === null ? null : half - peak,
    daysSincePeak: age,
    revivals: revivals.map((i) => ({ index: i, date: date(i), share: shares[i] })),
    nowViews,
    nowShare,
    status,
  };
}

/** Cut a series so that it ends on `date` (used by shared links). */
export function upTo(series, date) {
  if (!date) return series;
  const n = daysBetween(series.start, date) + 1;
  if (!(n >= 1) || n >= series.d.length) return series;
  return { ...series, d: series.d.slice(0, n), m: series.m.slice(0, n), a: series.a.slice(0, n) };
}

export const lastDay = (series) => addDays(series.start, series.d.length - 1);

/** Points around the peak for comparisons: day offset and share of the peak's rise. */
export function aligned(m, fromOffset, toOffset) {
  const out = [];
  const excess = m.peakViews - m.quiet || 1;
  const a = Math.max(0, m.peakIndex + fromOffset);
  const b = Math.min(m.smoothed.length - 1, m.peakIndex + toOffset);
  for (let i = a; i <= b; i++) {
    out.push({ offset: i - m.peakIndex, share: Math.max(0, (m.smoothed[i] - m.quiet) / excess) });
  }
  return out;
}
