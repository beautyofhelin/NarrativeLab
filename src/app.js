import { measure, upTo, lastDay, median } from './measure.js';
import { fetchArticle, refresh, search, pageInfo, yesterday, FIRST_DAY } from './wiki.js';
import { NARRATIVES } from './narratives.js';
import { el, spindle, axis, curve, comparison } from './charts.js';
import { day, num, days, facts, halfShort, STATUS, PROBLEM } from './format.js';
import { drawCard, download } from './card.js';

const main = document.getElementById('main');
const status = document.getElementById('status');
const input = document.getElementById('q');
const suggestions = document.getElementById('suggestions');

const items = new Map(); // title -> series
const prefs = { mode: 'date', sort: 'peak', trueScale: false, raw: false, range: 'all', compare: 365 };
const sentTo = new Map(); // article title -> the name that was asked for
let snapshot = null;
let comparing = false; // the next search pick is added to the comparison
let renderId = 0;

const labelOf = (title) => NARRATIVES.find((n) => n.title === title)?.label || title;
const noteOf = (title) => NARRATIVES.find((n) => n.title === title)?.note;

function say(text, warn = false) {
  status.textContent = text;
  status.classList.toggle('warn', warn);
}

/* ---------- address: #t=Title (&t=Title ...) &d=YYYY-MM-DD ---------- */
function route() {
  const q = new URLSearchParams(location.hash.slice(1));
  const titles = [...new Set(q.getAll('t').map((t) => t.slice(0, 200)).filter(Boolean))].slice(0, 3);
  const d = q.get('d');
  return { titles, asOf: d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? d : null };
}
function address(titles, asOf) {
  const q = new URLSearchParams();
  for (const t of titles) q.append('t', t);
  if (asOf) q.set('d', asOf);
  return '#' + q;
}

/* ---------- data ---------- */
const fresh = new Map(); // title -> promise, so each page is updated once
function update(title) {
  if (!fresh.has(title)) {
    const item = items.get(title);
    const job = lastDay(item) >= yesterday() ? Promise.resolve(item) : refresh(item).then((next) => { items.set(title, next); return next; });
    job.catch(() => fresh.delete(title));
    fresh.set(title, job);
  }
  return fresh.get(title);
}

async function load(title, progress) {
  if (items.has(title)) {
    try {
      await update(title);
    } catch {
      say(savedNotice(), true);
    }
    return items.get(title);
  }
  const info = await pageInfo(title);
  if (!info) throw new Error('Wikipedia has no article called “' + title + '”.');
  if (info.disambiguation) throw new Error('“' + info.title + '” is a list of different meanings. Pick the exact article you want from the search.');
  if (!items.has(info.title)) {
    const series = await fetchArticle(info.title, progress);
    if (!series) throw new Error('Wikipedia has no recorded page views for “' + info.title + '”.');
    items.set(info.title, series);
    fresh.set(info.title, Promise.resolve(series));
  }
  if (title !== info.title) {
    items.set(title, items.get(info.title));
    sentTo.set(info.title, title);
  }
  return items.get(title);
}

const savedNotice = () => 'Couldn\'t get the live update, so this is the saved copy from ' + day(snapshot.taken) + ', with data through ' + day(snapshot.through) + '.';

async function updateAll() {
  const titles = NARRATIVES.map((n) => n.title).filter((t) => items.has(t));
  if (snapshot.through >= yesterday()) {
    say('Data through ' + day(snapshot.through) + '. That\'s the saved copy from ' + day(snapshot.taken) + ', and nothing newer is out yet.');
    return;
  }
  say('Showing the saved copy (through ' + day(snapshot.through) + ') while newer days load from Wikipedia…');
  let failed = 0;
  for (const title of titles) {
    try {
      await update(title);
    } catch {
      failed++;
      if (failed >= 3) break;
    }
  }
  if (failed) say(savedNotice(), true);
  else {
    const newest = titles.map((t) => lastDay(items.get(t))).sort().pop();
    say(newest > snapshot.through ? 'Live data through ' + day(newest) + '.' : 'Checked Wikipedia: nothing newer than ' + day(newest) + ' is out yet.');
  }
  if (!route().titles.length) render();
}

