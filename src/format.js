// Plain-English wording for measured values. Shared by the page and the image card.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const day = (iso) => Number(iso.slice(8)) + ' ' + MONTHS[Number(iso.slice(5, 7)) - 1] + ' ' + iso.slice(0, 4);
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const days = (n) => num(n) + (n === 1 ? ' day' : ' days');
export const percent = (x) => (x > 0 && x < 0.005 ? '<1%' : Math.round(x * 100) + '%');

export const STATUS = {
  peaking: 'Peaked this month',
  rising: 'Climbing again',
  hot: 'Still above half',
  warm: 'Cooling off',
  embers: 'Barely alive',
  quiet: 'Quiet again',
  steady: 'No clear wave',
};

export const PROBLEM = {
  short: 'This page has fewer than 60 days of data, and that\'s too little to measure.',
  small: 'Too few readers to measure this one: its curve never reaches 50 views a day.',
};

export const halfShort = (m) => (!m.wave ? 'no wave' : m.halfLifeDays === null ? 'not yet' : days(m.halfLifeDays));

/** The measured facts, each with one plain sentence. */
export function facts(m) {
  if (!m.wave) {
    return [
      { key: 'Highest point', value: day(m.peakDate), text: 'The curve topped out at ' + num(m.peakViews) + ' readers a day, less than twice its quiet level of ' + num(m.quiet) + '.' },
      { key: 'Where it stands', value: num(m.nowViews) + ' a day', text: 'It gets read pretty steadily, so rise and half-life aren\'t measured.' },
    ];
  }
  const times = m.timesQuiet === null ? '' : ', ' + (m.timesQuiet >= 10 ? num(m.timesQuiet) : m.timesQuiet.toFixed(1)) + ' times its quiet level';
  const list = m.revivals.map((r) => day(r.date));
  const where = {
    peaking: 'The peak was only ' + days(m.daysSincePeak) + ' before the last day of data, so this wave might not be over yet.',
    rising: 'Readers are climbing again compared with the three months before.',
    hot: 'It still holds more than half of the extra attention it had at its peak.',
    warm: 'It keeps between a quarter and half of its peak’s extra attention.',
    embers: 'Only a little of the wave is left, under a quarter of the peak.',
    quiet: 'Under 10% of the peak’s extra attention is left.',
  }[m.status];
  return [
    { key: 'Peak', value: day(m.peakDate), text: 'At the top, about ' + num(m.peakViews) + ' people a day read the page' + times + '.' },
    { key: 'Rise', value: m.riseDays === null ? 'Not visible' : days(m.riseDays),
      text: m.riseDays === null ? 'The data starts with the topic already hot, so you can\'t see where the wave began.' : 'That\'s how long it took to go from a near-quiet page to the peak, starting ' + day(m.ignitionDate) + '.' },
    { key: 'Half-life', value: m.halfLifeDays === null ? 'Not yet' : days(m.halfLifeDays),
      text: m.halfLifeDays === null ? 'Half-life is how long until half the extra crowd left. That hasn\'t happened yet.' : 'Half-life is how long until half the extra crowd left. Here that happened by ' + day(m.halfDate) + '.' },
    { key: 'Revivals', value: num(m.revivals.length),
      text: list.length ? 'It came back to at least a quarter of its peak on ' + (list.length > 3 ? list.slice(-3).join(', ') + ', and earlier too' : list.join(', ')) + '.' : 'No comeback after the peak. It never doubled from a low and got back to a quarter of the peak.' },
    { key: 'Where it stands', value: STATUS[m.status], text: where + ' (Last 28 days: ' + percent(m.nowShare) + ' of the peak.)' },
  ];
}
