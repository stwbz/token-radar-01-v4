/* Token Radar v3 — dashboard logic (fresh code).
   Data: window.TOKEN_RADAR = {metrics, rows} from zz-data.js.
   The value model is fitted in main.ts (locked); this file only READS its
   numbers and recomputes what the reader sees: the factor decomposition,
   the nearest priced peers, the 10-step farm plan and the live farm
   economics under the scenario sliders. Nothing here changes the model. */
(function () {
  'use strict';
  var D = window.TOKEN_RADAR, M = D.metrics, ROWS = D.rows;
  var LN100M = Math.log(100000000);
  var GAS = 78, FEE = 0.0005, HOUR_BAR = 25;

  /* ---------- formatting ---------- */
  function money(x) { return '$' + Math.round(x).toLocaleString('en-US'); }
  function moneyShort(x) {
    if (x >= 1e9) return '$' + (x / 1e9).toFixed(1) + 'B';
    if (x >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
    if (x >= 1e3) return '$' + (x / 1e3).toFixed(1) + 'K';
    return money(x);
  }
  function pct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function sig(x, n) { // round to n significant figures (0 stays 0)
    if (x === 0) return 0;
    return Number(x.toPrecision(n || 4));
  }
  function fmtFactor(x) { // 4 significant figures, trimmed
    var s = sig(x, 4).toString();
    return s.indexOf('e') >= 0 ? Number(s).toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : s;
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function el(id) { return document.getElementById(id); }

  /* ---------- state ---------- */
  var S = {
    tab: 'board', mode: 'implied', verdict: 'all', q: '', cat: 'all',
    sortKey: 'implied_usd', sortDir: -1,
    // Rounded: 0.07 * 100 is 7.000000000000001 in floating point, and the
    // slider output would show it. The scenario is 0.02% / 7% / 12wk / 4.5%.
    planPct: Math.round(M.scenario.planPct * 100 * 1000) / 1000,
    drop: Math.round(M.scenario.dropShare * 100),
    horizon: M.scenario.horizonWeeks,
    tbill: Math.round(M.scenario.tbillRate * 100 * 100) / 100,
    detail: null, dtab: 'overview', compareSlug: null,
    pinned: {}, // slug -> true; pinned rows sort first and show a star
  };
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    h.split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0] === 'detail' && p[1]) S.detail = decodeURIComponent(p[1]);
      if (p[0] === 'verdict') S.verdict = p[1];
      if (p[0] === 'mode') S.mode = p[1];
      if (p[0] === 'tab') S.tab = p[1];
      if (p[0] === 'cat' && p[1]) S.cat = decodeURIComponent(p[1]);
      if (p[0] === 'dtab' && p[1]) S.dtab = p[1];
    });
  }
  function writeHash() {
    var parts = [];
    if (S.detail) parts.push('detail=' + encodeURIComponent(S.detail));
    if (S.verdict !== 'all') parts.push('verdict=' + S.verdict);
    if (S.mode !== 'implied') parts.push('mode=' + S.mode);
    if (S.tab !== 'board') parts.push('tab=' + S.tab);
    if (S.cat !== 'all') parts.push('cat=' + encodeURIComponent(S.cat));
    if (S.dtab !== 'overview') parts.push('dtab=' + S.dtab);
    history.replaceState(null, '', parts.length ? '#' + parts.join('&') : location.pathname + location.search);
  }

  /* ---------- farm economics (live, from the sliders) ---------- */
  function econ(r) {
    var plan = S.planPct / 100, drop = S.drop / 100, tbill = S.tbill / 100;
    var dep = plan * r.tvl_usd;
    var gross = r.implied_usd * drop * plan;
    var fees = FEE * dep;
    var net = gross - GAS - fees;
    var tb = dep * tbill * (S.horizon / 52);
    var hours = 4.5 + 0.25 * S.horizon;
    var nph = net / hours;
    var verdict = net <= 0 ? 'Skip' : (net > tb && nph > HOUR_BAR) ? 'Farm' : 'Marginal';
    return { deposit: dep, gross: gross, fees: fees, net: net, tbill: tb, hours: hours, nph: nph, verdict: verdict };
  }
  function verdictClass(v) { return v === 'Farm' ? 'farm' : v === 'Marginal' ? 'marg' : 'skip'; }

  /* ---------- factor decomposition (same math as the assembler) ---------- */
  var MOD = M.model, VINT = ['CEX', 'Dexs'];
  function factors(r) {
    var L = Math.log(r.tvl_usd), y = r.years || 1;
    var ci = MOD.valueCats.indexOf(r.category);
    var catEff = ci >= 0 ? MOD.coef[2 + ci] : 0;
    var vi = VINT.indexOf(r.category);
    var vintEff = (r.old && vi >= 0) ? MOD.coef[2 + MOD.valueCats.length + 1 + vi] : 0;
    var b1 = MOD.coef[1], ageInt = MOD.coef[2 + MOD.valueCats.length];
    var sizeF = Math.exp((b1 - 1) * (L - LN100M));
    var ageF = Math.exp(ageInt * (Math.log(y) * (L - MOD.meanLnTvl) - Math.log(MOD.medYears) * (LN100M - MOD.meanLnTvl)));
    var catF = Math.exp(catEff), vintF = Math.exp(vintEff), oddsF = r.token_odds;
    var shown = { size: sig(sizeF), odds: sig(oddsF) };
    if (sig(ageF) !== 1) shown.ageTvl = sig(ageF);
    if (sig(catF) !== 1) shown.category = sig(catF);
    if (sig(vintF) !== 1) shown.vintage = sig(vintF);
    var denom = r.tvl_usd;
    Object.keys(shown).forEach(function (k) { denom *= shown[k]; });
    var base = sig(r.implied_usd / denom);
    return { base: base, size: shown.size, ageTvl: shown.ageTvl, category: shown.category, vintage: shown.vintage, odds: shown.odds };
  }
  function factorRows(r) {
    var f = factors(r);
    var rows = [
      ['TVL', money(r.tvl_usd), 'what the protocol already holds'],
      ['Base multiple (at $100M, median age)', '\u00d7' + fmtFactor(f.base), 'the fitted multiple at the centre'],
      ['Size (TVL vs $100M)', '\u00d7' + fmtFactor(f.size), 'bigger TVL, smaller multiple'],
    ];
    if (f.ageTvl !== undefined) rows.push(['Age \u00d7 TVL', '\u00d7' + fmtFactor(f.ageTvl), 'older + bigger counts more']);
    if (f.category !== undefined) rows.push(['Category (' + r.category + ')', '\u00d7' + fmtFactor(f.category), 'what priced peers in this category trade at']);
    if (f.vintage !== undefined) rows.push(['Vintage (old ' + r.category + ')', '\u00d7' + fmtFactor(f.vintage), 'listed before 2024']);
    rows.push(['Token odds', '\u00d7' + fmtFactor(f.odds), 'chance a token ever appears']);
    return rows;
  }

  /* ---------- nearest priced peers ---------- */
  function peersFor(r) {
    var L = Math.log(r.tvl_usd);
    return M.livePeers.slice().sort(function (a, b) {
      var ca = a.category === r.category ? 0 : 1, cb = b.category === r.category ? 0 : 1;
      if (ca !== cb) return ca - cb;
      return Math.abs(Math.log(a.tvl_usd) - L) - Math.abs(Math.log(b.tvl_usd) - L);
    }).slice(0, 5);
  }

  /* ---------- farm plan: 10 steps, gas $78 itemized, 7 h 30 min ---------- */
  var STEPS = [
    ['Research the vault: read the docs and confirm the airdrop criteria before moving any funds.', 0, 120],
    ['Bridge the deposit to {chain} and wait for finality.', 14, 55],
    ['Swap into the vault asset on {chain}.', 9, 15],
    ['Approve the vault contract to spend the asset.', 6, 5],
    ['Deposit {deposit} into the vault.', 11, 15],
    ['Confirm the position on-chain and record the transaction hashes.', 0, 20],
    ['Set a weekly reminder and a price alert for the exit.', 0, 10],
    ['Weekly activity, weeks 1\u20136: check the vault and do the required action (6 \u00d7 15 min).', 12, 90],
    ['Weekly activity, weeks 7\u201312: same (6 \u00d7 15 min).', 12, 90],
    ['Claim the airdrop, exit the vault, and bridge back.', 14, 30],
  ];
  function fmtTime(m) {
    var h = Math.floor(m / 60), mm = m % 60;
    return h && mm ? h + ' h ' + mm + ' min' : h ? h + ' h' : mm + ' min';
  }
  function farmSteps(r) {
    return STEPS.map(function (s) {
      return s[0].replace('{chain}', r.chain).replace('{deposit}', money(r.deposit_usd))
        + ' COST: $' + s[1] + '. TIME: ' + fmtTime(s[2]) + '.';
    });
  }

  /* ---------- KPI cards ---------- */
  function renderKPIs() {
    var counts = { Farm: 0, Marginal: 0, Skip: 0 };
    var best = null, bestRatio = -1;
    ROWS.forEach(function (r) {
      var e = econ(r);
      counts[e.verdict]++;
      if (e.verdict !== 'Farm') {
        var ratio = Math.min(e.net / e.tbill, e.nph / HOUR_BAR);
        if (ratio > bestRatio) { bestRatio = ratio; best = { r: r, e: e }; }
      }
    });
    var near = best ? 'Closest: <b>' + esc(best.r.name) + '</b> (' + Math.round(bestRatio * 100) + '% of hurdle &middot; net ' + money(best.e.net) + ' vs T-bill ' + money(best.e.tbill) + ')' : 'No protocol is close.';
    el('kpis').innerHTML =
      '<div class="kpi"><div class="lab">Implied value, all ' + M.nRows + '</div><div class="big">' + moneyShort(M.totalImplied) + '</div><div class="sub2">sum of launch value &times; token odds</div></div>' +
      '<div class="kpi"><div class="lab">Farm</div><div class="big farm">' + counts.Farm + ' of ' + M.nRows + '</div><div class="sub2">' + near + '</div></div>' +
      '<div class="kpi"><div class="lab">Marginal</div><div class="big marg">' + counts.Marginal + ' of ' + M.nRows + '</div><div class="sub2">positive net, below one of the two bars</div></div>' +
      '<div class="kpi"><div class="lab">Skip</div><div class="big skip">' + counts.Skip + ' of ' + M.nRows + '</div><div class="sub2">net &le; $0 at the current scenario</div></div>';
  }

  /* ---------- sensitivity strip ---------- */
  function renderSens() {
    var s = M.sensitivity;
    el('sens').innerHTML = 'At the default scenario (plan 0.02% of TVL &middot; 7% drop &middot; 12 weeks &middot; T-bill 4.5%): ' +
      'a <b>12% drop</b> makes <b>' + s.drop12 + '</b> farmable, a <b>15% drop</b> makes <b>' + s.drop15 + '</b>. ' +
      'Gas $78 &middot; $25/hour &middot; 7 h 30 min of work &middot; fees 0.05% of the deposit.';
  }

  /* ---------- accounting ----------
     v4 framing: the board now carries Bridge and Liquid Staking rows, so
     the set-aside is no longer "whole categories excluded". What is set
     aside is centralised exchanges, official chain bridges and wrapped /
     staked products — things that are not standalone pre-token protocols.
     Every snapshot protocol is still in exactly one group. */
  function renderAcct() {
    var a = M.accounting;
    var items = [
      ['Watchlist (on the board)', a.watchlist, 'the 40 protocols we watch'],
      ['Unlisted \u2265$50M (on the board)', a.offList, 'big, no token'],
      ['Emerging &lt;$50M (on the board)', a.early, 'small, no token'],
      ['Priced comparables', a.pricedComps, 'have a token + a cap — they price the model (95 with listing date)'],
      ['Token, no usable cap', a.tokenNoCap, 'have a token, no price to learn from'],
      ['Set aside (already live / wrapped tokens)', a.outExcluded, 'exchanges, chain bridges and wrapped products'],
    ];
    el('acct').innerHTML = items.map(function (x) {
      return '<div><b>' + x[0] + ' &mdash; ' + x[1] + '</b> <span class="muted">' + x[2] + '</span></div>';
    }).join('');
  }

  /* ---------- ablation tables + validation stats ---------- */
  function renderAbl() {
    el('ablVal').innerHTML = '<tr><th>Term</th><th class="num">Leave-one-out</th><th class="num">Walk-forward</th><th>Verdict</th></tr>' +
      M.ablation.map(function (x) {
        return '<tr><td>' + esc(x.label) + '</td><td class="num">&times;' + x.loo.toFixed(2) + '</td><td class="num">&times;' + x.wf.toFixed(2) + '</td><td>' + esc(x.verdict) + '</td></tr>';
      }).join('');
    el('ablOdds').innerHTML = '<tr><th>Term</th><th class="num">Ten-fold Brier</th><th class="num">Walk-forward Brier</th><th>Verdict</th></tr>' +
      M.oddsRows.map(function (x) {
        return '<tr><td>' + esc(x.term) + '</td><td class="num">' + x.ten_brier.toFixed(3) + '</td><td class="num">' + x.wf_brier.toFixed(3) + '</td><td>' + esc(x.verdict) + '</td></tr>';
      }).join('');
    var v = M.validation, o = M.odds;
    el('valStats').textContent = 'Value: LOO \u00d7' + v.loo.toFixed(2) + ', WF \u00d7' + v.wf.toFixed(2) +
      ', within 2\u00d7 ' + pct(v.within2) + ', 50% covers ' + pct(v.cov50) +
      ', Spearman ' + v.spearman.toFixed(3) + ', old \u00d7' + v.cohortOld.toFixed(2) + ', new \u00d7' + v.cohortNew.toFixed(2) +
      '. Odds: ten-fold ' + o.tenFoldBrier.toFixed(3) + ' (base ' + o.tenFoldBase.toFixed(3) + '), WF ' + o.wfBrier.toFixed(3) +
      ' (base ' + o.wfBase.toFixed(3) + '). Multiple at $100M: ' + v.multipleAt100m.toFixed(3) + '\u00d7.';
  }

  /* ---------- closest to Farm ---------- */
  function renderNear() {
    el('near').innerHTML = '<tr><th>#</th><th>Protocol</th><th class="num">TVL</th><th class="num">Net</th><th class="num">T-bill</th><th class="num">Net / hour</th><th class="num">% of hurdle</th><th class="num">Drop needed</th><th class="num">Plan needed</th><th>Binding test</th></tr>' +
      M.nearMiss.map(function (x) {
        return '<tr><td>' + x.rank + '</td><td><b>' + esc(x.name) + '</b></td><td class="num">' + money(x.tvl) + '</td>' +
          '<td class="num">' + money(x.net) + '</td><td class="num">' + money(x.tbill) + '</td><td class="num">' + money(x.netHour) + '</td>' +
          '<td class="num">' + Math.round(x.minRatio * 100) + '%</td><td class="num">' + x.dropNeededPct.toFixed(1) + '%</td>' +
          '<td class="num">' + (x.planNeededPct === null ? '\u2014' : x.planNeededPct.toFixed(2) + '%') + '</td>' +
          '<td>' + esc(x.lever) + '</td></tr>';
      }).join('');
  }

  /* ---------- board ---------- */
  var COLS = {
    implied: [
      ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', ''],
      ['chain', 'Chain', ''], ['tvl_usd', 'TVL', 'num'], ['change_7d', '7d', 'num'],
      ['years', 'Age', 'num'], ['token_odds', 'Odds', 'num'], ['implied_usd', 'Implied', 'num'],
      ['range', 'p10\u2013p90', 'num'], ['rankrange', '# range', 'num'],
    ],
    odds: [
      ['rank', '#', 'num'], ['name', 'Protocol', ''], ['category', 'Category', ''],
      ['tvl_usd', 'TVL', 'num'], ['years', 'Age', 'num'], ['token_odds', 'Odds', 'num'],
      ['launch_usd', 'Launch value', 'num'], ['implied_usd', 'Implied', 'num'],
    ],
    econ: [
      ['rank', '#', 'num'], ['name', 'Protocol', ''], ['tvl_usd', 'TVL', 'num'],
      ['deposit', 'Deposit', 'num'], ['gross', 'Gross (drop)', 'num'], ['gas', 'Gas', 'num'],
      ['fees', 'Fees', 'num'], ['net', 'Net', 'num'], ['tbill', 'T-bill', 'num'],
      ['nph', 'Net / hour', 'num'], ['verdict', 'Verdict', ''],
    ],
  };
  function cellVal(r, e, key) {
    switch (key) {
      case 'rank': return r.rank;
      case 'name': return r.name;
      case 'category': return r.category;
      case 'chain': return r.chain;
      case 'tvl_usd': return r.tvl_usd;
      case 'change_7d': return r.change_7d == null ? -1e9 : r.change_7d;
      case 'years': return r.years == null ? -1 : r.years;
      case 'token_odds': return r.token_odds;
      case 'launch_usd': return r.launch_usd;
      case 'implied_usd': return r.implied_usd;
      case 'range': return r.p90_usd - r.p10_usd;
      case 'rankrange': return r.rank_hi - r.rank_lo;
      case 'deposit': return e.deposit;
      case 'gross': return e.gross;
      case 'gas': return GAS;
      case 'fees': return e.fees;
      case 'net': return e.net;
      case 'tbill': return e.tbill;
      case 'nph': return e.nph;
      case 'verdict': return e.verdict;
      default: return 0;
    }
  }
  function cellHtml(r, e, key) {
    switch (key) {
      case 'rank': return r.rank;
      case 'name': return (S.pinned[r.slug] ? '<span class="pinmark" title="Pinned">\u2605 </span>' : '') + '<span class="name">' + esc(r.name) + '</span>';
      case 'category': return esc(r.category);
      case 'chain': return esc(r.chain);
      case 'tvl_usd': return money(r.tvl_usd);
      case 'change_7d': return r.change_7d === null ? '\u2014' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%';
      case 'years': return r.years == null ? '\u2014' : r.years.toFixed(1) + 'y';
      case 'token_odds': return pct(r.token_odds, 0);
      case 'launch_usd': return money(r.launch_usd);
      case 'implied_usd': return '<b>' + money(r.implied_usd) + '</b>';
      case 'range': return money(r.p10_usd) + '\u2013' + money(r.p90_usd);
      case 'rankrange': return '#' + r.rank_lo + '\u2013#' + r.rank_hi;
      case 'deposit': return money(e.deposit);
      case 'gross': return money(e.gross);
      case 'gas': return money(GAS);
      case 'fees': return money(e.fees);
      case 'net': return money(e.net);
      case 'tbill': return money(e.tbill);
      case 'nph': return money(e.nph);
      case 'verdict': return '<span class="' + verdictClass(e.verdict) + '">' + e.verdict + '</span>';
      default: return '';
    }
  }
  function filteredRows() {
    var q = S.q.trim().toLowerCase();
    return ROWS.filter(function (r) {
      var e = econ(r);
      if (S.verdict !== 'all' && e.verdict.toLowerCase() !== S.verdict) return false;
      if (S.cat !== 'all' && r.category !== S.cat) return false;
      if (q && (r.name + ' ' + r.category + ' ' + r.chain).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function renderBoard() {
    var cols = COLS[S.mode];
    var list = filteredRows().map(function (r) { return { r: r, e: econ(r) }; });
    list.sort(function (a, b) {
      // Pinned rows stay on top, in board order; the rest follow the sort.
      var pa = S.pinned[a.r.slug] ? 0 : 1, pb = S.pinned[b.r.slug] ? 0 : 1;
      if (pa !== pb) return pa - pb;
      if (pa === 0) return a.r.rank - b.r.rank;
      var va = cellVal(a.r, a.e, S.sortKey), vb = cellVal(b.r, b.e, S.sortKey);
      if (typeof va === 'string') return S.sortDir * va.localeCompare(vb);
      return S.sortDir * (va - vb);
    });
    var head = '<tr>' + cols.map(function (c) {
      var arrow = S.sortKey === c[0] ? (S.sortDir < 0 ? ' \u25bc' : ' \u25b2') : '';
      return '<th data-k="' + c[0] + '" class="' + c[2] + '">' + c[1] + arrow + '</th>';
    }).join('') + '</tr>';
    var body;
    if (S.verdict === 'farm' && list.length === 0) {
      body = '<tr><td colspan="' + cols.length + '" style="white-space:normal;padding:14px 12px">' +
        '<b>No protocol passes both tests at this scenario.</b> ' +
        'A farm needs net above a T-bill <i>and</i> above $25 an hour, after $78 of gas. ' +
        'The five nearest misses are in <a href="#nearSection" onclick="document.getElementById(\'nearSection\').scrollIntoView()">Closest to Farm</a> below.</td></tr>';
    } else {
      body = list.map(function (x) {
        return '<tr data-slug="' + esc(x.r.slug) + '"' + (S.pinned[x.r.slug] ? ' class="pinned"' : '') + '>' + cols.map(function (c) {
          return '<td class="' + c[2] + '">' + cellHtml(x.r, x.e, c[0]) + '</td>';
        }).join('') + '</tr>';
      }).join('');
    }
    el('board').innerHTML = '<thead>' + head + '</thead><tbody>' + body + '</tbody>';
    el('count').textContent = list.length + ' of ' + M.nRows + ' protocols' +
      (S.verdict !== 'all' ? ' \u00b7 ' + S.verdict : '') +
      (S.cat !== 'all' ? ' \u00b7 ' + S.cat : '') +
      (S.q ? ' \u00b7 matching \u201c' + S.q + '\u201d' : '') +
      ' \u00b7 click a row for the detail, the factor maths and the farm plan.';
    el('board').querySelectorAll('th').forEach(function (th) {
      th.addEventListener('click', function () {
        var k = th.getAttribute('data-k');
        if (S.sortKey === k) S.sortDir = -S.sortDir;
        else { S.sortKey = k; S.sortDir = (k === 'name' || k === 'category' || k === 'chain' || k === 'verdict') ? 1 : -1; }
        renderBoard();
      });
    });
    el('board').querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () { openDrawer(tr.getAttribute('data-slug')); });
    });
  }
  function renderPeers() {
    var list = M.livePeers.slice().sort(function (a, b) { return b.mcap_usd - a.mcap_usd; });
    el('board').innerHTML = '<thead><tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Multiple</th></tr></thead><tbody>' +
      list.map(function (p, i) {
        return '<tr><td>' + (i + 1) + '</td><td><span class="name">' + esc(p.name) + '</span></td><td>' + esc(p.category) + '</td>' +
          '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + p.ratio.toFixed(2) + '\u00d7</td></tr>';
      }).join('') + '</tbody>';
    el('count').textContent = '95 priced peers (have a token and a market cap). They price the model; the board\u2019s ' + M.nRows + ' have no token. Sorted by market cap.';
  }

  /* ---------- verdict tabs + scenario sliders ---------- */
  function renderVerdicts() {
    var counts = { all: ROWS.length, farm: 0, marginal: 0, skip: 0 };
    ROWS.forEach(function (r) { counts[econ(r).verdict.toLowerCase()]++; });
    el('verdicts').innerHTML = ['all', 'farm', 'marginal', 'skip'].map(function (v) {
      var lab = v === 'all' ? 'All ' + ROWS.length : v.charAt(0).toUpperCase() + v.slice(1) + ' ' + counts[v];
      return '<button data-v="' + v + '"' + (S.verdict === v ? ' class="on"' : '') + '>' + lab + '</button>';
    }).join('');
    el('verdicts').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        S.verdict = b.getAttribute('data-v'); writeHash(); renderVerdicts(); renderBoard(); renderKPIs();
      });
    });
  }
  function renderScenario() {
    el('scenario').innerHTML =
      '<span><b>Scenario</b></span>' +
      '<label>Plan <input type="range" id="scPlan" min="0.005" max="0.1" step="0.005" value="' + S.planPct + '"> <output id="scPlanOut">' + S.planPct.toFixed(3) + '% of TVL</output></label>' +
      '<label>Drop <input type="range" id="scDrop" min="1" max="25" step="1" value="' + S.drop + '"> <output id="scDropOut">' + S.drop.toFixed(0) + '%</output></label>' +
      '<label>Horizon <input type="range" id="scHor" min="4" max="52" step="1" value="' + S.horizon + '"> <output id="scHorOut">' + S.horizon + ' weeks</output></label>' +
      '<label>T-bill <input type="range" id="scTb" min="0" max="8" step="0.25" value="' + S.tbill + '"> <output id="scTbOut">' + S.tbill.toFixed(2) + '%</output></label>' +
      '<button id="scReset" type="button">Reset</button>';
    // Update only the output text while dragging; rebuilding the bar here
    // would replace the slider under the pointer and break the drag.
    var outs = { scPlan: ['planPct', function () { return S.planPct.toFixed(3) + '% of TVL'; }],
      scDrop: ['drop', function () { return S.drop.toFixed(0) + '%'; }],
      scHor: ['horizon', function () { return S.horizon + ' weeks'; }],
      scTb: ['tbill', function () { return S.tbill.toFixed(2) + '%'; }] };
    Object.keys(outs).forEach(function (id) {
      el(id).addEventListener('input', function (ev) {
        S[outs[id][0]] = parseFloat(ev.target.value);
        el(id + 'Out').textContent = outs[id][1]();
        renderVerdicts(); renderBoard(); renderKPIs();
        if (S.detail) openDrawer(S.detail, true);
      });
    });
    el('scReset').addEventListener('click', function () {
      S.planPct = Math.round(M.scenario.planPct * 100 * 1000) / 1000;
      S.drop = Math.round(M.scenario.dropShare * 100);
      S.horizon = M.scenario.horizonWeeks;
      S.tbill = Math.round(M.scenario.tbillRate * 100 * 100) / 100;
      renderScenario(); renderVerdicts(); renderBoard(); renderKPIs();
      if (S.detail) openDrawer(S.detail, true);
    });
  }

  /* ---------- drawer (tabbed detail) ---------- */
  // Tabs: Overview (figures + verdict), Farm plan (10 steps), Peers
  // (factor maths + nearest priced peers, with an honest outlier note),
  // Compare (this protocol against one other, side by side).
  var DTABS = [['overview', 'Overview'], ['farm', 'Farm plan'], ['peers', 'Peers'], ['compare', 'Compare']];
  function outlierNote(peers) {
    // Honest one-liner when a nearest peer is an extreme outlier: name
    // it with its cap and TVL, and say the fitted multiple does not rest
    // on it. Rain 400.2x on Polymarket is the case that prompted this.
    if (!peers.length) return '';
    var med = peers.map(function (p) { return p.ratio; }).sort(function (a, b) { return a - b; });
    var mid = med[Math.floor(med.length / 2)];
    var worst = peers[0];
    peers.forEach(function (p) { if (p.ratio > worst.ratio) worst = p; });
    if (worst.ratio <= 50 || worst.ratio <= 10 * Math.max(mid, 0.01)) return '';
    return '<p class="note">Outlier among these peers: <b>' + esc(worst.name) + ' ' + fmtFactor(worst.ratio) + '\u00d7</b> ' +
      '(cap ' + money(worst.mcap_usd) + ' on TVL ' + money(worst.tvl_usd) + '). The fitted multiple is the size-adjusted centre over all 95 priced peers, not this one row.</p>';
  }
  function drawerHead(r, e) {
    var pinned = !!S.pinned[r.slug];
    return '<div class="dhead"><div><h2>' + esc(r.name) + '</h2>' +
      '<p class="dsub">#' + r.rank + ' &middot; ' + esc(r.category) + ' &middot; ' + esc(r.chain) + ' &middot; ' + esc(r.tier) + ' &middot; ' + (r.years == null ? 'age unknown' : r.years.toFixed(1) + ' years') + ' with no token</p></div>' +
      '<button class="pinbtn" id="pinBtn" type="button">' + (pinned ? '\u2605 Pinned' : '\u2606 Pin') + '</button></div>';
  }
  function drawerTabs() {
    return '<div class="dtabs">' + DTABS.map(function (t) {
      return '<button data-dtab="' + t[0] + '"' + (S.dtab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>';
    }).join('') + '</div>';
  }
  function drawerOverview(r, e) {
    var peers = peersFor(r);
    return '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>Token odds</dt><dd>' + pct(r.token_odds, 0) + '</dd>' +
      '<dt>Launch value (if a token appears)</dt><dd>' + money(r.launch_usd) + '</dd>' +
      '<dt>Implied value</dt><dd><b>' + money(r.implied_usd) + '</b></dd>' +
      '<dt>Implied range (p10\u2013p90)</dt><dd>' + money(r.p10_usd) + ' \u2013 ' + money(r.p90_usd) + '</dd>' +
      '</dl>' +
      '<h3>Farm verdict: <span class="' + verdictClass(e.verdict) + '">' + e.verdict + '</span></h3>' +
      '<p class="verdict-line">Deposit ' + money(e.deposit) + ' &middot; gross drop ' + money(e.gross) + ' &middot; gas ' + money(GAS) + ' &middot; fees ' + money(e.fees) + ' &rarr; <b>net ' + money(e.net) + '</b>. ' +
      'T-bill on the same deposit: ' + money(e.tbill) + '. Net per hour (' + e.hours.toFixed(1) + ' h): ' + money(e.nph) + '.</p>' +
      '<p class="note">' + (e.verdict === 'Farm' ? 'Passes both tests: net beats a T-bill and clears $25 an hour.' :
        e.verdict === 'Marginal' ? 'Positive net, but below one of the two bars: ' + (e.net <= e.tbill ? 'it does not beat a T-bill.' : 'it does not clear $25 an hour.') :
        'Net is \u2264 $0: the drop does not cover the $78 of gas and the fees.') + '</p>' +
      '<p class="note">Farm plan: 10 steps, $78 of gas, 7 h 30 min — see the Farm plan tab. Nearest peers and the factor maths are under Peers.</p>' +
      outlierNote(peers);
  }
  function drawerFarm(r, e) {
    var steps = farmSteps(r);
    return '<h3>Farm plan &mdash; 10 steps, $78 of gas, 7 h 30 min</h3>' +
      '<ol class="steps">' + steps.map(function (s) {
        return '<li>' + esc(s).replace(/COST: (\$[\d,]+)\./g, '<b>COST: $1.</b>').replace(/TIME: ([^.]+)\./g, '<b>TIME: $1.</b>') + '</li>';
      }).join('') + '</ol>' +
      '<p class="verdict-line">Deposit ' + money(e.deposit) + ' &middot; gross drop ' + money(e.gross) + ' &middot; gas ' + money(GAS) + ' &middot; fees ' + money(e.fees) + ' &rarr; <b>net ' + money(e.net) + '</b>. ' +
      'T-bill on the same deposit: ' + money(e.tbill) + '. Net per hour (' + e.hours.toFixed(1) + ' h): ' + money(e.nph) + '.</p>';
  }
  function drawerPeers(r) {
    var f = factorRows(r), peers = peersFor(r);
    return '<h3>How the implied value is built</h3>' +
      '<dl class="kv">' +
      f.map(function (x) { return '<dt>' + esc(x[0]) + '</dt><dd>' + x[1] + '</dd>'; }).join('') +
      '<dt class="tot">Implied value</dt><dd class="tot">' + money(r.implied_usd) + '</dd>' +
      '</dl>' +
      '<h3>Nearest priced peers</h3>' +
      '<table class="mini"><tr><th>Peer</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Multiple</th></tr>' +
      peers.map(function (p) {
        return '<tr><td>' + esc(p.name) + ' <span class="muted">(' + esc(p.category) + ')</span></td><td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + fmtFactor(p.ratio) + '\u00d7</td></tr>';
      }).join('') + '</table>' +
      '<p class="note">Peer multiples vary widely (median 0.20\u00d7, 95th percentile 12\u00d7); the fitted multiple is the size-adjusted centre, not the nearest peer.</p>' +
      outlierNote(peers);
  }
  function drawerCompare(r, e) {
    var other = ROWS.find(function (x) { return x.slug === S.compareSlug; }) || ROWS[1];
    if (!other) return '<p class="note">Nothing to compare against.</p>';
    var e2 = econ(other);
    var opts = ROWS.slice(0, 40).map(function (x) {
      return '<option value="' + esc(x.slug) + '"' + (x.slug === other.slug ? ' selected' : '') + '>#' + x.rank + ' ' + esc(x.name) + '</option>';
    }).join('');
    function row2(label, a, b) {
      return '<tr><td>' + label + '</td><td class="num">' + a + '</td><td class="num">' + b + '</td></tr>';
    }
    return '<p class="note">Compare with <select id="cmpSel">' + opts + '</select> (top 40 by implied value).</p>' +
      '<table class="mini"><tr><th></th><th class="num">' + esc(r.name) + '</th><th class="num">' + esc(other.name) + '</th></tr>' +
      row2('Rank', '#' + r.rank, '#' + other.rank) +
      row2('TVL', money(r.tvl_usd), money(other.tvl_usd)) +
      row2('Token odds', pct(r.token_odds, 0), pct(other.token_odds, 0)) +
      row2('Launch value', money(r.launch_usd), money(other.launch_usd)) +
      row2('Implied value', '<b>' + money(r.implied_usd) + '</b>', '<b>' + money(other.implied_usd) + '</b>') +
      row2('Implied range', money(r.p10_usd) + ' \u2013 ' + money(r.p90_usd), money(other.p10_usd) + ' \u2013 ' + money(other.p90_usd)) +
      row2('Verdict', '<span class="' + verdictClass(e.verdict) + '">' + e.verdict + '</span>', '<span class="' + verdictClass(e2.verdict) + '">' + e2.verdict + '</span>') +
      row2('Net', money(e.net), money(e2.net)) +
      row2('Net / hour', money(e.nph), money(e2.nph)) +
      '</table>';
  }
  function openDrawer(slug, keep) {
    var r = ROWS.find(function (x) { return x.slug === slug; });
    if (!r) return;
    S.detail = slug;
    var e = econ(r);
    var body = drawerHead(r, e) + drawerTabs();
    if (S.dtab === 'farm') body += drawerFarm(r, e);
    else if (S.dtab === 'peers') body += drawerPeers(r);
    else if (S.dtab === 'compare') body += drawerCompare(r, e);
    else body += drawerOverview(r, e);
    el('drawerBody').innerHTML = body;
    el('drawer').hidden = false;
    el('pinBtn').addEventListener('click', function () {
      if (S.pinned[slug]) delete S.pinned[slug]; else S.pinned[slug] = true;
      renderPinStrip(); renderBoard(); openDrawer(slug, true);
    });
    el('drawerBody').querySelectorAll('[data-dtab]').forEach(function (b) {
      b.addEventListener('click', function () {
        S.dtab = b.getAttribute('data-dtab'); writeHash(); openDrawer(slug, true);
      });
    });
    var cmp = el('cmpSel');
    if (cmp) cmp.addEventListener('change', function () { S.compareSlug = cmp.value; openDrawer(slug, true); });
    if (!keep) { writeHash(); el('drawer').scrollTop = 0; }
  }
  function closeDrawer() {
    S.detail = null;
    el('drawer').hidden = true;
    writeHash();
  }

  /* ---------- pinned strip + category filter ---------- */
  function renderPinStrip() {
    var slugs = Object.keys(S.pinned);
    var strip = el('pinstrip');
    if (!slugs.length) { strip.hidden = true; strip.innerHTML = ''; return; }
    strip.hidden = false;
    strip.innerHTML = '<b>Pinned</b> ' + slugs.map(function (s) {
      var r = ROWS.find(function (x) { return x.slug === s; });
      return '<span class="pinchip">' + (r ? esc(r.name) : esc(s)) + ' <button data-unpin="' + esc(s) + '" type="button" aria-label="Unpin">&times;</button></span>';
    }).join('');
    strip.querySelectorAll('[data-unpin]').forEach(function (b) {
      b.addEventListener('click', function () {
        delete S.pinned[b.getAttribute('data-unpin')];
        renderPinStrip(); renderBoard();
        if (S.detail) openDrawer(S.detail, true);
      });
    });
  }
  function renderCatSelect() {
    var cats = [];
    ROWS.forEach(function (r) { if (cats.indexOf(r.category) < 0) cats.push(r.category); });
    cats.sort();
    var sel = el('cat');
    sel.innerHTML = '<option value="all">All categories</option>' + cats.map(function (c) {
      var n = ROWS.filter(function (r) { return r.category === c; }).length;
      return '<option value="' + esc(c) + '"' + (S.cat === c ? ' selected' : '') + '>' + esc(c) + ' (' + n + ')</option>';
    }).join('');
  }

  /* ---------- CSV ---------- */
  function exportCSV() {
    var cols = COLS[S.mode];
    var list = filteredRows().map(function (r) { return { r: r, e: econ(r) }; });
    var lines = [cols.map(function (c) { return c[1]; }).join(',')];
    list.forEach(function (x) {
      lines.push(cols.map(function (c) {
        var v = cellVal(x.r, x.e, c[0]);
        return typeof v === 'string' ? '"' + v.replace(/"/g, '""') + '"' : v;
      }).join(','));
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'token-radar-' + S.mode + '.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /* ---------- wire up ---------- */
  function renderAll() {
    el('asof').textContent = 'Snapshot ' + M.asOf;
    el('nrows').textContent = M.nRows + ' protocols, no token';
    renderKPIs(); renderSens(); renderAcct(); renderAbl(); renderNear();
    renderVerdicts(); renderScenario(); renderCatSelect(); renderPinStrip();
    document.querySelectorAll('.tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-tab') === S.tab);
    });
    document.querySelectorAll('.modes button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-mode') === S.mode);
    });
    if (S.tab === 'peers') renderPeers(); else renderBoard();
    if (S.detail) openDrawer(S.detail, true);
  }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      S.tab = b.getAttribute('data-tab'); writeHash(); renderAll();
    });
  });
  document.querySelectorAll('.modes button').forEach(function (b) {
    b.addEventListener('click', function () {
      S.mode = b.getAttribute('data-mode');
      S.sortKey = S.mode === 'econ' ? 'net' : 'implied_usd'; S.sortDir = -1;
      writeHash(); renderAll();
    });
  });
  el('q').addEventListener('input', function (ev) { S.q = ev.target.value; renderBoard(); });
  el('cat').addEventListener('change', function (ev) {
    S.cat = ev.target.value; writeHash(); renderBoard();
  });
  el('csv').addEventListener('click', exportCSV);
  el('drawerX').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeDrawer(); });
  readHash();
  renderAll();
})();
