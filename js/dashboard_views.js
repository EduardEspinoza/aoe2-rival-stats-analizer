// ============================================================================
// DASHBOARD VIEWS — the two faces of the tool
//
//   1. OVERVIEW  → recognise how a player plays in ~10 seconds
//   2. DETAIL    → technical tabs: tables, matrices, time-series curves
//
// Everything here renders data already computed by stats.js. Nothing is
// invented: when the sample is too thin the element is simply not rendered.
// ============================================================================

import { t, formatOpeningName, unitDisplayName } from './i18n.js';
import { formatHms, techDisplayName, escapeHtml } from './utils.js';

// --- tiny local helpers (kept independent from dashboard.js) ---------------
function wrClass(wr) {
  if (wr == null) return '';
  if (wr >= 55) return 'wr-good';
  if (wr <= 42) return 'wr-bad';
  return 'wr-mid';
}
function hasSample(n, min) { return n != null && n >= min; }
function mins(sec) { return sec == null ? '—' : `${Math.round(sec / 60)}′`; }
function ageLabel(age) {
  return age === 'feudal' ? t('ov.feudal') : age === 'castle' ? t('ov.castle') : t('ov.imperial');
}
function openingWR(stats, openingName) {
  let w = 0, l = 0;
  for (const m of (stats.matches || [])) {
    if (m.opening === openingName) { if (m.won) w++; else l++; }
  }
  const total = w + l;
  return { wr: total > 0 ? Math.round(w * 100 / total) : null, games: total };
}
function armyComposition(stats) {
  const cats = stats.unit_categories || {};
  const entries = Object.entries(cats).map(([c, d]) => [c, d.count || 0]).filter(([, n]) => n > 0);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (!total) return null;
  return entries.sort((a, b) => b[1] - a[1]).map(([cat, n]) => ({ cat, pct: Math.round(n * 100 / total) }));
}

function panel(title, bodyHtml, noteHtml = '') {
  return `<div class="ov-panel">
    <div class="ov-panel-title">${escapeHtml(title)}</div>
    ${bodyHtml}
    ${noteHtml ? `<div class="ov-note">${noteHtml}</div>` : ''}
  </div>`;
}

// ============================================================================
// FACE 1 — OVERVIEW
// ============================================================================

export function renderOverviewSection(stats) {
  const wr = stats.win_percent || 0;
  const wins = stats.total_wins || 0;
  const games = stats.analyzed || 0;
  const losses = games - wins;

  return `
  <section class="sum-section ov-section">
    <div class="sum-head">
      <h2 class="sum-title">${t('ov.title')} · ${escapeHtml(stats.player_name || '')}</h2>
      <button class="btn-copy" id="btn-copy-summary">${t('summary.copy')}</button>
    </div>
    ${renderHeroStrip(stats, wr, wins, losses, games)}
    <div class="ov-title">${t('ov.patterns')}</div>
    <div class="ov-grid">
      ${renderOpeningsPanel(stats)}
      ${renderArmyPanel(stats)}
      ${renderTempoPanel(stats)}
      ${renderEconomyPanel(stats)}
      ${renderEapgmPanel(stats)}
      ${renderIdleTcPanel(stats)}
    </div>
    ${renderSignature(stats)}
    ${renderHowToBeat(stats)}
  </section>`;
}

