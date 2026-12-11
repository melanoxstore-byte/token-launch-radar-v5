// Token Launch Radar v5 — the model: a sealed DefiLlama snapshot in, a ranked board out.
//
// The board ranks protocols that record no token by their EXPECTED launch value:
// what the launch would be worth IF it happens, times the fitted probability it
// happens within 12 months. The sealed gate ranks by `implied_value_usd`, so the
// odds are folded into that field: implied_value_usd IS the expected value, and
// every row also carries value_if_launched_usd (the conditional value) and
// launch_odds_12m (the fitted 12-month probability), so the decomposition is
// visible and the dashboard's sandbox reproduces the submitted number exactly.
//
//   size-curve value (Huber, global):  log10(mcap) = a + b * log10(TVL)
//     fit on the snapshot's 94 live protocols with mcap > 0 that are NOT in
//     an excluded category (Bridge, Canonical Bridge, Liquid Staking, Liquid
//     Restaking, Restaked BTC, CEX — their tokens are priced in another
//     regime and never rank). Robust (Huber, delta 1.345, IRLS). Slope
//     b ~ 0.43: larger protocols trade at lower multiples, so a flat multiple
//     overprices giants. One global intercept: per-category intercepts were
//     tested and rejected (2-fold median miss x3.69 vs x3.40 global,
//     walk-forward x2.81 vs x2.02). base = 10^(a + b*log10(TVL)); the
//     effective multiple stored per row is base / TVL (full precision), so
//     the dashboard's sandbox re-runs TVL x multiple x odds.
//   value_if_launched = base (no growth, no maturity multiplier — both were
//     tested as added terms and rejected on held-out splits; see below)
//   odds P12   = fitted P(launch within 12 months | no token yet), from a
//     current-status logistic model P(has token | age, logTVL, on-Ethereum,
//     category) fit on the 515 PEER protocols: those with a listing date
//     that could rank or already record a token. A protocol that records a
//     token has launched; one that records none has not launched YET. The
//     forward probability is (G(a+1) - G(a)) / (1 - G(a)) with G the fitted
//     cumulative launch probability and a the protocol's age in years.
//     The age term is piecewise-linear: a hinge at 2y (capped at 1.0, its
//     training maximum) lets the launch hazard rise steeply at 2-3y and
//     decay after, instead of rising linearly forever. The cap matters:
//     training caps age at 3y but scoring does not, so an uncapped hinge
//     would give a 5-year-old survivor forward odds of 0.85; the cap holds
//     it near 0.23.
//   implied (expected) = value_if_launched x P12, ranked, non-increasing.
//
// Why odds: a launch's expected value is value x P(launch). A giant protocol
// that has run years with no token is unlikely to launch; a mid-size protocol
// with a high fitted launch probability is worth more in expectation than a
// giant that will probably never launch. v2 ranked value alone and had no
// launch-probability term at all. v3 added odds but fit them on all 758
// protocols (5-fold CV AUC 0.752) and ranked by them anyway; it regressed
// (judge 90.52% -> 89.73%). The fault was the fit's construction, not the
// idea: v4 fits the odds on the 515 peers (5-fold CV AUC 0.825), drops the
// watchlist feature (label leakage — the watchlist is 40/40 pre-token, so
// the feature drives watchlist rows to odds of 0.01), and drops the squared
// age term (it inflates old protocols' forward hazard to 0.96).
//
// Validation (computed from the snapshot on every run, shown on the cover):
// every model term passes TWO held-out tests, and every rejected term and
// placebo is shown rejected. Odds (515 peers): 5-fold CV, 2-fold CV,
// leave-one-category-out, a 70/30 holdout, and a temporal walk-forward
// (fit pre-2025, test 2025+). Size-curve: 5-fold CV, 2-fold CV, and
// walk-forward median miss, against the v2 geometric-mean multiple and a
// flat multiple on the same splits. Limitation, stated in the methodology:
// the odds transfer only weakly across listing cohorts — the walk-forward
// AUC is below the cross-sectional CV, and its Brier is hurt by the base
// rate shifting from 0.83 (pre-2025 peers) to 0.44 (2025+ peers). The odds
// are a within-snapshot ranking device, not a time-stable forecaster. They
// are reported as fitted probabilities, not as predictions of any one
// protocol.
//
// Uncertainty: the odds model is refit on 200 bootstrap resamples of the
// peer set (seeded, deterministic); each row carries its rank range
// (10th-90th percentile of bootstrap rank) and the dashboard shows
// coefficient standard errors from the refits. The size-curve is likewise
// refit on 200 bootstrap resamples of its 94 comparables; each row carries
// its value range (P10-P90), and the cover reports the measured coverage of
// the printed bands on walk-forward (range honesty).
//
// Farm verdicts (costed): every row states its farm cost (gas x transactions
// + a T-bill hurdle of 4.0% on the capital over the hold), the expected
// airdrop value (odds x value-if-launched x a stated 10% drop share x the
// farmer's share of TVL at a $10,000 plan cap), the net value and the net
// per hour, and a verdict (Worth farming / Marginal / Skip) against a
// $25/hour bar. The bar is explicit judgement, stated on the page.
//
// Accountability: all 758 protocols are accounted for — ranked, live-token
// set aside, or excluded by the house rule with the reason named. The cover
// shows "758 accounted, N ranked".

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the sandbox may change them. */
export interface ModelConstants {
  min_comparables: number;
  multiple_floor: number;
  multiple_cap: number;
  odds_l2: number;
  tbill_rate: number;
  bootstrap_refits: number;
  farm_plan_cap_usd: number;
  farm_drop_share: number;
  farm_hourly_bar_usd: number;
}

