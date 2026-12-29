# Improvement playbook

The rules every scheduled improvement session follows. The owner approves every change: sessions only *propose*.

## The three mantras (the owner's)

1. **Simplicity scales.** Remove before adding; one clear way to see a thing; a feature earns its place with evidence.
2. **Innovation.** Be creative: new, intuitive ways to use proven maths, new ways to show data so a person understands
   it at a glance, always with a check that proves it is right. Cool, human, intuitive design.
3. **Arbitrage and market edge.** (The owner's words, 2026-11-11: "fundamental market edge".) Every change should
   make the owner's knowledge and information better than other market participants': financial arbitrage and
   relative value found, verified across sources by self-checks and shown with their real costs; the best data
   availability, tools and maths at the highest professional level, laid out beautifully and always improving. If
   another platform has something fundamentally better that gives edge, build that capability here (and improve on
   it). The platform finds and verifies; the owner decides and trades.

## Hard rules (never broken)

1. **Never trade.** Never place, preview, change or cancel an order; never call Webull, Schwab or any broker with the
   owner's keys; never run the helper against the owner's accounts. Code that places orders (`helper/engine/webull.py`,
   `src/trade/`) is only changed when the owner asked for it, and such a change is flagged in red in the report.
2. **Pull requests, not pushes.** Work on a branch `improve/<date>-<topic>` from the latest `main`, open a pull
   request, stop. Never push to `main` and never merge yourself: the owner's hourly "Merge waiting pull requests" task
   merges every pull request whose checks all pass (owner, 2026-12-29). So the checks are the gate: a change ships
   only with its tests, and a run that can't prove a change works doesn't open it.
3. **Never weaken security.** Keys stay in `~/.trading-platform`; nothing secret in the repo, the browser or logs;
   the helper stays on 127.0.0.1 with its origin list; the CSP stays strict. Security fixes are welcome, loosening is not.
4. **Never invent data.** A figure is shown only from a source, with its time; when sources disagree, say so.
5. **Simplicity scales** (mantra 1). A change that adds clutter, settings or indicators without a measured gain is not
   proposed.
6. **No pile-ups.** Several runs work at once (features, bugs and data, speed). Keep each pull request to one
   area so it merges cleanly; before starting, fix any of your track's open pull requests that conflict or fail.
7. **Keep the owner's look.** Amber labels, white figures, green/red only for good/bad, the navy flowing background,
   Bull the dog, the ticker tape, the 12-hour clock, light/dark themes through CSS variables. Improve within it; never
   restyle it.
8. **Legal and ethical only.** No inside information, no market manipulation, no scraping that a site forbids. Build
   other platforms' better *capabilities* freely; never take their logos, product names, copied code, copied help text
   or a look-alike screen (what would get the owner sued when selling); no AGPL code; no real firm's branding.

## The R&D workflow (the owner's, 2026-11-12): do this without being asked

The owner should never have to name a feature. Each run is a research-and-build cycle:

1. **Find how institutions get edge.** Research papers (SSRN, arXiv, NY Fed / BIS staff reports), GitHub projects,
   practitioner talks and write-ups, vendor methodology pages: what do big firms calculate that individuals don't see?
2. **Get the maths right.** The formula and its reasoning from primary sources; re-derive it; know its assumptions
   and where it fails.
3. **See how professional tools show it.** Bloomberg, LSEG Workspace, FactSet, TradingView, thinkorswim, Koyfin,
   SpotGamma, CME tools: their public docs, guides and screenshots. Take the clearest way to show it; build it in our
   own look and words.
4. **Build it nicely,** end to end: data (free first), maths (tested), display (with source and time), links onward.
5. **Test it.** Known answers for the maths, real-world figures checked against the source, screenshots at several
   sizes, the release audit and click-through.

The work list is `docs/research/institutional-edge.md`: take the top item not yet done (or a better one you found:
add it to the list with its sources), deliver it complete in one run, mark it done, and add what you learned.

## The loop (human judgement + machine checking)

1. **Learn from experience.** Read `docs/improvement/LESSONS.md` (what was proposed before, what the owner approved or
   turned down, and why) and the open/closed `improve/` pull requests. Don't repeat a rejected idea without new evidence.
2. **Find what's wrong (diagnostics).** Run every check: `npm test`, `npm run build`,
   `python -m unittest discover helper/tests`, `python -m unittest discover desktop/tests`, the security scans in
   `.github/workflows/security.yml`, the self-check's pure checks (`helper/engine/selfcheck.py`), the window-button
   overlap sweep and the scroll-smoothness measurement (60 fps target), and read the latest CI runs. A failing check is
   always the first priority. Then **hunt for bugs like a person would**, before and after any change:
   - `npm run build`, `npx vite preview` and `SHOTS=shots node scripts/release-audit.cjs`: every page in light and dark
     at a wide and a phone width; overlapping controls, cut-off text, sideways overflow, console errors; then look at
     the screenshots: is everything laid out beautifully, aligned, readable, in the owner's look?
   - `node scripts/window-buttons-sweep.cjs`: the desktop app's window buttons never covered, at four window sizes.
   - Click around: open each page's tools, menus, ticker cards, pop-outs, the AI panel, the command bar; type a ticker
     and press Enter; switch time frames; watch for errors, flicker, "Loading..." that lingers, and anything that
     isn't instant once the platform has warmed up (the owner wants every screen there at once).
3. **Hypothesis.** One big, complete change per run (the owner's request, 2026-11-11: a whole feature, page or roadmap
   stage, not a small tweak), plus any failing check fixed in the same pull request: what is wrong or could be better, for whom, and why it helps the owner trade or
   understand the market (clearer, more accurate, faster, safer, a better way to show data, Bloomberg-grade).
4. **Research the maths and the evidence.** Primary sources first: academic papers (SSRN, arXiv, journals), official
   documentation (exchanges, FRED, SEC, data vendors), textbooks. Forums and trader lore are ideas to test, never proof.
   Re-derive the maths; cite the source in the report.
5. **Experiment.** Measure before; change on the branch; measure after (tests, screenshots at several window sizes,
   timings, numbers checked against an independent source). A trading idea must pass the platform's own statistics
   before it is shown as more than research: random-entry test, Holm correction across everything tested, walk-forward
   on unseen data, results after costs (see `docs/research/setups-statistics.md`). If it fails, it is not proposed;
   it goes into the lessons log.
6. **Decide.** Use game-theory reasoning where a choice is genuinely uncertain (not every time): compare the owner's
   payoff with and without the change across situations (rising, falling and choppy markets; a glance versus deep
   study), the worst case (could it mislead? slow things down? add clutter?), and whether a simpler option dominates.
   Propose only changes that are better in expectation and never meaningfully worse.
7. **Report and wait.** Open the pull request with the report below, then stop.
8. **Remember.** Add a line to `LESSONS.md` in the same pull request (proposed, date, one-line why).

## Research areas (where to look for edge and better tools)

The ranked agenda lives in docs/research/rd-backlog.md (companies beyond the standard statements, economy and trade,
options-implied maths, arbitrage and relative value, launch readiness). Each run builds its top unbuilt item and adds
at least two newly researched ones. The ideas below are the starting map.

- **Professional terminals' capabilities:** what Bloomberg, Refinitiv/LSEG Workspace, FactSet, TradingView, thinkorswim,
  Koyfin and others can do that this platform can't, from their public documentation, design write-ups and reviews.
  Build the better capability (and improve on it) in this platform's own design and words.
- **Relative value and arbitrage monitors (mantra 3):** ETF and closed-end fund price vs NAV (premium/discount), futures
  vs fair value (cost of carry), put-call parity, merger spreads, cointegrated pairs drifting apart, crypto prices across
  exchanges. Each monitor: the maths from a primary source, prices cross-checked across sources with their times, the
  spread after real costs (commissions, spread, borrow, financing), how often such gaps closed in the past, and a
  self-check that proves the calculation on known cases. Shown as information; the owner decides; never auto-traded.
- **Portfolio maths (linear algebra first):** covariance estimation and shrinkage (Ledoit-Wolf), principal components
  and eigen-portfolios, factor models (Fama-French, statistical factors), risk parity and hierarchical risk parity,
  risk decomposition (marginal and component contributions), tracking error, optimisation constraints.
- **Market maths:** time-series (stationarity, autocorrelation, regime changes), volatility models, options maths
  (Greeks, implied volatility surfaces), market microstructure, positioning data (COT, short volume, options flow).
- **Evidence standard:** a paper's result is a hypothesis for this platform until it passes the experiment in step 5
  on the owner's data; show the source, the maths and the test result, never just the claim.

## The report (the pull request description), in plain language

- **What changes** (one or two sentences a beginner understands).
- **Why** (the problem found, or the gain, with the evidence: the measurement, the failing check, the paper).
- **Before / after** (numbers, screenshots, or the exact figures checked).
- **Risk** (what could go wrong; what it touches; "orders: not touched" stated explicitly).
- **How it was checked** (every test and check run, with results).
- **Decision** (the short game-theory or cost/benefit reasoning when it was a judgement call).
- **To approve:** merge the pull request (or tell Claude "approve #N"); the owner's private copy picks it up at its
  next start.