function renderHeroStrip(stats, wr, wins, losses, games) {
  const pp = stats.player_profile || {};
  const sorted = Object.entries(pp.per_opening_frequency || {}).sort((a, b) => b[1] - a[1]);
  const main = sorted[0];
  const stability = Math.round((pp.opening_stability || 0) * 100);
  const army = armyComposition(stats);
  const catColors = { cavalry: 'var(--c-cav)', archers: 'var(--c-arch)', infantry: 'var(--c-inf)', siege: 'var(--c-siege)' };
  const catKeys = { cavalry: 'catCavalry', archers: 'catArchers', infantry: 'catInfantry', siege: 'catSiege' };
  const armyHtml = army
    ? army.map(a => `<span class="army-chip" style="--chip:${catColors[a.cat] || 'var(--text-muted)'}"><i></i>${a.pct}% ${t('ov.' + (catKeys[a.cat] || 'catInfantry'))}</span>`).join('')
    : `<span class="text-muted">—</span>`;

  const tempo = [];
  if (stats.avg_feudal != null) tempo.push(`<span>${t('ov.feudal')} <b>${formatHms(stats.avg_feudal)}</b></span>`);
  if (stats.avg_castle != null) tempo.push(`<span>${t('ov.castle')} <b>${formatHms(stats.avg_castle)}</b></span>`);
  if (stats.avg_imperial != null) tempo.push(`<span>${t('ov.imperial')} <b>${formatHms(stats.avg_imperial)}</b></span>`);

  const eapmSub = stats.avg_eapm_wins != null && stats.avg_eapm_losses != null
    ? `${t('summary.wins')} ${Math.round(stats.avg_eapm_wins)} · ${t('summary.losses')} ${Math.round(stats.avg_eapm_losses)}`
    : `${games}g`;
  const rs = stats.random_stats;
  const randomSub = rs ? `${rs.count}/${rs.games} ${t('dt.games')}` : '—';

  return `
    <div class="hero-grid ov-hero">
      <div class="hero-card">
        <div class="hero-label">${t('summary.winrate')}</div>
        <div class="hero-value ${wrClass(wr)}">${wr}%</div>
        <div class="hero-sub">${wins}W – ${losses}L · ${games}g</div>
      </div>
      <div class="hero-card">
        <div class="hero-label">${t('summary.mainOpening')}</div>
        <div class="hero-value hero-value-sm">${main ? formatOpeningName(main[0]) : '—'}</div>
        <div class="hero-sub">${main ? `${main[1]}% · ${t('summary.stability')} ${stability}%` : '—'}</div>
      </div>
      <div class="hero-card">
        <div class="hero-label">${t('summary.army')}</div>
        <div class="hero-army">${armyHtml}</div>
      </div>
      <div class="hero-card">
        <div class="hero-label">${t('summary.tempo')}</div>
        <div class="hero-tempo">${tempo.length ? tempo.join('') : `<span class="text-muted">—</span>`}</div>
      </div>
      <div class="hero-card">
        <div class="hero-label">${t('ov.eapm')}</div>
        <div class="hero-value hero-value-sm">${stats.avg_eapm != null ? Math.round(stats.avg_eapm) : '—'}</div>
        <div class="hero-sub">${eapmSub}</div>
      </div>
      <div class="hero-card">
        <div class="hero-label">${t('ov.randomCiv')}</div>
        <div class="hero-value hero-value-sm">${rs ? `${rs.pct}%` : '—'}</div>
        <div class="hero-sub">${randomSub}</div>
      </div>
    </div>`;
}

function renderOpeningsPanel(stats) {
  const pp = stats.player_profile || {};
  const entries = Object.entries(pp.per_opening_frequency || {}).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!entries.length) return panel(t('ov.openings'), `<div class="ov-empty">${t('app.noData')}</div>`);

  let rows = '';
  for (const [name, p] of entries) {
    const o = openingWR(stats, name);
    rows += `<div class="ov-bar-row">
      <span class="ov-bar-label">${formatOpeningName(name)}</span>
      <div class="ov-bar-track"><div class="ov-bar-fill" style="width:${p}%"></div></div>
      <span class="ov-bar-pct">${p}%</span>
      <span class="ov-bar-wr ${wrClass(o.wr)}">${o.wr != null ? `${o.wr}%` : '—'} <em>(${o.games}g)</em></span>
    </div>`;
  }

  let note = '';
  const pred = stats.predictability;
  if (pred) {
    note = pred.index >= 50
      ? t('ov.predictable', { open: formatOpeningName(pred.primary), pct: pred.index })
      : t('ov.variable', { n: pred.distinct_min_10 });
  }
  return panel(t('ov.openings'), rows, note);
}

function renderArmyPanel(stats) {
  const army = armyComposition(stats);
  if (!army) return panel(t('ov.army'), `<div class="ov-empty">${t('app.noData')}</div>`);
  const colors = { cavalry: 'var(--c-cav)', archers: 'var(--c-arch)', infantry: 'var(--c-inf)', siege: 'var(--c-siege)' };
  const keys = { cavalry: 'catCavalry', archers: 'catArchers', infantry: 'catInfantry', siege: 'catSiege' };

  const stack = `<div class="ov-stack">${army.map(a => `<span style="width:${a.pct}%;background:${colors[a.cat]}"></span>`).join('')}</div>`;
  const legend = `<div class="ov-legend">${army.map(a => `<span><i style="background:${colors[a.cat]}"></i>${a.pct}% ${t('ov.' + keys[a.cat])}</span>`).join('')}</div>`;

  const unitStats = stats.unit_stats || {};
  const totalUnits = Object.entries(unitStats).filter(([n]) => n !== 'villager').reduce((s, [, d]) => s + d.total, 0);
  const top = Object.entries(unitStats)
    .filter(([n]) => n !== 'villager')
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 3);
  const unitRows = top.map(([name, d]) => {
    const share = totalUnits ? Math.round(d.total * 100 / totalUnits) : 0;
    return `<div class="ov-unit-row">
      <span class="ov-unit-name">${unitDisplayName(name)}</span>
      <span class="ov-unit-share">${share}%</span>
      <span class="ov-unit-wr ${wrClass(d.wr)}">${d.wr}% <em>(${d.matches}g)</em></span>
    </div>`;
  }).join('');

  return panel(t('ov.army'), `${stack}${legend}<div class="ov-units-title">${t('ov.topUnits')}</div>${unitRows}`);
}