/* ---------- home: all narratives ---------- */
function toggle(label, key, options) {
  return el('div', { class: 'group', role: 'group', 'aria-label': label }, el('span', { text: label }),
    ...options.map(([value, text]) => el('button', {
      type: 'button', text, 'aria-pressed': String(prefs[key] === value), 'data-k': key + value,
      onclick: () => {
        prefs[key] = value;
        render(false);
        main.querySelector('[data-k="' + key + value + '"]')?.focus();
      },
    })));
}

function home(animate) {
  const rows = NARRATIVES.filter((n) => items.has(n.title))
    .map((n) => ({ ...n, m: measure(items.get(n.title)) }))
    .filter((r) => r.m.ok);
  const order = {
    peak: (a, b) => a.m.peakDate.localeCompare(b.m.peakDate),
    half: (a, b) => (a.m.halfLifeDays ?? 1e9) - (b.m.halfLifeDays ?? 1e9),
    now: (a, b) => b.m.nowShare - a.m.nowShare,
  };
  rows.sort(order[prefs.sort]);
  const measured = rows.filter((r) => r.m.wave && r.m.halfLifeDays !== null);
  const middle = median(measured.map((r) => r.m.halfLifeDays));
  const quiet = rows.filter((r) => r.m.status === 'quiet').length;
  const domain = { from: FIRST_DAY, to: rows.map((r) => r.m.end).sort().pop() };

  const axisPlot = el('span', { class: 'plot' });
  const sheet = el('div', { class: 'sheet' }, el('div', { class: 'axis' }, el('span'), axisPlot, el('span')));
  const plots = [];
  for (const r of rows) {
    const plot = el('span', { class: 'plot' + (animate ? ' enter' : '') });
    plots.push([plot, r.m]);
    const alive = ['peaking', 'rising', 'warm', 'hot'].includes(r.m.status);
    sheet.append(el('button', {
      type: 'button', class: 'row' + (alive ? ' alive' : ''),
      'aria-label': r.label + ': peak ' + day(r.m.peakDate) + ', half-life ' + halfShort(r.m) + ', ' + STATUS[r.m.status] + '. Open details.',
      onclick: () => { location.hash = address([r.title]); },
    },
    el('span', { class: 'name' }, r.label, el('small', { text: 'peak ' + day(r.m.peakDate) })),
    plot,
    el('span', { class: 'fact' }, el('b', { text: halfShort(r.m) }), ' half-life · ' + STATUS[r.m.status].toLowerCase())));
  }

  main.replaceChildren(
    el('h1', { text: 'How long does a narrative live?' }),
    el('p', { class: 'lede', text: 'Each shape is one story, drawn from how many people read its Wikipedia page. It swells when the crowd shows up and thins out when they drift off. Pick one to open it.' }),
    measured.length ? el('p', { class: 'finding' }, 'Half-life means how long until half the extra crowd left. For half of these ' + measured.length + ' waves, that took no more than ',
      el('b', { text: days(Math.round(middle)) }), ' after the peak. ' + quiet + ' of ' + rows.length + ' are quiet again.') : null,
    el('div', { class: 'controls' },
      toggle('Line up', 'mode', [['date', 'By date'], ['peak', 'From the peak']]),
      toggle('Sort', 'sort', [['peak', 'Peak date'], ['half', 'Half-life'], ['now', 'Heat now']]),
      toggle('Thickness', 'trueScale', [[false, 'Show small waves'], [true, 'True scale']])),
    el('div', { class: 'legend' },
      el('span', {}, el('i', { class: 'k-hot' }), 'Peak, and the fall to half'),
      el('span', {}, el('i', { class: 'k-revive' }), 'Revival'),
      el('span', {}, el('i', { class: 'k-body' }), 'Thickness: how close this story is to its own peak. Rows aren\'t compared with each other' + (prefs.trueScale ? '' : ', and small waves are drawn bigger'))),
    sheet,
    el('p', { class: 'small', text: 'Wikipedia readership is a proxy for public attention. It isn\'t price, volume or social media activity, and it isn\'t financial advice.' }),
  );

  const width = Math.max(120, Math.floor(axisPlot.parentElement.querySelector('.plot').clientWidth || sheet.clientWidth - 20));
  const plotWidth = Math.max(120, plots.length ? plots[0][0].clientWidth : width);
  axisPlot.append(axis({ width: plotWidth, mode: prefs.mode, domain }));
  for (const [plot, m] of plots) {
    plot.append(spindle(m, { width: plotWidth, height: 48, mode: prefs.mode, domain, trueScale: prefs.trueScale }));
  }
}

