// captureage_metrics.js
// Métricas replicando las definiciones internas de CaptureAge 1.27.1,
// obtenidas por ingeniería inversa (ver docs/captureage-comparativa.md).
//
// Hallazgos clave del RE:
// - La "APM" que CaptureAge muestra (total/eco/militar + peak) NO la calcula la app:
//   el juego la provee en achievementSnapshots (interpoladas en el tiempo).
// - Las categorías del juego separan los COMANDOS por actor: eco = aldeanos,
//   caravanas y pesqueros; military = unidades militares. CaptureAge solo
//   interpola y muestra. Aquí replicamos esa separación desde el stream de
//   acciones del análisis de Companion (no disponemos de los snapshots del juego,
//   por lo que es una aproximación documentada de la misma definición).
// - "Peak" en CaptureAge = máximo valor de la métrica en cualquier minuto (bestIsHighest).

// Tipos de acción que el juego cuenta como comando "efectivo" del jugador.
// GAME se excluye (autoqueue del sistema), RESIGN no es un comando de micro.
const COUNTED_ACTION_TYPES = new Set([
  'DE_QUEUE', 'BUILD', 'WALL', 'RESEARCH', 'MOVE', 'ORDER', 'PATROL',
  'STANCE', 'FORMATION', 'GATHER_POINT', 'BACK_TO_WORK', 'UNGARRISON',
  'DELETE', 'DE_TRANSFORM', 'DE_AUTOSCOUT', 'SPECIAL', 'SELL', 'BUY',
]);

const ECO_UNIT_NAMES = new Set([
  'villager', 'trade cart', 'trade cart kongolese', 'trade cog',
  'fishing ship', 'longboat', ' fishing ship',
]);

// Unidades militares: vocabulario tomado de UNIT_CATEGORIES de stats.js + marina.
const MILITARY_KEYWORDS = [
  'archer', 'crossbow', 'skirmisher', 'cavalry', 'knight', 'cavalier', 'paladin',
  'scout', 'hussar', 'camel', 'elephant', 'lancer', 'tarkan', 'konnik', 'keshik',
  'leitis', 'boyar', 'huszar', 'huskarl', 'militia', 'swordsman', 'man-at-arms',
  'spearman', 'pikeman', 'halberdier', 'eagle', 'berserk', 'samurai', 'woad',
  'axeman', 'shotel', 'condottiero', 'karambit', 'serjeant', 'obuch', 'urumi',
  'chakram', 'champi', 'kona', 'guecha', 'ibirapema', 'ram', 'scorpion',
  'mangonel', 'onager', 'bombard', 'trebuchet', 'siege tower', 'petard',
  'organ gun', 'ballista', 'houfnice', 'catapult', 'galley', 'galleon',
  'dromon', 'caravel', 'cannon galleon', 'demolition', 'fire ship', 'tortoise',
  'monaspa', 'mameluke', 'cataphract', 'war wagon', 'plumed', 'genitour',
  'ghulam', 'temple guard', 'sosso', 'bolas',
];

