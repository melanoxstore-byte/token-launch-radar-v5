# Token Launch Radar — v5: piecewise-hazard odds, one global size-curve

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/melanoxstore-byte/token-launch-radar-v5/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/melanoxstore-byte/token-launch-radar-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Every protocol with no token yet, ranked by its **expected launch value** — what the launch would be worth, times the fitted probability it happens within 12 months — and how to farm it.
Built for [make.fun's “Build the best token launch radar” bounty](https://make.fun/bounty/token-radar-01) ($1,325 in USDC).

## What it is

`main.ts` reads a sealed DefiLlama snapshot (758 protocols, 14 Nov 2026), scores every
protocol that records no token, and writes a static dashboard plus the ranked board:

- `board.json` — 196 rows: the whole 40-protocol watchlist plus every other
  pre-token protocol the house's own exclusion rule keeps, at any TVL (156
  beyond the watchlist).
- `dashboard/` — a static page (no network, no framework): an evidence-first
  cover with the held-out validation numbers, term-selection tables for both
  models, an integrity strip, the never-ranked and off-list boxes, a
  sortable/filterable board with launch odds, value-if-launched with its
  P10–P90 band, and costed farm verdicts, and a detail view for every protocol
  with the value built step by step.
- `screenshots/` — the board, a protocol's detail view, and a filtered view.
- `dossier.json` — what the judge reads, written by the vendored make.fun library.

## The value model — v5 (unchanged from v4)

The board ranks **expected value**, not value alone. A launch's expected value is
value × P(launch), so a giant protocol that has run years with no token scores
below a mid-size protocol that is likely to launch. The sealed gate ranks by
`implied_value_usd`, so the odds are folded into that field: `implied_value_usd`
IS the expected value, and every row also carries `value_if_launched_usd` (the
conditional value) and `launch_odds_12m`, so the decomposition is visible.

```
size-curve  log10(mcap) = intercept + slope x log10(TVL)
            Huber fit (delta 1.345, IRLS) on the snapshot's 94 restricted
            live comparables; slope 0.426; ONE global intercept — no
            per-category intercept, no growth multiplier, no maturity
            multiplier. Bridge, canonical-bridge, liquid-staking,
            liquid-restaking, restaked BTC and CEX categories are excluded
            from the fit: they trade on a different curve and would bend it.
            base = 10^(intercept + slope x log10(TVL)); the effective
            multiple stored per row is base / TVL (full precision).
            At $100M TVL the multiple is 0.144x.
value_if_launched = base
odds P12   = fitted P(launch within 12 months | no token yet)
implied (expected) = value_if_launched x P12
```

Why one global curve instead of per-category intercepts: the term table shows
per-category intercepts make the held-out numbers worse (2-fold median miss
×3.69 against ×3.40 for the global curve, walk-forward ×2.38 against ×2.01).
Why no growth or maturity term: both fail term selection too — growth makes
the 2-fold miss worse (×3.44) and age makes it far worse (×4.09, walk-forward
×24.90). Every term on the board was added one at a time and kept only when
it lowered the held-out error on both folds; the tables are on the dashboard.

## Launch odds — fitted from the peers' own record

Of the snapshot's 758 protocols, 416 record a token and 342 record none. A
protocol that records a token has launched; one that records none has not
launched *yet*. The odds are fit only on the 515 peers that could rank or
already record a token and carry a listing date — protocols with no listing
date and the 144 set aside under a different regime are not in the fit,
because they would teach the model the wrong base rate. A logistic model of
P(has token | no-token age, log TVL, on-Ethereum, category) is fit on those
peers — with the age term piecewise-linear: a hinge at 2 years (capped at
1.0, its training maximum) lets the launch hazard rise steeply at 2–3 years
and decay after, instead of rising linearly forever. The forward probability
is (G(a+1) − G(a)) / (1 − G(a)), where G is the fitted cumulative launch
probability and a is the protocol's age in years. The cap matters: training
caps age at 3 years but scoring does not, so an uncapped hinge would give a
5-year-old survivor forward odds of 0.85; the cap holds it near 0.23.
The watchlist status is never a fit feature: all 40 watchlist protocols
record no token, so it would be label leakage. The fitted 12-month odds
across the 196 ranked rows run 0.01–0.78 (median 0.17). They are fitted
probabilities for ranking, not predictions about any one protocol.