/* ---------- shared pieces ---------- */
const backButton = () => el('button', { type: 'button', class: 'back', text: '← All narratives', onclick: () => { comparing = false; location.hash = ''; } });

function actions(list, titles) {
  const through = list.map((i) => i.m.end).sort()[0];
  const link = location.origin + location.pathname + address(titles, through);
  const out = el('p', { class: 'small', role: 'status' });
  return el('div', {},
    el('div', { class: 'actions' },
      el('button', {
        type: 'button', text: 'Copy link to this view', 'data-action': 'share',
        onclick: async () => {
          history.replaceState(null, '', address(titles, through));
          try {
            await navigator.clipboard.writeText(link);
            out.textContent = 'Link copied. It opens this same view, with data through ' + day(through) + '.';
          } catch {
            out.textContent = 'Copy this link: ' + link;
          }
        },
      }),
      el('button', {
        type: 'button', text: 'Download image card', 'data-action': 'card',
        onclick: () => download(drawCard(list), 'narrativelab-' + (list.map((i) => i.name).join('-vs-').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'card') + '.png'),
      }),
      titles.length < 3 ? el('button', {
        type: 'button', text: 'Compare with another', 'data-action': 'compare',
        onclick: () => { comparing = true; input.value = ''; input.focus(); hint('Type the topic to compare with, or pick one below.', NARRATIVES.map((n) => n.title).filter((t) => !titles.includes(t)).slice(0, 8)); },
      }) : null),
    out);
}

function asOfNotice(asOf, titles) {
  return asOf ? el('p', { class: 'note' }, 'This is a shared view, so the numbers are as they stood with data up to ' + day(asOf) + '. ',
    el('a', { href: address(titles), text: 'Show the latest' })) : null;
}

/* ---------- one narrative ---------- */
function one(title, series, asOf) {
  const data = upTo(series, asOf);
  const m = measure(data);
  const name = labelOf(title);
  const wiki = el('a', { href: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(data.title.replaceAll(' ', '_')), rel: 'noreferrer', text: 'Wikipedia article “' + data.title + '”' });
  const head = [backButton(), el('h1', { text: name }), el('p', { class: 'small' }, wiki, m.ok ? ' · data ' + day(m.start) + ' to ' + day(m.end) : '')];
  if (!m.ok) {
    main.replaceChildren(...head, el('div', { class: 'problem', text: PROBLEM[m.reason] }));
    return;
  }
  const chartBox = el('div', { class: 'chart' });
  const notes = [];
  if (sentTo.has(title)) notes.push('“' + sentTo.get(title) + '” has no article of its own. Wikipedia sends it to “' + title + '”, so that wider article is what\'s measured here.');
  if (noteOf(title)) notes.push('About this article: ' + noteOf(title));
  for (const r of data.renames) notes.push('The page was renamed on ' + day(r.date) + '. Days before that were counted under “' + r.from + '”.');
  if (m.fixed.length) notes.push(num(m.fixed.length) + (m.fixed.length === 1 ? ' day' : ' days') + ' had a jump on only desktop or only mobile web, likely automated traffic. ' + num(m.removedViews) + ' of ' + num(m.totalViews) + ' views were removed.');
  if (!data.historyComplete) notes.push('This page has a very long edit history, so older renames might have been missed.');
  if (m.wave && m.riseDays === null && m.start > FIRST_DAY) notes.push('The page’s data only starts on ' + day(m.start) + ', when the story was already going.');

  main.replaceChildren(...head, ...[asOfNotice(asOf, [title])].filter(Boolean),
    el('ul', { class: 'stats' }, ...facts(m).map((f) => el('li', {}, el('h3', { text: f.key }), el('span', { class: 'big', text: f.value }), el('p', { text: f.text })))),
    el('div', { class: 'controls' },
      toggle('Show', 'range', [['all', 'All years'], ['wave', 'Around the peak']]),
      m.fixed.length ? toggle('Reported counts', 'raw', [[false, 'Hide'], [true, 'Show']]) : el('span')),
    chartBox,
    el('p', { class: 'small', text: 'Dark line: 7-day curve. Orange: from the peak to half. Dashed: quiet level. Rings: revivals. Wikipedia readership is a proxy for attention, not price or volume, and not financial advice.' }),
    ...notes.map((t) => el('p', { class: 'note', text: t })),
    actions([{ name, m }], [title]));

  const width = Math.max(260, chartBox.clientWidth - 26);
  if (prefs.range === 'wave') {
    // cut to a window around the peak without changing any measured value
    const end = Math.min(m.smoothed.length, m.peakIndex + 181);
    const cut = { ...m, smoothed: m.smoothed.slice(0, end), raw: m.raw.slice(0, end), views: m.views.slice(0, end), revivals: m.revivals.filter((r) => r.index < end), halfIndex: m.halfIndex !== null && m.halfIndex < end ? m.halfIndex : null };
    chartBox.append(...curve(cut, { width, from: m.peakIndex - 90, showRaw: prefs.raw }));
  } else {
    chartBox.append(...curve(m, { width, from: 0, showRaw: prefs.raw }));
  }
}

