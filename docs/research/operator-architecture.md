# Claude as an in-app operator: architecture and first slice

Owner's brief (2026-12-30): turn the assistant from a screen reader into an operator. It proposes and carries out
typed actions in the open view. Every number comes from tested maths, never from the model. State changes need a
diff preview and your confirmation, and every action is logged. The engine degrades gracefully when a source is
down and gets more reliable through measured checks, not unchecked self-edits.

This builds on what already exists. Nothing here replaces working code:

| Already built | Where |
|---|---|
| Typed action registry with argument checks, Undo stack and confirm questions (no trading action, by test) | `src/ai/actions.ts`, `actionsEnv.ts`, `ai.py UI_TOOLS` |
| Data hub: one gate per source, budgets, retry/backoff, joined in-flight calls, `provenance` on every reply, health per source | `helper/engine/datahub.py`, `src/data/health.ts`, `src/data/provenance.ts` |
| Reply cache in the browser plus last-good copies drawn first | `engineRequest` (ENGINE_CACHE_MS), `src/data/saved.ts` |
| Self-check every 30 min (security, data, accuracy, speed) | `helper/engine/selfcheck.py`, status bar |
| Portfolio maths: tear sheet (VaR, rolling, drawdowns, monthly table, Monte Carlo, risk split), factors (FF5 + Mom, Newey-West), risk/tax per account, optimiser with walk-forward | `engine/tearsheet.py`, `factors.py`, `risk.py`, `tax.py`, `quant.py` |
| Client reports (PDF via print), fee schedules, net/gross | `src/reports/report.ts` |

What's missing, and built here: (1) action **kinds** and a diff preview for state-changing actions, (2) an
**audit trail**, (3) **time- and money-weighted returns** and **attribution**, (4) a **Simple / Quant** disclosure
switch, (5) **chart scaling rules** with tests, (6) **source-health telemetry** per panel and stale-render
counters, (7) fixtures that replay recorded replies so every page can be tested with no network.

## Status (overhaul, 2026-12-30)

Built:
- **Action kinds:** `kind` on every action in src/ai/actions.ts (`kindOf`). Unknown names count as mutate.
- **Saved changes:** `DiffPreview` plus `previewFor`, and the before/after card (`confirmPreview` in
  src/ai/activity.ts). It works in the pop-out window too.
- **Activity log:** helper/engine/audit.py (`audit.add`/`audit.list`, masked, newest 2,000, engine-only),
  shown in Journal → Activity.
- **Performance:** `performance.account` (helper/engine/performance.py: TWR, MWR/XIRR, largest fall, contributions,
  SPY). The Account → Performance panel shows it, and the AI reads it through the read tool `get_my_performance`.
- **`show_account`:** a view action with Undo.
- **Command bar:** "Ask the AI" for plain-English requests.
- **No-trading guard test:** src/ai/noTrading.test.ts.
- **Calm design:** app-wide (docs/design.md).

Still to build, in this order:
1. `chart.range` (range and log scale).
2. `news.filter` and `screener.filter`.
3. `report.draft`.
4. Brinson-Fachler attribution by sector. It needs free benchmark sector weights, which aren't available yet,
   so per-holding contribution is shown instead.
5. The Simple / Quant switch per page (Account's Performance panel already uses the pattern: sentence first,
   Details fold).
6. `freshnessLabel` and stale-render telemetry.
7. Recorded fixture replies for offline tests.

## 1. Architecture

```
 ┌──────────────── Browser (static site) ──────────────────────────────────────────────┐
 │  UI state            src/state.ts (chart, watchlist), page stores (account scope,    │
 │                      filters), localStorage for layout only                           │
 │  Views               pages/*  ── read only from ──►  View models (pure, tested)      │
 │                                                         ▲                             │
 │  Action bus          src/ai/bus.ts  (new)               │ deterministic numbers       │
 │    propose(action) → validate (schema) → classify kind  │                             │
 │    read    → run now, result to the model                │                             │
 │    view    → run now, Undo entry                         │                             │
 │    mutate  → diff preview card → owner confirms → run → Undo + audit                     │
 │    restricted (orders, Webull sync, exports, settings, deletes) → never from the model;  │
 │              the bus can only OPEN the screen pre-filled; the owner presses the button   │
 │  Command bar         src/ui/command.ts: "/" or Ctrl+K; typed codes + plain-English asks  │
 │                      go to the same bus (the owner's own command = already confirmed     │
 │                      for view actions; mutate still shows the diff)                       │
 │  Audit               store collection `audit` (helper SQLite) + Journal "Activity" tab   │
 └──────────────────────────────────────────────────────────────────────────────────────┘
          ▲ ws://127.0.0.1:8765 (requests carry id/type; replies carry provenance)
 ┌──────── Helper (owner's computer) ───────────────────────────────────────────────────┐
 │  Math layer          engine/*.py pure functions, unit-tested on hand-worked values;  │
 │                      performance.py (new): TWR, MWR (XIRR), Brinson attribution     │
 │  Data layer          datahub gates → cache.db (stale_ok) → provenance {fetchedAt,   │
 │                      stale, sources}; delayed feeds flagged (e.g. Alpaca free = 15m)│
 │  AI                  ai.py: tools return <tool_data> numbers; the model writes words │
 │                      around them; a reply's figures are checked against tool output │
 │  Health              data.health + selfcheck + new `telemetry` ring (failed fetches, │
 │                      stale renders reported by the browser)                          │
 └──────────────────────────────────────────────────────────────────────────────────────┘
```