function normalizeName(n) {
  return String(n || '').toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

function isMilitaryName(name) {
  const n = normalizeName(name);
  if (!n) return false;
  return MILITARY_KEYWORDS.some(k => n.includes(k));
}

// Clasificación de una acción en eco / military / other, siguiendo la semántica
// del juego (actor define la categoría). Donde el análisis no identifica al
// actor, usamos el tipo de acción como proxy documentado.
export function classifyAction(action) {
  const t = action.type;
  const payload = action.payload || {};
  if (!COUNTED_ACTION_TYPES.has(t)) return null;

  // Producción de unidades: el nombre de la unidad define la categoría.
  if (t === 'DE_QUEUE') {
    const unit = normalizeName(payload.unit);
    if (ECO_UNIT_NAMES.has(unit) || unit === 'villager') return 'eco';
    if (isMilitaryName(unit)) return 'military';
    return 'other';
  }
  // Construcciones: las ejecutan aldeanos → eco (igual que el juego).
  if (t === 'BUILD' || t === 'WALL' || t === 'GATHER_POINT' || t === 'BACK_TO_WORK') return 'eco';
  // Mercado: eco.
  if (t === 'SELL' || t === 'BUY') return 'eco';
  // Investigaciones: eco salvo techs claramente militares (mejoras de unidades).
  if (t === 'RESEARCH') {
    return isMilitaryName(payload.technology) ? 'military' : 'eco';
  }
  // Órdenes y micro de combate: military (scout autoscout incluido).
  if (t === 'ORDER' || t === 'PATROL' || t === 'STANCE' || t === 'FORMATION'
    || t === 'UNGARRISON' || t === 'DE_AUTOSCOUT' || t === 'SPECIAL') return 'military';
  // Mover unidades sueltas o borrarlas: no clasificable con certeza por tipo.
  if (t === 'MOVE' || t === 'DELETE' || t === 'DE_TRANSFORM') return 'other';
  return 'other';
}

function parseActionSec(timestamp) {
  if (!timestamp) return null;
  const m = /^(\d+):(\d{2}):(\d{2})/.exec(String(timestamp));
  if (!m) return null;
  return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseFloat(m[3]);
}

function emptyBuckets() {
  return { eco: 0, military: 0, other: 0, total: 0 };
}

/**
 * Métricas estilo CaptureAge para un jugador.
 * @param {Array} actions  stream raíz de acciones del análisis (analysisData.actions)
 * @param {number} playerNumber  1 o 2
 * @param {number} durationSec  duración de la partida en segundos
 */
export function computeEapgmSplit(actions, playerNumber, durationSec) {
  if (!Array.isArray(actions) || !actions.length || !durationSec || durationSec <= 0) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.ceil(durationSec / 60));
  const series = [];
  for (let i = 0; i < totalMinutes; i++) series.push({ minute: i, ...emptyBuckets() });

  const counts = emptyBuckets();
  for (const a of actions) {
    if (a.player !== playerNumber) continue;
    const cat = classifyAction(a);
    if (cat === null) continue;
    const sec = parseActionSec(a.timestamp);
    const min = sec === null ? 0 : Math.min(totalMinutes - 1, Math.floor(sec / 60));
    counts[cat]++;
    counts.total++;
    series[min][cat]++;
    series[min].total++;
  }

  const peaks = { eco: 0, military: 0, other: 0, total: 0 };
  for (const s of series) {
    peaks.eco = Math.max(peaks.eco, s.eco);
    peaks.military = Math.max(peaks.military, s.military);
    peaks.other = Math.max(peaks.other, s.other);
    peaks.total = Math.max(peaks.total, s.total);
  }

  const round2 = v => Math.round(v * 100) / 100;
  return {
    minutes: totalMinutes,
    counts,
    eapgm: {
      total: round2(counts.total / totalMinutes),
      eco: round2(counts.eco / totalMinutes),
      military: round2(counts.military / totalMinutes),
      other: round2(counts.other / totalMinutes),
    },
    // "Peak" CaptureAge: máximo valor por minuto (bestIsHighest)
    peak: {
      total: peaks.total,
      eco: peaks.eco,
      military: peaks.military,
      other: peaks.other,
    },
    series,
  };
}

/**
 * Agrega el split en un registro de partida (gameRecord de parseGameJson).
 * Devuelve null si el análisis no trae actions.
 */
export function attachEapgmSplit(gameRecord, analysisData) {
  const actions = Array.isArray(analysisData?.actions) ? analysisData.actions : null;
  if (!actions) return null;
  const durationSec = analysisData.duration
    ? (parseActionSec(analysisData.duration) ?? null)
    : null;
  if (durationSec == null) return null;
  for (const side of ['player', 'opponent']) {
    const p = gameRecord[side];
    if (p && p.number != null) {
      p.eapgmSplit = computeEapgmSplit(actions, p.number, durationSec);
      // Stream de acciones propio del jugador (para features del clasificador)
      p.actions = actions.filter(a => a.player === p.number);
    }
  }
  return gameRecord;
}
