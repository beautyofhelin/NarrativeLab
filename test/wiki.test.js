import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoves, titleSpans } from '../src/wiki.js';

const note = (date, from, to) => ({ timestamp: date + 'T10:00:00Z', comment: 'Someone moved page [[' + from + ']] to [[' + to + ']]: reason' });

test('a rename gives the old title the days before the move', () => {
  const moves = parseMoves([note('2022-12-24', 'FTX (company)', 'FTX'), { timestamp: '2023-01-01T00:00:00Z', comment: 'typo' }]);
  assert.deepEqual(titleSpans('FTX', moves), [
    { title: 'FTX (company)', from: null, until: '2022-12-24' },
    { title: 'FTX', from: '2022-12-24', until: null },
  ]);
});

test('two renames in a row are followed back', () => {
  const spans = titleSpans('C', parseMoves([note('2021-05-01', 'B', 'C'), note('2020-03-01', 'A', 'B')]));
  assert.deepEqual(spans.map((s) => s.title), ['A', 'B', 'C']);
});

test('a move undone within a week is ignored', () => {
  const moves = parseMoves([note('2026-04-14', 'Vibe coding', 'Other name'), note('2026-04-14', 'Other name', 'Vibe coding')]);
  assert.equal(titleSpans('Vibe coding', moves).length, 1);
});

test('publishing from a draft is not a rename', () => {
  assert.equal(titleSpans('Web3', parseMoves([note('2021-11-10', 'User:Someone/Web3', 'Web3')])).length, 1);
});
