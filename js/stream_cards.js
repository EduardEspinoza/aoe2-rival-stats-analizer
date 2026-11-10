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

const CARD_VISIBLE_MS = 7000;  // how long the card stays fully visible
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
  const freq = stats?.player_profile?.per_opening_frequency || {};
  const entries = Object.entries(freq).sort((a, b) => b[1] - a[1]);
  for (const [name, pct] of entries) {
    const { wr, games } = wrFromMatches(stats, name);
    if (games >= 3) {
      return { name, pct, wr, games };
    }
  }
  // Fallback to the most frequent even if the WR sample is small but >= 1 game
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

// Card label = the player's actual username (dynamic), with static fallback
function sideLabel(stats, fallbackKey) {
  const name = stats?.player_name;
  return name ? name : t(fallbackKey);
}

// ============================================================================
// CARD PLAN — one entry per scheduled card; at = milliseconds offset
// ============================================================================

function buildCardPlan(left, right) {
  const cards = [];
  const push = (at, side, kind, data) => {
    if (data) cards.push({ at, side, kind, ...data });
  };

  // 1. 0s — Kickoff: overall WR of both players
  if ((left.analyzed || 0) >= 3 || (right.analyzed || 0) >= 3) {
    push(0, 'vs', 'vs', {
      title: t('stream.vsTitle'),
      body: t('stream.vsBody', {
        pl: left.player_name || 'Player',
        pwr: left.win_percent != null ? `${left.win_percent}%` : '—',
        ri: right.player_name || 'Rival',
        rwr: right.win_percent != null ? `${right.win_percent}%` : '—',
      }),
      sub: t('stream.vsSub', { games: left.analyzed || right.analyzed || 0 }),
    });
  }

  // 2. 30s — Rival's expected opening
  const rivalOpening = pickTopOpening(right);
  if (rivalOpening) {
    push(CARD_INTERVAL_MS, 'rival', 'info', {
      title: t('stream.openingTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.openingBody', {
        open: formatOpeningName(rivalOpening.name),
        pct: rivalOpening.pct,
        wr: rivalOpening.wr != null ? rivalOpening.wr : '—',
        g: rivalOpening.games,
      }),
    });
  }

  // 3. 60s — Your expected opening
  const myOpening = pickTopOpening(left);
  if (myOpening) {
    push(CARD_INTERVAL_MS * 2, 'you', 'info', {
      title: t('stream.openingTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.openingBody', {
        open: formatOpeningName(myOpening.name),
        pct: myOpening.pct,
        wr: myOpening.wr != null ? myOpening.wr : '—',
        g: myOpening.games,
      }),
    });
  }

  // 4. 90s — Rival tempo (age-up times)
  const rivalTempo = pickTempo(right);
  if (rivalTempo) {
    push(CARD_INTERVAL_MS * 3, 'rival', 'info', {
      title: t('stream.tempoTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.tempoBody', { feudal: rivalTempo.feudal || '—', castle: rivalTempo.castle || '—' }),
    });
  }

  // 5. 120s — Your tempo
  const myTempo = pickTempo(left);
  if (myTempo) {
    push(CARD_INTERVAL_MS * 4, 'you', 'info', {
      title: t('stream.tempoTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.tempoBody', { feudal: myTempo.feudal || '—', castle: myTempo.castle || '—' }),
    });
  }

  // 6. 150s — Rival's main civilization
  const rivalCiv = pickTopCiv(right);
  if (rivalCiv) {
    push(CARD_INTERVAL_MS * 5, 'rival', 'info', {
      title: t('stream.civTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.civBody', {
        civ: rivalCiv.civ,
        pct: rivalCiv.pct,
        wr: rivalCiv.wr != null ? rivalCiv.wr : '—',
        g: rivalCiv.games,
      }),
    });
  }

  // 7. 180s — Where the rival fails (his worst WR vs an opponent opening)
  const rivalWeak = pickWeakOpeningMatchup(right);
  if (rivalWeak) {
    push(CARD_INTERVAL_MS * 6, 'rival', 'danger', {
      title: t('stream.weakTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.weakBody', {
        open: formatOpeningName(rivalWeak.opponent_opening),
        wr: Math.round(rivalWeak.wr),
        g: rivalWeak.games,
      }),
    });
  }

  // 8. 210s — Rival's key (dangerous) unit
  const rivalUnit = pickStrongUnit(right);
  if (rivalUnit) {
    push(CARD_INTERVAL_MS * 7, 'rival', 'danger', {
      title: t('stream.unitTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.unitBody', {
        unit: unitDisplayName(rivalUnit.name),
        share: rivalUnit.share,
        wr: rivalUnit.wr,
        g: rivalUnit.matches,
      }),
    });
  }

  // 9. 240s — Your best weapon
  const myUnit = pickStrongUnit(left);
  if (myUnit) {
    push(CARD_INTERVAL_MS * 8, 'you', 'info', {
      title: t('stream.unitTitleYou'),
      label: sideLabel(left, 'stream.sideYou'),
      body: t('stream.unitBody', {
        unit: unitDisplayName(myUnit.name),
        share: myUnit.share,
        wr: myUnit.wr,
        g: myUnit.matches,
      }),
    });
  }

  // 10. 270s — How the rival loses (game duration pattern)
  const rivalDur = pickDurationPattern(right);
  if (rivalDur) {
    push(CARD_INTERVAL_MS * 9, 'rival', 'danger', {
      title: t('stream.lossTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.lossBody', {
        loss: formatHms(rivalDur.loss),
        win: formatHms(rivalDur.win),
      }),
    });
  }

  // 11. 290s — Rival's economy style (2nd TC / boom)
  const rivalBoom = pickBoomStat(right);
  if (rivalBoom) {
    push(CARD_INTERVAL_MS * 9.7, 'rival', 'info', {
      title: t('stream.boomTitle'),
      label: sideLabel(right, 'stream.sideRival'),
      body: t('stream.boomBody', { tc2: rivalBoom.tc2, pct: rivalBoom.pct }),
    });
  }

  return cards.filter(c => c.at <= MAX_TOTAL_MS);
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
  const kindClass = card.kind === 'danger' ? 'kind-danger' : card.kind === 'vs' ? 'kind-vs' : '';
  const labelHtml = card.label
    ? `<span class="stream-card-label ${sideClass}">${escapeHtml(card.label)}</span>`
    : '';
  const subHtml = card.sub ? `<div class="stream-card-sub">${escapeHtml(card.sub)}</div>` : '';
  return `<div class="stream-card ${sideClass} ${kindClass}">
    <div class="stream-card-head">
      ${labelHtml}
      <span class="stream-card-title">${escapeHtml(card.title)}</span>
    </div>
    <div class="stream-card-body">${escapeHtml(card.body)}</div>
    ${subHtml}
  </div>`;
}

function showCard(container, card) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderCardHtml(card);
  const el = wrapper.firstElementChild;
  container.appendChild(el);
  // Trigger CSS entrance animation on the next frame
  requestAnimationFrame(() => el.classList.add('visible'));
  // Fade out and remove
  const hideTimer = setTimeout(() => {
    el.classList.remove('visible');
    setTimeout(() => el.remove(), 450);
  }, CARD_VISIBLE_MS);
  return hideTimer;
}

/**
 * Starts the card sequence for a detected live match.
 * @param {object} opts - { left, right, startTs (epoch ms of game start or null) }
 * Returns a cancel() function.
 */
export function startCardSequence(opts) {
  cancelCardSequence();
  const { left, right, startTs } = opts;
  const containers = getContainers();
  containers.left.innerHTML = '';
  containers.right.innerHTML = '';

  // Cards are scheduled relative to game start when known (and recent enough),
  // otherwise relative to detection time.
  const baseTs = startTs && startTs > Date.now() - MAX_TOTAL_MS ? startTs : Date.now();
  const cards = buildCardPlan(left || {}, right || {});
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
      const hideTimer = showCard(container, card);
      timers.push(hideTimer);
    }, Math.max(0, delay));
    timers.push(showTimer);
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
