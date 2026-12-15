/**
 * The FRED explorer's maths (Markets > Economic data, src/pages/fredPage.ts). Pure and tested (fredExplore.test.ts).
 *   - units: FRED's own transformations (level, change, change from a year ago, % change, % change from a year ago,
 *     compounded annual rate, natural log), worked out here from the published levels so they work without a key;
 *   - frequency: averages (or the period's last value, or its sum) by week, month, quarter or year, like FRED's
 *     "Modify frequency";
 *   - recession spans from USREC, the date range, the headline figures and the CSV download;
 *   - POPULAR: well-known series to search without a FRED key (FRED's own search needs one).
 * A year ago is found by date (the reading nearest the same day a year earlier, within 6 days), never by
 * counting points, so a missing month gives no figure rather than a wrong one.
 */

export interface Point {
  time: string; // YYYY-MM-DD
  value: number;
}

export type UnitsKey = 'lin' | 'chg' | 'ch1' | 'pch' | 'pc1' | 'pca' | 'log';
export type FreqKey = 'native' | 'W' | 'M' | 'Q' | 'A';
export type AggKey = 'avg' | 'eop' | 'sum';

export const UNITS: { key: UnitsKey; label: string; pct: boolean }[] = [
  { key: 'lin', label: 'As published', pct: false },
  { key: 'chg', label: 'Change from the reading before', pct: false },
  { key: 'ch1', label: 'Change from a year ago', pct: false },
  { key: 'pch', label: '% change from the reading before', pct: true },
  { key: 'pc1', label: '% change from a year ago', pct: true },
  { key: 'pca', label: 'Compounded annual rate (%)', pct: true },
  { key: 'log', label: 'Natural log', pct: false },
];

export const FREQS: { key: FreqKey; label: string; perYear: number }[] = [
  { key: 'native', label: 'As published', perYear: Infinity },
  { key: 'W', label: 'Weekly', perYear: 52 },
  { key: 'M', label: 'Monthly', perYear: 12 },
  { key: 'Q', label: 'Quarterly', perYear: 4 },
  { key: 'A', label: 'Yearly', perYear: 1 },
];

export const AGGS: { key: AggKey; label: string }[] = [
  { key: 'avg', label: 'Average' },
  { key: 'eop', label: 'Last of the period' },
  { key: 'sum', label: 'Sum' },
];

export const RANGES = [
  { key: '1Y', years: 1 },
  { key: '5Y', years: 5 },
  { key: '10Y', years: 10 },
  { key: '20Y', years: 20 },
  { key: 'Max', years: 0 },
] as const;
export type RangeKey = (typeof RANGES)[number]['key'];