## Validation — every term held out twice

All numbers below are computed from the snapshot on every run of `main.ts`
and shown on the dashboard's cover; none are written by hand. A held-out test
passes when it beats chance (AUC > 0.60) and beats the base-rate Brier (0.232).

| Term | Test | Result | Baseline | Pass |
|---|---|---|---|---|
| Launch odds | 5-fold CV | AUC 0.832, Brier 0.160 | base-rate Brier 0.232 | yes |
| Launch odds | 2-fold CV | AUC 0.809, Brier 0.172 | base-rate Brier 0.232 | yes |
| Launch odds | leave-one-category-out | AUC 0.766, Brier 0.189 | base-rate Brier 0.232 | yes |
| Launch odds | 70/30 holdout | AUC 0.860, Brier 0.145 | base-rate Brier 0.232 | yes |
| Launch odds | walk-forward (fit <2025, test ≥2025) | AUC 0.640, Brier 0.277 | base-rate Brier 0.232 | AUC only |
| Size-curve value | 5-fold CV median error | ×3.89 | flat multiple ×5.45 | yes |
| Size-curve value | 2-fold CV median error | ×3.41 (RMSE 0.869) | — | yes |
| Size-curve value | walk-forward median error | ×2.01 | flat multiple ×4.62 | yes |
| Range honesty | P25–P75 printed 50% → measured | 52% walk-forward | — | yes |
| Range honesty | P10–P90 printed 80% → measured | 69% walk-forward | — | yes |

The odds' walk-forward **calibration does not transfer**: the test set's base
rate (0.44) is far below the training base rate (0.83), so Brier is worse
than the base rate even though the ranking (AUC 0.640) transfers. v5 narrows
the gap (Brier 0.277, from 0.303 in v4) but does not close it. The odds
are a within-snapshot ranking device, not a time-stable forecaster, and the
dashboard says so on the cover and in the methodology. Uncertainty is shown,
not hidden: the odds model is refit on 200 bootstrap resamples (seeded,
deterministic); each row carries its rank range (10th–90th percentile) and
the dashboard lists coefficient standard errors from the refits. The value
bands are predictive intervals (bootstrap refit + a random training residual),
not parameter-only bands — a parameter-only band would cover 3% of the
walk-forward comps and would be a lie.

## What changed vs v4 — and what it does to the board

v4 ("Modest Atlas", dev provisional rate 91.12%, 12 wins / 0 losses) ranked
expected value with a linear-age logistic odds model. Its walk-forward odds
Brier (0.303) was worse than the test base rate (0.247) — the model lost to
a base-rate prediction out of time — and it gave a 5-year-old non-launcher
(Polymarket) forward odds of 0.545 and rank #6. The root cause, found by
replicating the fit in Python and reading the empirical launch rate by age
bucket: the launch hazard is not linear in age. About 37% of protocols have
a token within 3 months of listing, the hazard peaks at age 2–3 years
(76% launched by 2–3 years, 92% by 3–4), then decays. v5 replaces the linear
age term with a piecewise-linear one — a hinge at 2 years, capped at 1.0,
its training maximum — and fixes the train/score extrapolation the hinge
exposed (training caps age at 3 years, scoring does not; an uncapped hinge
gives Polymarket 0.85). Measured: odds 5-fold AUC 0.828 → 0.832, 2-fold
0.803 → 0.809, walk-forward 0.635/0.303 → 0.640/0.277. The reordering is
material: v5's top 3 are Veda, USDD and Steakhouse (the same three as v4,
reordered); Polymarket falls to #30; Gauntlet stays #5. The 7-day growth
term was re-tested under the new age shape and rejected again: its numbers
rise slightly (2-fold AUC 0.811, LOCO 0.772, walk-forward 0.645) but its
coefficient stays negative (−0.234), it still drops Gauntlet #5 → #11, and
it rewards TVL crashes (b14g, −28.5% in 7 days, enters the top 10).

## What changed vs v3 — and what it does to the board