function renderTempoPanel(stats) {
  const ages = ['feudal', 'castle', 'imperial'];
  const values = ages.map(age => ({ age, me: stats['avg_' + age], opp: stats['opp_avg_' + age] }));
  if (!values.some(v => v.me != null)) return panel(t('ov.tempo'), `<div class="ov-empty">${t('app.noData')}</div>`);
  const maxT = Math.max(600, ...values.flatMap(v => [v.me || 0, v.opp || 0]));

  const rows = values.filter(v => v.me != null).map(v => {
    const wMe = Math.round((v.me / maxT) * 100);
    const wOpp = v.opp != null ? Math.round((v.opp / maxT) * 100) : 0;
    const diff = v.opp != null ? Math.round(v.me - v.opp) : null;
    const diffTxt = diff == null ? '' : `<em class="${diff <= 0 ? 'wr-good' : 'wr-bad'}">${diff <= 0 ? '' : '+'}${diff}s</em>`;
    return `<div class="ov-age">
      <span class="ov-age-label">${ageLabel(v.age)}</span>
      <div class="ov-age-bars">
        <div class="ov-age-track"><div class="ov-age-fill me" style="width:${wMe}%"></div></div>
        <div class="ov-age-track"><div class="ov-age-fill opp" style="width:${wOpp}%"></div></div>
      </div>
      <span class="ov-age-times"><b>${formatHms(v.me)}</b> ${v.opp != null ? `<em>${formatHms(v.opp)}</em>` : ''} ${diffTxt}</span>
    </div>`;
  }).join('');

  // Breakpoint: the timing threshold where his win rate flips
  let note = `<span class="ov-legend-mini"><i class="me"></i>${escapeHtml(stats.player_name || '')} <i class="opp"></i>${t('ov.vsOpponentAvg')}</span>`;
  const bps = stats.cross_analysis?.breakpoints || {};
  const bpLines = Object.entries(bps).map(([age, bp]) =>
    `${ageLabel(age)} &lt;${bp.thresholdHms} → <b class="wr-good">${bp.fastWR}%</b> · &gt;${bp.thresholdHms} → <b class="wr-bad">${bp.slowWR}%</b>`
  );
  if (bpLines.length) note += `<br>${bpLines.join('<br>')}`;

  return panel(t('ov.tempo'), rows, note);
}

function renderEconomyPanel(stats) {
  const rows = [];
  const kv = (label, value) => rows.push(`<div class="ov-kv"><span>${label}</span><b>${value}</b></div>`);

  if (stats.tc2_time_avg != null) kv(t('ov.secondTc'), `${formatHms(stats.tc2_time_avg)} <em>· ${stats.tc2_pct || 0}% ${t('ov.ofGames')}</em>`);
  if (stats.tc3_time_avg != null) kv(t('ov.thirdTc'), `${formatHms(stats.tc3_time_avg)} <em>· ${stats.tc3_pct || 0}% ${t('ov.ofGames')}</em>`);
  if (stats.wheel_barrow_avg != null) kv(t('ov.wheelbarrow'), formatHms(stats.wheel_barrow_avg));
  if (stats.hand_cart_avg != null) kv(t('ov.handCart'), formatHms(stats.hand_cart_avg));

  if (!rows.length) return panel(t('ov.economy'), `<div class="ov-empty">${t('app.noData')}</div>`);
  return panel(t('ov.economy'), rows.join(''));
}

// --- CaptureAge-style metrics: EAPGM split (eco / military / total) + peaks ---
function renderEapgmPanel(stats) {
  const e = stats.avg_eapgm || {};
  if (e.eco == null && e.military == null && e.total == null) return '';
  const peak = stats.avg_eapgm_peak || {};
  const w = stats.avg_eapgm_wins || {};
  const l = stats.avg_eapgm_losses || {};
  const num = v => (v == null ? '—' : Math.round(v));

  const defs = [
    ['eco', t('ov.eapgmEco'), 'var(--accent-blue)'],
    ['military', t('ov.eapgmMilitary'), '#f97316'],
    ['total', t('ov.eapgmTotal'), 'var(--text-secondary)'],
  ].filter(([cat]) => e[cat] != null);
  const maxV = Math.max(...defs.map(([cat]) => e[cat]), 1);

  const rows = defs.map(([cat, label, color]) => {
    const hasWL = w[cat] != null && l[cat] != null;
    return `<div class="ov-eapgm-row">
      <span class="ov-bar-label">${escapeHtml(label)}</span>
      <div class="ov-bar-track"><div class="ov-bar-fill" style="width:${Math.round(e[cat] / maxV * 100)}%;background:${color}"></div></div>
      <span class="ov-eapgm-value">${num(e[cat])}</span>
      <span class="ov-eapgm-wl">${hasWL ? `<em class="wr-good">${t('ov.shortWins')} ${num(w[cat])}</em> · <em class="wr-bad">${t('ov.shortLosses')} ${num(l[cat])}</em>` : ''}</span>
    </div>`;
  }).join('');

  const peakParts = defs.filter(([cat]) => peak[cat] != null)
    .map(([cat, label]) => `${escapeHtml(label)} ${Math.round(peak[cat])}`);
  const peakRow = peakParts.length
    ? `<div class="ov-kv"><span>${t('ov.eapgmPeak')}</span><b>${peakParts.join(' · ')}</b></div>`
    : '';

  const sampleN = (stats.eapgm_estimated_flags || []).length || 0;
  const hint = stats.eapgm_estimated ? t('ov.eapgmEstHint') : t('ov.eapgmActionHint');
  const note = `${escapeHtml(hint)}${sampleN ? ` · ${sampleN} ${t('dt.games')}` : ''}`;

  return panel(t('ov.eapgmTitle'), `${rows}${peakRow}`, note);
}