/* ---------- compare ---------- */
function compare(titles, loaded, asOf) {
  const list = titles.map((t, i) => ({ title: t, name: labelOf(t), m: measure(upTo(loaded[i], asOf)) }));
  const usable = list.filter((i) => i.m.ok);
  const chartBox = el('div', { class: 'chart' });
  const row = (label, get) => el('tr', {}, el('th', { scope: 'row', text: label }), ...usable.map((i) => el('td', { text: get(i.m) })));
  const longest = Math.max(365, ...usable.map((i) => i.m.smoothed.length - i.m.peakIndex));
  main.replaceChildren(...[
    backButton(),
    el('h1', { text: list.map((i) => i.name).join(' vs ') }),
    asOfNotice(asOf, titles),
    el('p', { class: 'lede', text: 'Each curve starts on its own peak day and is drawn as a share of its own peak. So you\'re comparing shapes, not sizes.' }),
    el('div', { class: 'legend' }, ...usable.map((i, k) => el('span', {}, el('span', { class: 'swatch b' + k }), i.name + ' ',
      el('button', { type: 'button', text: '×', 'aria-label': 'Remove ' + i.name, onclick: () => { location.hash = address(titles.filter((t) => t !== i.title), asOf); } })))),
    ...list.filter((i) => !i.m.ok).map((i) => el('p', { class: 'problem', text: i.name + ': ' + PROBLEM[i.m.reason] })),
    el('div', { class: 'controls' }, toggle('After the peak', 'compare', [[90, '90 days'], [365, '1 year'], [100000, 'Everything']])),
    chartBox,
    el('div', { class: 'table-wrap' }, el('table', {},
      el('tr', {}, el('td'), ...usable.map((i) => el('th', { scope: 'col', text: i.name }))),
      row('Peak', (m) => day(m.peakDate)),
      row('Readers a day at peak', (m) => num(m.peakViews)),
      row('Rise', (m) => (!m.wave ? 'no clear wave' : m.riseDays === null ? 'not visible' : days(m.riseDays))),
      row('Half-life', halfShort),
      row('Revivals', (m) => (m.wave ? num(m.revivals.length) : '–')),
      row('Now', (m) => STATUS[m.status]))),
    el('p', { class: 'small', text: 'Wikipedia readership is a proxy for public attention, not price or volume, and not financial advice.' }),
    usable.length ? actions(usable, titles) : null,
  ].filter(Boolean));
  chartBox.append(comparison(usable, { width: Math.max(260, chartBox.clientWidth - 26), from: -90, to: Math.min(prefs.compare, longest) }));
}