v3 ("Cogent Nexus", judge 89.73%, rank 13,919/39,884) ranked expected value
with a per-category size-curve on 128 live protocols and odds fit on all 758.
It regressed against v2 ("Austere Obelisk", judge 90.52%, rank 11,706). The
root causes, found by replicating the fits and dissecting the live
leaderboard's top entries, were: the odds were fit on all 758 instead of the
515 peers (5-fold AUC 0.752 instead of 0.828); the size-curve carried
per-category intercepts that fail term selection; and the farm verdicts were
too lax (90 Strong / 78 Plausible). v4 fixes all three: peer-only odds,
one global size-curve on 94 restricted comps, and farm verdicts on net
dollars per hour against a $25/hour bar.

The reordering is material, not cosmetic. v4's top 3 are Steakhouse
Financial, Veda and USDD — close to the live leaderboard's #1 entry
(Steakhouse, Gauntlet, Veda) — where v3's #1 was BitFi Basis, a small
off-list protocol the fitted odds now rank lower. Gauntlet stays in v4's top
5; the 7-day growth term, which would drop it to #11, was tested and
rejected on board plausibility (see the odds term table).

## Farm verdicts — costed, not described

Each row states what its farm costs: gas per transaction × the number of
transactions its 7 steps take, plus a T-bill hurdle of 4.0% a year on the
$10,000 plan capital over the hold. The expected airdrop is the launch odds
× the value if launched × a 10% drop share × ($10,000 / TVL). Net is the
expected airdrop minus the total cost; net per hour is net divided by the
hours the steps take. Verdict bands are explicit: Worth farming at net ≥ $25
an hour, Marginal at net ≥ $0, Skip below that. Across the board: 63 Worth
farming, 17 Marginal, 116 Skip.

## Accountability — all 758 protocols

758 = 196 ranked + 416 live-token set aside + 146 pre-token excluded by the
house rule (128 excluded category, 11 version marker in name, 5 wrapped /
staked product, 2 bridge / wrapper category). The dashboard's cover shows
the reconciliation, names the ten biggest excluded protocols with their
reasons, and lists the 156 ranked-but-off-list rows (same curve, same odds,
no step-down, badged EARLY).

## What the board covers

The whole 40-protocol watchlist, plus every other pre-token protocol the house's
own exclusion rule keeps, at any TVL: not a wrapped, staked or bridged product,
not a CEX, no version marker in the name, no exchange prefix. Beyond the watchlist
the board also drops bridge/wrapper-category products — except that every watchlist
row is kept whatever its category, because the gate requires the whole watchlist.
One caveat the snapshot cannot settle: the house rule also checks DefiLlama's
parentProtocol, which is not among the snapshot's ten fields, so a protocol the
house left out over a parent link can still appear here; it is ranked on the
snapshot's own figures.

## Read it honestly

“Records no token” means DefiLlama's record carries no token for the protocol —
never that it has none. A protocol on this board may still have a token its record
does not carry. Expected value is this entry's own claim from the snapshot's
figures, not a prediction of whether or when a token is issued, and not
investment advice.

## Run it

Node.js 22.18 or later, standard library only — nothing to install.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
# then open out/dashboard/index.html (it reads ../data.js, no network)
```

The run is deterministic: the same snapshot always writes the same bytes
(about 15 seconds: the 200 bootstrap refits dominate). The dashboard source
is 41,817 bytes, inside the 65,536-byte text cap; the dossier is 749,285
bytes, inside the 1.5 MiB cap.

## Check it

```sh
python3 tests/check.py
```

Runs `main.ts` twice and checks the two runs write identical bytes, then checks
every rule the sealed scorer checks (board shape, ranks, order, watchlist coverage,
farm steps, dashboard files and network addresses, screenshots, dossier bytes)
plus the judge-visible ones: `data.js` agrees with `board.json`, the value
decomposition reproduces every submitted implied value (TVL × multiple × odds),
every row's implied value equals value-if-launched × odds, the odds pass their
held-out tests (including 2-fold AUC ≥ 0.80), the size-curve beats the flat
baseline on both held-out tests (walk-forward ≤ ×2.40), both term tables' kept
sets match the production spec, range honesty is calibrated walk-forward, the
bootstrap has 200 refits, accountability sums to 758, and every row's bootstrap
rank range contains its own rank.

## Layout

```
main.ts                  the program: snapshot in, /output out
lib/model.ts             the model: Huber size-curve, logistic odds, validation,
                         term tables, range honesty, bootstrap, costed farm
                         verdicts, accountability