const DAY = 86400e3;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The same calendar day a year earlier (29 February -> 28 February). */
export function yearBefore(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${String(y - 1).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** Index of the last point on or before `d` (points in date order), or -1. */
function onOrBefore(points: Point[], d: string): number {
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].time <= d) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The reading a year before point i: the nearest to the same day a year earlier, within 6 days, else null. */
export function yearAgo(points: Point[], i: number): number | null {
  const target = ms(yearBefore(points[i].time));
  const j = onOrBefore(points, yearBefore(points[i].time));
  let best: number | null = null;
  let gap = Infinity;
  for (const k of [j, j + 1]) {
    if (k < 0 || k >= i) continue;
    const d = Math.abs(ms(points[k].time) - target) / DAY;
    if (d < gap) [best, gap] = [k, d];
  }
  return best != null && gap <= 6 ? points[best].value : null;
}

/** Readings per year, measured from the dates and rounded to the nearest usual frequency. */
export function perYear(points: Point[]): number {
  if (points.length < 2) return 1;
  const years = (ms(points[points.length - 1].time) - ms(points[0].time)) / (365.25 * DAY);
  if (years <= 0) return 1;
  const raw = (points.length - 1) / years;
  const usual = [1, 2, 4, 12, 26, 52, 260, 365];
  return usual.reduce((best, n) => (Math.abs(Math.log(n / raw)) < Math.abs(Math.log(best / raw)) ? n : best), usual[0]);
}

/** FRED's units transformation of a series (FRED's definitions, https://fred.stlouisfed.org/docs/api/fred/series_observations.html). */
export function transform(points: Point[], units: UnitsKey): Point[] {
  if (units === 'lin') return points.slice();
  const n = perYear(points);
  const out: Point[] = [];
  points.forEach((p, i) => {
    const prev = i > 0 ? points[i - 1].value : null;
    let v: number | null = null;
    if (units === 'log') v = p.value > 0 ? Math.log(p.value) : null;
    else if (units === 'chg') v = prev == null ? null : p.value - prev;
    else if (units === 'pch') v = prev ? (p.value / prev - 1) * 100 : null;
    else if (units === 'pca') v = prev && p.value / prev > 0 ? (Math.pow(p.value / prev, n) - 1) * 100 : null;
    else {
      const ago = yearAgo(points, i);
      if (ago != null) v = units === 'ch1' ? p.value - ago : ago ? (p.value / ago - 1) * 100 : null;
    }
    if (v != null && Number.isFinite(v)) out.push({ time: p.time, value: v });
  });
  return out;
}

/** The period a date falls in: its first day (weeks: the Friday that ends them, as FRED does). */
export function periodOf(d: string, f: Exclude<FreqKey, 'native'>): string {
  const [y, m] = d.split('-').map(Number);
  if (f === 'A') return `${y}-01-01`;
  if (f === 'Q') return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  if (f === 'M') return `${d.slice(0, 7)}-01`;
  const t = ms(d);
  const dow = new Date(t).getUTCDay(); // 0 Sunday .. 5 Friday
  return iso(t + ((5 - dow + 7) % 7) * DAY);
}

/** A series at a lower frequency. Returns the points unchanged when they are already as coarse or coarser. */
export function aggregate(points: Point[], f: FreqKey, how: AggKey = 'avg'): Point[] {
  if (f === 'native' || !points.length) return points.slice();
  const target = FREQS.find((x) => x.key === f)!.perYear;
  if (perYear(points) <= target) return points.slice();
  const groups = new Map<string, number[]>();
  for (const p of points) {
    const k = periodOf(p.time, f);
    const g = groups.get(k);
    if (g) g.push(p.value);
    else groups.set(k, [p.value]);
  }
  return [...groups].map(([time, vs]) => ({
    time,
    value: how === 'eop' ? vs[vs.length - 1] : how === 'sum' ? vs.reduce((a, b) => a + b, 0) : vs.reduce((a, b) => a + b, 0) / vs.length,
  }));
}

/** Which "Modify frequency" choices make sense for a series (only coarser than it is). */
export function freqChoices(points: Point[]): FreqKey[] {
  const n = perYear(points);
  return FREQS.filter((f) => f.key === 'native' || f.perYear < n).map((f) => f.key);
}

/** The first date shown for a range, counted back from the newest reading ('' = everything). */
export function rangeStart(last: string, range: RangeKey): string {
  const r = RANGES.find((x) => x.key === range);
  if (!r || !r.years) return '';
  let d = last;
  for (let i = 0; i < r.years; i++) d = yearBefore(d);
  return d;
}

/** Each line re-based to 100 at its first reading on or after `from` (to compare series with different units). */
export function rebase(points: Point[], from = ''): Point[] {
  const start = points.find((p) => p.time >= from && p.value !== 0);
  if (!start) return [];
  return points.filter((p) => p.time >= start.time).map((p) => ({ time: p.time, value: (p.value / start.value) * 100 }));
}

/** Recession periods from USREC (1 = in recession), as [start, end] dates (end = the last recession month). */
export function recessionSpans(usrec: Point[]): { start: string; end: string }[] {
  const out: { start: string; end: string }[] = [];
  let open: string | null = null;
  let last = '';
  for (const p of usrec) {
    if (p.value >= 0.5 && open == null) open = p.time;
    if (p.value < 0.5 && open != null) {
      out.push({ start: open, end: last });
      open = null;
    }
    last = p.time;
  }
  if (open != null) out.push({ start: open, end: last });
  return out;
}

export interface Headline {
  latest: Point;
  prev: Point | null;
  yearAgo: number | null;
  high: Point;
  low: Point;
  /** Share of readings in the range at or below the latest, 0-100. */
  percentile: number;
}

/** The figures over the readings shown. */
export function headline(points: Point[]): Headline | null {
  if (!points.length) return null;
  const latest = points[points.length - 1];
  let high = points[0];
  let low = points[0];
  let atOrBelow = 0;
  for (const p of points) {
    if (p.value > high.value) high = p;
    if (p.value < low.value) low = p;
    if (p.value <= latest.value) atOrBelow++;
  }
  return { latest, prev: points.length > 1 ? points[points.length - 2] : null, yearAgo: yearAgo(points, points.length - 1), high, low, percentile: (atOrBelow / points.length) * 100 };
}

/** One CSV of several lines side by side by date (blank where a line has no reading). */
export function toCsv(lines: { name: string; data: Point[] }[]): string {
  const dates = [...new Set(lines.flatMap((l) => l.data.map((p) => p.time)))].sort();
  const maps = lines.map((l) => new Map(l.data.map((p) => [p.time, p.value])));
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [['date', ...lines.map((l) => q(l.name))].join(','), ...dates.map((d) => [d, ...maps.map((m) => (m.has(d) ? String(m.get(d)) : ''))].join(','))].join('\n');
}

export interface PopularSeries {
  id: string;
  title: string;
  group: string;
  /** Extra words people search with. */
  words?: string;
}

/** Well-known FRED series, searchable without a key. Titles are FRED's, shortened. */
export const POPULAR: PopularSeries[] = [
  { id: 'CPIAUCSL', title: 'Consumer Price Index for All Urban Consumers: All Items', group: 'Prices', words: 'cpi inflation consumer prices headline' },
  { id: 'CPILFESL', title: 'Consumer Price Index: All Items Less Food and Energy (core CPI)', group: 'Prices', words: 'core cpi inflation' },
  { id: 'PCEPI', title: 'Personal Consumption Expenditures: Chain-type Price Index', group: 'Prices', words: 'pce inflation' },
  { id: 'PCEPILFE', title: 'PCE Price Index Excluding Food and Energy (core PCE)', group: 'Prices', words: 'core pce inflation fed target' },
  { id: 'PPIACO', title: 'Producer Price Index by Commodity: All Commodities', group: 'Prices', words: 'ppi producer prices wholesale' },
  { id: 'MEDCPIM158SFRBCLE', title: 'Median Consumer Price Index (Cleveland Fed)', group: 'Prices', words: 'median cpi inflation' },
  { id: 'T5YIE', title: '5-Year Breakeven Inflation Rate', group: 'Prices', words: 'inflation expectations breakeven tips' },
  { id: 'T10YIE', title: '10-Year Breakeven Inflation Rate', group: 'Prices', words: 'inflation expectations breakeven tips' },
  { id: 'MICH', title: 'University of Michigan: Inflation Expectation', group: 'Prices', words: 'inflation expectations households survey' },
  { id: 'UNRATE', title: 'Unemployment Rate', group: 'Jobs', words: 'unemployment jobless labor' },
  { id: 'PAYEMS', title: 'All Employees, Total Nonfarm (payrolls)', group: 'Jobs', words: 'nonfarm payrolls jobs employment nfp' },
  { id: 'ICSA', title: 'Initial Claims (weekly jobless claims)', group: 'Jobs', words: 'jobless claims unemployment insurance' },
  { id: 'CCSA', title: 'Continued Claims (Insured Unemployment)', group: 'Jobs', words: 'continuing claims' },
  { id: 'CIVPART', title: 'Labor Force Participation Rate', group: 'Jobs', words: 'participation labor force' },
  { id: 'JTSJOL', title: 'Job Openings: Total Nonfarm (JOLTS)', group: 'Jobs', words: 'jolts openings vacancies' },
  { id: 'CES0500000003', title: 'Average Hourly Earnings of All Employees, Total Private', group: 'Jobs', words: 'wages pay earnings' },
  { id: 'U6RATE', title: 'Total Unemployed Plus Marginally Attached and Part Time (U-6)', group: 'Jobs', words: 'u6 underemployment' },
  { id: 'GDP', title: 'Gross Domestic Product', group: 'Growth', words: 'gdp output economy nominal' },
  { id: 'GDPC1', title: 'Real Gross Domestic Product', group: 'Growth', words: 'real gdp output economy' },
  { id: 'A191RL1Q225SBEA', title: 'Real GDP growth (percent change at an annual rate)', group: 'Growth', words: 'gdp growth rate' },
  { id: 'GDPNOW', title: 'GDPNow (Atlanta Fed nowcast)', group: 'Growth', words: 'gdp nowcast atlanta' },
  { id: 'INDPRO', title: 'Industrial Production: Total Index', group: 'Growth', words: 'industrial production factories output' },
  { id: 'RSAFS', title: 'Advance Retail Sales: Retail Trade and Food Services', group: 'Growth', words: 'retail sales consumer spending' },
  { id: 'PCE', title: 'Personal Consumption Expenditures', group: 'Growth', words: 'consumer spending' },
  { id: 'UMCSENT', title: 'University of Michigan: Consumer Sentiment', group: 'Growth', words: 'consumer sentiment confidence' },
  { id: 'PSAVERT', title: 'Personal Saving Rate', group: 'Growth', words: 'saving rate households' },
  { id: 'DSPIC96', title: 'Real Disposable Personal Income', group: 'Growth', words: 'income households' },
  { id: 'USREC', title: 'NBER based Recession Indicators', group: 'Growth', words: 'recession nber' },
  { id: 'SAHMREALTIME', title: 'Real-time Sahm Rule Recession Indicator', group: 'Growth', words: 'sahm recession' },
  { id: 'CFNAIMA3', title: 'Chicago Fed National Activity Index: Three Month Moving Average', group: 'Growth', words: 'activity cfnai' },
  { id: 'FEDFUNDS', title: 'Federal Funds Effective Rate (monthly)', group: 'Rates', words: 'fed funds interest rate policy' },
  { id: 'DFF', title: 'Federal Funds Effective Rate (daily)', group: 'Rates', words: 'fed funds interest rate' },
  { id: 'SOFR', title: 'Secured Overnight Financing Rate', group: 'Rates', words: 'sofr overnight repo' },
  { id: 'DGS3MO', title: '3-Month Treasury Yield', group: 'Rates', words: 'treasury bill yield' },
  { id: 'DGS2', title: '2-Year Treasury Yield', group: 'Rates', words: 'treasury yield' },
  { id: 'DGS10', title: '10-Year Treasury Yield', group: 'Rates', words: 'treasury yield ten year' },
  { id: 'DGS30', title: '30-Year Treasury Yield', group: 'Rates', words: 'treasury yield long bond' },
  { id: 'T10Y2Y', title: '10-Year Minus 2-Year Treasury Spread', group: 'Rates', words: 'yield curve spread inversion' },
  { id: 'T10Y3M', title: '10-Year Minus 3-Month Treasury Spread', group: 'Rates', words: 'yield curve spread inversion' },
  { id: 'DFII10', title: '10-Year Treasury Inflation-Indexed Yield (real yield)', group: 'Rates', words: 'tips real yield' },
  { id: 'MORTGAGE30US', title: '30-Year Fixed Rate Mortgage Average', group: 'Rates', words: 'mortgage rate housing' },
  { id: 'BAMLH0A0HYM2', title: 'ICE BofA US High Yield Index Option-Adjusted Spread', group: 'Rates', words: 'junk bond credit spread high yield' },
  { id: 'BAMLC0A0CM', title: 'ICE BofA US Corporate Index Option-Adjusted Spread', group: 'Rates', words: 'investment grade credit spread' },
  { id: 'BAA', title: "Moody's Seasoned Baa Corporate Bond Yield", group: 'Rates', words: 'corporate bond yield' },
  { id: 'M2SL', title: 'M2 Money Supply', group: 'Money', words: 'money supply m2' },
  { id: 'WALCL', title: 'Federal Reserve Total Assets (balance sheet)', group: 'Money', words: 'fed balance sheet qe qt' },
  { id: 'WRESBAL', title: 'Reserve Balances with Federal Reserve Banks', group: 'Money', words: 'bank reserves' },
  { id: 'RRPONTSYD', title: 'Overnight Reverse Repurchase Agreements (Fed RRP)', group: 'Money', words: 'reverse repo rrp liquidity' },
  { id: 'WTREGEN', title: 'Treasury General Account (weekly)', group: 'Money', words: 'tga treasury cash' },
  { id: 'TOTALSL', title: 'Total Consumer Credit Owned and Securitized', group: 'Money', words: 'consumer credit debt' },
  { id: 'GFDEBTN', title: 'Federal Debt: Total Public Debt', group: 'Money', words: 'national debt government' },
  { id: 'GFDEGDQ188S', title: 'Federal Debt: Total Public Debt as Percent of GDP', group: 'Money', words: 'debt to gdp' },
  { id: 'FYFSD', title: 'Federal Surplus or Deficit', group: 'Money', words: 'budget deficit' },
  { id: 'HOUST', title: 'Housing Starts: Total New Privately Owned', group: 'Housing', words: 'housing starts construction' },
  { id: 'PERMIT', title: 'New Privately-Owned Housing Units Authorized (building permits)', group: 'Housing', words: 'building permits' },
  { id: 'CSUSHPINSA', title: 'S&P CoreLogic Case-Shiller U.S. National Home Price Index', group: 'Housing', words: 'home prices case shiller house' },
  { id: 'MSPUS', title: 'Median Sales Price of Houses Sold', group: 'Housing', words: 'home prices median house' },
  { id: 'EXHOSLUSM495S', title: 'Existing Home Sales', group: 'Housing', words: 'home sales' },
  { id: 'SP500', title: 'S&P 500 (last 10 years)', group: 'Markets', words: 'stocks index equities' },
  { id: 'VIXCLS', title: 'CBOE Volatility Index: VIX', group: 'Markets', words: 'vix volatility fear' },
  { id: 'NASDAQCOM', title: 'NASDAQ Composite Index', group: 'Markets', words: 'nasdaq stocks' },
  { id: 'DCOILWTICO', title: 'Crude Oil Prices: West Texas Intermediate (WTI)', group: 'Markets', words: 'oil crude wti energy' },
  { id: 'DCOILBRENTEU', title: 'Crude Oil Prices: Brent', group: 'Markets', words: 'oil brent energy' },
  { id: 'GASREGW', title: 'US Regular All Formulations Gas Price', group: 'Markets', words: 'gasoline gas price' },
  { id: 'DHHNGSP', title: 'Henry Hub Natural Gas Spot Price', group: 'Markets', words: 'natural gas' },
  { id: 'DTWEXBGS', title: 'Nominal Broad U.S. Dollar Index', group: 'Markets', words: 'dollar index currency' },
  { id: 'DEXUSEU', title: 'U.S. Dollars to Euro Spot Exchange Rate', group: 'Markets', words: 'euro eurusd currency fx' },
  { id: 'DEXJPUS', title: 'Japanese Yen to U.S. Dollar Spot Exchange Rate', group: 'Markets', words: 'yen usdjpy currency fx' },
  { id: 'NFCI', title: 'Chicago Fed National Financial Conditions Index', group: 'Markets', words: 'financial conditions stress' },
  { id: 'STLFSI4', title: 'St. Louis Fed Financial Stress Index', group: 'Markets', words: 'financial stress' },
  { id: 'TDSP', title: 'Household Debt Service Payments as a Percent of Disposable Personal Income', group: 'Money', words: 'household debt payments' },
  { id: 'DRCCLACBS', title: 'Delinquency Rate on Credit Card Loans', group: 'Money', words: 'credit card delinquency' },
];

/** Popular series matching every word typed (title, id, group or extra words), best match first. */
export function searchPopular(text: string, list: PopularSeries[] = POPULAR): PopularSeries[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = list
    .map((s, i) => {
      const hay = `${s.title} ${s.id} ${s.group} ${s.words ?? ''}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) return null;
      const exactId = s.id.toLowerCase() === text.trim().toLowerCase() ? 100 : 0;
      const inTitle = words.filter((w) => s.title.toLowerCase().includes(w)).length;
      return { s, score: exactId + inTitle * 2 - i / 1000 };
    })
    .filter((x): x is { s: PopularSeries; score: number } => x != null);
  return scored.sort((a, b) => b.score - a.score).map((x) => x.s);
}

/** Text that is shaped like a FRED series id (so "Show" can chart it directly). */
export const looksLikeId = (text: string) => /^[A-Za-z0-9_.]{2,40}$/.test(text.trim()) && /\d|^[A-Z0-9_.]+$/.test(text.trim());