// --- CaptureAge-style metric: Idle TC (time with no TC producing) ---
function renderIdleTcPanel(stats) {
  if (stats.avg_idle_tc == null) return '';
  const tcs = stats.avg_tcs_count;
  const perTc = tcs != null && tcs !== 1;
  const sampleN = (stats.idle_tc || []).length || 0;

  const w = stats.avg_idle_tc_wins;
  const l = stats.avg_idle_tc_losses;
  const wl = (w != null && l != null)
    ? `<div class="ov-idletc-wl">
        <span class="ov-flag ov-flag-good">${t('ov.shortWins')} ${formatHms(w)}</span>
        <span class="ov-flag ov-flag-bad">${t('ov.shortLosses')} ${formatHms(l)}</span>
      </div>`
    : '';

  const first15 = stats.avg_idle_tc_first15 != null
    ? `<div class="ov-kv"><span>${t('ov.idleFirst15')}</span><b>${formatHms(stats.avg_idle_tc_first15)}</b></div>`
    : '';

  // Median idle TC per age window (more robust than per-window mean)
  const med = stats.idle_tc_by_age_medians || {};
  const ages = [['dark', 'summary.ageDark'], ['feudal', 'summary.ageFeudal'], ['castle', 'summary.ageCastle'], ['imperial', 'summary.ageImperial']]
    .filter(([k]) => med[k] != null);
  let ageBlock = '';
  if (ages.length) {
    const maxAge = Math.max(...ages.map(([k]) => med[k]), 1);
    const ageRows = ages.map(([k, key]) => `<div class="ov-age-row">
        <span class="ov-age-name">${t(key)}</span>
        <div class="ov-age-track2"><div class="ov-age-fill2" style="width:${Math.round(med[k] / maxAge * 100)}%"></div></div>
        <span class="ov-age-val">${formatHms(med[k])}</span>
      </div>`).join('');
    ageBlock = `<div class="ov-units-title">${t('ov.idleAgeTitle')}</div>${ageRows}`;
  }

  const src = stats.idle_tc_source;
  const srcHint = (src === 'events' || src === 'mixed') ? t('ov.idleEventsHint') : t('ov.idleActionsHint');
  const noteBits = [srcHint];
  if (tcs != null) noteBits.push(`${t('summary.tcsPerGame')}: ${Number.isInteger(tcs) ? tcs : tcs.toFixed(1)}`);
  if (sampleN) noteBits.push(`${sampleN} ${t('dt.games')}`);

  const body = `<div class="ov-idletc-top">
      <div class="ov-idletc-big">${formatHms(stats.avg_idle_tc)}${perTc ? ` <em>${t('summary.perTc')}</em>` : ''}</div>
      ${wl}
    </div>
    ${first15}
    ${ageBlock}`;
  return panel(t('ov.idleTitle'), body, escapeHtml(noteBits.join(' · ')));
}

function renderSignature(stats) {
  const rows = [];
  const add = (label, w, l, fmt) => {
    if (w == null || l == null) return;
    rows.push(`<tr><td>${label}</td><td>${fmt(w)}</td><td>${fmt(l)}</td></tr>`);
  };

  const ds = stats.duration_stats || {};
  if (hasSample(ds.wins?.count, 3) && hasSample(ds.losses?.count, 3)) {
    add(t('ov.durWins'), ds.wins.avg, ds.losses.avg, mins);
  }
  const cc = stats.castle_context || {};
  if (cc.wins && cc.losses) {
    add(t('ov.castleVills'), cc.wins.villagers, cc.losses.villagers, v => Math.round(v));
    add(t('ov.castleMil'), cc.wins.military, cc.losses.military, v => Math.round(v));
  }
  add(t('ov.eapmWL'), stats.avg_eapm_wins, stats.avg_eapm_losses, v => Math.round(v));
  const ew = stats.avg_eapgm_wins || {}, el = stats.avg_eapgm_losses || {};
  const estTag = stats.eapgm_estimated ? ` (${t('summary.estimated')})` : '';
  add(t('ov.eapmEcoRow') + estTag, ew.eco, el.eco, v => Math.round(v));
  add(t('ov.eapmMilRow') + estTag, ew.military, el.military, v => Math.round(v));
  if (stats.avg_idle_tc_wins != null && stats.avg_idle_tc_losses != null) {
    add(t('ov.idleTcRow'), stats.avg_idle_tc_wins, stats.avg_idle_tc_losses, formatHms);
  }
  const ep = stats.early_pressure?.before10;
  if (ep) add(t('ov.earlyPressure'), ep.wins, ep.losses, v => v.toFixed(2));
  const atw = stats.age_time_win_avg || {}, atl = stats.age_time_loss_avg || {};
  if (atw.feudal != null && atl.feudal != null) add(t('ov.feudalTime'), atw.feudal, atl.feudal, formatHms);
  if (atw.castle != null && atl.castle != null) add(t('ov.castleTime'), atw.castle, atl.castle, formatHms);

  if (rows.length < 2) return '';
  const games = stats.analyzed || 0;
  const wins = stats.total_wins || 0;
  const sampleNote = games
    ? `<div class="dt-note">${escapeHtml(t('ov.signatureSample', { w: wins, l: games - wins }))}</div>`
    : '';
  return `
    <div class="ov-block">
      <div class="ov-title">${t('ov.signature')}</div>
      <table class="sig-table">
        <thead><tr><th>${t('ov.metric')}</th><th>${t('ov.wins')}</th><th>${t('ov.losses')}</th></tr></thead>
        <tbody>${rows.join('')}</tbody>
      </table>
      ${sampleNote}
    </div>`;
}

