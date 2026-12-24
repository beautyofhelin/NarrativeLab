// Rebuild data/snapshot.json:  node scripts/make-snapshot.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { fetchArticle } from '../src/wiki.js';
import { lastDay } from '../src/measure.js';
import { NARRATIVES } from '../src/narratives.js';

const items = [];
for (const n of NARRATIVES) {
  const series = await fetchArticle(n.title);
  if (!series) throw new Error('No data for ' + n.title);
  items.push(series);
  console.log(n.title, series.start, series.d.length, JSON.stringify(series.renames));
}
const through = items.map((i) => lastDay(i)).sort().pop();
const out = { taken: new Date().toISOString().slice(0, 10), through, items };
await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(new URL('../data/snapshot.json', import.meta.url), JSON.stringify(out) + '\n');