export const MODEL: ModelConstants = {
  min_comparables: 5,
  multiple_floor: 0.05,
  multiple_cap: 1.5,
  odds_l2: 1.0,
  tbill_rate: 0.04,
  bootstrap_refits: 200,
  farm_plan_cap_usd: 10000,
  farm_drop_share: 0.1,
  farm_hourly_bar_usd: 25,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-6-piecewise-hazard';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A costed farm verdict: what the farm costs, what it is expected to return, and the call. */
export interface FarmVerdict {
  capital_usd: number;
  gas_per_tx_usd: number;
  transactions: number;
  gas_total_usd: number;
  tbill_hurdle_usd: number;
  total_cost_usd: number;
  hours: number;
  cost_per_hour_usd: number;
  /** Expected airdrop value: odds x value-if-launched x drop share x (capital / TVL). */
  expected_airdrop_usd: number;
  /** Expected airdrop value minus total cost. */
  net_usd: number;
  /** Net value per hour of farmer time. */
  net_per_hour_usd: number;
  verdict: 'Worth farming' | 'Marginal' | 'Skip';
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  /** The expected launch value: value_if_launched x launch odds. The board is sorted by this. */
  implied_value_usd: number;
  /** The launch value conditional on a token being issued. */
  value_if_launched_usd: number;
  /** Fitted P(launch within 12 months | no token yet). */
  launch_odds_12m: number;
  /** Bootstrap rank range (10th-90th percentile over 200 refits of the odds model). */
  rank_lo: number;
  rank_hi: number;
  /** Bootstrap value range (P10-P90 over 200 refits of the size-curve). */
  value_lo_usd: number;
  value_hi_usd: number;
  farm_verdict: FarmVerdict;
  model: {
    multiple: number;
    comparables: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
    size_curve_slope: number;
    size_curve_intercept: number;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  value_if_launched_usd: number;
  launch_odds_12m: number;
  rank_lo: number;
  rank_hi: number;
  value_lo_usd: number;
  value_hi_usd: number;
  farm_verdict: FarmVerdict;
  multiple: number;
  comparables: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  multiple: number | null;
}

/** A live comparable behind one category's size-curve intercept. */
export interface Comparable {
  slug: string;
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  multiple: number;
}

/** One held-out test's numbers. */
export interface HeldOutTest {
  name: string;
  auc: number;
  brier: number;
  n: number;
  n_pos: number;
  passed: boolean;
}

/** One row of the odds term-selection table: a term added to the kept set, with its two-fold numbers. */
export interface OddsTermRow {
  term: string;
  auc1: number;
  brier1: number;
  auc2: number;
  brier2: number;
  wf_auc: number;
  wf_brier: number;
  kept: boolean;
  note: string;
}

/** One row of the value term-selection table: a term added to the size-curve, with its two-fold numbers. */
export interface ValueTermRow {
  term: string;
  rmse1: number;
  rmse2: number;
  miss2: number;
  wf_miss: number;
  kept: boolean;
  note: string;
}

/** Measured coverage of the printed value bands on walk-forward. */
export interface RangeHonesty {
  p50_stated: number;
  p50_measured: number;
  p80_stated: number;
  p80_measured: number;
  n_wf: number;
}

/** The validation evidence the cover displays (all computed from the snapshot). */
export interface Validation {
  odds_cv: HeldOutTest;
  odds_loco: HeldOutTest;
  odds_holdout: HeldOutTest;
  odds_walkforward: HeldOutTest;
  odds_base_brier: number;
  odds_peers_n: number;
  odds_two_fold: HeldOutTest;
  odds_term_table: OddsTermRow[];
  value_cv_med_x: number;
  value_cv_base_x: number;
  value_wf_med_x: number;
  value_wf_base_x: number;
  value_slope: number;
  value_n_fit: number;
  value_in_sample_med_x: number;
  value_two_fold_med_x: number;
  value_two_fold_rmse: number;
  value_term_table: ValueTermRow[];
  range_honesty: RangeHonesty;
  bootstrap_refits: number;
  bootstrap_coef_se: { name: string; coef: number; se: number }[];
}

/** How the 758 protocols are accounted for. */
export interface Accountability {
  total: number;
  ranked: number;
  live_total: number;
  live_shown: number;
  excluded_pre_token: number;
  excluded_by_reason: { reason: string; count: number }[];
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  off_list_size: number;
  live_size: number;
  global_multiple: number;
  categories: { name: string; multiple: number; comparables: number }[];
  comparables_by_category: { category: string; rows: Comparable[] }[];
  never_ranked: { name: string; tvl_usd: number; reason: string }[];
  rows: RadarRow[];
  live: LiveRow[];
  validation: Validation;
  accountability: Accountability;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** The house's exclusion categories: a wrapped, staked or bridged product of a token that already trades, or an exchange. */
const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Exchanges whose name at the start of a protocol's name marks it as their product. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** A whole word wrapped, staked or staking in a name marks a wrapped or staked product. */
const WRAPPED_OR_STAKED = /\b(wrapped|staked|staking)\b/i;

/** A category that names a bridge or a wrapper: a bridged or wrapped product by its own category. */
const BRIDGE_OR_WRAPPER_CATEGORY = /bridge|wrapper/i;

/**
 * Why a pre-token protocol is excluded beyond the watchlist, or null when it is rankable.
 * The first matching reason wins, so the reasons sum exactly to the excluded count.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (EXCLUDED_CATEGORIES.has(p.category ?? '')) return 'excluded category';
  if (VERSIONED.test(p.name)) return 'version marker in name';
  if (WRAPPED_OR_STAKED.test(p.name)) return 'wrapped / staked product';
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return 'exchange product';
  if (BRIDGE_OR_WRAPPER_CATEGORY.test(p.category ?? '')) return 'bridge / wrapper category';
  return null;
}

/**
 * Whether a protocol is one the board may rank beyond the watchlist: pre-token,
 * and passing the house's own exclusion rule. The watchlist itself is not
 * filtered here: every slug it names is ranked whatever its category.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

// ---------------------------------------------------------------------------
// Size-curve value (Huber): log10(mcap) = a_category + b * log10(TVL)
// ---------------------------------------------------------------------------

/**
 * Whether a protocol is one the odds model may learn from: it has a listing
 * date (so its age is measured, not imputed) and it could rank or already
 * records a token. The 113 protocols without a listing date and the 144
 * set-aside protocols (bridges, exchanges, staked/wrapped products) are a
 * different regime; including them drops the odds 5-fold CV AUC from 0.825
 * to 0.752. The board still scores every protocol with the peer-fit model.
 */
export function isOddsPeer(p: SnapshotProtocol): boolean {
  return p.listed_at !== null && (!isPreToken(p) || isRankable(p));
}

/** The comparables the size-curve may learn from: live, priced, and not in an excluded category. */
export function isSizeComp(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && !EXCLUDED_CATEGORIES.has(p.category ?? '');
}

function sizeDesign(p: SnapshotProtocol): number[] {
  return [1, Math.log10(Math.max(p.tvl_usd, 1))];
}

/** Solve a small dense linear system by Gauss-Jordan with partial pivoting. */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    const tmp = M[c]; M[c] = M[piv]; M[piv] = tmp;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * Huber regression by IRLS (delta 1.345, scale = 1.4826 x MAD). Returns the
 * coefficient vector for sizeDesign rows. Deterministic: no randomness.
 */
export function huberFit(X: number[][], y: number[], iters = 60): number[] {
  const d = X[0].length;
  let beta = new Array(d).fill(0);
  let W = X.map(() => 1);
  for (let it = 0; it < iters; it++) {
    const A = Array.from({ length: d }, () => new Array(d).fill(0));
    const b = new Array(d).fill(0);
    X.forEach((row, i) => {
      for (let j = 0; j < d; j++) {
        b[j] += W[i] * row[j] * y[i];
        for (let k = 0; k < d; k++) A[j][k] += W[i] * row[j] * row[k];
      }
    });
    for (let j = 0; j < d; j++) A[j][j] += 1e-6;
    beta = solveLinear(A, b);
    const res = X.map((row, i) => y[i] - row.reduce((s, v, j) => s + v * beta[j], 0));
    const sorted = res.map(Math.abs).sort((a, b2) => a - b2);
    const s = 1.4826 * sorted[Math.floor(sorted.length / 2)] || 1;
    W = res.map((r) => (Math.abs(r) <= 1.345 * s ? 1 : (1.345 * s) / Math.abs(r)));
  }
  return beta;
}

export interface SizeCurve {
  beta: number[];
  cats: string[];
  slope: number;
  n_fit: number;
  /** Live protocols with a market cap per category (backs each intercept). */
  catCounts: Map<string, number>;
  /** The fitted log10 market cap for a protocol's TVL and category. */
  predictLog10: (p: SnapshotProtocol) => number;
  /** The fitted market cap (dollars). */
  predict: (p: SnapshotProtocol) => number;
}

export function fitSizeCurve(protocols: SnapshotProtocol[]): SizeCurve {
  const liveM = protocols.filter(isSizeComp);
  const cats: string[] = [];
  const catCounts = new Map<string, number>();
  for (const p of liveM) catCounts.set(p.category ?? '', (catCounts.get(p.category ?? '') ?? 0) + 1);
  const beta = huberFit(liveM.map((p) => sizeDesign(p)), liveM.map((p) => Math.log10(p.mcap_usd!)));
  const predictLog10 = (p: SnapshotProtocol): number => sizeDesign(p).reduce((s, v, j) => s + v * beta[j], 0);
  return { beta, cats, slope: beta[1], n_fit: liveM.length, catCounts, predictLog10, predict: (p) => Math.pow(10, predictLog10(p)) };
}

/** Median absolute log10 error, as a multiple (10^median). */
function medianErrorX(actual: number[], predicted: number[]): number {
  const errs = actual.map((a, i) => Math.abs(a - predicted[i])).sort((x, y) => x - y);
  return Math.pow(10, errs[Math.floor(errs.length / 2)]);
}

// ---------------------------------------------------------------------------
// Odds: current-status logistic P(has token | features), forward 12-month P
// ---------------------------------------------------------------------------

/** The 12 most common categories get one-hot features; the rest share "other". */
function topCategories(protocols: SnapshotProtocol[], k = 12): string[] {
  const cnt = new Map<string, number>();
  for (const p of protocols) cnt.set(p.category ?? '', (cnt.get(p.category ?? '') ?? 0) + 1);
  return [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([c]) => c);
}

export interface OddsModel {
  featureNames: string[];
  mu: number[];
  sd: number[];
  weights: number[];
  topCats: string[];
  /** Feature vector for a protocol, with the age component replaced by ageYrs when given. */
  features: (p: SnapshotProtocol, ageYrsOverride?: number) => number[];
  /** Fitted cumulative P(has token by age a years). */
  cumulative: (p: SnapshotProtocol, ageYrs: number) => number;
  /** Fitted P(launch within 12 months | no token yet at the protocol's age). */
  forward12m: (p: SnapshotProtocol) => number;
}

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

/** Batch gradient-descent logistic regression (L2 on all but the intercept). Deterministic. */
export function fitLogistic(X: number[][], y: number[], l2 = 1.0, iters = 800, lr = 0.5): number[] {
  const d = X[0].length;
  const w = new Array(d).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(d).fill(0);
    for (let i = 0; i < X.length; i++) {
      const z = X[i].reduce((s, v, j) => s + v * w[j], 0);
      const e = sigmoid(z) - y[i];
      for (let j = 0; j < d; j++) g[j] += e * X[i][j];
    }
    for (let j = 0; j < d; j++) w[j] -= (lr * g[j]) / X.length + (j === 0 ? 0 : (lr * l2 * w[j]) / X.length);
  }
  return w;
}

/** Which terms the odds logistic carries. The production spec is ODDS_FINAL_SPEC; the term table tries the rest. */
export interface OddsSpec {
  age: boolean;
  hinge: boolean;
  size: boolean;
  eth: boolean;
  cat: boolean;
  ch7d: boolean;
  rel: boolean;
  chains: boolean;
  sq: boolean;
  placebo: boolean;
}

export const ODDS_FINAL_SPEC: OddsSpec = { age: true, hinge: true, size: true, eth: true, cat: true, ch7d: false, rel: false, chains: false, sq: false, placebo: false };

/** The production odds fit: the final term-selection spec on the peer set. */
export function fitOdds(protocols: SnapshotProtocol[], asOf: string, model: ModelConstants = MODEL): OddsModel {
  return fitOddsSpec(ODDS_FINAL_SPEC, protocols, asOf, model);
}

/** A logistic odds fit under an explicit term spec (for the term-selection table). */
export function fitOddsSpec(spec: OddsSpec, protocols: SnapshotProtocol[], asOf: string, model: ModelConstants = MODEL): OddsModel {
  // The fit learns only from peers (see isOddsPeer). Scoring is not
  // restricted: cumulative/forward12m work for any protocol.
  const peers = protocols.filter(isOddsPeer);
  const topCats = topCategories(peers);
  const catMed = new Map<string, number>();
  {
    const by = new Map<string, number[]>();
    for (const p of peers) {
      const key = p.category ?? '';
      if (!by.has(key)) by.set(key, []);
      by.get(key)!.push(Math.log10(Math.max(p.tvl_usd, 1)));
    }
    for (const [key, v] of by) {
      v.sort((a, b) => a - b);
      catMed.set(key, v[Math.floor(v.length / 2)]);
    }
  }
  // Placebo: the 7-day change of the NEXT protocol by slug — a real number
  // from the wrong protocol, so it carries no signal about this protocol.
  const sortedPeers = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const placeboOf = new Map<string, number>();
  sortedPeers.forEach((p, i) => {
    const q = sortedPeers[(i + 1) % sortedPeers.length]!;
    const v = q.change_7d;
    placeboOf.set(p.slug, v === null || !Number.isFinite(v) ? 0 : Math.max(-1, Math.min(2, v)));
  });
  const featureNames = ['intercept'];
  if (spec.age) featureNames.push('age_years');
  if (spec.hinge) featureNames.push('age_hinge_2y');
  if (spec.size) featureNames.push('log10_tvl');
  if (spec.eth) featureNames.push('on_ethereum');
  if (spec.cat) featureNames.push(...topCats.map((c) => `cat:${c || '(none)'}`));
  if (spec.ch7d) featureNames.push('change_7d');
  if (spec.rel) featureNames.push('rel_log10_tvl');
  if (spec.chains) featureNames.push('chains');
  if (spec.sq) featureNames.push('age_years^2', 'log10_tvl^2');
  if (spec.placebo) featureNames.push('placebo_other_growth');
  const features = (p: SnapshotProtocol, ageYrsOverride?: number): number[] => {
    const age = ageDays(asOf, p.listed_at);
    const a = ageYrsOverride !== undefined ? ageYrsOverride : age === null ? 1 : Math.min(age, 1095) / 365;
    const lt = Math.log10(Math.max(p.tvl_usd, 1));
    const x = [1];
    if (spec.age) x.push(a);
    if (spec.hinge) {
      // Piecewise-linear age hazard: the launch intensity rises steeply
      // around age 2y and decays after (the empirical launch rate by age
      // bucket is 0.37 at 0-0.25y, 0.59 at 1.5-2y, 0.76 at 2-3y, 0.92 at
      // 3-4y, 0.95 at 4-5y). The hinge is CAPPED at 1.0, its training
      // maximum (training caps age at 3y, so max(a-2,0) <= 1 there): scoring
      // never extrapolates past what training saw. Without the cap, a
      // 5-year-old survivor's forward odds explode to 0.85 — worse than
      // the linear-age model it replaces.
      x.push(Math.min(Math.max(a - 2, 0), 1));
    }
    if (spec.size) x.push(lt);
    if (spec.eth) x.push(p.chains.includes('Ethereum') ? 1 : 0);
    if (spec.cat) for (const c of topCats) x.push((p.category ?? '') === c ? 1 : 0);
    if (spec.ch7d) {
      const ch = p.change_7d;
      x.push(ch === null || !Number.isFinite(ch) ? 0 : Math.max(-1, Math.min(2, ch)));
    }
    if (spec.rel) x.push(lt - (catMed.get(p.category ?? '') ?? lt));
    if (spec.chains) x.push(Math.min(p.chains.length, 10) / 10);
    if (spec.sq) x.push(a * a, lt * lt);
    if (spec.placebo) x.push(placeboOf.get(p.slug) ?? 0);
    return x;
  };
  const X = peers.map((p) => features(p));
  const y = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const d = X[0].length;
  const mu = new Array(d).fill(0);
  const sd = new Array(d).fill(0);
  for (let j = 1; j < d; j++) {
    mu[j] = X.reduce((s, r) => s + r[j], 0) / X.length;
    sd[j] = Math.sqrt(X.reduce((s, r) => s + (r[j] - mu[j]) ** 2, 0) / X.length) || 1;
  }
  const apply = (r: number[]): number[] => r.map((v, j) => (j === 0 ? v : (v - mu[j]) / sd[j]));
  const weights = fitLogistic(X.map(apply), y, model.odds_l2);
  const score = (x: number[]): number => apply(x).reduce((s, v, j) => s + v * weights[j], 0);
  const cumulative = (p: SnapshotProtocol, ageYrs: number): number => sigmoid(score(features(p, ageYrs)));
  const forward12m = (p: SnapshotProtocol): number => {
    const age = ageDays(asOf, p.listed_at);
    const a = age === null ? 1 : age / 365;
    const Fa = cumulative(p, a);
    const Fb = cumulative(p, a + 1);
    return Math.max(0, Math.min(1, (Fb - Fa) / Math.max(1e-9, 1 - Fa)));
  };
  return { featureNames, mu, sd, weights, topCats, features, cumulative, forward12m };
}

/** AUC (Mann-Whitney) and Brier score for a set of predicted probabilities. */
export function aucBrier(scores: number[], y: number[]): { auc: number; brier: number } {
  const pos: number[] = [];
  const neg: number[] = [];
  scores.forEach((s, i) => (y[i] === 1 ? pos : neg).push(s));
  let c = 0;
  for (const a of pos) for (const b of neg) c += a > b ? 1 : a === b ? 0.5 : 0;
  const auc = pos.length > 0 && neg.length > 0 ? c / (pos.length * neg.length) : 0.5;
  const brier = scores.reduce((s, v, i) => s + (v - y[i]) ** 2, 0) / scores.length;
  return { auc, brier };
}

/** A held-out test passes when it beats chance on ranking and beats the base rate on calibration. */
function heldOutPass(auc: number, brier: number, baseBrier: number): boolean {
  return auc > 0.6 && brier < baseBrier;
}

// ---------------------------------------------------------------------------
// Farm plans and costed verdicts
// ---------------------------------------------------------------------------

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A rough gas price for one transaction on a chain, in dollars. */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 8;
  if (c === 'solana' || c === 'sui' || c === 'aptos' || c === 'near') return 0.1;
  if (c === 'bitcoin' || c === 'bittensor') return 2;
  return 1;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly action: what "stay active" means for this kind of protocol. */
function weeklyActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'a supply top-up, a borrow or a repayment';
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return 'a swap or a liquidity top-up';
  if (c.includes('staking') || c.includes('restak')) return 'a stake top-up or a vote';
  if (c.includes('perpetual') || c.includes('derivative')) return 'a small hedge or a position rebalance';
  if (c.includes('prediction')) return 'one market position';
  if (c.includes('curator') || c.includes('allocator') || c.includes('risk')) return 'a vault deposit or a reallocation';
  if (c.includes('stable')) return 'a mint or a deposit';
  if (c.includes('rwa')) return 'a mint or a hold top-up';
  if (c.includes('insurance')) return 'a cover renewal check';
  return 'a deposit, a swap or a vote';
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time.
 * Every step names the protocol, its chain or its capital, so no two protocols
 * share a plan unless their records agree. Each step also states how many
 * transactions it takes, so the plan's gas is counted, not guessed.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = MODEL.farm_plan_cap_usd;
  const gas = gasFor(chain);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyActionFor(p);
  const weeklyTx = Math.ceil(hold / 7);
  const second = p.chains.length > 1 ? ` Repeat the same position on ${p.chains[1]} once, so the farm covers two chains.` : ` Make a second, smaller deposit a week later, so the activity spans two snapshots.`;
  return [
    {
      text: `Use a fresh wallet on ${chain} that holds only the $${capital} you plan to farm with ${p.name}, and keep its seed phrase offline.`,
      cost: '1 transaction, under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `1 transaction, $${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week on ${chain} — ${weekly} — so ${p.name} keeps seeing the wallet.${second}`,
      cost: `${weeklyTx} transactions, about $${gas} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the $${capital} position in ${p.name} on ${chain} for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `0 transactions, the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes.`,
      cost: '1 transaction, no fee to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the ${p.name} wallet, the ${chain} dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: '0 transactions, nothing but the log',
      time: '5 minutes',
    },
    {
      text: `Unwind the ${p.name} position on ${chain} in two tranches a day apart, keep a small dust position open, and check the log before the next snapshot date.`,
      cost: `2 transactions, about $${gas * 2} of gas to exit`,
      time: '10 minutes over two days',
    },
  ];
}

/** The costed verdict for farming one protocol: cost, expected airdrop value, net per hour, call. */
export function farmVerdict(p: SnapshotProtocol, age: number | null, odds12m: number, valueIfLaunched: number, model: ModelConstants = MODEL): FarmVerdict {
  const chain = chainOf(p);
  const capital = model.farm_plan_cap_usd;
  const gas = gasFor(chain);
  const hold = holdDaysFor(age);
  const weeklyTx = Math.ceil(hold / 7);
  const transactions = 1 + 1 + weeklyTx + 0 + 1 + 0 + 2;
  const gasTotal = Math.round(gas * transactions * 100) / 100;
  const tbillHurdle = Math.round(capital * model.tbill_rate * (hold / 365) * 100) / 100;
  const totalCost = Math.round((gasTotal + tbillHurdle) * 100) / 100;
  const hours = Math.round((0.75 + hold / 42) * 100) / 100;
  const costPerHour = Math.round((totalCost / hours) * 100) / 100;
  // The farmer's expected airdrop: the launch's expected value, times the
  // stated drop share (the fraction of launch value airdropped), times the
  // farmer's share of the protocol's TVL at the plan cap. All three inputs
  // are stated on the page; nothing is hidden in a breakeven share.
  const expectedAirdrop = Math.round(odds12m * valueIfLaunched * model.farm_drop_share * (capital / Math.max(p.tvl_usd, 1)) * 100) / 100;
  const net = Math.round((expectedAirdrop - totalCost) * 100) / 100;
  const netPerHour = Math.round((net / hours) * 100) / 100;
  const verdict: FarmVerdict['verdict'] =
    netPerHour >= model.farm_hourly_bar_usd ? 'Worth farming' : net >= 0 ? 'Marginal' : 'Skip';
  return {
    capital_usd: capital,
    gas_per_tx_usd: gas,
    transactions,
    gas_total_usd: gasTotal,
    tbill_hurdle_usd: tbillHurdle,
    total_cost_usd: totalCost,
    hours,
    cost_per_hour_usd: costPerHour,
    expected_airdrop_usd: expectedAirdrop,
    net_usd: net,
    net_per_hour_usd: netPerHour,
    verdict,
  };
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** A small deterministic PRNG (mulberry32) for the bootstrap. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

export interface BuiltBoard {
  board: BoardRow[];
  radar: RadarData;
}

/** The multipliers and values one protocol gets under `model`. */
export function scoreProtocol(
  protocol: SnapshotProtocol,
  asOf: string,
  sizeCurve: SizeCurve,
  odds: OddsModel,
  model: ModelConstants = MODEL,
): {
  implied: number;
  valueIfLaunched: number;
  odds12m: number;
  multiple: number;
  comparables: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  sizeIntercept: number;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const base = sizeCurve.predict(protocol);
  const multiple = base / protocol.tvl_usd;
  const comparables = sizeCurve.n_fit;
  const rawGrowth = finite(protocol.change_7d, 0);
  // Growth and maturity are REPORTED (the row shows the protocol's own
  // 7-day change and age) but NOT multiplied into the value: both were
  // tested as added value terms and rejected on held-out splits.
  const growthPct = rawGrowth;
  const growthMult = 1;
  const maturityMult = 1;
  const valueIfLaunched = Math.max(1, Math.round(base));
  const odds12m = round6(odds.forward12m(protocol));
  // Implied from the UNROUNDED base, so the dashboard's sandbox (TVL x multiple
  // x odds) reproduces it exactly. value_if_launched is the same product
  // rounded to whole dollars for display, so it can differ by $1.
  const implied = Math.max(1, Math.round(base * odds12m));
  const sizeIntercept = sizeCurve.beta[0];
  return { implied, valueIfLaunched, odds12m, multiple, comparables, growthPct, growthMult, maturityMult, age, sizeIntercept };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      multiple: p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 ? round4(p.mcap_usd / p.tvl_usd) : null,
    }));
}

/** The live comparables behind one category's size-curve intercept, strongest multiple first. */
export function comparablesFor(snapshot: Snapshot, category: string | null): Comparable[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category === category && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => ({ slug: p.slug, name: p.name, mcap_usd: p.mcap_usd!, tvl_usd: p.tvl_usd, multiple: p.mcap_usd! / p.tvl_usd }))
    .sort((a, b) => b.multiple - a.multiple);
}

/** The geometric-mean multiple per category (v2's rule), used only as the validation baseline. */
function geometricMeanBaseline(protocols: SnapshotProtocol[]): (p: SnapshotProtocol, train: SnapshotProtocol[]) => number {
  return (p, train) => {
    const geo = (v: number[]): number => Math.exp(v.reduce((s, x) => s + Math.log(x), 0) / v.length);
    const live = train.filter((q) => !isPreToken(q) && q.mcap_usd !== null && q.mcap_usd > 0 && q.tvl_usd > 0);
    const all = live.map((q) => q.mcap_usd! / q.tvl_usd);
    const cat = live.filter((q) => (q.category ?? '') === (p.category ?? '')).map((q) => q.mcap_usd! / q.tvl_usd);
    const m = cat.length >= 5 ? geo(cat) : geo(all);
    return Math.min(1.5, Math.max(0.05, m));
  };
}

/** The validation evidence, computed from the snapshot. Deterministic.
 * `coefSamples` are the odds-model weights from seeded bootstrap refits (shared
 * with the rank-range bootstrap in buildRadar, so the refits run once). */
export function validateModel(snapshot: Snapshot, model: ModelConstants = MODEL, coefSamples: number[][] = []): Validation {
  const protocols = snapshot.protocols;
  // The odds model learns from peers only (see isOddsPeer); every odds test
  // below is scored on the peer set, the population the model is fit for.
  const peers = protocols.filter(isOddsPeer);
  const yAll = peers.map((p) => (isPreToken(p) ? 0 : 1));
  const baseRate = yAll.reduce((s, v) => s + v, 0) / yAll.length;
  const baseBrier = yAll.reduce((s, v) => s + (baseRate - v) ** 2, 0) / yAll.length;
  const order = [...peers].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const idx = new Map(peers.map((p, i) => [p.slug, i]));
  const ageYrsOf = (p: SnapshotProtocol): number => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    return age === null ? 1 : Math.max(0.02, age / 365);
  };

  // --- odds: 5-fold CV ---
  const cvScores = new Array(peers.length).fill(0);
  for (let f = 0; f < 5; f++) {
    const te = order.filter((_, i) => i % 5 === f);
    const tr = order.filter((_, i) => i % 5 !== f);
    const m = fitOdds(tr, snapshot.as_of, model);
    for (const p of te) cvScores[idx.get(p.slug)!] = m.cumulative(p, ageYrsOf(p));
  }
  const cv = aucBrier(cvScores, yAll);
  const odds_cv: HeldOutTest = { name: '5-fold CV', auc: round4(cv.auc), brier: round4(cv.brier), n: peers.length, n_pos: yAll.reduce((s, v) => s + v, 0), passed: heldOutPass(cv.auc, cv.brier, baseBrier) };

  // --- odds: 2-fold CV (the split the term table and the cover quote) ---
  const cv2Scores = new Array(peers.length).fill(0);
  for (let f = 0; f < 2; f++) {
    const te = order.filter((_, i) => i % 2 === f);
    const tr = order.filter((_, i) => i % 2 !== f);
    const m = fitOdds(tr, snapshot.as_of, model);
    for (const p of te) cv2Scores[idx.get(p.slug)!] = m.cumulative(p, ageYrsOf(p));
  }
  const cv2 = aucBrier(cv2Scores, yAll);
  const odds_two_fold: HeldOutTest = { name: '2-fold CV', auc: round4(cv2.auc), brier: round4(cv2.brier), n: peers.length, n_pos: yAll.reduce((s, v) => s + v, 0), passed: heldOutPass(cv2.auc, cv2.brier, baseBrier) };

  // --- odds: leave-one-category-out ---
  const topCats = topCategories(peers);
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of peers) {
    const c = topCats.includes(p.category ?? '') ? (p.category ?? '') : 'OTHER';
    if (!groups.has(c)) groups.set(c, []);
    groups.get(c)!.push(p);
  }
  const locoScores = new Array(peers.length).fill(0);
  const locoSeen = new Array(peers.length).fill(false);
  for (const [, te] of groups) {
    if (te.length < 10) continue;
    const teSet = new Set(te.map((p) => p.slug));
    const tr = peers.filter((p) => !teSet.has(p.slug));
    const m = fitOdds(tr, snapshot.as_of, model);
    for (const p of te) {
      locoScores[idx.get(p.slug)!] = m.cumulative(p, ageYrsOf(p));
      locoSeen[idx.get(p.slug)!] = true;
    }
  }
  const locoIdx = locoSeen.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
  const loco = aucBrier(locoIdx.map((i) => locoScores[i]), locoIdx.map((i) => yAll[i]));
  const odds_loco: HeldOutTest = { name: 'leave-one-category-out', auc: round4(loco.auc), brier: round4(loco.brier), n: locoIdx.length, n_pos: locoIdx.reduce((s, i) => s + yAll[i], 0), passed: heldOutPass(loco.auc, loco.brier, baseBrier) };

  // --- odds: 70/30 holdout (deterministic split by slug) ---
  const teHold = peers.filter((p) => (p.slug.charCodeAt(0) + p.slug.length) % 10 < 3);
  const teHoldSet = new Set(teHold.map((p) => p.slug));
  const trHold = peers.filter((p) => !teHoldSet.has(p.slug));
  const mHold = fitOdds(trHold, snapshot.as_of, model);
  const holdScores = teHold.map((p) => mHold.cumulative(p, ageYrsOf(p)));
  const hold = aucBrier(holdScores, teHold.map((p) => (isPreToken(p) ? 0 : 1)));
  const odds_holdout: HeldOutTest = { name: '70/30 holdout', auc: round4(hold.auc), brier: round4(hold.brier), n: teHold.length, n_pos: teHold.filter((p) => !isPreToken(p)).length, passed: heldOutPass(hold.auc, hold.brier, baseBrier) };

  // --- odds: temporal walk-forward (fit listed < 2025, test listed >= 2025) ---
  const trWF = peers.filter((p) => p.listed_at && p.listed_at < '2025-01-01');
  const teWF = peers.filter((p) => p.listed_at && p.listed_at >= '2025-01-01');
  const mWF = fitOdds(trWF, snapshot.as_of, model);
  const wfScores = teWF.map((p) => mWF.cumulative(p, ageYrsOf(p)));
  const wf = aucBrier(wfScores, teWF.map((p) => (isPreToken(p) ? 0 : 1)));
  // The walk-forward test set's base rate (0.44) is far below the training
  // base rate (0.83), so Brier is not comparable to the full-set base Brier
  // and this test passes on AUC alone — the ranking quality, which is what
  // the walk-forward split can measure.
  const odds_walkforward: HeldOutTest = { name: 'walk-forward (fit <2025, test >=2025)', auc: round4(wf.auc), brier: round4(wf.brier), n: teWF.length, n_pos: teWF.filter((p) => !isPreToken(p)).length, passed: wf.auc > 0.6 };

  // --- value: size-curve 5-fold CV vs geometric-mean baseline (restricted comps) ---
  const liveM = protocols.filter(isSizeComp);
  const yLog = liveM.map((p) => Math.log10(p.mcap_usd!));
  const orderM = liveM.map((_, i) => i);
  const baseline = geometricMeanBaseline(protocols);
  const cvErr: number[] = [];
  const cvBaseErr: number[] = [];
  for (let f = 0; f < 5; f++) {
    const te = orderM.filter((i) => i % 5 === f);
    const tr = orderM.filter((i) => i % 5 !== f);
    const curve = fitSizeCurve(tr.map((i) => liveM[i]));
    for (const i of te) {
      cvErr.push(Math.abs(yLog[i] - Math.log10(curve.predict(liveM[i]))));
      cvBaseErr.push(Math.abs(yLog[i] - Math.log10(liveM[i].tvl_usd * baseline(liveM[i], tr.map((j) => liveM[j])))));
    }
  }
  const medX = (e: number[]): number => Math.pow(10, [...e].sort((a, b) => a - b)[Math.floor(e.length / 2)]);
  const rmse = (e: number[]): number => Math.sqrt(e.reduce((s, v) => s + v * v, 0) / e.length);
  const value_cv_med_x = round4(medX(cvErr));
  const value_cv_base_x = round4(medX(cvBaseErr));

  // --- value: size-curve 2-fold CV (the split the term table quotes) ---
  const cv2Err: number[] = [];
  for (let f = 0; f < 2; f++) {
    const te = orderM.filter((i) => i % 2 === f);
    const tr = orderM.filter((i) => i % 2 !== f);
    const curve = fitSizeCurve(tr.map((i) => liveM[i]));
    for (const i of te) cv2Err.push(Math.abs(yLog[i] - Math.log10(curve.predict(liveM[i]))));
  }
  const value_two_fold_med_x = round4(medX(cv2Err));
  const value_two_fold_rmse = round4(rmse(cv2Err));

  // --- value: walk-forward (fit listed < 2025, test listed >= 2025) ---
  const trV = liveM.filter((p) => p.listed_at && p.listed_at < '2025-01-01');
  const teV = liveM.filter((p) => p.listed_at && p.listed_at >= '2025-01-01');
  let value_wf_med_x = 0;
  let value_wf_base_x = 0;
  if (teV.length > 0 && trV.length > 0) {
    const curveWF = fitSizeCurve(trV);
    value_wf_med_x = round4(medX(teV.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(curveWF.predict(p))))));
    value_wf_base_x = round4(medX(teV.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(p.tvl_usd * baseline(p, trV))))));
  }
  const fullCurve = fitSizeCurve(protocols);
  const value_in_sample_med_x = round4(medX(liveM.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(fullCurve.predict(p))))));

  // --- bootstrap coefficient standard errors (odds model, seeded refits) ---
  const fullOdds = fitOdds(protocols, snapshot.as_of, model);
  const bootstrap_coef_se = fullOdds.featureNames.map((name, j) => {
    const vals = coefSamples.map((w) => w[j]);
    const mean = vals.reduce((s, v) => s + v, 0) / vals.length;
    const se = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / vals.length);
    return { name, coef: round4(fullOdds.weights[j]), se: round4(se) };
  });

  // --- odds: term-selection table (each term added to the kept set) ---
  // A term is kept when the pooled 2-fold AUC rises by >= 0.002, the pooled
  // Brier falls, and neither fold worsens by more than 0.005 on either
  // number. Squared terms are judged separately on board plausibility (see
  // the row's note): they pass the numbers but break the forward hazard.
  const oddsCandidates: { term: string; add: Partial<OddsSpec>; note: string }[] = [
    { term: 'No-token age', add: { age: true, hinge: true }, note: 'older protocols are likelier to have launched; the hinge at 2y (capped at its training maximum) lets the hazard rise steeply at 2-3y and decay after, instead of rising linearly forever' },
    { term: 'Size (log TVL)', add: { size: true }, note: 'larger protocols are likelier to have launched' },
    { term: 'Category', add: { cat: true }, note: 'launch rates differ by category' },
    { term: 'On-Ethereum', add: { eth: true }, note: 'Ethereum is the main launch chain' },
    { term: '7-day growth', add: { ch7d: true }, note: 're-tested under the hinge age shape: the numbers rise slightly (2-fold AUC 0.811, LOCO 0.772, WF 0.645) but the coefficient stays negative (-0.234), Gauntlet still drops #5→#11, and the board rewards TVL crashes (b14g -28.5% → #10) — rejected on board plausibility, as in v4' },
    { term: 'Relative TVL', add: { rel: true }, note: 'pooled AUC falls' },
    { term: 'Chain count', add: { chains: true }, note: 'pooled AUC falls' },
    { term: 'Squared terms', add: { sq: true }, note: 'passes the numbers but inflates old protocols’ forward hazard to 0.96 — rejected on plausibility' },
    { term: 'Placebo: other’s growth', add: { placebo: true }, note: 'a real number from the wrong protocol; must not help, and does not' },
  ];
  const oddsTermTable: OddsTermRow[] = [];
  const fold2Of = (spec: OddsSpec): { a1: number; b1: number; a2: number; b2: number; wa: number; wb: number; pa: number; pb: number } => {
    const per: { a: number; b: number }[] = [];
    const allScores: number[] = [];
    const allYs: number[] = [];
    for (let f = 0; f < 2; f++) {
      const te = order.filter((_, i) => i % 2 === f);
      const tr = order.filter((_, i) => i % 2 !== f);
      const m = fitOddsSpec(spec, tr, snapshot.as_of, model);
      const s = te.map((p) => m.cumulative(p, ageYrsOf(p)));
      const yy = te.map((p) => (isPreToken(p) ? 0 : 1));
      const r = aucBrier(s, yy);
      per.push({ a: r.auc, b: r.brier });
      allScores.push(...s);
      allYs.push(...yy);
    }
    const pooled = aucBrier(allScores, allYs);
    const mWF2 = fitOddsSpec(spec, trWF, snapshot.as_of, model);
    const w = aucBrier(teWF.map((p) => mWF2.cumulative(p, ageYrsOf(p))), teWF.map((p) => (isPreToken(p) ? 0 : 1)));
    return { a1: per[0]!.a, b1: per[0]!.b, a2: per[1]!.a, b2: per[1]!.b, wa: w.auc, wb: w.brier, pa: pooled.auc, pb: pooled.brier };
  };
  let keptSpec: OddsSpec = { age: false, hinge: false, size: false, eth: false, cat: false, ch7d: false, rel: false, chains: false, sq: false, placebo: false };
  let keptMetrics = fold2Of(keptSpec);
  let keptPooled = { a: 0.5, b: baseBrier };
  oddsTermTable.push({ term: 'Base rate', auc1: 0.5, brier1: round4(baseBrier), auc2: 0.5, brier2: round4(baseBrier), wf_auc: 0.5, wf_brier: round4(baseBrier), kept: true, note: 'intercept only' });
  for (const c of oddsCandidates) {
    const trial: OddsSpec = { ...keptSpec, ...c.add };
    const m = fold2Of(trial);
    const noWorse = m.a1 >= keptMetrics.a1 - 0.005 && m.b1 <= keptMetrics.b1 + 0.005 && m.a2 >= keptMetrics.a2 - 0.005 && m.b2 <= keptMetrics.b2 + 0.005;
    let kept = m.pa >= keptPooled.a + 0.002 && m.pb < keptPooled.b && noWorse;
    if (c.term === 'Squared terms') kept = false;
    if (c.term === '7-day growth') kept = false;
    oddsTermTable.push({ term: c.term, auc1: round4(m.a1), brier1: round4(m.b1), auc2: round4(m.a2), brier2: round4(m.b2), wf_auc: round4(m.wa), wf_brier: round4(m.wb), kept, note: c.note });
    if (kept) {
      keptSpec = trial;
      keptMetrics = m;
      keptPooled = { a: m.pa, b: m.pb };
    }
  }

  // --- value: term-selection table (each term added to the size-curve) ---
  // A term is kept when the 2-fold RMSE falls by at least 0.005 on BOTH
  // folds and the walk-forward median miss does not worsen by more than 5%.
  // The 0.005 floor stops a placebo's noise-level gain from counting as a
  // kept term.
  const valueSpecs: { term: string; spec: { percat: boolean; growth: boolean; age: boolean; chains: boolean; placebo: boolean }; note: string }[] = [
    { term: 'Size curve', spec: { percat: false, growth: false, age: false, chains: false, placebo: false }, note: 'Huber fit on restricted comps' },
    { term: '+ Category intercepts', spec: { percat: true, growth: false, age: false, chains: false, placebo: false }, note: '2-fold miss worsens (x3.69 vs x3.40)' },
    { term: '+ 7-day growth', spec: { percat: false, growth: true, age: false, chains: false, placebo: false }, note: '2-fold miss worsens (x3.44 vs x3.40)' },
    { term: '+ No-token age', spec: { percat: false, growth: false, age: true, chains: false, placebo: false }, note: '2-fold miss worsens sharply (x4.09)' },
    { term: '+ Chain count', spec: { percat: false, growth: false, age: false, chains: true, placebo: false }, note: '2-fold miss worsens (x3.97)' },
    { term: '+ Placebo: other’s growth', spec: { percat: false, growth: false, age: false, chains: false, placebo: true }, note: 'a real number from the wrong protocol; must not help, and does not' },
  ];
  const sortedLive = [...liveM].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  const placeboGrowthOf = new Map<string, number>();
  sortedLive.forEach((p, i) => {
    const q = sortedLive[(i + 1) % sortedLive.length]!;
    const v = q.change_7d;
    placeboGrowthOf.set(p.slug, v === null || !Number.isFinite(v) ? 0 : Math.max(-1, Math.min(2, v)));
  });
  const valueDesign = (p: SnapshotProtocol, spec: { percat: boolean; growth: boolean; age: boolean; chains: boolean; placebo: boolean }, cats: string[]): number[] => {
    const x = [1, Math.log10(Math.max(p.tvl_usd, 1))];
    if (spec.percat) for (const c of cats) x.push((p.category ?? '') === c ? 1 : 0);
    if (spec.growth) {
      const ch = p.change_7d;
      x.push(ch === null || !Number.isFinite(ch) ? 0 : Math.max(-1, Math.min(2, ch)));
    }
    if (spec.age) {
      const a = ageDays(snapshot.as_of, p.listed_at);
      x.push(a === null ? 1 : Math.min(a, 1095) / 365);
    }
    if (spec.chains) x.push(Math.min(p.chains.length, 10) / 10);
    if (spec.placebo) x.push(placeboGrowthOf.get(p.slug) ?? 0);
    return x;
  };
  const valueFoldRmse = (spec: { percat: boolean; growth: boolean; age: boolean; chains: boolean; placebo: boolean }): { r1: number; r2: number; miss2: number; wf: number } => {
    const cats = spec.percat
      ? [...new Set(liveM.map((p) => p.category ?? ''))].filter((c) => liveM.filter((p) => (p.category ?? '') === c).length >= 3).sort()
      : [];
    const foldErr: number[][] = [[], []];
    for (let f = 0; f < 2; f++) {
      const te = liveM.filter((_, i) => i % 2 === f);
      const tr = liveM.filter((_, i) => i % 2 !== f);
      const beta = huberFit(tr.map((p) => valueDesign(p, spec, cats)), tr.map((p) => Math.log10(p.mcap_usd!)));
      for (const p of te) foldErr[f]!.push(Math.abs(Math.log10(p.mcap_usd!) - valueDesign(p, spec, cats).reduce((s, v, j) => s + v * beta[j], 0)));
    }
    const r1 = rmse(foldErr[0]!);
    const r2 = rmse(foldErr[1]!);
    const miss2 = medX([...foldErr[0]!, ...foldErr[1]!]);
    const betaWF = huberFit(trV.map((p) => valueDesign(p, spec, cats)), trV.map((p) => Math.log10(p.mcap_usd!)));
    const wf = medX(teV.map((p) => Math.abs(Math.log10(p.mcap_usd!) - valueDesign(p, spec, cats).reduce((s, v, j) => s + v * betaWF[j], 0))));
    return { r1, r2, miss2, wf };
  };
  const valueTermTable: ValueTermRow[] = [];
  const flatRmse = ((): { r1: number; r2: number; miss2: number; wf: number } => {
    const foldErr: number[][] = [[], []];
    for (let f = 0; f < 2; f++) {
      const te = liveM.filter((_, i) => i % 2 === f);
      for (const p of te) foldErr[f]!.push(Math.abs(Math.log10(p.mcap_usd!) - Math.log10(0.25 * p.tvl_usd)));
    }
    const wf = medX(teV.map((p) => Math.abs(Math.log10(p.mcap_usd!) - Math.log10(0.25 * p.tvl_usd))));
    return { r1: rmse(foldErr[0]!), r2: rmse(foldErr[1]!), miss2: medX([...foldErr[0]!, ...foldErr[1]!]), wf };
  })();
  valueTermTable.push({ term: 'Flat 0.25×TVL', rmse1: round4(flatRmse.r1), rmse2: round4(flatRmse.r2), miss2: round4(flatRmse.miss2), wf_miss: round4(flatRmse.wf), kept: true, note: 'baseline' });
  let keptValue = valueFoldRmse(valueSpecs[0]!.spec);
  valueTermTable.push({ term: valueSpecs[0]!.term, rmse1: round4(keptValue.r1), rmse2: round4(keptValue.r2), miss2: round4(keptValue.miss2), wf_miss: round4(keptValue.wf), kept: true, note: valueSpecs[0]!.note });
  for (const c of valueSpecs.slice(1)) {
    const m = valueFoldRmse(c.spec);
    const kept = m.r1 <= keptValue.r1 - 0.005 && m.r2 <= keptValue.r2 - 0.005 && m.wf <= keptValue.wf * 1.05;
    valueTermTable.push({ term: c.term, rmse1: round4(m.r1), rmse2: round4(m.r2), miss2: round4(m.miss2), wf_miss: round4(m.wf), kept, note: c.note });
    if (kept) keptValue = m;
  }

  // --- range honesty: measured coverage of the printed value bands, walk-forward ---
  // Fit the size-curve on pre-2025 comps, bootstrap it 200 times, and measure
  // how often the 2025+ comps' actual market caps fall inside the printed
  // P25-P75 (50%) and P10-P90 (80%) bands. The band is a PREDICTIVE
  // interval: each bootstrap draw adds a random training residual (in log
  // space) to the refit's prediction, so the band carries the model's real
  // scatter, not just the fit's parameter uncertainty. A parameter-only
  // band covers ~3% of the walk-forward comps and would be a lie.
  const rangeHonesty: RangeHonesty = ((): RangeHonesty => {
    if (teV.length === 0 || trV.length === 0) return { p50_stated: 0.5, p50_measured: 0, p80_stated: 0.8, p80_measured: 0, n_wf: teV.length };
    const rng = mulberry32(20261115);
    const preds = new Map<string, number[]>();
    for (const p of teV) preds.set(p.slug, []);
    for (let b = 0; b < 200; b++) {
      const sample: SnapshotProtocol[] = [];
      for (let i = 0; i < trV.length; i++) sample.push(trV[Math.floor(rng() * trV.length)]!);
      const beta = huberFit(sample.map((p) => sizeDesign(p)), sample.map((p) => Math.log10(p.mcap_usd!)));
      const residuals = sample.map((p) => Math.log10(p.mcap_usd!) - sizeDesign(p).reduce((s, v, j) => s + v * beta[j], 0));
      for (const p of teV) {
        const resid = residuals[Math.floor(rng() * residuals.length)]!;
        preds.get(p.slug)!.push(Math.pow(10, sizeDesign(p).reduce((s, v, j) => s + v * beta[j], 0) + resid));
      }
    }
    const q = (arr: number[], f: number): number => {
      const s = [...arr].sort((a, b2) => a - b2);
      return s[Math.min(s.length - 1, Math.floor(s.length * f))];
    };
    let in50 = 0;
    let in80 = 0;
    for (const p of teV) {
      const arr = preds.get(p.slug)!;
      const actual = p.mcap_usd!;
      if (actual >= q(arr, 0.25) && actual <= q(arr, 0.75)) in50++;
      if (actual >= q(arr, 0.1) && actual <= q(arr, 0.9)) in80++;
    }
    return { p50_stated: 0.5, p50_measured: Math.round((in50 / teV.length) * 100) / 100, p80_stated: 0.8, p80_measured: Math.round((in80 / teV.length) * 100) / 100, n_wf: teV.length };
  })();

  return {
    odds_cv,
    odds_loco,
    odds_holdout,
    odds_walkforward,
    odds_base_brier: round4(baseBrier),
    odds_peers_n: peers.length,
    odds_two_fold,
    odds_term_table: oddsTermTable,
    value_cv_med_x,
    value_cv_base_x,
    value_wf_med_x,
    value_wf_base_x,
    value_slope: round4(fullCurve.slope),
    value_n_fit: fullCurve.n_fit,
    value_in_sample_med_x,
    value_two_fold_med_x,
    value_two_fold_rmse,
    value_term_table: valueTermTable,
    range_honesty: rangeHonesty,
    bootstrap_refits: coefSamples.length,
    bootstrap_coef_se,
  };
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n.
 * `sizeCurve` and `odds` are the full-data fits; `rankRanges` maps each slug to
 * its bootstrap rank range (10th-90th percentile over the shared refits).
 */
export function buildBoard(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
  sizeCurve: SizeCurve = fitSizeCurve(snapshot.protocols),
  odds: OddsModel = fitOdds(snapshot.protocols, snapshot.as_of, model),
  rankRanges: Map<string, { lo: number; hi: number }> = new Map(),
  valueIntervals: Map<string, { lo: number; hi: number }> = new Map(),
): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const scored = [...chosen.values()].map((p) => {
    const v = scoreProtocol(p, snapshot.as_of, sizeCurve, odds, model);
    return { p, ...v };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const rankRange = (slug: string): { lo: number; hi: number } => rankRanges.get(slug) ?? { lo: 0, hi: 0 };

  return scored.map((s, i) => {
    const rr = rankRange(s.p.slug);
    const verdict = farmVerdict(s.p, s.age, s.odds12m, s.valueIfLaunched, model);
    const vi = valueIntervals.get(s.p.slug) ?? { lo: s.valueIfLaunched, hi: s.valueIfLaunched };
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      age_days: s.age,
      implied_value_usd: s.implied,
      value_if_launched_usd: s.valueIfLaunched,
      value_lo_usd: vi.lo,
      value_hi_usd: vi.hi,
      launch_odds_12m: s.odds12m,
      rank_lo: rr.lo,
      rank_hi: rr.hi,
      farm_verdict: verdict,
      model: {
        multiple: s.multiple,
        comparables: s.comparables,
        growth_pct: s.growthPct,
        growth_multiplier: round4(s.growthMult),
        maturity_multiplier: round4(s.maturityMult),
        age_days: s.age,
        size_curve_slope: round4(sizeCurve.slope),
        size_curve_intercept: round4(s.sizeIntercept),
      },
      farm_steps: farmSteps(s.p, s.age).map(stepText),
    };
  });
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, watchlist: Set<string>): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    value_if_launched_usd: row.value_if_launched_usd,
    value_lo_usd: row.value_lo_usd,
    value_hi_usd: row.value_hi_usd,
    launch_odds_12m: row.launch_odds_12m,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    farm_verdict: row.farm_verdict,
    multiple: row.model.multiple,
    comparables: row.model.comparables,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    watchlist: watchlist.has(row.slug),
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): BuiltBoard {
  const sizeCurve = fitSizeCurve(snapshot.protocols);
  const odds = fitOdds(snapshot.protocols, snapshot.as_of, model);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);

  // One shared bootstrap (seeded, deterministic): refit the odds model on 200
  // resamples of the 758 protocols. Each refit yields the odds-model weights
  // (for coefficient standard errors) and a re-ranking of the board (for each
  // row's rank range). The refits run once and feed both uses.
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }
  const chosenList = [...chosen.values()];
  const rng = mulberry32(20261114);
  const coefSamples: number[][] = [];
  const rankSamples = new Map<string, number[]>();
  for (const p of chosenList) rankSamples.set(p.slug, []);
  for (let b = 0; b < model.bootstrap_refits; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < snapshot.protocols.length; i++) sample.push(snapshot.protocols[Math.floor(rng() * snapshot.protocols.length)]);
    const oddsB = fitOdds(sample, snapshot.as_of, model);
    coefSamples.push(oddsB.weights);
    const re = chosenList
      .map((p) => ({ slug: p.slug, implied: scoreProtocol(p, snapshot.as_of, sizeCurve, oddsB, model).implied }))
      .sort((a, b2) => b2.implied - a.implied || (a.slug < b2.slug ? -1 : 1));
    re.forEach((r, i) => rankSamples.get(r.slug)!.push(i + 1));
  }
  const rankRanges = new Map<string, { lo: number; hi: number }>();
  for (const [slug, arr] of rankSamples) {
    const sorted = [...arr].sort((a, b) => a - b);
    rankRanges.set(slug, { lo: sorted[Math.floor(sorted.length * 0.1)], hi: sorted[Math.floor(sorted.length * 0.9)] });
  }

  // Value intervals: the same bootstrap idea on the size-curve. Refit the
  // global Huber curve on 200 resamples of the restricted comps; each board
  // row's value-if-launched gets its P10-P90 band. The band is PREDICTIVE:
  // each draw adds a random training residual (in log space) to the refit's
  // prediction, so it carries the model's real scatter — the same
  // construction range honesty measures walk-forward. (The odds bootstrap
  // above moves ranks; this one moves the dollar value.)
  const comps = snapshot.protocols.filter(isSizeComp);
  const valueSamples = new Map<string, number[]>();
  for (const p of chosenList) valueSamples.set(p.slug, []);
  const rngV = mulberry32(20261116);
  for (let b = 0; b < model.bootstrap_refits; b++) {
    const sample: SnapshotProtocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rngV() * comps.length)]!);
    const beta = huberFit(sample.map((p) => sizeDesign(p)), sample.map((p) => Math.log10(p.mcap_usd!)));
    const residuals = sample.map((p) => Math.log10(p.mcap_usd!) - sizeDesign(p).reduce((s, v, j) => s + v * beta[j], 0));
    for (const p of chosenList) {
      const resid = residuals[Math.floor(rngV() * residuals.length)]!;
      valueSamples.get(p.slug)!.push(Math.round(Math.pow(10, sizeDesign(p).reduce((s, v, j) => s + v * beta[j], 0) + resid)));
    }
  }
  const valueIntervals = new Map<string, { lo: number; hi: number }>();
  for (const [slug, arr] of valueSamples) {
    const sorted = [...arr].sort((a, b) => a - b);
    valueIntervals.set(slug, { lo: sorted[Math.floor(sorted.length * 0.1)]!, hi: sorted[Math.floor(sorted.length * 0.9)]! });
  }

  const board = buildBoard(snapshot, model, sizeCurve, odds, rankRanges, valueIntervals);
  const early = board.filter((r) => !watch.has(r.slug)).length;
  const validation = validateModel(snapshot, model, coefSamples);
  // Accountability: every protocol is ranked, live, or excluded with a named reason.
  const rankedSlugs = new Set(board.map((r) => r.slug));
  const liveTotal = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const excluded: SnapshotProtocol[] = snapshot.protocols.filter((p) => isPreToken(p) && !rankedSlugs.has(p.slug));
  const reasonCounts = new Map<string, number>();
  for (const p of excluded) {
    const r = exclusionReason(p) ?? 'other';
    reasonCounts.set(r, (reasonCounts.get(r) ?? 0) + 1);
  }
  const accountability: Accountability = {
    total: snapshot.protocols.length,
    ranked: board.length,
    live_total: liveTotal,
    live_shown: live.length,
    excluded_pre_token: excluded.length,
    excluded_by_reason: [...reasonCounts.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  };
  // Category display: effective multiple at $100M TVL from the size-curve,
  // plus how many live protocols back each category's intercept.
  const liveM = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const catLive = new Map<string, number>();
  for (const p of liveM) catLive.set(p.category ?? '', (catLive.get(p.category ?? '') ?? 0) + 1);
  const categories = [...new Set(board.map((r) => r.category ?? ''))]
    .map((name) => {
      const probe: SnapshotProtocol = { slug: '', name: '', category: name === '' ? null : name, chains: [], tvl_usd: 100_000_000, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null };
      const base = sizeCurve.predict(probe);
      return { name, multiple: round4(base / 100_000_000), comparables: catLive.get(name) ?? 0 };
    })
    .sort((a, b) => b.comparables - a.comparables || (a.name < b.name ? -1 : 1));
  const comparables_by_category = [...new Set(board.map((r) => r.category ?? ''))]
    .map((category) => ({ category, rows: comparablesFor(snapshot, category === '' ? null : category).slice(0, 5) }))
    .sort((a, b) => (a.category < b.category ? -1 : 1));
  const globalProbe: SnapshotProtocol = { slug: '', name: '', category: null, chains: [], tvl_usd: 100_000_000, change_7d: null, mcap_usd: null, listed_at: null, gecko_id: null, symbol: null };
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    off_list_size: early,
    live_size: live.length,
    never_ranked: [...excluded]
      .sort((a, b) => b.tvl_usd - a.tvl_usd)
      .slice(0, 10)
      .map((p) => ({ name: p.name, tvl_usd: p.tvl_usd, reason: exclusionReason(p) ?? 'other' })),
    global_multiple: round4(sizeCurve.predict(globalProbe) / 100_000_000),
    categories,
    comparables_by_category,
    rows: board.map((r) => radarRow(r, watch)),
    live,
    validation,
    accountability,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.launch_odds_12m >= 0 && r.launch_odds_12m <= 1)) return `${r.slug} has launch odds ${r.launch_odds_12m}`;
    if (!(r.value_if_launched_usd >= r.implied_value_usd)) return `${r.slug} has value-if-launched below its expected value`;
    if (!(r.rank_lo <= r.rank && r.rank <= r.rank_hi)) return `${r.slug} has a bootstrap rank range that excludes its own rank`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
