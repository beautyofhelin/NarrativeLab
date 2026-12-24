// Fetching from Wikipedia and Wikimedia. Works in the browser and in Node.
import { addDays, daysBetween } from './measure.js';

export const FIRST_DAY = '2015-07-01'; // the Pageviews API has nothing earlier
const ACTION = 'https://en.wikipedia.org/w/api.php';
const VIEWS = 'https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/en.wikipedia/';
// A browser sends its own identification. Adding any custom header would make
// it send a preflight request first, which the Pageviews API rejects (405).
const HEADERS = typeof window === 'undefined'
  ? { 'User-Agent': 'NarrativeLab/1.0 (https://github.com/beautyofhelin/NarrativeLab; beautyofhelin@gmail.com)' }
  : {};
const GAP_MS = 350;          // one request at a time, at most about 170 a minute
const HISTORY_PAGES = 30;    // 500 revisions each, newest first

let queue = Promise.resolve();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function request(url) {
  for (let attempt = 0; ; attempt++) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 20000);
    let res;
    try {
      res = await fetch(url, { headers: HEADERS, signal: stop.signal });
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 429 && attempt < 2) {
      await sleep(Math.min(30, Number(res.headers.get('retry-after')) || 5) * 1000);
      continue;
    }
    return res;
  }
}

/** All requests go through one queue so that they are paced. */
function paced(url) {
  const run = queue.then(() => request(url));
  queue = run.catch(() => {}).then(() => sleep(GAP_MS));
  return run;
}

async function action(params) {
  const q = new URLSearchParams({ format: 'json', formatversion: '2', origin: '*', ...params });
  const res = await paced(ACTION + '?' + q);
  if (!res.ok) throw new Error('Wikipedia answered ' + res.status);
  const data = await res.json();
  if (data.error) throw new Error('Wikipedia: ' + data.error.info);
  return data;
}

export async function search(text) {
  const data = await action({ action: 'query', list: 'search', srsearch: text, srlimit: '7', srnamespace: '0', srprop: '' });
  return data.query.search.map((r) => r.title);
}

export async function pageInfo(title) {
  const data = await action({ action: 'query', titles: title, redirects: '1', prop: 'pageprops', ppprop: 'disambiguation' });
  const page = data.query.pages[0];
  if (!page || page.missing || page.invalid) return null;
  return { title: page.title, disambiguation: Boolean(page.pageprops && 'disambiguation' in page.pageprops) };
}

/** Read move notes out of a page's revision list. */
export function parseMoves(revisions) {
  const moves = [];
  for (const r of revisions) {
    const m = /moved page \[\[([^\]|]+)\]\] to \[\[([^\]|]+)\]\]/.exec(r.comment || '');
    if (m) moves.push({ date: r.timestamp.slice(0, 10), from: m[1], to: m[2] });
  }
  return moves.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Which title held the article when. Walks back from the current title.
 * Moves that were undone within a week (vandalism, quick reverts) are dropped,
 * as are moves out of drafts and user pages.
 */
export function titleSpans(title, moves) {
  const list = [...moves];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (daysBetween(list[i].date, list[j].date) > 7) break;
      if (list[j].to === list[i].from) { list.splice(i, j - i + 1); i--; break; }
    }
  }
  const spans = [];
  let current = title;
  let until = null; // exclusive
  for (let i = list.length - 1; i >= 0; i--) {
    const move = list[i];
    if (move.to !== current || /^(Draft|User|Talk|Wikipedia)( talk)?:/i.test(move.from)) continue;
    spans.unshift({ title: current, from: move.date, until });
    until = move.date;
    current = move.from;
  }
  spans.unshift({ title: current, from: null, until });
  return spans;
}

export async function history(title) {
  const revisions = [];
  let next = {};
  let complete = false;
  for (let page = 0; page < HISTORY_PAGES; page++) {
    const data = await action({
      action: 'query', titles: title, prop: 'revisions', rvprop: 'timestamp|comment',
      rvlimit: 'max', rvend: FIRST_DAY + 'T00:00:00Z', ...next,
    });
    revisions.push(...(data.query.pages[0].revisions || []));
    if (!data.continue) { complete = true; break; }
    next = { rvcontinue: data.continue.rvcontinue };
  }
  const first = await action({ action: 'query', titles: title, prop: 'revisions', rvprop: 'timestamp', rvlimit: '1', rvdir: 'newer' });
  const created = first.query.pages[0].revisions?.[0]?.timestamp.slice(0, 10) || null;
  return { moves: parseMoves(revisions), created, complete };
}