/* ---------- render ---------- */
async function render(animate = true) {
  if (!snapshot) return;
  const id = ++renderId;
  const { titles, asOf } = route();
  if (!titles.length) {
    document.title = 'NarrativeLab: how long does a narrative live?';
    home(animate);
    return;
  }
  document.title = titles.map(labelOf).join(' vs ') + ' · NarrativeLab';
  if (titles.some((t) => !items.has(t))) {
    const progress = el('p', { text: 'Reading Wikipedia…' });
    main.replaceChildren(backButton(), el('h1', { text: titles.join(' vs ') }), progress, el('p', { class: 'small', text: 'A new topic takes a few seconds, since requests go out one at a time.' }));
    main.setAttribute('aria-busy', 'true');
  }
  try {
    const loaded = [];
    for (const t of titles) {
      loaded.push(await load(t, (text) => {
        const p = main.querySelector('[aria-busy] p, main > p');
        if (id === renderId && p) p.textContent = text;
      }));
      if (id !== renderId) return;
    }
    // A name that Wikipedia redirects is shown under the article actually measured.
    const real = loaded.map((s) => s.title);
    if (real.some((t, i) => t !== titles[i])) {
      history.replaceState(null, '', address([...new Set(real)], asOf));
      render();
      return;
    }
    if (titles.length === 1) one(titles[0], loaded[0], asOf);
    else compare(titles, loaded, asOf);
  } catch (error) {
    if (id !== renderId) return;
    const offline = error.name === 'TypeError' || error.name === 'AbortError' || /answered/.test(error.message);
    main.replaceChildren(backButton(), el('div', { class: 'problem', role: 'alert' },
      el('p', { text: offline ? 'Couldn\'t get live data from Wikipedia, and there\'s no saved copy of this topic. Better to show nothing than a guess.' : error.message }),
      el('button', { type: 'button', text: 'Try again', onclick: () => render() })));
  } finally {
    if (id === renderId) main.removeAttribute('aria-busy');
  }
}

/* ---------- search ---------- */
function choose(title) {
  suggestions.hidden = true;
  input.value = '';
  const { titles, asOf } = route();
  const next = comparing && titles.length ? [...new Set([...titles, title])].slice(-3) : [title];
  comparing = false;
  location.hash = address(next, next.length > 1 ? asOf : null);
  main.focus();
}

function hint(message, titles = []) {
  suggestions.replaceChildren(el('li', { class: 'note', text: message }),
    ...titles.map((t) => el('li', {}, el('button', { type: 'button', text: t, onclick: () => choose(t) }))));
  suggestions.hidden = false;
}

let timer;
let asked = 0;
async function suggest(text) {
  const id = ++asked;
  try {
    const found = await search(text);
    if (id !== asked || input.value.trim() !== text) return found;
    if (found.length) hint(comparing ? 'Pick one to compare with:' : 'Pick an article:', found);
    else hint('Nothing found. Try other words.');
    return found;
  } catch {
    if (id === asked) hint('Search couldn\'t reach Wikipedia. The saved narratives still work.', NARRATIVES.map((n) => n.title).filter((t) => t.toLowerCase().includes(text.toLowerCase())));
    return null;
  }
}

input.addEventListener('input', () => {
  clearTimeout(timer);
  const text = input.value.trim();
  if (text.length < 2) { suggestions.hidden = true; return; }
  timer = setTimeout(() => suggest(text), 450);
});
document.getElementById('search').addEventListener('submit', async (e) => {
  e.preventDefault();
  clearTimeout(timer);
  const text = input.value.trim();
  if (!text) return;
  hint('Searching…');
  const found = await suggest(text);
  if (input.value.trim() !== text) return;
  // Enter or the Search button opens the best match straight away, same as picking it from the list.
  if (found && found.length) choose(found[0]);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !suggestions.hidden) { suggestions.hidden = true; comparing = false; input.focus(); }
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#search, [data-action="compare"]')) suggestions.hidden = true;
});

window.addEventListener('hashchange', () => {
  suggestions.hidden = true;
  if (location.hash === '#main') return;
  render();
  window.scrollTo(0, 0);
});
let lastWidth = window.innerWidth;
let resizing;
window.addEventListener('resize', () => {
  clearTimeout(resizing);
  resizing = setTimeout(() => {
    if (window.innerWidth !== lastWidth) { lastWidth = window.innerWidth; render(false); }
  }, 200);
});

try {
  const res = await fetch('./data/snapshot.json');
  if (!res.ok) throw new Error(String(res.status));
  snapshot = await res.json();
  for (const item of snapshot.items) items.set(item.title, item);
  render();
  updateAll();
} catch {
  say('Couldn\'t load the saved data. Try reloading the page.', true);
}
