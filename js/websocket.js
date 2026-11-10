export function initWebSocket(playerId, existingMatchId, onNewMatch = null, options = {}) {
  const analyzedMatchIds = new Set();
  // dedupe: 'persist' (default) also skips matches shown on previous sessions
  // via localStorage; 'memory' deduplicates only within this page session.
  const dedupeMode = options.dedupe || 'persist';

  if (existingMatchId && existingMatchId !== 'self') {
    analyzedMatchIds.add(existingMatchId);
  }

  function getRivalProfileId(matchData, myProfileId) {
    if (!matchData || !Array.isArray(matchData.players)) return null;
    const myId = parseInt(myProfileId, 10);
    const rival = matchData.players.find(p => p.profileId != myId);
    return rival ? rival.profileId : null;
  }

  function createSocket(handlerName) {
    const socketUrl = `wss://socket.aoe2companion.com/listen?handler=${handlerName}&profile_ids=${playerId}`;
    let socket = new WebSocket(socketUrl);
    let reconnectTimer = null;

    socket.onopen = () => {
      // Force reconnection every 45s to pick up new matches
      // (server may not push events for new matches on an open socket)
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        socket.close();
      }, 45000);
    };

    socket.onmessage = (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch (e) {
        console.warn('Could not parse message:', event.data);
        return;
      }

      let matchData = Array.isArray(msg) && msg.length > 0 ? msg[0].data : msg.data;
      if (!matchData || !matchData.matchId || matchData.leaderboardId !== 'rm_1v1') {
        return;
      }

      // Activity hook: called for every valid rm_1v1 push, even duplicates,
      // so lightweight pages (banner) can track socket freshness.
      if (options.onActivity) {
        try { options.onActivity(matchData); } catch (e) { /* non-critical */ }
      }

      const lsKey = `aoe2_shown_match_${matchData.matchId}`;
      if (analyzedMatchIds.has(matchData.matchId) || (dedupeMode === 'persist' && localStorage.getItem(lsKey))) {
        return;
      }
      analyzedMatchIds.add(matchData.matchId);

      const rivalProfileId = getRivalProfileId(matchData, playerId);
      if (!rivalProfileId) {
        console.warn('Could not extract rival profile_id');
        return;
      }

      if (onNewMatch) {
        onNewMatch({ matchData, rivalProfileId });
      } else {
        const newUrl = `${window.location.pathname}?matchId=${matchData.matchId}&rivalProfileId=${rivalProfileId}&t=${Date.now()}`;
        window.location.replace(newUrl);
      }
    };

    socket.onclose = (event) => {
      if (reconnectTimer) clearTimeout(reconnectTimer);
      console.warn(`Connection closed in ${handlerName}, retrying in 3s...`, event.code, event.reason);
      setTimeout(() => {
        socket = createSocket(handlerName);
      }, 3000);
    };

    socket.onerror = (error) => {
      console.error(`WebSocket error ${handlerName}`, error);
      socket.close();
    };

    return socket;
  }

  createSocket('ongoing-matches');
}