const compact = (iso) => iso.replaceAll('-', '');
const PLATFORMS = { d: 'desktop', m: 'mobile-web', a: 'mobile-app' };

/** Daily human ("user") views on one platform. Days the API leaves out are zero. */
async function dailyViews(title, platform, from, to) {
  const url = VIEWS + platform + '/user/' + encodeURIComponent(title.replaceAll(' ', '_')) +
    '/daily/' + compact(from) + '/' + compact(to);
  const res = await paced(url);
  if (res.status === 404) return new Map();
  if (!res.ok) throw new Error('Wikimedia answered ' + res.status);
  const data = await res.json();
  return new Map(data.items.map((i) => [
    i.timestamp.slice(0, 4) + '-' + i.timestamp.slice(4, 6) + '-' + i.timestamp.slice(6, 8),
    i.views,
  ]));
}

export async function platformViews(title, from, to) {
  const out = {};
  for (const [key, platform] of Object.entries(PLATFORMS)) out[key] = await dailyViews(title, platform, from, to);
  return out;
}

const newestDay = (maps) => [...maps.d.keys(), ...maps.m.keys()].sort().pop();
const oldestDay = (maps) => [...maps.d.keys(), ...maps.m.keys()].sort()[0];

/** The latest day that can be expected to be published (yesterday, UTC). */
export const yesterday = () => addDays(new Date().toISOString().slice(0, 10), -1);

/** Views in the 30 days before `date`, desktop and mobile web together. */
function monthBefore(maps, date) {
  let sum = 0;
  for (let i = 1; i <= 30; i++) {
    const day = addDays(date, -i);
    sum += (maps.d.get(day) || 0) + (maps.m.get(day) || 0);
  }
  return sum;
}

/** Full series for an article, following earlier titles. */
export async function fetchArticle(title, progress = () => {}) {
  progress('Checking earlier names of the page\u2026');
  const { moves, created, complete } = await history(title);
  const end = yesterday();
  progress('Counting daily readers\u2026');
  const all = await platformViews(title, FIRST_DAY, end);
  const newest = newestDay(all);
  if (!newest) return null;

  // Newest rename first. An older title counts only if readers really were
  // there before the move: this rejects vandal moves and unrelated titles.
  const renames = [];
  const spans = titleSpans(title, moves);
  for (let i = spans.length - 2; i >= 0; i--) {
    const { title: old, until } = spans[i];
    if (until <= FIRST_DAY) break;
    progress('Counting readers under the old name \u201c' + old + '\u201d\u2026');
    const earlier = await platformViews(old, FIRST_DAY, addDays(until, -1));
    if (!(monthBefore(earlier, until) > monthBefore(all, until))) break;
    for (const key of Object.keys(PLATFORMS)) {
      for (const day of [...all[key].keys()]) if (day < until) all[key].delete(day);
      for (const [day, n] of earlier[key]) all[key].set(day, n);
    }
    renames.unshift({ date: until, from: old });
  }

  const first = oldestDay(all);
  // Before the page existed its title can still collect stray views.
  const start = !renames.length && created && created > first ? created : first;
  // The newest day may not be published yet: stop at the last day that has a count.
  const stop = daysBetween(newest, end) > 3 ? end : newest;
  const n = daysBetween(start, stop) + 1;
  if (n < 1) return null;
  const series = { title, start, created, renames, historyComplete: complete };
  for (const key of Object.keys(PLATFORMS)) {
    series[key] = Array.from({ length: n }, (_, i) => all[key].get(addDays(start, i)) || 0);
  }
  return series;
}

/** Add the days published since a saved series ended. */
export async function refresh(item) {
  const length = item.d.length;
  const last = addDays(item.start, length - 1);
  const fresh = await platformViews(item.title, addDays(last, -6), yesterday());
  const newest = newestDay(fresh);
  if (!newest || newest <= last) return item;
  const keep = Math.max(0, length - 6);
  const out = { ...item };
  for (const key of Object.keys(PLATFORMS)) {
    out[key] = item[key].slice(0, keep);
    for (let day = addDays(item.start, keep); day <= newest; day = addDays(day, 1)) out[key].push(fresh[key].get(day) || 0);
  }
  return out;
}