### Sandbox and fallback rules

1. Every panel asks for its data through `savedThenFresh`: the last good copy draws at once, stamped with its own
   time (amber after 2x the feed's refresh), then the fresh reply replaces it.
2. A source that fails: the datahub retries GETs with backoff (never POSTs or orders), then marks the source
   failing. The panel shows "unavailable: <source> <reason>" in one line and keeps the last good copy if one exists.
   Never an empty box, never a made-up figure.
3. Each reply's `provenance.sources[]` names its feed and as-of time. The panel's stamp says **Live**, **Delayed
   15 min**, **End of day** or **Saved copy from <time>**. That's one helper, `freshnessLabel(provenance, feed)`,
   tested.
4. When the network is blocked (a cloud sandbox, a firewall), the helper's `--offline` mode and the browser test
   harness replay `fixtures/replies/<type>.json` (recorded from real replies, private data removed). Every page and
   action is testable with no network.
5. Telemetry: the browser reports `render.stale` (a panel drew a saved copy older than 2x refresh) and
   `render.empty` (a panel had nothing). The helper counts them per panel next to failed fetches per source. The
   self-check turns amber when a count rises week on week. Those counts are the "self-improving" loop: the scheduled
   Quality and Speed runs fix the worst one first, with a test.

## 2. Action schemas

One discriminated union. The model sees each action as a tool with the same JSON Schema, generated from these types
(one source, so the two can't drift).

```ts
// src/ai/contracts.ts
export type ActionKind = 'read' | 'view' | 'mutate';
// 'restricted' (orders, Webull sync, exports, settings writes, deletes) is not a kind the model can send at all.

export interface ActionBase<N extends string, A> {
  name: N;
  args: A;
  /** The model's one-line reason, shown on the preview card and kept in the audit. */
  why: string;
}

/** What every action returns to the model and the audit. */
export interface ActionResult {
  ok: boolean;
  summary: string;            // plain words, e.g. "Added RSI(14) to AAPL 1D"
  undoId?: string;            // view and mutate
  figures?: Record<string, { value: number; unit: 'usd' | 'pct' | 'bp' | 'x' | 'count'; source: string; asOf: string }>;
  error?: string;
}

// ---------- read: inspect, never changes anything ----------
export type ReadAction =
  | ActionBase<'portfolio.inspect', { scope: Scope; measures: Measure[]; period: Period }>
  | ActionBase<'research.query', { symbol: string; topics: ('segments' | 'statements' | 'quality' | 'valuation' | 'filings' | 'insiders' | 'options')[] }>
  | ActionBase<'strategy.query', { strategy?: string; horizon?: 'short' | 'swing' | 'position'; symbol?: string; want: ('record' | 'setups' | 'randomEntry' | 'monteCarlo')[] }>
  | ActionBase<'news.search', { symbols?: string[]; query?: string; since?: string }>;

// ---------- view: changes only what you see; Undo ----------
export type ViewAction =
  | ActionBase<'account.scope', { account: 'all' | string /* portfolio id */ }>
  | ActionBase<'chart.indicator', { symbol?: string; timeframe?: Timeframe; indicator: string; params?: Record<string, number | string | boolean>; pane?: 'price' | 'new' }>
  | ActionBase<'chart.overlay', { kind: 'level' | 'compare' | 'avgCost' | 'earnings'; symbol?: string; price?: number; label?: string }>
  | ActionBase<'chart.range', { range: '1D' | '5D' | '1M' | '3M' | '6M' | 'YTD' | '1Y' | '5Y' | 'MAX'; scale?: 'linear' | 'log' }>
  | ActionBase<'news.filter', { symbols?: string[]; sections?: string[]; minImpact?: 1 | 2 | 3 }>
  | ActionBase<'screener.filter', { universe: 'nasdaq100' | 'watchlist' | 'holdings'; rules: { field: string; op: '>' | '<' | '>=' | '<=' | '='; value: number | string }[]; sort?: { field: string; dir: 'asc' | 'desc' } }>
  | ActionBase<'view.disclosure', { mode: 'simple' | 'quant' }>;

// ---------- mutate: saved state; diff preview + your confirm; Undo; audit ----------
export type MutateAction =
  | ActionBase<'portfolio.build', {
      name: string;
      holdings: { symbol: string; weight: number }[];   // weights in %, must sum to 100 ± 0.01
      cash?: number;                                     // % held as cash, counted in the 100
      basedOn?: string;                                  // portfolio id to copy settings from
    }>
  | ActionBase<'portfolio.rebalance', {
      portfolio: string;                                 // a model/what-if portfolio id: never an account marked mine
      target: { symbol: string; weight: number }[];
      maxTurnover?: number;                              // %, checked before the preview
    }>
  | ActionBase<'report.draft', {
      kind: 'account' | 'client' | 'research' | 'strategy';
      subject: string;                                   // portfolio id, client id or symbol
      sections: ('summary' | 'performance' | 'attribution' | 'risk' | 'holdings' | 'income' | 'tax' | 'fees' | 'market')[];
      period: Period;
      format: 'html' | 'markdown' | 'csv';               // PDF = the html through the print dialog
    }>
  | ActionBase<'watchlist.set', { add?: string[]; remove?: string[] }>
  | ActionBase<'alert.create', { symbol: string; condition: 'above' | 'below' | 'movePct'; value: number; note?: string }>;

export type Scope = { account: 'all' | string } | { portfolio: string };
export type Period = { from?: string; to?: string; preset?: 'mtd' | 'qtd' | 'ytd' | '1y' | '3y' | '5y' | 'inception' };
export type Measure = 'twr' | 'mwr' | 'attribution' | 'drawdown' | 'correlation' | 'factors' | 'risk' | 'income' | 'taxLots';

export type Action = ReadAction | ViewAction | MutateAction;
export const KIND: Record<Action['name'], ActionKind> = { /* generated: read/view/mutate per name */ } as never;

/** The preview a mutate action shows before you confirm. */
export interface DiffPreview {
  title: string;                                         // "Rebalance 'Growth what-if'"
  rows: { label: string; before: string; after: string; change?: string }[];
  checks: { ok: boolean; text: string }[];               // "Weights sum to 100%", "Turnover 18% (limit 25%)"
  touches: string[];                                     // "Portfolios: Growth what-if" (never an account or order)
}

/** One line of the audit trail (store collection `audit`, newest first, kept 2 years). */
export interface AuditEntry {
  at: string;                                            // ISO time
  actor: 'owner' | 'assistant';
  action: Action['name'];
  kind: ActionKind;
  args: unknown;                                         // redacted by diagnostics.redact rules
  why: string;
  preview?: DiffPreview;
  confirmed?: boolean;                                   // mutate only
  result: Pick<ActionResult, 'ok' | 'summary' | 'error'>;
  undoneAt?: string;
}
```

Rules the bus enforces (each has a test):
- Validation first: unknown names, wrong types and out-of-range values are refused with the reason. Weights must
  sum to 100 and symbols must resolve through `symbols.normalize`.
- `mutate` never runs without a `DiffPreview` the owner confirmed in this tab within 120 s. A timeout cancels.
- `portfolio.rebalance` refuses an account marked `mine` or synced from Webull. Real accounts change only through
  Trade, by the owner.
- No action can preview, place or cancel an order, sync a broker, export files, write settings or delete anything.
  The existing test that scans `ai.py` and `actions.ts` for order paths is extended to the bus.
- Every figure in `ActionResult.figures` comes from a helper reply's numbers (unit, source and as-of attached). The
  chat marks figures in the model's text that don't match a tool figure ("unchecked figure") instead of hiding them.

## 3. Quantitative and reporting engine

New `helper/engine/performance.py`, pure and tested against hand-worked examples (CFA Institute GIPS formulas):
- **TWR**: daily valuations, with external flows (deposits/withdrawals) at the start of the day they occur. The
  sub-period returns are chained geometrically. Flows come from Webull fills plus statement imports, and a gap in
  the flows is shown as "flows unknown" rather than assumed zero.
- **MWR**: XIRR on dated flows plus the ending value (Newton with a bisection fallback, the same pattern as the
  implied volatility in options_math).
- **Attribution**: Brinson-Fachler by sector against SPY or the account's benchmark (allocation, selection,
  interaction), with sectors from `risk.sector`.
- **Drawdown, correlation and factors**: reuse `tearsheet.drawdowns`, the risk split and `factors.py`. Rolling beta
  and correlation windows are 63 and 252 days, labelled as such.
- **Tax lots**: only where a source has them (statement import with lots, Webull fills FIFO via `journal.group_fills`).
  Otherwise "lots unknown".

Reports: `report.draft` builds from the same replies: Markdown and CSV in the browser (pure functions), and HTML
using `src/reports/report.ts` (PDF = print). Every table carries a sources and dates footer.

## 4. UX rules that come with it

- **Simple / Quant**: one segmented switch per page header (`view.disclosure`, remembered per page). Simple shows
  plain-language labels, one takeaway line and the hero figures. Quant adds Sharpe, Sortino, Calmar, rolling
  beta/correlation, factor exposures, the underwater curve, volatility cones, z-scores and lots, each with formula
  and source in its tip. Clicking a figure in Simple opens its Quant drawer.
- **Charts**: one `axisScale(values, unit)` helper (nice ticks 1/2/5 x 10^n, padding 5%, units $ / % / bp / K M B,
  log switch for ranges over 3 years). Tested for no duplicate tick labels and labels that fit their width. One
  `syncRange(group)` for multi-pane charts, and every chart header names its unit, range and source.
- **Polish gate**: `scripts/release-audit.cjs` (every route x dark/light x 1536/390) plus a new baseline check: in a
  card grid, the first figure of every card sits on the same y within 1 px.

## 5. First vertical slice: Account + Trade/Chart + command bar

Steps, each its own pull request with tests:

1. **Contracts and bus.** Add `src/ai/contracts.ts` (types above) and `src/ai/bus.ts` (validate → classify → run or
   preview), wrapping the existing `ACTIONS` registry: today's actions map to `view` (and `create_portfolio` to
   `mutate`). Tests: refuse unknown/invalid input; mutate without confirmation never runs; no order path (scan).
