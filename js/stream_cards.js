// ============================================================================
// STREAM CARDS — Spectator data sequence for the overlay
//
// Replaces the big face-off panel for live streaming: instead of one huge
// condensed overlay, short "flashcards" appear one at a time during the
// first ~5 minutes of the game (one every 30s, visible ~7s each).
//
// Each card is anchored to real aggregated stats with sample sizes, and is
// hidden when the data is too thin to be credible.
// ============================================================================

import { t, formatOpeningName, unitDisplayName } from './i18n.js';
import { formatHms, escapeHtml } from './utils.js';

const CARD_VISIBLE_MS = 10000; // how long the card stays fully visible (enough to read calmly)
const CARD_INTERVAL_MS = 30000; // scheduling distance between cards
const MAX_TOTAL_MS = 5 * 60 * 1000; // sequence confined to the first 5 minutes

// --- Module-level sequence state (one sequence at a time) ---
let activeSequence = null;

// ============================================================================
// DATA HELPERS (all defensive: missing data -> no card)
// ============================================================================

function wrFromMatches(stats, opening) {
  let w = 0, l = 0;
  for (const m of (stats.matches || [])) {
    if (m.opening === opening) { if (m.won) w++; else l++; }
  }
  const total = w + l;
  return { wr: total > 0 ? Math.round(w * 100 / total) : null, games: total };
}

function pickTopOpening(stats) {
  // Ambiguous openings ("Enfoque Castle", unknown) carry little viewer value;
  // show the next concrete opening instead, skip the card if none remains.
  const AMBIGUOUS = new Set(['fast_castle', 'castle_focus', 'Standard/Unknown', 'Mixed/No Data', 'Unknown']);
  const freq = stats?.player_profile?.per_opening_frequency || {};
  const entries = Object.entries(freq)
    .filter(([name]) => !AMBIGUOUS.has(name))
    .sort((a, b) => b[1] - a[1]);
  for (const [name, pct] of entries) {
    const { wr, games } = wrFromMatches(stats, name);
    if (games >= 3) {
      return { name, pct, wr, games };
    }
  }
  // Fallback to the most frequent concrete opening even if the WR sample is small
  if (entries.length > 0 && (stats.analyzed || 0) >= 5) {
    const [name, pct] = entries[0];
    const { wr, games } = wrFromMatches(stats, name);
    return { name, pct, wr, games };
  }
  return null;
}

function pickTopCiv(stats) {
  const played = stats?.civ_played_percent || {};
  const wr = stats?.civ_win_percent || {};
  const raw = stats?.civ_played || {};
  const entries = Object.entries(played).sort((a, b) => b[1] - a[1]);
  for (const [civ, pct] of entries) {
    const games = raw[civ] || 0;
    if (games >= 3) {
      return { civ, pct, wr: wr[civ] != null ? wr[civ] : null, games };
    }
  }
  return null;
}

function pickStrongUnit(stats) {
  const eff = stats?.unit_effectiveness || {};
  const entries = Object.entries(eff)
    .map(([name, d]) => ({ name, ...d }))
    .filter(d => d.matches >= 3 && (d.share || 0) >= 5)
    .sort((a, b) => b.wr - a.wr);
  if (entries.length > 0 && entries[0].wr >= 55) return entries[0];
  return null;
}

function pickWeakOpeningMatchup(stats) {
  const entries = (stats?.loss_profile?.by_opp_opening || [])
    .filter(e => e.games >= 3 && e.wr != null && e.wr <= 42)
    .sort((a, b) => a.wr - b.wr);
  return entries[0] || null;
}

function pickDurationPattern(stats) {
  const ds = stats?.duration_stats || {};
  if (ds.wins?.avg == null || ds.losses?.avg == null) return null;
  if ((ds.wins.count || 0) < 3 || (ds.losses.count || 0) < 3) return null;
  return { loss: ds.losses.avg, win: ds.wins.avg };
}