function renderHowToBeat(stats) {
  const items = [];

  for (const e of (stats.loss_profile?.by_opp_opening || [])) {
    if (e.games >= 3 && e.wr != null && e.wr <= 40) {
      items.push(t('ov.beatOpening', { wr: Math.round(e.wr), open: formatOpeningName(e.opponent_opening), g: e.games }));
    }
  }
  for (const [name, d] of Object.entries(stats.unit_effectiveness || {})) {
    if (d.label === 'weak' && (d.share || 0) >= 5 && d.matches >= 3) {
      items.push(t('ov.beatUnit', { unit: unitDisplayName(name), wr: d.wr, share: d.share, g: d.matches }));
    }
  }
  const slow = stats.age_slow_impact || {};
  for (const age of ['feudal', 'castle']) {
    const s = slow[age];
    if (s && s.slowCount >= 4 && s.slowWr <= 42) {
      items.push(t('ov.beatTiming', { age: ageLabel(age), wr: s.slowWr, n: s.slowCount }));
    }
  }
  for (const m of (stats.matchup_weaknesses || [])) {
    items.push(t('ov.beatCiv', { civ: m.civ, wr: Math.round(m.wr), g: m.games }));
  }

  const body = items.length
    ? `<ul class="beat-list">${items.slice(0, 6).map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`
    : `<div class="ov-empty">${t('ov.noExploit')}</div>`;
  return `<div class="ov-block"><div class="ov-title">${t('ov.howToBeat')}</div>${body}</div>`;
}

// ============================================================================
// FACE 2 — DETAIL: extra blocks for the technical tabs
// ============================================================================

// --- Opening × Map and Opening × Opponent-opening matrices ------------------
function wrCell(rec) {
  const g = (rec.wins || 0) + (rec.losses || 0);
  if (!g) return { g: 0 };
  return { g, wr: Math.round(rec.wins * 100 / g) };
}
function cellStyle(wr) {
  if (wr == null) return '';
  if (wr >= 55) return `background:rgba(34,197,94,${(0.10 + Math.min(wr - 50, 45) / 100 * 0.5).toFixed(2)})`;
  if (wr <= 42) return `background:rgba(239,68,68,${(0.10 + Math.min(50 - wr, 45) / 100 * 0.5).toFixed(2)})`;
  return 'background:rgba(255,255,255,0.03)';
}

function renderMatrix(title, rowKeys, colKeys, fmt, getRec, minGames) {
  let head = `<tr><th></th>${colKeys.map(c => `<th>${escapeHtml(fmt(c))}</th>`).join('')}</tr>`;
  let body = '';
  let any = false;
  for (const r of rowKeys) {
    body += `<tr><th>${escapeHtml(fmt(r))}</th>`;
    for (const c of colKeys) {
      const rec = getRec(r, c);
      const { g, wr } = rec ? wrCell(rec) : { g: 0 };
      if (g >= minGames) {
        any = true;
        body += `<td class="mtx-cell ${wrClass(wr)}" style="${cellStyle(wr)}" title="${g}g">${wr}%<em>${g}</em></td>`;
      } else {
        body += '<td class="mtx-cell mtx-empty">·</td>';
      }
    }
    body += '</tr>';
  }
  if (!any) return '';
  return `<div class="tab-subtitle">${escapeHtml(title)}</div>
    <div class="mtx-wrap"><table class="mtx"><thead>${head}</thead><tbody>${body}</tbody></table></div>`;
}