2. **Diff preview and audit.** Add a preview card in the chat and command bar (rows before/after, checks, what it
   touches, Confirm/Cancel), the store collection `audit` (helper: `audit.add`, `audit.list`, redacted), and a
   Journal → Activity tab. Tests: an entry for every action, including refused and cancelled ones, and redaction.
3. **Account actions.** Add `account.scope` (the account switcher) and `portfolio.inspect` (reads from
   `dividends.portfolio`, `risk.account`, `tax.account` and, after step 5, `performance.*`). Check: "show my Roth
   only" switches the page and Undo goes back. "What's my Roth's drawdown?" answers with the figure from
   `risk.account`, with source and date.
4. **Chart actions.** Add `chart.indicator`, `chart.overlay` and `chart.range` over the existing add_indicator,
   draw_level and compare. Check: "add a 50-day average and my average cost to NVDA" adds two items, each with
   Undo, and the chart header shows the unit and range.
5. **Performance engine.** Add `performance.twr`, `performance.mwr` and `performance.attribution`, with hand-worked
   tests: a two-period example with a mid-period deposit (TWR = (1.10 x 0.95) - 1 = 4.5%), XIRR against a
   spreadsheet value, and the Brinson total equal to active return to 1e-10. Shown on Account (Simple: "Your
   accounts returned 4.5% this year, the S&P 500 6.1%") and in its Quant drawer.
6. **Command bar.** Plain-English asks in the "/" palette go to the AI with `ui_actions`, and typed codes keep
   working. The palette shows the proposed actions as chips before running view actions ("Switch to Roth · Add
   RSI"). Check: Enter runs, Esc cancels, and every run is in Activity.
7. **Trade boundary.** The bus can open Trade with the ticket pre-filled (the existing `openOrderTicket`), but the
   preview, Confirm and LIVE steps stay the owner's. A test checks that no bus path reaches `webull.preview_order`
   or `place_order`.

Verification for the slice: `npm test`, `npm run build`, the helper tests, the release audit clean, and a recorded
Playwright run with a fixture helper covering asks 3, 4 and 6. Every helper protocol change bumps
`HELPER_VERSION`, and the page hides the new actions on older helpers.