function pickTempo(stats) {
  if (stats?.avg_feudal == null && stats?.avg_castle == null) return null;
  return {
    feudal: stats.avg_feudal != null ? formatHms(stats.avg_feudal) : null,
    castle: stats.avg_castle != null ? formatHms(stats.avg_castle) : null,
  };
}

function pickBoomStat(stats) {
  const tc2 = stats?.tc_timing?.tc2_avg_hms;
  const pct = stats?.tc2_pct;
  if (tc2 == null || tc2 === 'N/A' || !pct || pct < 30) return null;
  return { tc2, pct };
}

function pickApm(stats) {
  const apm = stats?.avg_eapm;
  if (apm == null || apm <= 0) return null;
  const data = { apm: Math.round(apm) };
  if (stats.avg_eapm_wins != null && stats.avg_eapm_losses != null) {
    data.wins = Math.round(stats.avg_eapm_wins);
    data.losses = Math.round(stats.avg_eapm_losses);
  }
  // CaptureAge-style split: eco vs military commands + peak per minute
  const eg = stats.avg_eapgm || {};
  if (eg.eco != null && eg.military != null) {
    data.eco = Math.round(eg.eco);
    data.military = Math.round(eg.military);
    if (stats.avg_eapgm_peak?.total != null) data.peak = Math.round(stats.avg_eapgm_peak.total);
    data.estimated = stats.eapgm_estimated === true;
  }
  return data;
}

function apmBody(d) {
  return (d.eco != null && d.military != null)
    ? t('stream.apmBodySplit', { apm: d.apm, eco: d.eco, mil: d.military })
    : t('stream.apmBody', { apm: d.apm });
}

function apmSub(d) {
  const parts = [];
  if (d.wins != null && d.losses != null) parts.push(t('stream.apmSub', { w: d.wins, l: d.losses }));
  if (d.peak != null) parts.push(t('stream.apmPeak', { peak: d.peak }));
  if (d.estimated) parts.push(t('stream.apmEstimated'));
  return parts.length ? parts.join(' · ') : null;
}

// CaptureAge-style Idle TC: time with no town center producing
function pickIdleTc(stats) {
  const idle = stats?.avg_idle_tc;
  if (idle == null) return null;
  const sample = Array.isArray(stats.idle_tc) ? stats.idle_tc.length : (stats.analyzed || 0);
  if (sample < 3) return null;
  const src = stats.idle_tc_source;
  return {
    idle: formatHms(idle),
    wins: stats.avg_idle_tc_wins != null ? formatHms(stats.avg_idle_tc_wins) : null,
    losses: stats.avg_idle_tc_losses != null ? formatHms(stats.avg_idle_tc_losses) : null,
    first15: stats.avg_idle_tc_first15 != null ? formatHms(stats.avg_idle_tc_first15) : null,
    approx: src === 'events' || src === 'mixed',
    games: sample,
  };
}

// Timing breakpoint: the age-up threshold where the player's win rate flips
function pickBreakpoint(stats) {
  const bps = stats?.cross_analysis?.breakpoints || {};
  const entries = Object.values(bps).filter(b => b && b.gap >= 15 && b.nFast >= 3 && b.nSlow >= 3);
  if (!entries.length) return null;
  const pref = { castle: 2, feudal: 1, imperial: 0 };
  entries.sort((a, b) => (b.gap - a.gap) || ((pref[b.age] || 0) - (pref[a.age] || 0)));
  return entries[0];
}

// Card label = the player's actual username (dynamic), with static fallback
function sideLabel(stats, fallbackKey) {
  const name = stats?.player_name;
  return name ? name : t(fallbackKey);
}

// ============================================================================
// CARD PLAN — one entry per scheduled card; at = milliseconds offset
// ============================================================================