export function renderOpeningMatrices(stats) {
  let html = '';
  // Opening × map
  const omw = stats.opening_map_wr || {};
  const rowScore = (o) => Object.values(omw[o] || {}).reduce((s, d) => s + (d.wins || 0) + (d.losses || 0), 0);
  const openings = Object.keys(omw).sort((a, b) => rowScore(b) - rowScore(a)).slice(0, 5);
  const mapGames = {};
  for (const o of openings) for (const [map, d] of Object.entries(omw[o] || {})) mapGames[map] = (mapGames[map] || 0) + (d.wins || 0) + (d.losses || 0);
  const maps = Object.entries(mapGames).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m]) => m);
  if (openings.length && maps.length) {
    html += renderMatrix(t('dt.openingByMap'), openings, maps,
      k => (maps.includes(k) ? k : formatOpeningName(k)),
      (r, c) => omw[r]?.[c] || null, 2);
  }

  // Opening × opponent opening
  const ovo = stats.opening_vs_opponent || {};
  const myScore = (o) => Object.values(ovo[o] || {}).reduce((s, d) => s + d.wins + d.losses, 0);
  const myOpenings = Object.keys(ovo).sort((a, b) => myScore(b) - myScore(a)).slice(0, 5);
  const oppGames = {};
  for (const o of myOpenings) for (const [oo, d] of Object.entries(ovo[o] || {})) oppGames[oo] = (oppGames[oo] || 0) + d.wins + d.losses;
  const oppOpenings = Object.entries(oppGames).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([o]) => o);
  if (myOpenings.length && oppOpenings.length) {
    html += renderMatrix(t('dt.openingVsOpening'), myOpenings, oppOpenings,
      formatOpeningName,
      (r, c) => ovo[r]?.[c] || null, 3);
  }
  return html;
}

// --- Results by opponent opening ---------------------------------------------
export function renderOppOpeningsTable(stats) {
  const entries = (stats.loss_profile?.by_opp_opening || []).filter(e => e.games >= 2);
  if (!entries.length) return '';
  const rows = entries.map(e => {
    const dur = e.avg_loss_duration != null ? formatHms(e.avg_loss_duration) : '—';
    return `<tr><td>${formatOpeningName(e.opponent_opening)}</td><td>${e.games}</td><td class="${wrClass(e.wr)}"><b>${Math.round(e.wr)}%</b></td><td>${e.wins}–${e.losses}</td><td>${dur}</td></tr>`;
  }).join('');
  return `<div class="tab-subtitle">${t('dt.oppOpeningsTable')}</div>
    <div class="mtx-wrap"><table class="dt-table">
      <thead><tr><th>${t('summary.opening')}</th><th>${t('summary.games')}</th><th>WR</th><th>W–L</th><th>${t('dt.avgLossLen')}</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

// --- Civ dependency -----------------------------------------------------------
export function renderCivDependency(stats) {
  const d = stats.civ_dependency;
  if (!d || d.mainGames < 3) return '';
  return `<div class="tab-subtitle">${t('dt.civDependency')}</div>
    <div class="dt-cards">
      <div class="dt-card"><div class="dt-card-label">${t('dt.mainCiv')}</div><div class="dt-card-value">${escapeHtml(d.mainCiv)}</div>
        <div class="dt-card-sub">${d.mainWr}% WR · ${d.mainGames}g · ${d.mainPct}%</div></div>
      <div class="dt-card"><div class="dt-card-label">${t('dt.otherCivs')}</div><div class="dt-card-value">${d.otherWr}%</div>
        <div class="dt-card-sub">WR · ${d.otherGames}g</div></div>
    </div>`;
}

// --- Units by age period -------------------------------------------------------
export function renderUnitsByAge(stats) {
  const periods = stats.units_by_age_period || {};
  const order = [['pre-feudal', t('ov.feudal')], ['pre-castle', t('ov.castle')], ['pre-imperial', t('ov.imperial')]];
  let cols = '';
  for (const [key, label] of order) {
    const units = periods[key];
    if (!units) continue;
    const top = Object.entries(units).slice(0, 6);
    if (!top.length) continue;
    cols += `<div class="data-grid-col"><div class="data-grid-col-title">&lt; ${label}</div>${top.map(([name, d]) =>
      `<div class="data-grid-row"><span>${unitDisplayName(name)}</span><span class="data-grid-value">${d.avg}/g <em>(${d.matches})</em></span></div>`).join('')}</div>`;
  }
  return cols ? `<div class="tab-subtitle">${t('dt.unitsByAge')}</div><div class="data-grid">${cols}</div>` : '';
}

// --- Build order (first occurrence) -------------------------------------------
export function renderBuildOrderTable(stats) {
  const bo = stats.build_order;
  if (!bo || !bo.wins) return '';
  const sides = [['wins', 'firstWin'], ['losses', 'firstLoss'], ['opp', 'firstOpp']];
  const block = (kind, kindLabel) => {
    const names = new Set();
    for (const s of sides) for (const n of Object.keys(bo[s[0]]?.[kind] || {})) names.add(n);
    if (!names.size) return '';
    const rows = [...names].map(name => {
      const cells = sides.map(([s]) => {
        const d = bo[s]?.[kind]?.[name];
        return d ? `${d.avg_hms} <em>(${d.games})</em>` : '—';
      });
      return `<tr><td>${kind === 'techs' ? techDisplayName(name) : escapeHtml(name.replace(/_/g, ' '))}</td>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`;
    }).join('');
    return `<div class="tab-subtitle">${kind === 'techs' ? t('dt.techs') : t('dt.buildings')}</div>
      <div class="mtx-wrap"><table class="dt-table">
        <thead><tr><th></th>${sides.map(([s, l]) => `<th>${t('dt.' + l)}</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody></table></div>`;
  };
  return `<div class="tab-subtitle">${t('dt.buildOrder')}</div>${block('buildings')}${block('techs')}`;
}

// --- Curves (SVG line charts) --------------------------------------------------
function fmtAxis(v) {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return `${Math.round(v)}`;
}

function renderLineChart(series, label = '') {
  const all = series.flatMap(s => s.values.filter(v => v != null));
  if (all.length < 4) return `<div class="chart-empty">${t('app.noData')}</div>`;
  const W = 640, H = 190, L = 44, R = 12, T = 12, B = 24;
  const lo = 0;
  const hi = Math.max(...all) * 1.08 || 1;
  const n = Math.max(...series.map(s => s.values.length));
  const x = i => L + (W - L - R) * (i / Math.max(1, n - 1));
  const y = v => T + (H - T - B) * (1 - (v - lo) / (hi - lo));

  let g = '';
  for (let k = 0; k <= 4; k++) {
    const v = lo + (hi - lo) * k / 4;
    const yy = y(v).toFixed(1);
    g += `<line class="ch-grid" x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}"/>`;
    g += `<text class="ch-axis" x="${L - 6}" y="${+yy + 3}" text-anchor="end">${fmtAxis(v)}</text>`;
  }
  for (let m = 0; m <= 60; m += 10) {
    g += `<text class="ch-axis" x="${x(m).toFixed(1)}" y="${H - 6}" text-anchor="middle">${m}′</text>`;
  }
  const paths = series.map(s => {
    let d = '', pen = false;
    s.values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? ' L' : ' M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
      pen = true;
    });
    return d ? `<path class="ch-line" d="${d}" stroke="${s.color}"${s.dash ? ' stroke-dasharray="6 5"' : ''}/>` : '';
  }).join('');

  const legend = `<div class="ch-legend">${series.map(s =>
    `<span class="ch-legend-item"><i style="background:${s.color}${s.dash ? ';opacity:.6' : ''}"></i>${escapeHtml(s.name)}</span>`).join('')}</div>`;
  return `${legend}<svg class="ch" viewBox="0 0 ${W} ${H}" role="img"${label ? ` aria-label="${escapeHtml(label)}"` : ''}>${g}${paths}</svg>`;
}