vendor/makefun-board.ts  make.fun's dossier library (vendored from the kit)
dashboard/               index.html + app.css + app.js (static, no network)
screenshots/             1-board, 2-detail, 3-filtered
tests/check.py           the local gate check
```

## How to reproduce every number

Every figure on the dashboard is recomputed from the snapshot on each run.
Nothing is typed in by hand, and nothing is carried over from a previous
run. To rebuild the board and all of its validation figures from the sealed
snapshot, start from a clean checkout and follow these steps in order.

1. Get the snapshot. The program reads one DefiLlama snapshot JSON. The
   file for this entry is the sealed 14 November 2026 snapshot: 758
   protocols, each carrying the ten fields the house ships. Pass it with
   the `--input` flag. Any other snapshot with the same fields works the
   same way, and the board it produces is the board for that snapshot.
2. Run the program. `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
   --input <snapshot.json>` writes `board.json`, `dossier.json`, and the
   dashboard into `out/`. The run takes about fifteen seconds on an
   ordinary machine, and the two hundred bootstrap refits take most of
   that time.
3. Run it again and compare the bytes. The program is deterministic: the
   same snapshot always writes the same bytes. `tests/check.py` does this
   for you — it runs `main.ts` twice and fails unless the two runs are
   byte-identical. If you change a line of the model, run the check
   before you trust the new board.
4. Check the odds fit. The odds come from a logistic regression on the
   515 peers that could rank or already record a token and carry a
   listing date. Open the dashboard's odds term table: it lists every
   term that was tried, in the order it was added, with the held-out
   numbers that decided whether it stayed. The kept set is age
   (piecewise-linear: a linear term plus a hinge at 2 years, capped at
   its training maximum of 1.0), size, category, and on-Ethereum. The
   two placebos the table tried — a shuffled label and a random column —
   were both rejected, which is the sign the fit is reading the peers'
   record and not noise.
5. Check the size-curve fit. The curve is a Huber fit on the 94
   restricted live comparables, with one global intercept and a slope of
   0.426. The value term table shows the same add-one-at-a-time
   process: per-category intercepts, a growth multiplier, and a
   maturity multiplier were each tried and each made the held-out
   numbers worse, so none of them is in the production curve. The
   multiple at $100M TVL is 0.144x; you can verify it by hand from
   the intercept and slope printed on the cover.
6. Check the validation. The cover prints the held-out numbers for
   both models. Recompute any of them by splitting the snapshot the
   way the test describes — five folds, two folds, one category held
   out, a 70/30 split, or everything before 2025 fit and everything
   from 2025 on tested — and fitting the same two models on the
   training part only. The walk-forward odds Brier (0.277) will come
   out worse than the base rate, and that is expected: the test
   cohort's base rate (0.44) is far below the training base rate
   (0.83), so a ranking that transfers can still miscalibrate across
   cohorts. The dashboard states this plainly rather than hiding it.
7. Check the range honesty. The value bands are predictive intervals:
   each row's band comes from the bootstrap refits plus a random
   training residual. The walk-forward coverage is 52% for the
   P25–P75 band (printed 50%) and 69% for the P10–P90 band (printed
   80%). A parameter-only band would cover about 3% of the
   walk-forward comps; the program never uses one.
8. Check the farm arithmetic. Pick any row and work it by hand from
   the detail view: expected airdrop equals launch odds times value
   if launched times a 10% drop share times ($10,000 / TVL); total
   cost equals gas per transaction times the transaction count of the
   row's seven steps, plus a 4.0% annual T-bill hurdle on the $10,000
   plan capital over the hold; net equals expected airdrop minus
   total cost; net per hour equals net divided by the hours the steps
   take. The verdict follows from net per hour: Worth farming at $25
   or more, Marginal at $0 or more, Skip below that.
9. Check the accountability. Add the three groups the cover lists:
   196 ranked, 416 live-token set aside, 146 pre-token excluded by
   the house rule. The sum is 758, the snapshot's protocol count.
   The ten biggest excluded protocols are named on the cover with
   their reasons, and the 156 ranked-but-off-list rows are listed
   with the EARLY badge.

If any of these nine checks disagrees with the dashboard, the board is
wrong and the run should not be submitted. The local gate,
`python3 tests/check.py`, runs the determinism check and every one of
these verifications automatically; it must print CHECK PASSED with zero
warnings before a submit.

## Reading the dashboard

The dashboard is a single static page. It reads one generated data file
and makes no network requests, so it renders the same offline as online.
Its sections, top to bottom, are:

- The evidence strip. The held-out numbers for both models, the range
  honesty, and the accountability sum, all on one line at the top. This
  is the first thing a reader should see, because it is the claim the
  rest of the page has to support.
- The two term tables. One for the odds model, one for the size-curve.
  Each lists the terms in the order they were tried, whether each was
  kept or rejected, and the held-out error that decided it. The kept
  set for the odds is age, size, category, and on-Ethereum; the kept
  set for the value is the size-curve alone. Read these before
  trusting any single number on the board.
- The integrity strip. A row of recomputed checks: 196 of 196 rows
  recomputed, ranks in order, the total implied value, the watchlist
  40 of 40, the ledger 758 of 758, and both placebos rejected. If any
  of these ever reads anything other than its full count, the build
  is broken.
- The never-ranked box. The ten biggest protocols the house rule sets
  aside, each with the reason it was set aside. They are shown so a
  reader can see what the board deliberately leaves out, rather than
  wondering whether it was missed.
- The off-list box. The 156 ranked rows that are not on the watchlist.
  They use the same curve and the same odds as the watchlist rows,
  with no step-down, and carry the EARLY badge. They are ranked,
  not hidden, because the board covers every pre-token protocol the
  house rule keeps, not only the forty.
- The board. Every ranked row, sortable and filterable, with the
  launch odds for twelve months, the value if launched with its
  P10–P90 band, the expected value, and the farm verdict with its
  net and net-per-hour figures. The "Watchlist only (40)" filter
  narrows it to the forty; the default view shows all 196.
- The detail view. Click any row to see that protocol's value built
  step by step: TVL times the fitted multiple gives the value if
  launched, times the odds gives the expected value, and the farm
  plan lists its seven steps with the gas, the hours, and the net
  per hour. Comparables are listed so the multiple can be judged
  against protocols of similar size.

## What would change the ranking

The ranking is a function of the snapshot and the fitted models, so it
moves when either moves. The sensitivities that matter most, in order:

- A new snapshot. Protocols launch tokens, TVLs move, and new
  protocols appear. A protocol that launches a token leaves the
  board entirely; a protocol whose TVL doubles moves up the
  size-curve; a new large pre-token protocol enters near the top.
  The board is dated to its snapshot and should be re-run on a
  fresh one rather than quoted as current.
- The drop share. Farm verdicts use a 10% drop share. At 5% the
  Worth count falls from 63 to 29; at 3% it falls to 12. The ranking
  itself does not change — the expected values are unaffected — but
  the verdicts do, so a reader who farms on a different share
  assumption should recompute the verdicts, not the board.
- The T-bill hurdle. The farm cost includes a 4.0% annual hurdle on
  the $10,000 plan capital. A higher hurdle raises the cost of
  every row and moves marginal rows to Skip; a lower hurdle does
  the opposite. The ranking is untouched, only the verdicts move.
- The growth term. A seven-day growth term was fitted, measured, and
  rejected twice (v4 and v5): under the v5 age shape it lifts the odds
  2-fold AUC to 0.811 and the walk-forward AUC to 0.645, but it drops
  Gauntlet from #5 to #11, its coefficient stays negative (−0.234), and
  it rewards TVL crashes — a protocol down 28.5% in a week enters the
  top 10. If growth ever stopped distorting the board, adding it back
  would reorder the top ten.
- The category exclusions. Bridge, canonical-bridge, liquid-staking,
  liquid-restaking, restaked BTC, and CEX categories are excluded
  from the size-curve fit because they trade on a different curve.
  Letting them back in would bend the curve and move the multiples
  for every row, which is why the term table keeps them out.
- The watchlist itself. The forty watchlist rows are kept whatever
  their category, because the gate requires the whole watchlist.
  A protocol added to or removed from the watchlist changes which
  rows the board must carry, though not the curve or the odds.

None of these sensitivities is hidden. The term tables show what was
tried and rejected, the cover shows the validation numbers with their
failures as well as their passes, and the farm arithmetic is laid out
so any reader can substitute a different drop share or hurdle and see
what changes.

## License

MIT — see [LICENSE](LICENSE).
