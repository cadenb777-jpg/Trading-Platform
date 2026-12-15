/**
 * Markets → Economic data (#fred, code FRED): any of FRED's 800,000+ series from the St. Louis Fed.
 *   - Search by words ("consumer price index") or type a series id (CPIAUCSL). FRED's own search and category browser
 *     need the owner's free FRED key (Settings > Data connections); without one the page searches its list of
 *     popular series (src/macro/fredExplore.ts POPULAR) and still charts any id (the CSV download needs no key).
 *   - The chart: up to 6 series, FRED's units (level, change, % change from a year ago, annual rate, log), coarser
 *     frequency (average, last or sum), ranges, recession shading (USREC), "index to 100" to compare different units,
 *     the headline figures, FRED's notes, the release and its next date, and a CSV download.
 *   - Deep link: #fred/CPIAUCSL,UNRATE. The last view is remembered in this browser.
 * Maths in src/macro/fredExplore.ts (pure, tested); requests fred.search / fred.category / fred.info (helper 106,
 * engine/fredexplorer.py) and macro.series raw (any helper) for the readings.
 */
import { AreaSeries, LineType, type ISeriesApi } from 'lightweight-charts';
import { FRED_EXPLORER_HELPER_VERSION, engineRequest, helper, HELPER_NOT_RUNNING } from '../data/schwab';
import { AGGS, FREQS, POPULAR, RANGES, UNITS, aggregate, freqChoices, headline, looksLikeId, rangeStart, rebase, recessionSpans, searchPopular, toCsv, transform, type AggKey, type FreqKey, type Point, type RangeKey, type UnitsKey } from '../macro/fredExplore';
import { createLineChart, pageFrame, statCards } from '../ui/charts';
import { h } from '../ui/dom';
import { brief } from '../ui/brief';
import { saveText } from '../prospect/compare';

interface SeriesRow {
  id: string;
  title: string;
  units?: string;
  unitsShort?: string;
  frequency?: string;
  seasonal?: string;
  start?: string;
  end?: string;
  updated?: string;
  popularity?: number;
}
interface SeriesInfo extends SeriesRow {
  needsKey?: boolean;
  notes?: string;
  release?: { id: number; name: string; link?: string } | null;
  nextRelease?: string | null;
}
interface Loaded {
  id: string;
  data: Point[];
  info: SeriesInfo | null;
}

const MAX_LINES = 6;
const KEY = 'tp-fred-explorer';
const COLORS = ['--viz-1', '--viz-2', '--viz-3', '#b79cff', '#f2c14e', '#f07aa8'];
const colourOf = (i: number) => {
  const c = COLORS[i % COLORS.length];
  return c.startsWith('--') ? getComputedStyle(document.documentElement).getPropertyValue(c).trim() || '#5aaae6' : c;
};
const ready = () => helper.isConnected && (helper.version ?? 0) >= FRED_EXPLORER_HELPER_VERSION;
const popularTitle = (id: string) => POPULAR.find((p) => p.id === id)?.title;

function fmt(v: number, pct: boolean) {
  if (!Number.isFinite(v)) return '—';
  if (pct) return `${v.toFixed(2)}%`;
  const a = Math.abs(v);
  if (a >= 1e6) return v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (a >= 100) return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return v.toLocaleString('en-US', { maximumFractionDigits: a >= 1 ? 3 : 4 });
}

const niceDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function createFredPage() {
  // ----- Search -----
  const input = h('input', { class: 'input fe-search', type: 'search', 'aria-label': 'Search FRED', placeholder: 'Search FRED, e.g. consumer price index, mortgage rate, or an id like CPIAUCSL' });
  const searchBtn = h('button', { type: 'button', class: 'btn primary' }, 'Search');
  const browseBtn = h('button', { type: 'button', class: 'btn' }, 'Browse categories');
  const status = h('p', { class: 'muted small fe-status', role: 'status' });
  const results = h('div', { class: 'fe-results' });
  const topics = h('div', { class: 'chip-row fe-topics', 'aria-label': 'Popular series by topic' });
  const crumbs = h('nav', { class: 'fe-crumbs', 'aria-label': 'Category path' });

  // ----- Chart -----
  const unitsSel = h('select', { class: 'input', 'aria-label': 'Units' }, ...UNITS.map((u) => h('option', { value: u.key }, u.label)));
  const freqSel = h('select', { class: 'input', 'aria-label': 'Frequency' });
  const aggSel = h('select', { class: 'input', 'aria-label': 'How to combine readings' }, ...AGGS.map((a) => h('option', { value: a.key }, a.label)));
  const rangeRow = h('div', { class: 'fe-ranges', role: 'group', 'aria-label': 'Date range' });
  const recBox = h('input', { type: 'checkbox', id: 'fe-rec' }) as HTMLInputElement;
  const baseBox = h('input', { type: 'checkbox', id: 'fe-base' }) as HTMLInputElement;
  const csvBtn = h('button', { type: 'button', class: 'btn' }, 'Download CSV');
  const lineChips = h('div', { class: 'chip-row fe-lines', 'aria-label': 'Series on the chart' });
  const chartBox = h('div', { class: 'fe-chart' });
  const chartNote = h('p', { class: 'muted small fe-note' });
  const figures = h('div', { class: 'fe-figures' });
  const about = h('div', { class: 'fe-about' });
  const chartPanel = h(
    'section',
    { class: 'panel fe-chart-panel', 'aria-label': 'Chart' },
    h('div', { class: 'panel-head' }, h('h3', {}, 'Chart'), lineChips),
    h('div', { class: 'fe-controls' }, unitsSel, freqSel, aggSel, rangeRow, h('label', { class: 'fe-check', for: 'fe-rec' }, recBox, 'Recessions'), h('label', { class: 'fe-check', for: 'fe-base' }, baseBox, 'Index to 100'), csvBtn),
    chartBox,
    chartNote,
    figures,
    about,
  );

  const frame = pageFrame('Economic data', 'Every series on FRED, the St. Louis Fed’s free data service: search, chart, compare and download.', []);
  frame.body.append(
    h('section', { class: 'panel fe-search-panel', 'aria-label': 'Find a series' }, h('div', { class: 'fe-row' }, input, searchBtn, browseBtn), status, topics, crumbs, results),
    chartPanel,
  );

  const chart = createLineChart(chartBox, { height: 420, title: 'FRED' });
  let recSeries: ISeriesApi<'Area'> | null = null;
  let usrec: Point[] | null = null;
  let lines: Loaded[] = [];
  let range: RangeKey = '10Y';

  // ----- Remembered view -----
  function remember() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ ids: lines.map((l) => l.id), units: unitsSel.value, freq: freqSel.value, agg: aggSel.value, range, rec: recBox.checked }));
    } catch {
      /* not remembered */
    }
  }
  function recalled(): { ids?: string[]; units?: string; freq?: string; agg?: string; range?: RangeKey; rec?: boolean } {
    try {
      return JSON.parse(localStorage.getItem(KEY) || '{}');
    } catch {
      return {};
    }
  }
  const saved = recalled();
  unitsSel.value = saved.units ?? 'lin';
  aggSel.value = saved.agg ?? 'avg';
  range = RANGES.some((r) => r.key === saved.range) ? saved.range! : '10Y';
  recBox.checked = saved.rec ?? true;

  rangeRow.replaceChildren(
    ...RANGES.map((r) =>
      h('button', { type: 'button', class: 'fe-range', 'aria-pressed': String(r.key === range), onclick: () => ((range = r.key), draw()) }, r.key),
    ),
  );

  // ----- Topics (popular series, no key needed) -----
  const groups = [...new Set(POPULAR.map((p) => p.group))];
  topics.replaceChildren(
    h('span', { class: 'muted small' }, 'Popular:'),
    ...groups.map((g) => h('button', { type: 'button', class: 'chip', onclick: () => showRows(POPULAR.filter((p) => p.group === g).map((p) => ({ id: p.id, title: p.title })), `${g}: popular series`) }, g)),
  );

  function keyNote(): Node {
    return h(
      'span',
      {},
      'Showing popular series only. To search all 800,000+ FRED series, add your free FRED key in ',
      h('button', { type: 'button', class: 'link-btn', onclick: async () => (await import('../ui/settings')).openSettings('data') }, 'Settings > Data connections'),
      ' (get one at fredaccount.stlouisfed.org, it takes a minute).',
    );
  }

  /** A table of series; a row's title charts it, + adds it to the chart. */
  function showRows(rows: SeriesRow[], caption: string, note?: Node) {
    crumbs.replaceChildren();
    status.replaceChildren(caption, ...(note ? [' ', note] : []));
    if (!rows.length) return void results.replaceChildren(h('p', { class: 'muted small' }, 'Nothing found. Try fewer or other words, or type a series id.'));
    const full = rows.some((r) => r.frequency);
    results.replaceChildren(
      h(
        'table',
        { class: 'data-table fe-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Series'), h('th', {}, 'ID'), ...(full ? [h('th', {}, 'How often'), h('th', { class: 'fe-wide' }, 'Units'), h('th', { class: 'fe-wide' }, 'Dates'), h('th', { class: 'fe-wide' }, 'Updated')] : []), h('th', {}, h('span', { class: 'visually-hidden' }, 'Add')))),
        h(
          'tbody',
          {},
          ...rows.map((r) =>
            h(
              'tr',
              {},
              h('td', {}, h('button', { type: 'button', class: 'link-btn fe-title', title: `Chart ${r.id}`, onclick: () => void show([r.id], true) }, r.title)),
              h('td', { class: 'mono' }, r.id),
              ...(full
                ? [
                    h('td', {}, [r.frequency, r.seasonal && r.seasonal !== 'NSA' ? `(${r.seasonal})` : ''].filter(Boolean).join(' ')),
                    h('td', { class: 'fe-wide small' }, r.unitsShort || r.units || ''),
                    h('td', { class: 'fe-wide mono small' }, r.start && r.end ? `${r.start.slice(0, 4)}–${r.end.slice(0, 4)}` : ''),
                    h('td', { class: 'fe-wide mono small' }, (r.updated ?? '').slice(0, 10)),
                  ]
                : []),
              h('td', {}, h('button', { type: 'button', class: 'btn small', title: `Add ${r.id} to the chart`, 'aria-label': `Add ${r.id} to the chart`, onclick: () => void add(r.id) }, '+ Compare')),
            ),
          ),
        ),
      ),
    );
  }

  async function search() {
    const text = input.value.trim();
    if (!text) return;
    if (looksLikeId(text) && !text.includes(' ') && text === text.toUpperCase()) {
      void show([text.toUpperCase()], true);
    }
    const local = () => showRows(searchPopular(text).map((p) => ({ id: p.id, title: p.title })), `Popular series matching “${text}”.`, keyNote());
    if (!ready()) return local();
    status.textContent = 'Searching FRED…';
    try {
      const r = await engineRequest<{ results: SeriesRow[]; count: number; needsKey: boolean }>('fred.search', { text }, 30000);
      if (r.needsKey) return local();
      showRows(r.results, `${r.count.toLocaleString('en-US')} FRED series match “${text}”${r.count > r.results.length ? `; the ${r.results.length} most popular` : ''}.`);
    } catch (err) {
      showRows(searchPopular(text).map((p) => ({ id: p.id, title: p.title })), `FRED’s search didn’t answer (${(err as Error).message}). Popular series matching “${text}”:`);
    }
  }

  async function browse(categoryId = 0) {
    if (!ready()) return void status.replaceChildren(helper.isConnected ? `Browsing needs helper ${FRED_EXPLORER_HELPER_VERSION} (it installs by itself).` : HELPER_NOT_RUNNING);
    status.textContent = 'Loading FRED’s categories…';
    try {
      const r = await engineRequest<{ needsKey: boolean; path: { id: number; name: string }[]; children: { id: number; name: string }[]; series: SeriesRow[] }>('fred.category', { categoryId }, 45000);
      if (r.needsKey) return void status.replaceChildren(keyNote());
      if (r.series.length) showRows(r.series, `${r.series.length} most popular series in ${r.path[r.path.length - 1]?.name ?? 'this category'}.`);
      else (results.replaceChildren(), (status.textContent = r.children.length ? 'Pick a category.' : 'This category has no series.'));
      crumbs.replaceChildren(
        h('button', { type: 'button', class: 'link-btn', onclick: () => void browse(0) }, 'All categories'),
        ...r.path.flatMap((p) => [h('span', { class: 'muted' }, ' › '), h('button', { type: 'button', class: 'link-btn', onclick: () => void browse(p.id) }, p.name)]),
        r.children.length ? h('div', { class: 'chip-row fe-subcats' }, ...r.children.map((c) => h('button', { type: 'button', class: 'chip', onclick: () => void browse(c.id) }, c.name))) : '',
      );
    } catch (err) {
      status.textContent = (err as Error).message;
    }
  }

  // ----- Loading series -----
  async function load(id: string): Promise<Loaded> {
    const [d, info] = await Promise.all([
      engineRequest<{ data: Point[] }>('macro.series', { series: id, raw: true, since: '1850-01-01', limit: 200000 }, 60000),
      ready() ? engineRequest<SeriesInfo>('fred.info', { series: id }, 30000).catch(() => null) : Promise.resolve(null),
    ]);
    return { id, data: d.data, info: info && !info.needsKey ? info : null };
  }

  async function show(ids: string[], scroll = false) {
    if (!helper.isConnected) return void (chartNote.textContent = HELPER_NOT_RUNNING);
    const want = [...new Set(ids.map((s) => s.trim().toUpperCase()).filter(Boolean))].slice(0, MAX_LINES);
    if (!want.length) return;
    chartNote.textContent = `Loading ${want.join(', ')}…`;
    const got = await Promise.allSettled(want.map((id) => lines.find((l) => l.id === id) ?? load(id)));
    const ok = got.flatMap((g) => (g.status === 'fulfilled' ? [g.value as Loaded] : []));
    const failed = want.filter((_, i) => got[i].status === 'rejected');
    if (!ok.length) return void (chartNote.textContent = `Couldn’t load ${failed.join(', ')}: ${(got.find((g) => g.status === 'rejected') as PromiseRejectedResult).reason?.message ?? 'no data'}. Check the id on FRED.`);
    lines = ok;
    if (lines.length > 1 && unitsSel.value === 'lin') baseBox.checked = new Set(lines.map((l) => l.info?.units ?? l.id)).size > 1;
    draw(failed.length ? `Couldn’t load ${failed.join(', ')}.` : '');
    if (scroll) chartPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function add(id: string) {
    if (lines.some((l) => l.id === id)) return;
    if (lines.length >= MAX_LINES) return void (chartNote.textContent = `Up to ${MAX_LINES} series at once: remove one first.`);
    await show([...lines.map((l) => l.id), id], true);
  }

  // ----- Drawing -----
  function draw(extra = '') {
    for (const b of rangeRow.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.textContent === range));
    if (!lines.length) {
      chart.set([]);
      chartNote.textContent = 'Search above or pick a popular series to chart it.';
      return;
    }
    // frequency choices follow the coarsest series on the chart
    const coarsest = lines.reduce((a, b) => (freqChoices(a.data).length <= freqChoices(b.data).length ? a : b));
    const choices = freqChoices(coarsest.data);
    const keep = choices.includes(freqSel.value as FreqKey) ? freqSel.value : (saved.freq && choices.includes(saved.freq as FreqKey) ? saved.freq : 'native');
    freqSel.replaceChildren(...FREQS.filter((f) => choices.includes(f.key)).map((f) => h('option', { value: f.key }, f.key === 'native' ? 'Frequency as published' : f.label)));
    freqSel.value = keep;
    aggSel.disabled = freqSel.value === 'native';

    const units = unitsSel.value as UnitsKey;
    const pct = UNITS.find((u) => u.key === units)!.pct;
    const shaped = lines.map((l) => transform(aggregate(l.data, freqSel.value as FreqKey, aggSel.value as AggKey), units));
    const last = shaped.reduce((m, s) => (s.length && s[s.length - 1].time > m ? s[s.length - 1].time : m), '');
    const from = rangeStart(last, range);
    const inRange = shaped.map((s) => s.filter((p) => p.time >= from));
    const based = baseBox.checked ? inRange.map((s) => rebase(s, from)) : inRange;
    const name = (l: Loaded) => l.info?.title ?? popularTitle(l.id) ?? l.id;
    const specs = lines.map((l, i) => ({ name: l.id, color: colourOf(i), data: based[i] }));
    const format = (v: number) => (baseBox.checked ? v.toFixed(1) : fmt(v, pct));
    chart.chart.applyOptions({ localization: { priceFormatter: format } });
    chart.set(specs);
    drawRecessions(based);

    lineChips.replaceChildren(
      ...lines.map((l, i) =>
        h(
          'span',
          { class: 'chip fe-line', title: name(l) },
          h('i', { class: 'fe-swatch', style: `background:${colourOf(i)}` }),
          l.id,
          h('button', { type: 'button', class: 'icon-btn fe-x', 'aria-label': `Remove ${l.id}`, title: `Remove ${l.id}`, onclick: () => ((lines = lines.filter((x) => x !== l)), draw()) }, '×'),
        ),
      ),
    );
    const unitWords = UNITS.find((u) => u.key === units)!.label;
    const freqWords = freqSel.value === 'native' ? '' : ` · ${FREQS.find((f) => f.key === freqSel.value)!.label.toLowerCase()} ${AGGS.find((a) => a.key === aggSel.value)!.label.toLowerCase()}`;
    const empties = lines.filter((_, i) => !based[i].length).map((l) => l.id);
    chartNote.textContent = [
      `${unitWords}${freqWords}${baseBox.checked ? ' · each line = 100 at the start of the range' : ''}. Source: FRED, Federal Reserve Bank of St. Louis.`,
      recBox.checked ? 'Shaded: US recessions (NBER).' : '',
      empties.length ? `No readings in this range for ${empties.join(', ')}.` : '',
      extra,
    ].filter(Boolean).join(' ');

    // figures + about: the first series
    const first = lines[0];
    const f = headline(inRange[0]);
    // a change in a figure that is already a % is in points (never a % of a %)
    const change = (d: number) => (pct ? `${signed(d, 2)} pts` : `${d > 0 ? '+' : ''}${fmt(d, false)}`);
    const unitText = pct ? '' : first.info?.unitsShort ? ` ${first.info.unitsShort}` : '';
    figures.replaceChildren(
      h('h4', { class: 'fe-name' }, name(first)),
      f
        ? statCards([
            { label: 'Latest', value: fmt(f.latest.value, pct), hint: `${niceDate(f.latest.time)}${unitText}` },
            { label: 'Change from the reading before', value: f.prev ? change(f.latest.value - f.prev.value) : '—', hint: f.prev ? `since ${niceDate(f.prev.time)}` : 'no earlier reading' },
            { label: 'Change from a year ago', value: f.yearAgo != null ? change(f.latest.value - f.yearAgo) : '—', hint: f.yearAgo == null ? 'no reading a year earlier' : !pct && f.yearAgo > 0 ? `${signed(((f.latest.value / f.yearAgo) - 1) * 100, 2)}%` : '' },
            { label: `High in range`, value: fmt(f.high.value, pct), hint: niceDate(f.high.time) },
            { label: `Low in range`, value: fmt(f.low.value, pct), hint: niceDate(f.low.time) },
            { label: 'Where it sits', value: `${f.percentile.toFixed(0)}th percentile`, hint: 'share of readings in the range at or below the latest' },
          ])
        : h('p', { class: 'muted small' }, 'No readings in this range.'),
    );
    const info = first.info;
    about.replaceChildren(
      ...(info
        ? [
            h(
              'dl',
              { class: 'kv fe-kv' },
              h('dt', {}, 'Units'), h('dd', {}, info.units || '—'),
              h('dt', {}, 'How often'), h('dd', {}, [info.frequency, info.seasonal].filter(Boolean).join(', ') || '—'),
              h('dt', {}, 'Dates'), h('dd', {}, info.start && info.end ? `${info.start} to ${info.end}` : '—'),
              h('dt', {}, 'Last updated by FRED'), h('dd', {}, (info.updated ?? '').slice(0, 16) || '—'),
              ...(info.release ? [h('dt', {}, 'Release'), h('dd', {}, info.release.name)] : []),
              ...(info.nextRelease ? [h('dt', {}, 'Next release'), h('dd', {}, niceDate(info.nextRelease))] : []),
            ),
            info.notes ? h('details', { class: 'fe-notes' }, h('summary', {}, 'About this series (FRED’s notes)'), h('p', { class: 'small' }, brief(info.notes, 3000))) : '',
          ]
        : [h('p', { class: 'muted small' }, ready() ? 'FRED’s notes, release and next release date show here with your free FRED key (Settings > Data connections).' : '')]),
      h('a', { class: 'small', href: `https://fred.stlouisfed.org/series/${encodeURIComponent(first.id)}`, target: '_blank', rel: 'noopener noreferrer' }, `${first.id} on FRED ↗`),
    );
    csvBtn.onclick = () => saveText(`${lines.map((l) => l.id).join('_')}.csv`, toCsv(lines.map((l, i) => ({ name: `${l.id} (${baseBox.checked ? 'index' : unitWords})`, data: based[i] }))));
    try {
      history.replaceState(null, '', `#fred/${lines.map((l) => l.id).join(',')}`);
    } catch {
      /* the hash stays */
    }
    remember();
  }

  /** Grey bands for US recessions across the dates shown (an area on its own hidden scale). */
  function drawRecessions(shown: Point[][]) {
    if (recSeries) {
      chart.chart.removeSeries(recSeries);
      recSeries = null;
    }
    if (!recBox.checked) return;
    const all = shown.flat();
    if (!all.length) return;
    const lo = all.reduce((m, p) => (p.time < m ? p.time : m), all[0].time);
    const hi = all.reduce((m, p) => (p.time > m ? p.time : m), all[0].time);
    if (!usrec) {
      void engineRequest<{ data: Point[] }>('macro.series', { series: 'USREC', raw: true, since: '1850-01-01', limit: 200000 }, 60000)
        .then((d) => ((usrec = d.data), draw()))
        .catch(() => (usrec = []));
      return;
    }
    const spans = recessionSpans(usrec).filter((s) => s.end >= lo && s.start <= hi);
    if (!spans.length) return;
    // one point per reading date shown: 1 inside a recession, 0 outside, drawn as steps
    const dates = [...new Set(all.map((p) => p.time))].sort();
    const data = dates.map((d) => ({ time: d, value: spans.some((s) => d >= s.start && d <= endOfMonth(s.end)) ? 1 : 0 }));
    const shade = getComputedStyle(document.documentElement).getPropertyValue('--text-muted').trim() || '#8892a6';
    recSeries = chart.chart.addSeries(AreaSeries, {
      priceScaleId: 'recessions',
      lineType: LineType.WithSteps,
      lineVisible: false,
      lineWidth: 1,
      lineColor: 'rgba(0,0,0,0)',
      topColor: hexAlpha(shade, 0.22),
      bottomColor: hexAlpha(shade, 0.22),
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });
    chart.chart.priceScale('recessions').applyOptions({ visible: false, scaleMargins: { top: 0, bottom: 0 } });
    recSeries.setData(data as never);
  }

  // ----- Events -----
  searchBtn.addEventListener('click', () => void search());
  input.addEventListener('keydown', (e) => e.key === 'Enter' && void search());
  browseBtn.addEventListener('click', () => void browse(0));
  for (const el of [unitsSel, freqSel, aggSel]) el.addEventListener('change', () => draw());
  recBox.addEventListener('change', () => draw());
  baseBox.addEventListener('change', () => draw());

  let started = false;
  return {
    el: frame.el,
    /** sub = series ids from the link (#fred/CPIAUCSL,UNRATE). */
    start(sub = '') {
      const ids = decodeURIComponent(sub).split(',').map((s) => s.trim()).filter(Boolean);
      if (ids.length && ids.join(',') !== lines.map((l) => l.id).join(',')) void show(ids);
      else if (!started) void show(saved.ids?.length ? saved.ids : ['CPIAUCSL']);
      started = true;
    },
    /** The command bar: "FRED consumer price index" searches, "FRED CPIAUCSL" charts. */
    open(text: string) {
      input.value = text;
      void search();
    },
    stop() {},
  };
}

function endOfMonth(d: string) {
  const [y, m] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

function hexAlpha(colour: string, a: number) {
  const m = /^#([0-9a-f]{6})$/i.exec(colour);
  if (!m) return `rgba(136,146,166,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function signed(v: number, digits: number) {
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;
}