export function renderTabCurves(stats) {
  const winCurve = stats.apm_curve_wins || [];
  if (!winCurve.length) return `<div class="empty-tab">${t('app.noData')}</div>`;
  const C = { win: '#22c55e', loss: '#ef4444', opp: '#94a3b8' };
  const W = t('dt.playerWins'), L = t('dt.playerLosses'), O = t('dt.opponents');

  const block = (title, inner) => `<div class="ch-block"><div class="tab-subtitle">${title}</div>${inner}</div>`;

  const peak = (label, p, unit) => (p && p.wins != null && p.losses != null)
    ? `<div class="dt-card"><div class="dt-card-label">${label}</div>
        <div class="dt-card-value"><span class="wr-good">${Math.round(p.wins)}</span> / <span class="wr-bad">${Math.round(p.losses)}</span></div>
        <div class="dt-card-sub">${W} ${p.win_minute != null ? Math.round(p.win_minute) : '—'}′ · ${L} ${p.loss_minute != null ? Math.round(p.loss_minute) : '—'}′</div></div>`
    : '';

  return `
    <div class="dt-cards">
      ${peak(t('dt.peakApm'), stats.apm_peak)}
      ${peak(t('dt.peakRes'), stats.resource_peak)}
      ${peak(t('dt.peakObj'), stats.object_peak)}
    </div>
    ${block(t('dt.apmCurve'), renderLineChart([
      { name: W, color: C.win, values: stats.apm_curve_wins || [] },
      { name: L, color: C.loss, values: stats.apm_curve_losses || [] },
      { name: O, color: C.opp, values: stats.opp_apm_curve || [], dash: true },
    ], t('dt.apmCurve')))}
    ${block(t('dt.resCurve'), renderLineChart([
      { name: W, color: C.win, values: stats.resources_curve_wins || [] },
      { name: L, color: C.loss, values: stats.resources_curve_losses || [] },
      { name: O, color: C.opp, values: stats.opp_resources_curve || [], dash: true },
    ], t('dt.resCurve')))}
    ${block(t('dt.objCurve'), renderLineChart([
      { name: W, color: C.win, values: stats.objects_curve_wins || [] },
      { name: L, color: C.loss, values: stats.objects_curve_losses || [] },
      { name: O, color: C.opp, values: stats.opp_objects_curve || [], dash: true },
    ], t('dt.objCurve')))}`;
}

