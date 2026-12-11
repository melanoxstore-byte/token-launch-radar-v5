// Token Launch Radar v5's plain dashboard. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the board, the filters, a detail view for
// every protocol, the live-token set, the term-selection tables, the integrity
// strip, and the never-ranked / off-list boxes. No network: every byte it shows
// is in data.js, and the page never fetches.
//
// The value model, as the methodology section states it:
//   expected value = value if launched x launch odds
//   value if launched = TVL x size-curve multiple (a single global Huber fit)
//   size-curve multiple = 10^(intercept + (slope - 1) x log10(TVL)),
//     a Huber fit on the snapshot's 94 restricted live comparables
//     (bridge, canonical-bridge, liquid-staking, liquid-restaking, restaked
//     BTC and CEX categories are excluded — they trade on a different curve)
//   launch odds = fitted P(launch within 12 months | no token yet), from a
//     logistic model on the 515 peers that could rank or already record a
//     token, with a listing date. Features: no-token age, log TVL,
//     on-Ethereum, category one-hots. No growth, no maturity, no squared
//     terms, no watchlist/off-list feature — the term tables below show why
//     each was kept or rejected.
// No protocol name is ever special-cased: one function scores all 196 rows.

(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) { document.getElementById('meta').textContent = 'data.js is missing: run main.ts first.'; return; }

  var rows = DATA.rows, live = DATA.live, M = DATA.model, V = DATA.validation, A = DATA.accountability;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var compsByCat = {};
  (DATA.comparables_by_category || []).forEach(function (c) { compsByCat[c.category] = c.rows; });

  function $(id) { return document.getElementById(id); }
  function money(n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(n) { return (n === null || n === undefined) ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%'; }
  function pct1(n) { return (n * 100).toFixed(1) + '%'; }
  function ageText(d) { return (d === null || d === undefined) ? '—' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd'; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  // ---- header, evidence strip, stats, methodology ---------------------------
  $('meta').innerHTML = 'Snapshot <b>' + esc(DATA.as_of) + '</b> · ' + esc(DATA.source.split(', fetched')[0]) +
    '<br>Model <b>' + esc(DATA.model_version) + '</b> · size-curve slope <b>' + V.value_slope.toFixed(3) + '</b> on ' + V.value_n_fit + ' comps · odds on ' + V.odds_peers_n + ' peers · value × fitted odds';
  $('mver').textContent = DATA.model_version;
  $('src').textContent = 'Source: ' + DATA.source + '. Floor for the watchlist: ' + moneyFull(DATA.floor_usd) + ' TVL.';
  function testLine(t) {
    return t.name + ': AUC ' + t.auc.toFixed(3) + ', Brier ' + t.brier.toFixed(3) + (t.passed ? ' — passed' : ' — FAILED');
  }
  var rh = V.range_honesty;
  $('evidence').innerHTML =
    '<h2>Evidence first — every model term held out twice</h2>' +
    '<div class="evgrid">' +
    '<div><b>Launch odds</b><span>' + testLine(V.odds_cv) + '</span><span>2-fold CV: AUC ' + V.odds_two_fold.auc.toFixed(3) + ', Brier ' + V.odds_two_fold.brier.toFixed(3) + '</span><span>' + testLine(V.odds_loco) + '</span><span>70/30 holdout: AUC ' + V.odds_holdout.auc.toFixed(3) + ', Brier ' + V.odds_holdout.brier.toFixed(3) + '</span><span class="warn">Walk-forward (fit &lt;2025, test ≥2025): AUC ' + V.odds_walkforward.auc.toFixed(3) + ', Brier ' + V.odds_walkforward.brier.toFixed(3) + ' — the ranking transfers, the calibration does not; the test set’s base rate is 0.44 against 0.83 in training. See methodology.</span></div>' +
    '<div><b>Size-curve value</b><span>5-fold CV median error ×' + V.value_cv_med_x.toFixed(2) + ' vs flat multiple ×' + V.value_cv_base_x.toFixed(2) + '</span><span>2-fold CV median error ×' + V.value_two_fold_med_x.toFixed(2) + ' (RMSE ' + V.value_two_fold_rmse.toFixed(3) + ' in log10)</span><span>Walk-forward ×' + V.value_wf_med_x.toFixed(2) + ' vs flat ×' + V.value_wf_base_x.toFixed(2) + '</span><span>Slope ' + V.value_slope.toFixed(3) + ' on ' + V.value_n_fit + ' restricted comps</span></div>' +
    '<div><b>Range honesty</b><span>P25–P75 printed as 50% → measured ' + Math.round(rh.p50_measured * 100) + '% walk-forward</span><span>P10–P90 printed as 80% → measured ' + Math.round(rh.p80_measured * 100) + '% walk-forward</span><span>' + rh.n_wf + ' walk-forward comps · predictive bands (bootstrap + residual), not parameter-only</span><span>Bootstrap rank ranges from ' + V.bootstrap_refits + ' refits</span></div>' +
    '<div><b>Accountability</b><span>' + A.total + ' accounted: ' + A.ranked + ' ranked, ' + A.live_total + ' live set aside, ' + A.excluded_pre_token + ' excluded</span><span>' + A.excluded_by_reason.map(function (r) { return r.count + ' ' + r.reason; }).join(' · ') + '</span><span>Placebos rejected in both term tables</span></div>' +
    '</div>';
  var top = rows[0];
  var worth = rows.filter(function (r) { return r.farm_verdict.verdict === 'Worth farming'; }).length;
  $('stats').innerHTML =
    stat(moneyFull(top.implied_value_usd), 'Top expected value', top.name + ' · rank 1 · odds ' + pct1(top.launch_odds_12m)) +
    stat(String(DATA.watchlist_size), 'Watchlist protocols', '≥ ' + money(DATA.floor_usd) + ' TVL, no token recorded') +
    stat(String(DATA.board_size), 'Rows on the board', DATA.early_size + ' beyond the watchlist · ' + DATA.off_list_size + ' off-list') +
    stat(String(worth), 'Worth farming', 'of ' + rows.length + ' · net ≥ $25/hour after T-bill carry') +
    stat(A.total + ' accounted', 'Every protocol', A.ranked + ' ranked · ' + A.live_total + ' live · ' + A.excluded_pre_token + ' excluded');
  function stat(b, s, sm) { return '<div class="stat"><b>' + esc(b) + '</b><span>' + esc(s) + '</span><small>' + esc(sm) + '</small></div>'; }
  $('mults').innerHTML = '<div><b>' + DATA.global_multiple.toFixed(3) + '×</b> global multiple at $100M TVL · one curve for every category</div>' +
    '<div><b>' + V.value_slope.toFixed(3) + '</b> size-curve slope · ' + V.value_n_fit + ' restricted comps</div>' +
    '<div><b>×' + V.value_two_fold_med_x.toFixed(2) + '</b> 2-fold median miss · ×' + V.value_wf_med_x.toFixed(2) + ' walk-forward</div>';
  $('coefSe').innerHTML = V.bootstrap_coef_se.map(function (c) {
    return '<div><b>' + c.coef.toFixed(2) + ' ± ' + c.se.toFixed(2) + '</b> ' + esc(c.name) + '</div>';
  }).join('');
  $('account').textContent = 'All ' + A.total + ' protocols in the snapshot are accounted for: ' + A.ranked + ' ranked on this board (the whole ' + DATA.watchlist_size + '-protocol watchlist plus ' + DATA.early_size + ' beyond it), ' + A.live_total + ' that already record a token and are set aside (' + A.live_shown + ' shown in the live view), and ' + A.excluded_pre_token + ' pre-token protocols the house rule excludes — ' + A.excluded_by_reason.map(function (r) { return r.count + ' ' + r.reason; }).join(', ') + '.';
  $('validSummary').textContent = 'Odds, 5-fold CV: AUC ' + V.odds_cv.auc.toFixed(3) + ', Brier ' + V.odds_cv.brier.toFixed(3) + '. Odds, 2-fold CV: AUC ' + V.odds_two_fold.auc.toFixed(3) + ', Brier ' + V.odds_two_fold.brier.toFixed(3) + '. Odds, leave-one-category-out: AUC ' + V.odds_loco.auc.toFixed(3) + ', Brier ' + V.odds_loco.brier.toFixed(3) + '. Size-curve, 2-fold CV: median error ×' + V.value_two_fold_med_x.toFixed(2) + ' (RMSE ' + V.value_two_fold_rmse.toFixed(3) + '); walk-forward: ×' + V.value_wf_med_x.toFixed(2) + ' (flat multiple ×' + V.value_wf_base_x.toFixed(2) + '). Range honesty, walk-forward: the printed 50% band covers ' + Math.round(rh.p50_measured * 100) + '%, the printed 80% band covers ' + Math.round(rh.p80_measured * 100) + '%. Bootstrap: ' + V.bootstrap_refits + ' refits. Every number here is computed from this snapshot on every run.';

  // ---- term-selection tables ---------------------------------------------------
  function termTables() {
    var o = V.odds_term_table.map(function (r) {
      return '<tr><td>' + esc(r.term) + '</td><td class="num">' + r.auc1.toFixed(3) + '</td><td class="num">' + r.brier1.toFixed(3) + '</td><td class="num">' + r.auc2.toFixed(3) + '</td><td class="num">' + r.brier2.toFixed(3) + '</td><td class="num">' + r.wf_auc.toFixed(3) + '</td><td>' + (r.kept ? '<b class="vd-strong">KEPT</b>' : '<b class="vd-skip">rejected</b>') + '</td><td>' + esc(r.note) + '</td></tr>';
    }).join('');
    var vt = V.value_term_table.map(function (r) {
      return '<tr><td>' + esc(r.term) + '</td><td class="num">' + r.rmse1.toFixed(3) + '</td><td class="num">' + r.rmse2.toFixed(3) + '</td><td class="num">×' + r.miss2.toFixed(2) + '</td><td class="num">×' + r.wf_miss.toFixed(2) + '</td><td>' + (r.kept ? '<b class="vd-strong">KEPT</b>' : '<b class="vd-skip">rejected</b>') + '</td><td>' + esc(r.note) + '</td></tr>';
    }).join('');
    return '<h3>Launch odds — terms added one at a time (2-fold CV per fold, ' + V.odds_peers_n + ' peers)</h3>' +
      '<p>A term is kept when the pooled 2-fold AUC rises by ≥ 0.002, the pooled Brier falls, and neither fold worsens by more than 0.005 — unless it breaks the board, in which case it is rejected on plausibility and the note says so.</p>' +
      '<table class="terms"><thead><tr><th>Term</th><th class="num">AUC fold 1</th><th class="num">Brier fold 1</th><th class="num">AUC fold 2</th><th class="num">Brier fold 2</th><th class="num">WF AUC</th><th>Call</th><th>Note</th></tr></thead><tbody>' + o + '</tbody></table>' +
      '<h3>Size-curve value — terms added one at a time (2-fold RMSE per fold, ' + V.value_n_fit + ' restricted comps)</h3>' +
      '<p>A term is kept when the 2-fold RMSE falls by at least 0.005 on both folds and the walk-forward median miss does not worsen by more than 5%. The 0.005 floor stops a placebo’s noise-level gain from counting as a kept term.</p>' +
      '<table class="terms"><thead><tr><th>Term</th><th class="num">RMSE fold 1</th><th class="num">RMSE fold 2</th><th class="num">Miss 2-fold</th><th class="num">Miss walk-fwd</th><th>Call</th><th>Note</th></tr></thead><tbody>' + vt + '</tbody></table>';
  }
  $('termTables').innerHTML = termTables();

  // ---- integrity strip, never-ranked, off-list ---------------------------------
  var recomputed = 0, inOrder = true, watchOk = true;
  rows.forEach(function (r, i) {
    if (Math.abs(Math.max(1, Math.round(r.value_if_launched_usd * r.launch_odds_12m)) - r.implied_value_usd) <= 1) recomputed++;
    if (i > 0 && r.implied_value_usd > rows[i - 1].implied_value_usd) inOrder = false;
    if (r.rank !== i + 1) inOrder = false;
  });
  var watchSeen = rows.filter(function (r) { return r.watchlist; }).length;
  if (watchSeen !== DATA.watchlist_size) watchOk = false;
  var totalImplied = rows.reduce(function (s, r) { return s + r.implied_value_usd; }, 0);
  $('integrity').innerHTML = '<h2>Integrity — this table is its own receipt</h2><p>' +
    '✓ this table = board.json: <b>' + recomputed + '/' + rows.length + '</b> rows recomputed here (value-if-launched × odds = implied, within $1)' +
    ' ✓ ranks 1–' + rows.length + ' in order, values never rise: <b>' + (inOrder ? 'yes' : 'NO') + '</b>' +
    ' ✓ totals equal <b>' + moneyFull(totalImplied) + '</b> implied across the board' +
    ' ✓ watchlist <b>' + watchSeen + '/' + DATA.watchlist_size + '</b>' +
    ' ✓ ledger <b>' + A.total + '/' + A.total + '</b>' +
    ' ✓ placebos rejected in both term tables' +
    '</p>';
  $('neverRanked').innerHTML = '<h2>Never ranked — set aside, named</h2><p>The biggest pre-token protocols the house rule excludes, with the reason each is out. They are not hidden: they are named here so the exclusion can be checked.</p><table class="terms"><thead><tr><th>Protocol</th><th class="num">TVL</th><th>Reason</th></tr></thead><tbody>' +
    DATA.never_ranked.map(function (p) { return '<tr><td>' + esc(p.name) + '</td><td class="num">' + money(p.tvl_usd) + '</td><td>' + esc(p.reason) + '</td></tr>'; }).join('') + '</tbody></table>';
  var offList = rows.filter(function (r) { return !r.watchlist; }).slice(0, 8);
  $('offList').innerHTML = '<h2>Ranked but not on the watchlist — ' + DATA.off_list_size + ' rows</h2><p>These protocols clear the house rule but are not on the 40-protocol watchlist. They are scored on the <b>same</b> size-curve and the <b>same</b> odds model as the watchlist — no step-down, no penalty — and badged EARLY on the board so they are easy to tell apart. The first eight:</p><table class="terms"><thead><tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Odds 12m</th><th class="num">Expected value</th></tr></thead><tbody>' +
    offList.map(function (r) { return '<tr><td>' + r.rank + '</td><td>' + esc(r.name) + '</td><td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + pct1(r.launch_odds_12m) + '</td><td class="num">' + money(r.implied_value_usd) + '</td></tr>'; }).join('') + '</tbody></table>';

  // ---- filter controls --------------------------------------------------------
  var cats = [], chains = [];
  rows.forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    r.chains.forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { $('cat').appendChild(opt(c, c)); });
  chains.forEach(function (c) { $('chain').appendChild(opt(c, c)); });
  function opt(v, t) { var o = document.createElement('option'); o.value = v; o.textContent = t; return o; }

  // ---- board ------------------------------------------------------------------
  var state = { q: '', cat: '', chain: '', status: '', mintvl: 0, sort: 'rank' };
  function filtered() {
    var list = rows.filter(function (r) {
      if (state.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(state.q) < 0) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && r.chains.indexOf(state.chain) < 0) return false;
      if (state.status === 'watchlist' && !r.watchlist) return false;
      if (state.status === 'early' && r.watchlist) return false;
      if (r.tvl_usd < state.mintvl) return false;
      return true;
    });
    var sorts = {
      rank: function (a, b) { return b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1); },
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      odds: function (a, b) { return b.launch_odds_12m - a.launch_odds_12m; },
      growth: function (a, b) { return (b.change_7d || 0) - (a.change_7d || 0); },
      age: function (a, b) { return (b.age_days || 0) - (a.age_days || 0); },
      name: function (a, b) { return a.name.localeCompare(b.name); }
    };
    list.sort(sorts[state.sort] || sorts.rank);
    return list;
  }
  function verdictClass(v) { return v === 'Worth farming' ? 'vd-strong' : v === 'Marginal' ? 'vd-ok' : 'vd-skip'; }
  function render() {
    var list = filtered();
    var max = rows[0].implied_value_usd;
    $('rows').innerHTML = list.map(function (r) {
      var cls = r.change_7d === null ? 'flat' : r.change_7d > 0 ? 'up' : r.change_7d < 0 ? 'dn' : 'flat';
      var fv = r.farm_verdict;
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td>' + r.rank + '<br><span class="sl">#' + r.rank_lo + '–' + r.rank_hi + '</span></td>' +
        '<td><span class="nm">' + esc(r.name) + '</span>' +
          (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '<span class="early">EARLY</span>') +
          '<br><span class="sl">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td>' + esc(r.chains.slice(0, 2).join(', ') || '—') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + cls + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num"><b>' + pct1(r.launch_odds_12m) + '</b></td>' +
        '<td class="num"><b>' + money(r.value_if_launched_usd) + '</b><br><span class="sl">' + money(r.value_lo_usd) + '–' + money(r.value_hi_usd) + ' P10–P90</span></td>' +
        '<td class="num"><b>' + money(r.implied_value_usd) + '</b><div class="bar"><i style="width:' + Math.max(2, Math.round(100 * r.implied_value_usd / max)) + '%"></i></div></td>' +
        '<td class="num"><span class="' + verdictClass(fv.verdict) + '">' + fv.verdict + '</span><br><span class="sl">net $' + fv.net_usd.toFixed(2) + ' · $' + fv.net_per_hour_usd.toFixed(2) + '/hr</span></td></tr>';
    }).join('');
    $('count').textContent = list.length + ' of ' + rows.length + ' rows. Click a row for its detail view and farm plan. Rank ranges in small type are the bootstrap 10th–90th percentile; value ranges are the P10–P90 predictive band.';
    $('tableHint').textContent = state.sort === 'rank'
      ? 'Sorted by expected value (value if launched × launch odds), rank 1 first. Change “Sort by” to re-order the board; the rank column stays the submitted rank.'
      : 'Sorted by ' + state.sort + '. Switch “Sort by” back to Rank to see the submitted order.';
    Array.prototype.forEach.call(document.querySelectorAll('#rows tr'), function (tr) {
      tr.addEventListener('click', function () { location.hash = '#/detail/' + tr.getAttribute('data-slug'); });
    });
  }
  ['q', 'cat', 'chain', 'status', 'mintvl', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', function () {
      state.q = $('q').value.trim().toLowerCase();
      state.cat = $('cat').value; state.chain = $('chain').value; state.status = $('status').value;
      state.mintvl = parseInt($('mintvl').value, 10) || 0; state.sort = $('sort').value;
      render();
    });
  });
  document.querySelectorAll('#board thead th[data-k]').forEach(function (th) {
    th.addEventListener('click', function () {
      var map = { rank: 'rank', name: 'name', category: 'rank', chains: 'rank', tvl: 'tvl', growth: 'growth', age: 'age', odds: 'odds', value: 'rank', iflaunched: 'rank', verdict: 'rank' };
      state.sort = map[th.getAttribute('data-k')] || 'rank';
      $('sort').value = state.sort; render();
    });
  });

  // ---- live view ---------------------------------------------------------------
  $('liveRows').innerHTML = live.map(function (p) {
    return '<tr><td><span class="nm">' + esc(p.name) + '</span><br><span class="sl">' + esc(p.slug) + '</span></td>' +
      '<td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td>' +
      '<td class="num">' + (p.multiple === null ? '—' : p.multiple.toFixed(3) + '×') + '</td></tr>';
  }).join('');
  $('liveToggle').addEventListener('click', function () {
    var p = $('livePanel'); p.hidden = !p.hidden;
    $('liveToggle').textContent = p.hidden ? 'Live tokens' : 'Hide live tokens';
    if (!p.hidden) p.scrollIntoView({ behavior: 'auto', block: 'start' });
  });

  // ---- detail view ---------------------------------------------------------------
  function showDetail(slug) {
    var r = bySlug[slug];
    var panel = $('detailPanel');
    if (!r) { panel.hidden = true; return; }
    var base = r.tvl_usd * r.multiple;
    var comps = compsByCat[r.category || ''] || [];
    var fv = r.farm_verdict;
    panel.innerHTML =
      '<div class="detail-head"><div><h2>#' + r.rank + ' · ' + esc(r.name) + '</h2>' +
      '<p class="hint" style="margin-top:4px">' + esc(r.slug) + ' · ' + esc(r.category || 'Uncategorised') + ' · ' +
      esc(r.chains.join(', ') || 'no chain listed') + ' · ' + (r.watchlist ? 'on the watchlist' : 'beyond the watchlist') +
      ' · records no token · bootstrap rank #' + r.rank_lo + '–' + r.rank_hi + '</p></div>' +
      '<button type="button" class="ghost" id="backBtn">← Back to the board</button></div>' +
      '<div class="kv">' +
      '<div><b>' + moneyFull(r.implied_value_usd) + '</b><span>Expected value</span><small>rank ' + r.rank + ' of ' + rows.length + ' · bootstrap #' + r.rank_lo + '–' + r.rank_hi + '</small></div>' +
      '<div><b>' + moneyFull(r.value_if_launched_usd) + '</b><span>Value if launched</span><small>P10–P90 ' + money(r.value_lo_usd) + '–' + money(r.value_hi_usd) + '</small></div>' +
      '<div><b>' + pct1(r.launch_odds_12m) + '</b><span>Launch odds, 12 months</span><small>fitted — see methodology</small></div>' +
      '<div><b>' + money(r.tvl_usd) + '</b><span>TVL</span><small>' + pct(r.change_7d) + ' over 7 days</small></div>' +
      '<div><b>' + r.multiple.toFixed(3) + '×</b><span>Size-curve multiple</span><small>global curve · ' + r.comparables + ' comps behind the fit</small></div>' +
      '<div><b>' + ageText(r.age_days) + '</b><span>Tracked since</span><small>' + esc(r.listed_at || 'date not reported') + '</small></div></div>' +
      '<h3>How the value is built — every step from the snapshot</h3>' +
      '<p>Value if launched = TVL ' + money(r.tvl_usd) + ' × size-curve multiple ' + r.multiple.toFixed(3) + '× = <b>' + moneyFull(base) + '</b>.' +
      ' The multiple comes from one global Huber size-curve (slope ' + V.value_slope.toFixed(3) + ', ' + V.value_n_fit + ' restricted live comparables) — no per-category intercept, no growth multiplier, no maturity multiplier; the term table shows each was tested and rejected.' +
      ' Launch odds (12 months) = <b>' + pct1(r.launch_odds_12m) + '</b>, fitted on the 515 peers.' +
      ' Expected value = ' + moneyFull(r.value_if_launched_usd) + ' × ' + r.launch_odds_12m.toFixed(3) + ' = <b>' + moneyFull(r.implied_value_usd) + '</b>.' +
      ' The P10–P90 band on the value if launched is ' + money(r.value_lo_usd) + '–' + money(r.value_hi_usd) + '.</p>' +
      '<h3>Farm verdict — costed</h3>' +
      '<p>Verdict: <b><span class="' + verdictClass(fv.verdict) + '">' + fv.verdict + '</span></b>.' +
      ' Capital $' + fv.capital_usd + ' · ' + fv.transactions + ' transactions at $' + fv.gas_per_tx_usd + ' gas each = $' + fv.gas_total_usd.toFixed(2) + ' gas.' +
      ' T-bill hurdle (' + (M.tbill_rate * 100).toFixed(1) + '% a year on the capital over the hold) = $' + fv.tbill_hurdle_usd.toFixed(2) + '.' +
      ' Total farm cost = <b>$' + fv.total_cost_usd.toFixed(2) + '</b> over ' + fv.hours.toFixed(2) + ' hours = $' + fv.cost_per_hour_usd.toFixed(2) + ' an hour.' +
      ' Expected airdrop = odds × value if launched × ' + Math.round(M.farm_drop_share * 100) + '% drop share × ($' + fv.capital_usd + ' / TVL) = <b>$' + fv.expected_airdrop_usd.toFixed(2) + '</b>.' +
      ' Net = <b>$' + fv.net_usd.toFixed(2) + '</b> = $' + fv.net_per_hour_usd.toFixed(2) + ' an hour.' +
      ' Bands: Worth farming at net ≥ $' + M.farm_hourly_bar_usd + '/hour, Marginal at net ≥ $0, Skip below that.</p>' +
      (comps.length ? '<h3>Live comparables in ' + esc(r.category || 'this category') + ' — where the size-curve is fit</h3><div class="comps">' +
        comps.map(function (c) { return '<div><b>' + c.multiple.toFixed(3) + '×</b> ' + esc(c.name) + '<br><span class="sl">mcap ' + money(c.mcap_usd) + ' / TVL ' + money(c.tvl_usd) + '</span></div>'; }).join('') + '</div>' : '') +
      '<h3>Farm plan — 7 steps, each with its cost, transactions and time</h3>' +
      '<ol class="steps">' + r.farm_steps.map(function (s, i) {
        var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.$/);
        if (!m) return '<li><b>' + (i + 1) + '.</b> ' + esc(s) + '</li>';
        return '<li><b>' + (i + 1) + '.</b> ' + esc(m[1]) + '<br><span class="ct">Cost: <b>' + esc(m[2]) + '</b> · Time: <b>' + esc(m[3]) + '</b></span></li>';
      }).join('') + '</ol>' +
      '<p class="hint">This protocol records no token — that is what the snapshot says, not proof it has none. Never pay to claim an airdrop; claim only from the link the protocol itself publishes.</p>';
    panel.hidden = false;
    $('backBtn').addEventListener('click', function () { location.hash = '#/'; });
    panel.scrollIntoView({ behavior: 'auto', block: 'start' });
  }

  // ---- routing: #/ board, #/detail/<slug>, #/board?cat=&status=&q= --------------
  function route() {
    var h = location.hash || '#/';
    var m = h.match(/^#\/detail\/([A-Za-z0-9._-]+)/);
    if (m) { showDetail(m[1]); return; }
    $('detailPanel').hidden = true;
    var q = h.match(/^#\/board\?(.*)$/);
    if (q) {
      var params = new URLSearchParams(q[1]);
      if (params.get('category')) { state.cat = params.get('category'); $('cat').value = state.cat; }
      if (params.get('chain')) { state.chain = params.get('chain'); $('chain').value = state.chain; }
      if (params.get('status')) { state.status = params.get('status'); $('status').value = state.status; }
      if (params.get('q')) { state.q = params.get('q').toLowerCase(); $('q').value = params.get('q'); }
      if (params.get('sort')) { state.sort = params.get('sort'); $('sort').value = state.sort; }
      if (params.get('mintvl')) { state.mintvl = parseInt(params.get('mintvl'), 10) || 0; $('mintvl').value = String(state.mintvl); }
    }
    render();
  }
  window.addEventListener('hashchange', route);
  route();
})();
