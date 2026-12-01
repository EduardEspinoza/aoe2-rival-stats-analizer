// ============================================================================
// LIVE BANNER — Permanent compact banner (AoE2Recs style)
//
// Standalone page (banner.html?player_id=XXXXX) so it can be added as an
// independent browser source in OBS/Castr. Shows both players' name, current
// ELO, highest ELO (maxRating) and civilization while a live match is
// detected. Lightweight: NO match-list or analysis fetching — only the WS
// and two cheap profile calls per match.
// ============================================================================

import { initWebSocket } from './websocket.js';
import { fetchRatingFull, fetchAnalysis } from './api.js';
import { initI18n, t } from './i18n.js';
import { escapeHtml } from './utils.js';

const params = new URLSearchParams(window.location.search);
const playerId = params.get('player_id') || '8621659';
const leaderboard = params.get('leaderboard') || 'rm_1v1';

// Civ name lookup from civ number (WS payload may provide either a name or number)
let CIV_BY_NUMBER = null;
async function ensureCivMap() {
  if (CIV_BY_NUMBER) return CIV_BY_NUMBER;
  try {
    const res = await fetch('data/civilizations.json');
    const list = await res.json();
    CIV_BY_NUMBER = {};
    for (const c of list) CIV_BY_NUMBER[c.number] = c.name;
  } catch (e) {
    CIV_BY_NUMBER = {};
  }
  return CIV_BY_NUMBER;
}

function resolveCivName(playerObj) {
  if (!playerObj) return null;
  const raw = playerObj.civName || playerObj.civ || playerObj.civilization || null;
  if (raw && String(raw).toLowerCase() !== 'null') return raw;
  if (playerObj.civ_num != null && CIV_BY_NUMBER) return CIV_BY_NUMBER[playerObj.civ_num] || null;
  if (playerObj.civNum != null && CIV_BY_NUMBER) return CIV_BY_NUMBER[playerObj.civNum] || null;
  return null;
}

// "Random -> Huns" when the player queued random, plain civ name otherwise.
// preferRandom comes from the Companion match analysis (replay-parsed).
function formatCivLabel(civ, preferRandom) {
  if (!civ) return null;
  return preferRandom ? `${t('banner.random')} → ${civ}` : civ;
}

function setBannerMap(mapName) {
  const el = document.getElementById('banner-map');
  if (el) el.textContent = mapName || '';
}

function setBannerSide(prefix, name, civ, rating, highest) {
  const nameEl = document.getElementById(`banner-${prefix}-name`);
  const civEl = document.getElementById(`banner-${prefix}-civ`);
  const eloEl = document.getElementById(`banner-${prefix}-elo`);
  const peakEl = document.getElementById(`banner-${prefix}-peak`);
  if (!nameEl) return;
  if (name != null) nameEl.textContent = name;
  if (civ != null) civEl.textContent = civ;
  if (rating != null) eloEl.textContent = rating;
  peakEl.textContent = highest != null
    ? t('banner.peak', { elo: highest })
    : peakEl.textContent;
}

function showBanner() {
  const banner = document.getElementById('aoe2-banner');
  if (banner) {
    banner.classList.remove('hidden');
    banner.classList.add('visible');
    banner.setAttribute('aria-hidden', 'false');
  }
}

function hideBanner() {
  const banner = document.getElementById('aoe2-banner');
  if (banner) {
    banner.classList.remove('visible');
    banner.classList.add('hidden');
    banner.setAttribute('aria-hidden', 'true');
  }
}

async function onLiveMatch({ matchData, rivalProfileId }) {
  if (!matchData || !rivalProfileId) return;

  await ensureCivMap();
  setBannerMap(matchData.mapName || null);

  const me = (matchData.players || []).find(p => p.profileId === parseInt(playerId, 10)) || null;
  const rival = (matchData.players || []).find(p => p.profileId === rivalProfileId) || null;

  // Fill names/civs immediately from the WS payload (cheap, instant feedback),
  // then enrich with ELO + highest ELO from the profiles endpoint.
  setBannerSide('me', me?.name, resolveCivName(me), me?.rating ?? null, null);
  setBannerSide('rival', rival?.name, resolveCivName(rival), rival?.rating ?? null, null);
  showBanner();

  const [meElo, rivalElo] = await Promise.all([
    fetchRatingFull(playerId, leaderboard),
    fetchRatingFull(rivalProfileId, leaderboard),
  ]);
  if (meElo) {
    setBannerSide('me', meElo.name || me?.name, resolveCivName(me), meElo.rating, meElo.highest);
  }
  if (rivalElo) {
    setBannerSide('rival', rivalElo.name || rival?.name, resolveCivName(rival), rivalElo.rating, rivalElo.highest);
  }

  // Pick vs random: the match analysis carries the replay-parsed preferRandom
  // flag for each player. One cached call per match.
  try {
    const mid = matchData.matchId || matchData.match_id;
    if (mid) {
      const { data } = await fetchAnalysis(mid);
      const anaPlayers = data?.players || [];
      const anaMe = anaPlayers.find(p => p.profileId === parseInt(playerId, 10)) || null;
      const anaRival = anaPlayers.find(p => p.profileId === rivalProfileId) || null;
      if (anaMe) {
        setBannerSide('me', null, formatCivLabel(resolveCivName(me) || anaMe.civilization, !!anaMe.preferRandom), null, null);
      }
      if (anaRival) {
        setBannerSide('rival', null, formatCivLabel(resolveCivName(rival) || anaRival.civilization, !!anaRival.preferRandom), null, null);
      }
    }
  } catch (e) {
    // Non-critical: civ label stays as-is without the random indicator
  }
}

(async function init() {
  await initI18n();
  // Leave match title in the document so the user can identify the source in OBS
  document.title = `AoE2 Banner — ${playerId}`;

  // Preview mode: banner.html?player_id=X&preview=1
  // Renders demo data instantly so you can position/resize the OBS source
  // without waiting for a live match. The socket keeps working normally.
  if (params.get('preview')) {
    setBannerSide('me', 'wR.Sebastian', 'Random → Huns', 2964, 2999);
    setBannerSide('rival', 'Fukoti', 'Teutons', 2171, 2403);
    setBannerMap('Arabia');
    showBanner();
  }

  // Freshness: hide the banner if no rm_1v1 socket activity arrives for a
  // while (match ended) — it reappears automatically with the next match.
  const BANNER_TTL_MS = 15 * 60 * 1000;
  let lastActivity = Date.now();
  setInterval(() => {
    if (document.getElementById('aoe2-banner')?.classList.contains('visible')
      && Date.now() - lastActivity > BANNER_TTL_MS) {
      hideBanner();
    }
  }, 30000);

  // dedupe: 'memory' so a match shown before (localStorage flag from the
  // heavy overlay page) still populates the banner on reload.
  initWebSocket(playerId, null, onLiveMatch, {
    dedupe: 'memory',
    onActivity: (matchData) => {
      lastActivity = Date.now();
      // Refresh civ info from live pushes (players may be provided each update)
      if (matchData && document.getElementById('aoe2-banner')?.classList.contains('visible')) {
        const me = (matchData.players || []).find(p => p.profileId === parseInt(playerId, 10));
        const rival = (matchData.players || []).find(p => p.profileId && p.profileId !== parseInt(playerId, 10));
        if (me) setBannerSide('me', me.name, resolveCivName(me), null, null);
        if (rival) setBannerSide('rival', rival.name, resolveCivName(rival), null, null);
      }
    },
  });
})();