// --- Patterns (cross-analysis deep dive) ---------------------------------------
export function renderTabPatterns(stats) {
  const ca = stats.cross_analysis || {};
  let html = '';

  // Breakpoints
  const bps = Object.entries(ca.breakpoints || {});
  if (bps.length) {
    html += `<div class="tab-subtitle">${t('summary.breakpoints')}</div><div class="bp-list">${bps.map(([age, bp]) =>
      `<div class="bp-row">
        <span class="bp-label">${ageLabel(age)}</span>
        <span class="bp-thresh">&lt;${bp.thresholdHms} <b class="wr-good">${bp.fastWR}%</b> <em>(${bp.nFast}g)</em></span>
        <span class="bp-thresh">&gt;${bp.thresholdHms} <b class="wr-bad">${bp.slowWR}%</b> <em>(${bp.nSlow}g)</em></span>
        <span class="bp-gap">${escapeHtml(t('dt.gapPp', { n: bp.gap }))}</span>
      </div>`).join('')}</div>`;
  }

  // Timing brackets (Feudal)
  const brackets = ca.timingBrackets;
  if (brackets && brackets.length) {
    html += `<div class="tab-subtitle">${t('dt.brackets')}</div><div class="cross-brackets">${brackets.map(b =>
      `<div class="cross-bracket-item">
        <span class="cross-bracket-label">${escapeHtml(b.label)}</span>
        <div class="cross-bracket-bar"><div class="cross-bracket-fill ${wrClass(b.wr)}" style="width:${b.wr}%"></div></div>
        <span class="cross-bracket-wr ${wrClass(b.wr)}">${b.wr}%</span>
        <span class="cross-bracket-n">${b.total}g</span>
      </div>`).join('')}</div>`;
  }

  // Age-up order vs opponent
  const order = ca.ageOrder;
  if (order) {
    const col = (age, o, title) => o ? `<div class="cross-order-col">
        <div class="cross-order-age">${ageLabel(age)} — ${title}</div>
        <div class="cross-order-item"><span class="cross-order-label">WR</span><span class="cross-order-val ${wrClass(o.wr)}">${o.wr}%</span></div>
        <div class="cross-order-item"><span class="cross-order-label">W–L</span><span class="cross-order-val">${o.wins}–${o.losses}</span></div>
      </div>` : '';
    html += `<div class="tab-subtitle">${t('dt.ageOrder')}</div><div class="cross-order-grid">
      ${col('feudal', order.feudal?.first, t('dt.firstToAge'))}
      ${col('feudal', order.feudal?.second, t('dt.secondToAge'))}
      ${col('castle', order.castle?.first, t('dt.firstToAge'))}
      ${col('castle', order.castle?.second, t('dt.secondToAge'))}
    </div>`;
  }

  // Timing consistency
  const std = stats.age_time_std || {};
  const slow = stats.age_slow_impact || {};
  const stdRows = ['feudal', 'castle', 'imperial'].filter(a => std[a] != null).map(a => {
    const s = slow[a] || {};
    return `<tr><td>${ageLabel(a)}</td><td>${formatHms(stats['avg_' + a])}</td><td>±${Math.round(std[a])}s</td><td>${s.slowCount != null ? s.slowCount : '—'}</td><td class="${wrClass(s.slowWr)}">${s.slowWr != null ? `${s.slowWr}%` : '—'}</td></tr>`;
  }).join('');
  if (stdRows) {
    html += `<div class="tab-subtitle">${t('dt.ageStability')}</div>
      <div class="mtx-wrap"><table class="dt-table">
        <thead><tr><th></th><th>${t('summary.ageTimes')}</th><th>${t('dt.stdDev')}</th><th>${t('dt.slowGames')}</th><th>${t('dt.slowWr')}</th></tr></thead>
        <tbody>${stdRows}</tbody></table></div>`;
  }

  // Determinant features
  const det = ca.determinantFeatures || [];
  if (det.length) {
    const featLabel = (name) => {
      const tr = t('dt.features.' + name);
      if (tr && tr !== 'dt.features.' + name) return tr;
      return name.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
    };
    const fmtMean = (f, v) => {
      if (v == null) return '—';
      return /^t_/.test(f.feature) ? formatHms(v) : (Math.round(v * 100) / 100).toLocaleString();
    };
    html += `<div class="tab-subtitle">${t('dt.determinants')}</div><div class="mtx-wrap"><table class="dt-table">
      <thead><tr><th>${t('ov.metric')}</th><th>${t('ov.wins')}</th><th>${t('ov.losses')}</th><th title="${escapeHtml(t('dt.effectHint'))}">${t('dt.effectSize')}</th></tr></thead>
      <tbody>${det.map(f => `<tr>
        <td>${escapeHtml(featLabel(f.feature))}</td>
        <td>${fmtMean(f, f.win_mean)} <em>(${f.samples?.wins ?? '—'}g)</em></td>
        <td>${fmtMean(f, f.loss_mean)} <em>(${f.samples?.losses ?? '—'}g)</em></td>
        <td title="${escapeHtml(t('dt.effectHint'))}"><b>${f.cohen_d > 0 ? '+' : ''}${f.cohen_d.toLocaleString()}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="dt-note">${escapeHtml(t('dt.effectHint'))}</div>`;
  }

  return html || `<div class="empty-tab">${t('app.noData')}</div>`;
}