function buildCardPlan(left, right, stepMs, totalMs) {
  const cards = [];
  const push = (at, side, kind, data) => {
    if (data) cards.push({ at, side, kind, ...data });
  };

  // 1. 0s — Kickoff: overall WR of both players (special two-row layout)
  if ((left.analyzed || 0) >= 3 || (right.analyzed || 0) >= 3) {
    push(0, 'vs', 'vs', {
      title: t('stream.vsTitle'),
      rows: [
        { name: left.player_name || 'Player', wr: left.win_percent != null ? `${left.win_percent}%` : '—' },
        { name: right.player_name || 'Rival', wr: right.win_percent != null ? `${right.win_percent}%` : '—' },
      ],
      sub: t('stream.vsSub', { games: left.analyzed || right.analyzed || 0 }),
    });
  }

  // 2. 30s — Rival's expected opening
  const rivalOpening = pickTopOpening(right);
  if (rivalOpening) {
    push(stepMs, 'rival', 'info', {
      title: t('stream.openingTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.openingBody', { open: formatOpeningName(rivalOpening.name) }),
      sub: t('stream.openingSub', {
        pct: rivalOpening.pct,
        wr: rivalOpening.wr != null ? rivalOpening.wr : '—',
        g: rivalOpening.games,
      }),
    });
  }

  // 3. 60s — Your expected opening
  const myOpening = pickTopOpening(left);
  if (myOpening) {
    push(stepMs * 2, 'you', 'info', {
      title: t('stream.openingTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.openingBody', { open: formatOpeningName(myOpening.name) }),
      sub: t('stream.openingSub', {
        pct: myOpening.pct,
        wr: myOpening.wr != null ? myOpening.wr : '—',
        g: myOpening.games,
      }),
    });
  }

  // 4. 90s — Rival tempo (age-up times)
  const rivalTempo = pickTempo(right);
  if (rivalTempo) {
    push(stepMs * 3, 'rival', 'info', {
      title: t('stream.tempoTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: rivalTempo.castle != null ? t('stream.tempoBody', { castle: rivalTempo.castle }) : (rivalTempo.feudal != null ? t('stream.tempoBody', { castle: rivalTempo.feudal }) : null),
      sub: t('stream.tempoSub', { feudal: rivalTempo.feudal || '—' }),
    });
  }

  // 5. 120s — Your tempo
  const myTempo = pickTempo(left);
  if (myTempo) {
    push(stepMs * 4, 'you', 'info', {
      title: t('stream.tempoTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: myTempo.castle != null ? t('stream.tempoBody', { castle: myTempo.castle }) : (myTempo.feudal != null ? t('stream.tempoBody', { castle: myTempo.feudal }) : null),
      sub: t('stream.tempoSub', { feudal: myTempo.feudal || '—' }),
    });
  }

  // 5.4 135s — Your mechanical speed (EAPM, split by result when available)
  const myApm = pickApm(left);
  if (myApm) {
    push(stepMs * 4.4, 'you', 'info', {
      title: t('stream.apmTitle'),
      label: sideLabel(left, 'stream.sideYou'),
      body: apmBody(myApm),
      sub: apmSub(myApm),
    });
  }

  // 6. 150s — Rival's main civilization (+ how often he queues random)
  const rivalCiv = pickTopCiv(right);
  if (rivalCiv) {
    const rs = right.random_stats;
    const useRandom = rs && rs.games >= 5 && rs.pct >= 10;
    push(stepMs * 5, 'rival', 'info', {
      title: t('stream.civTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.civBody', { civ: rivalCiv.civ }),
      sub: useRandom
        ? t('stream.civSubRandom', {
            pct: rivalCiv.pct,
            wr: rivalCiv.wr != null ? rivalCiv.wr : '—',
            g: rivalCiv.games,
            rpct: rs.pct,
          })
        : t('stream.openingSub', {
            pct: rivalCiv.pct,
            wr: rivalCiv.wr != null ? rivalCiv.wr : '—',
            g: rivalCiv.games,
          }),
    });
  }

  // 6.4 165s — Rival's mechanical speed
  const rivalApm = pickApm(right);
  if (rivalApm) {
    push(stepMs * 5.4, 'rival', 'info', {
      title: t('stream.apmTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: apmBody(rivalApm),
      sub: apmSub(rivalApm),
    });
  }

  // 7. 180s — Where the rival fails (his worst WR vs an opponent opening)
  const rivalWeak = pickWeakOpeningMatchup(right);
  if (rivalWeak) {
    push(stepMs * 6, 'rival', 'danger', {
      title: t('stream.weakTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.weakBody', { wr: Math.round(rivalWeak.wr) }),
      sub: t('stream.weakSub', {
        open: formatOpeningName(rivalWeak.opponent_opening),
        g: rivalWeak.games,
      }),
    });
  }

  // 7.5 195s — Rival's idle TC (time with no TC producing)
  const pushIdleTc = (data, side, at) => {
    if (!data) return;
    const parts = [];
    if (data.wins && data.losses) parts.push(t('stream.idleSub', { w: data.wins, l: data.losses }));
    else if (data.first15) parts.push(t('stream.idleSub15', { t15: data.first15 }));
    if (data.approx) parts.push(t('stream.idleApprox'));
    push(at, side, side === 'you' ? 'info' : 'danger', {
      title: t('stream.idleTitle'),
      label: sideLabel(side === 'you' ? left : right, side === 'you' ? 'stream.sideYou' : 'stream.sideRival'),
      body: t('stream.idleBody', { idle: data.idle }),
      sub: parts.join(' · '),
    });
  };
  pushIdleTc(pickIdleTc(right), 'rival', stepMs * 6.5);

  // 8. 210s — Rival's key (dangerous) unit
  const rivalUnit = pickStrongUnit(right);
  if (rivalUnit) {
    push(stepMs * 7, 'rival', 'danger', {
      title: t('stream.unitTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.unitBody', {
        unit: unitDisplayName(rivalUnit.name),
        wr: rivalUnit.wr,
      }),
      sub: t('stream.unitSub', {
        share: rivalUnit.share,
        g: rivalUnit.matches,
      }),
    });
  }

  // 8.5 225s — Your advantage: rival's WR when HIS opponent plays your opening
  const myAdvantage = myOpening
    ? (right?.loss_profile?.by_opp_opening || []).find(e => e.opponent_opening === myOpening.name && e.games >= 3)
    : null;
  if (myAdvantage && myAdvantage.wr != null && myAdvantage.wr <= 45) {
    push(stepMs * 7.5, 'you', 'success', {
      title: t('stream.advantageTitle'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.advantageBody', { wr: Math.round(myAdvantage.wr) }),
      sub: t('stream.advantageSub', {
        open: formatOpeningName(myOpening.name),
        g: myAdvantage.games,
      }),
    });
  }

  // 9. 240s — Your best weapon
  const myUnit = pickStrongUnit(left);
  if (myUnit) {
    push(stepMs * 8, 'you', 'info', {
      title: t('stream.unitTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.unitBody', {
        unit: unitDisplayName(myUnit.name),
        wr: myUnit.wr,
      }),
      sub: t('stream.unitSub', {
        share: myUnit.share,
        g: myUnit.matches,
      }),
    });
  }

  // 9.5 255s — Your idle TC
  pushIdleTc(pickIdleTc(left), 'you', stepMs * 8.5);

  // 10. 270s — How the rival loses (game duration pattern)
  const rivalDur = pickDurationPattern(right);
  if (rivalDur) {
    push(stepMs * 9, 'rival', 'danger', {
      title: t('stream.lossTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.lossBody', { loss: formatHms(rivalDur.loss) }),
      sub: t('stream.lossSub', { win: formatHms(rivalDur.win) }),
    });
  }

  // 11. 285s — Rival's economy style (2nd TC / boom)
  const rivalBoom = pickBoomStat(right);
  if (rivalBoom) {
    push(stepMs * 9.5, 'rival', 'info', {
      title: t('stream.boomTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.boomBody', { tc2: rivalBoom.tc2 }),
      sub: t('stream.boomSub', { pct: rivalBoom.pct }),
    });
  }

  // 12. 300s — Rival's timing breakpoint (where his win rate flips)
  const rivalBp = pickBreakpoint(right);
  if (rivalBp) {
    push(stepMs * 10, 'rival', 'danger', {
      title: t('stream.breakTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.breakBody', {
        age: t('ov.' + rivalBp.age),
        time: rivalBp.thresholdHms,
        fast: rivalBp.fastWR,
      }),
      sub: t('stream.breakSub', {
        slow: rivalBp.slowWR,
        nf: rivalBp.nFast,
        ns: rivalBp.nSlow,
      }),
    });
  }

  return cards.filter(c => c.at <= totalMs);
}

// ============================================================================
// RENDER + SCHEDULER
// ============================================================================

function getContainers() {
  let left = document.getElementById('aoe2-stream-cards-left');
  if (!left) {
    left = document.createElement('div');
    left.id = 'aoe2-stream-cards-left';
    document.body.appendChild(left);
  }
  let right = document.getElementById('aoe2-stream-cards-right');
  if (!right) {
    right = document.createElement('div');
    right.id = 'aoe2-stream-cards-right';
    document.body.appendChild(right);
  }
  return { left, right };
}

function containerForSide(containers, card) {
  // My cards live on the left edge, everything else (rival / vs) on the right
  return card.side === 'you' ? containers.left : containers.right;
}

function renderCardHtml(card) {
  const sideClass = card.side === 'you' ? 'side-you' : card.side === 'rival' ? 'side-rival' : 'side-vs';
  const kindClass = card.kind === 'danger' ? 'kind-danger' : card.kind === 'success' ? 'kind-success' : card.kind === 'vs' ? 'kind-vs' : '';
  const labelHtml = card.label
    ? `<span class="stream-card-label ${sideClass}">${escapeHtml(card.label)}</span>`
    : '';
  const subHtml = card.sub ? `<div class="stream-card-sub">${escapeHtml(card.sub)}</div>` : '';

  let mainHtml;
  if (card.rows) {
    // Kickoff card: one row per player (name left, WR right)
    mainHtml = '<div class="stream-card-rows">' + card.rows.map(r =>
      `<div class="stream-card-row"><span class="stream-card-row-name">${escapeHtml(r.name)}</span><span class="stream-card-row-value">${escapeHtml(r.wr)}</span></div>`
    ).join('') + '</div>';
  } else {
    mainHtml = `<div class="stream-card-body">${escapeHtml(card.body)}</div>`;
  }

  return `<div class="stream-card ${sideClass} ${kindClass}">
    <div class="stream-card-head">
      ${labelHtml}
      <span class="stream-card-title">${escapeHtml(card.title)}</span>
    </div>
    ${mainHtml}
    ${subHtml}
  </div>`;
}

function showCard(container, card, visibleMs = CARD_VISIBLE_MS) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderCardHtml(card);
  const el = wrapper.firstElementChild;
  container.appendChild(el);
  // Entrance animation on the next frame (slides in from the card's screen edge)
  requestAnimationFrame(() => el.classList.add('visible'));
  // Exit: fade + slide back toward its edge, then remove
  const hideTimer = setTimeout(() => {
    el.classList.remove('visible');
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 450);
  }, visibleMs);
  return hideTimer;
}

/**
 * Starts the card sequence for a detected live match.
 * @param {object} opts
 *   - left, right: player stats
 *   - startTs: epoch ms of game start (falls back to detection time)
 *   - speed: multiplier for a faster preview (CARD_INTERVAL_MS/speed between cards)
 *   - loop: restart the sequence automatically when it finishes (preview mode)
 * Returns a cancel() function.
 */
export function startCardSequence(opts) {
  cancelCardSequence();
  const { left, right, startTs } = opts;
  const speed = (opts.speed && opts.speed >= 1) ? opts.speed : 1;
  const stepMs = CARD_INTERVAL_MS / speed;
  const visibleMs = CARD_VISIBLE_MS / speed;
  const totalMs = Math.min(stepMs * 10 + visibleMs + 1000, opts.loop ? Infinity : MAX_TOTAL_MS);
  const containers = getContainers();
  containers.left.innerHTML = '';
  containers.right.innerHTML = '';

  // Cards are scheduled relative to game start when known (and recent enough),
  // otherwise relative to detection time.
  const baseTs = startTs && startTs > Date.now() - MAX_TOTAL_MS ? startTs : Date.now();
  const cards = buildCardPlan(left || {}, right || {}, stepMs, totalMs);
  if (cards.length === 0) return cancelCardSequence;

  const timers = [];
  const elapsed = Date.now() - baseTs;
  for (const card of cards) {
    const delay = card.at - elapsed;
    // Skip only slots that passed long ago (>15s late); detection of a live
    // match commonly happens a few seconds after the game actually starts.
    if (delay < -15000) continue;
    const container = containerForSide(containers, card);
    const showTimer = setTimeout(() => {
      const hideTimer = showCard(container, card, visibleMs);
      timers.push(hideTimer);
    }, Math.max(0, delay));
    timers.push(showTimer);
  }

  // Preview loop: relaunch the whole sequence once it completes.
  // Rebase startTs so the replay starts from card 1 (elapsed = 0).
  let loopTimer = null;
  if (opts.loop) {
    const replayOpts = Object.assign({}, opts, { startTs: null });
    loopTimer = setTimeout(() => startCardSequence(replayOpts), totalMs);
    timers.push(loopTimer);
  }

  activeSequence = { timers, containers };
  return cancelCardSequence;
}

export function cancelCardSequence() {
  if (!activeSequence) return;
  for (const timer of activeSequence.timers) {
    clearTimeout(timer);
  }
  if (activeSequence.containers) {
    activeSequence.containers.left.innerHTML = '';
    activeSequence.containers.right.innerHTML = '';
  }
  activeSequence = null;
}

/**
 * Demo stats for ?preview=1 — produces cards of every kind (both sides,
 * danger cards, boom alert, loss profile) so the OBS sources can be
 * positioned without waiting for a live match.
 */
export function buildDemoStats() {
  function base(name, opts) {
    // games for the main opening (defines the "expected opening" card WR)
    const matches = [];
    for (let i = 0; i < 6; i++) matches.push({ opening: opts.opening, won: i < opts.mainWins });
    // a couple of games in alternative openings for realism
    matches.push({ opening: 'fast_castle', won: false });
    matches.push({ opening: 'drush', won: true });

    const freq = { [opts.opening]: 45, secondaryOpenings: null };
    // build frequency keys choosing real opening names distinct from the main one
    const alts = ['archer_rush', 'scout_rush', 'drush', 'fast_castle'].filter(o => o !== opts.opening);
    delete freq.secondaryOpenings;
    freq[alts[0]] = 25;
    freq[alts[1]] = 15;
    freq[alts[2]] = 15;

    return {
      player_name: opts.name,
      analyzed: 10,
      win_percent: opts.wr,
      matches,
      player_profile: {
        primary_opening: opts.opening,
        per_opening_frequency: freq,
        opening_stability: 0.45,
      },
      civ_played_percent: { Franks: 45, Huns: 25, Khmer: 15 },
      civ_played: { Franks: 5, Huns: 3, Khmer: 2 },
      civ_win_percent: { Franks: opts.franksWr, Huns: 44, Khmer: 30 },
      random_stats: opts.randomPct != null ? { pct: opts.randomPct, count: Math.round(opts.randomPct / 10), games: 10 } : null,
      avg_feudal: opts.feudal,
      avg_castle: opts.castle,
      avg_imperial: opts.imperial || null,
      avg_eapm: opts.eapm,
      avg_eapm_wins: opts.eapmWin,
      avg_eapm_losses: opts.eapmLoss,
      avg_eapgm: { eco: Math.round(opts.eapm * 0.72), military: Math.round(opts.eapm * 0.28), total: opts.eapm },
      avg_eapgm_peak: { total: Math.round(opts.eapm * 1.75) },
      eapgm_estimated: true,
      avg_idle_tc: opts.idleTc,
      avg_idle_tc_wins: opts.idleTcWins,
      avg_idle_tc_losses: opts.idleTcLosses,
      avg_idle_tc_first15: opts.idleTcFirst15,
      idle_tc: new Array(10).fill(opts.idleTc),
      idle_tc_source: 'events',
      cross_analysis: opts.breakpoint ? { breakpoints: { castle: opts.breakpoint } } : null,
      loss_profile: {
        by_opp_opening: [
          { opponent_opening: 'scout_rush', games: 4, wins: 1, losses: 3, wr: 25, avg_loss_duration: 870, loss_samples: 3 },
          { opponent_opening: 'archer_rush', games: 3, wins: 1, losses: 2, wr: 33, avg_loss_duration: 1150, loss_samples: 2 },
        ],
      },
      duration_stats: {
        count: 10,
        wins: { avg: opts.winDuration, count: 6 },
        losses: { avg: opts.lossDuration, count: 4 },
      },
      tc_timing: { tc2_avg_hms: opts.tc2, tc3_avg_hms: opts.tc3 || 'N/A' },
      tc2_pct: opts.tc2Pct,
      tc3_pct: opts.tc3Pct || 0,
      unit_effectiveness: {
        knight: { total: 55, matches: 5, wr: opts.knightWr, share: opts.knightShare, label: opts.knightWr >= 65 ? 'strong' : 'neutral' },
        archer: { total: 25, matches: 3, wr: opts.archerWr, share: opts.archerShare, label: opts.archerWr <= 40 ? 'weak' : 'neutral' },
      },
    };
  }

  return {
    left: base('DemoJugador', {
      name: 'DemoJugador',
      opening: 'archer_rush',
      mainWins: 4,          // main opening WR 80% (5g in sample)
      wr: 58,
      franksWr: 62,
      randomPct: 30,        // queues random 30% of the time
      feudal: 540,
      castle: 960,
      imperial: 2300,
      eapm: 92,
      eapmWin: 96,
      eapmLoss: 85,
      idleTc: 95,
      idleTcWins: 70,
      idleTcLosses: 165,
      idleTcFirst15: 42,
      winDuration: 1580,    // 26:20
      lossDuration: 980,    // 16:20
      tc2: '17:45',
      tc2Pct: 20,           // below boom threshold -> no boom card on the left
      knightWr: 70,
      knightShare: 40,
      archerWr: 55,
      archerShare: 15,
    }),
    right: base('DemoRival', {
      name: 'DemoRival',
      opening: 'scout_rush',
      mainWins: 2,          // main opening WR 33%
      wr: 46,
      franksWr: 50,
      randomPct: 40,        // queues random 40% of the time
      feudal: 610,
      castle: 1050,
      imperial: null,
      eapm: 78,
      eapmWin: 84,
      eapmLoss: 71,
      idleTc: 138,
      idleTcWins: 92,
      idleTcLosses: 210,
      idleTcFirst15: 61,
      breakpoint: { age: 'castle', threshold: 960, thresholdHms: '16:00', fastWR: 71, slowWR: 29, gap: 42, nFast: 5, nSlow: 5 },
      winDuration: 1300,    // 21:40
      lossDuration: 900,    // 15:00
      tc2: '18:10',
      tc2Pct: 55,           // boom alert fires for the rival
      tc3Pct: 15,
      knightWr: 58,
      knightShare: 30,
      archerWr: 38,
      archerShare: 25,
    }),
  };
}
