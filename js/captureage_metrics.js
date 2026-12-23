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
 */export function computeEapgmSplit(actions, playerNumber, durationSec) {
  if (!Array.isArray(actions) || !actions.length || !durationSec || durationSec <= 0) {
    return null;
  }
  const totalMinutes = Math.max(1, Math.ceil(durationSec / 60));
  const series = [];
  for (let i = 0; i < totalMinutes; i++) series.push({ minute: i, ...emptyBuckets() });

  const counts = emptyBuckets();
  for (const a of actions) {
    // Los pseudo-eventos del análisis en vivo ya vienen filtrados por jugador
    if (a.player != null && a.player !== playerNumber) continue;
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
 * Idle TC estilo CaptureAge.
 *
 * Definición RE: CaptureAge lee `tcActivityRecord[101]` del juego — el tiempo
 * acumulado en que los Town Centers no están produciendo unidades ni
 * investigando. El juego lo acumula por TC; aquí lo reconstruimos desde el
 * stream de acciones del análisis de Companion:
 *   - `DE_QUEUE` (object_ids[0] = edificio productor) abre ocupación del TC
 *     durante el tiempo de entrenamiento de las unidades encoladas.
 *   - `RESEARCH` (object_ids[0] = edificio) ocupa el TC durante la investigación.
 *   - Los avanques de edad se cierran con la `uptimes` exacta del análisis.
 * Es una aproximación documentada: no conocemos el backlog real de la cola,
 * solo los momentos en que el jugador encoló.
 */
const VILLAGER_TRAIN = 25; // segundos a velocidad estándar
const DEFAULT_TECH_TRAIN = 30;
const TECH_TRAIN = {
  'loom': 25,
  'wheelbarrow': 15,
  'hand cart': 20,
  'town watch': 25,
  'town patrol': 25,
  'feudal age': 60,
  'castle age': 60,
  'imperial age': 90,
};

/** Ventanas por edad a partir de uptimes: dark/feudal/castle/imperial. */
function ageWindows(uptimes, durationSec) {
  const find = name => {
    const u = (uptimes || []).find(x => normalizeName(x.age) === name);
    const s = u ? parseActionSec(u.timestamp) : null;
    return s != null ? s : null;
  };
  const tFeudal = find('feudal_age') ?? durationSec;
  const tCastle = find('castle_age') ?? durationSec;
  const tImperial = find('imperial_age') ?? durationSec;
  return [
    { key: 'dark', start: 0, end: Math.min(tFeudal, durationSec) },
    { key: 'feudal', start: Math.min(tFeudal, durationSec), end: Math.min(tCastle, durationSec) },
    { key: 'castle', start: Math.min(tCastle, durationSec), end: Math.min(tImperial, durationSec) },
    { key: 'imperial', start: Math.min(tImperial, durationSec), end: durationSec },
  ];
}

/** Idle por ventana: Σ_TC (largo ventana − ocupado en ventana). */
function idleByWindowsPerTc(byTcIntervals, windows) {
  const out = {};
  for (const w of windows) {
    const len = Math.max(0, w.end - w.start);
    if (len <= 0) { out[w.key] = 0; continue; }
    let busy = 0;
    for (const intervals of byTcIntervals) {
      let b = 0;
      for (const [s, e] of intervals) {
        b += Math.max(0, Math.min(e, w.end) - Math.max(s, w.start));
      }
      busy += Math.min(b, len);
    }
    out[w.key] = Math.round(Math.max(0, len * byTcIntervals.length - busy));
  }
  return out;
}

/** Idle por ventana sobre la unión de ocupación (pool de TCs). */
function idleByWindowsUnion(intervals, windows) {
  const out = {};
  for (const w of windows) {
    const len = Math.max(0, w.end - w.start);
    if (len <= 0) { out[w.key] = 0; continue; }
    let busy = 0;
    for (const [s, e] of intervals) {
      busy += Math.max(0, Math.min(e, w.end) - Math.max(s, w.start));
    }
    out[w.key] = Math.round(Math.max(0, len - busy));
  }
  return out;
}

export function computeTcIdle(playerActions, durationSec, uptimes, speedMult = 1) {
  if (!Array.isArray(playerActions) || !durationSec || durationSec <= 0) return null;

  // TCs conocidos + cualquier edificio que produzca aldeanos
  const tcIds = new Set();
  const events = []; // {tcId, t, dur, isAgeTech, techName}
  for (const a of playerActions) {
    if (a.type === 'DE_QUEUE') {
      const buildingId = a.payload?.object_ids?.[0];
      if (buildingId == null) continue;
      const unit = normalizeName(a.payload.unit);
      const amount = Math.max(1, a.payload.amount || 1);
      const isVillager = unit === 'villager';
      if (isVillager) tcIds.add(buildingId);
      if (!tcIds.has(buildingId)) continue; // solo ocupación de TCs conocidos
      const t = parseActionSec(a.timestamp);
      if (t == null) continue;
      events.push({ tcId: buildingId, t, dur: (isVillager ? VILLAGER_TRAIN : DEFAULT_TECH_TRAIN) * amount / speedMult });
    } else if (a.type === 'RESEARCH') {
      const buildingId = a.payload?.object_ids?.[0];
      if (buildingId == null || !tcIds.has(buildingId)) continue;
      const tech = normalizeName(a.payload.technology);
      const t = parseActionSec(a.timestamp);
      if (t == null) continue;
      // Los avanques de edad se cierran con la uptimes exacta del análisis
      const uptimeSec = (uptimes || []).find(u => normalizeName(u.age) === tech)
        ? parseActionSec((uptimes.find(u => normalizeName(u.age) === tech)).timestamp)
        : null;
      const dur = uptimeSec != null ? Math.max(0, uptimeSec - t) : (TECH_TRAIN[tech] ?? DEFAULT_TECH_TRAIN) / speedMult;
      events.push({ tcId: buildingId, t, dur });
    }
  }
  if (!tcIds.size) return null;

  // Intervalos ocupados por TC (clusters con solapamiento fusionados)
  const byTc = new Map();
  for (const e of events) {
    if (!byTc.has(e.tcId)) byTc.set(e.tcId, []);
    byTc.get(e.tcId).push(e);
  }
  let idleTotal = 0, idleFirst15 = 0;
  const first15End = Math.min(durationSec, 900);
  const byTcIntervals = [];
  for (const [, evs] of byTc) {
    evs.sort((a, b) => a.t - b.t);
    let curStart = null, curEnd = null;
    const intervals = [];
    for (const e of evs) {
      const end = e.t + e.dur;
      if (curStart === null) { curStart = e.t; curEnd = end; continue; }
      if (e.t > curEnd) { intervals.push([curStart, curEnd]); curStart = e.t; curEnd = end; }
      else if (end > curEnd) curEnd = end;
    }
    if (curStart !== null) intervals.push([curStart, curEnd]);
    byTcIntervals.push(intervals);
    let busyTotal = 0, busyFirst15 = 0;
    for (const [s, e] of intervals) {
      busyTotal += Math.max(0, Math.min(e, durationSec) - s);
      busyFirst15 += Math.max(0, Math.min(e, first15End) - Math.min(s, first15End));
    }
    // El juego acumula idle por TC: cada TC aporta su propio tiempo ocioso
    idleTotal += Math.max(0, durationSec - busyTotal);
    idleFirst15 += Math.max(0, first15End - busyFirst15);
  }
  return {
    tcs: byTc.size,
    idleTcTotal: Math.round(idleTotal),
    idleTcFirst15: Math.round(idleFirst15),
    idleByAge: idleByWindowsPerTc(byTcIntervals, ageWindows(uptimes, durationSec)),
    source: 'actions',
  };
}

/** Multiplicador de velocidad del juego ("Fast" DE = 1.7x). */
function speedMultiplier(speed) {
  const s = normalizeName(speed);
  if (s.includes('fast') || /1[.,]7/.test(s)) return 1.7;
  const num = parseFloat(s);
  return Number.isFinite(num) && num > 1 ? num : 1;
}

/**
 * Convierte los eventos por jugador del análisis en vivo de Companion
 * (queuedUnits/queuedTechs/queuedBuildings/market) en pseudo-acciones
 * compatibles con classifyAction/computeEapgmSplit.
 */
export function eventsToActions(p) {
  const out = [];
  for (const e of (p.queuedUnits || [])) {
    out.push({ timestamp: e.timestamp, type: 'DE_QUEUE', payload: { unit: e.unit, amount: e.amount || 1 } });
  }
  for (const e of (p.queuedBuildings || [])) {
    out.push({ timestamp: e.timestamp, type: 'BUILD', payload: { building: e.unit } });
  }
  for (const e of (p.queuedTechs || [])) {
    out.push({ timestamp: e.timestamp, type: 'RESEARCH', payload: { technology: e.unit } });
  }
  for (const e of (p.market || [])) {
    out.push({ timestamp: e.timestamp, type: (e.type || 'buy').toUpperCase(), payload: { resource: e.unit, amount: e.amount || 1 } });
  }
  return out;
}

export function attachEapgmSplit(gameRecord, analysisData) {
  const durationRaw = analysisData?.duration;
  const durationSec = typeof durationRaw === 'number'
    ? durationRaw
    : (durationRaw ? parseActionSec(durationRaw) : null);
  if (!durationSec || durationSec <= 0) return null;
  const speedMult = speedMultiplier(analysisData?.speed);

  // Ruta A: stream crudo de acciones a nivel raíz (parser local / respuestas completas)
  const rootActions = Array.isArray(analysisData?.actions) ? analysisData.actions : null;

  // Ruta B: eventos por jugador (API en vivo de Companion)
  let usedEvents = false;
  for (const side of ['player', 'opponent']) {
    const p = gameRecord[side];
    if (!p || p.number == null) continue;

    let playerActions = null;
    let source = null;
    if (rootActions) {
      playerActions = rootActions.filter(a => a.player === p.number);
      p.actions = playerActions;
      source = 'actions';
      p.eapgmSplit = computeEapgmSplit(rootActions, p.number, durationSec);
      p.eapgmSplit.source = source;
      // Idle TC estilo CaptureAge (tcActivityRecord[101] reconstruido)
      p.tcIdle = computeTcIdle(playerActions, durationSec, analysisData.uptimes, speedMult);
      if (p.tcIdle) p.tcIdle.source = source;
    } else if (p.queuedUnits || p.queuedTechs || p.queuedBuildings) {
      // API en vivo: sin stream crudo. El split es de PRODUCCIÓN (sin micro
      // militar: MOVE/PATROL/ORDER no están en el análisis en vivo).
      playerActions = eventsToActions(p);
      p.actions = playerActions;
      usedEvents = true;
      source = 'events';
      const prodSplit = computeEapgmSplit(playerActions, p.number, durationSec);
      if (prodSplit) {
        // La producción sola confunde frente al EAPM real de Companion (que
        // incluye micro). Repartimos la APM real del jugador según su
        // proporción de producción eco/militar, curva por minuto incluida.
        const prodTotal = prodSplit.counts.eco + prodSplit.counts.military;
        const ecoShare = prodTotal > 0 ? prodSplit.counts.eco / prodTotal : null;
        if (ecoShare != null && p.eapmPerMinute && typeof p.eapmPerMinute === 'object') {
          const curve = Object.entries(p.eapmPerMinute)
            .map(([min, apm]) => ({ minute: parseInt(min, 10), apm: Number(apm) || 0 }))
            .filter(d => !isNaN(d.minute))
            .sort((a, b) => a.minute - b.minute);
          const scale = v => Math.round(v * 100) / 100;
          const realTotal = curve.length
            ? scale(curve.reduce((a, b) => a + b.apm, 0) / Math.max(1, curve.length))
            : (typeof p.eapm === 'number' ? p.eapm : null);
          prodSplit.eapgm = {
            total: realTotal ?? 0,
            eco: realTotal != null ? scale(realTotal * ecoShare) : 0,
            military: realTotal != null ? scale(realTotal * (1 - ecoShare)) : 0,
            other: 0,
          };
          prodSplit.peak = {
            total: curve.length ? Math.max(...curve.map(c => c.apm)) : 0,
            eco: curve.length ? Math.round(Math.max(...curve.map(c => c.apm * ecoShare)) * 10) / 10 : 0,
            military: curve.length ? Math.round(Math.max(...curve.map(c => c.apm * (1 - ecoShare))) * 10) / 10 : 0,
            other: 0,
          };
          prodSplit.series = curve.map(c => ({
            minute: c.minute,
            total: scale(c.apm),
            eco: scale(c.apm * ecoShare),
            military: scale(c.apm * (1 - ecoShare)),
            other: 0,
          }));
          prodSplit.estimated = true;
          prodSplit.ecoShare = Math.round(ecoShare * 1000) / 1000;
        }
        prodSplit.source = source;
        p.eapgmSplit = prodSplit;
      }
      p.tcIdle = computeTcIdleFromEvents(playerActions, durationSec, p.uptimes, speedMult);
      if (p.tcIdle) p.tcIdle.source = source;
    }
  }
  return gameRecord;
}

/**
 * Idle TC desde eventos del análisis en vivo (sin id de edificio productor).
 * Enfoque "pool de TCs": el jugador está con TCs ocupados desde el encolado
 * de aldeanos / techs de TC hasta que la producción termina. Con 1 TC es
 * exacto; con varios mide el tiempo en que NINGÚN TC producía.
 */
export function computeTcIdleFromEvents(playerActions, durationSec, uptimes, speedMult = 1) {
  if (!Array.isArray(playerActions) || !durationSec || durationSec <= 0) return null;
  const uptimeByTech = new Map();
  for (const u of (uptimes || [])) {
    uptimeByTech.set(normalizeName(u.age), parseActionSec(u.timestamp));
  }
  const events = [];
  for (const a of playerActions) {
    const t = parseActionSec(a.timestamp);
    if (t == null) continue;
    if (a.type === 'DE_QUEUE') {
      const unit = normalizeName(a.payload?.unit);
      if (unit !== 'villager') continue;
      const amount = Math.max(1, a.payload?.amount || 1);
      events.push({ t, dur: VILLAGER_TRAIN * amount / speedMult, tech: null });
    } else if (a.type === 'RESEARCH') {
      const tech = normalizeName(a.payload?.technology);
      // Solo techs que se investigan en el TC (los avanques de edad se cierran
      // con la uptimes exacta del análisis)
      if (TECH_TRAIN[tech] == null && !uptimeByTech.has(tech)) continue;
      const end = uptimeByTech.get(tech);
      const dur = end != null ? Math.max(0, end - t) : TECH_TRAIN[tech] / speedMult;
      events.push({ t, dur, tech });
    }
  }
  if (!events.length) return null;

  events.sort((a, b) => a.t - b.t);
  const intervals = [];
  let curStart = null, curEnd = null;
  for (const e of events) {
    const end = e.t + e.dur;
    if (curStart === null) { curStart = e.t; curEnd = end; continue; }
    if (e.t > curEnd) { intervals.push([curStart, curEnd]); curStart = e.t; curEnd = end; }
    else if (end > curEnd) curEnd = end;
  }
  if (curStart !== null) intervals.push([curStart, curEnd]);

  const first15End = Math.min(durationSec, 900);
  let busyTotal = 0, busyFirst15 = 0;
  for (const [s, e] of intervals) {
    busyTotal += Math.max(0, Math.min(e, durationSec) - s);
    busyFirst15 += Math.max(0, Math.min(e, first15End) - Math.min(s, first15End));
  }
  return {
    tcs: 1, // pool: no hay granularidad por TC en el análisis en vivo
    idleTcTotal: Math.round(Math.max(0, durationSec - busyTotal)),
    idleTcFirst15: Math.round(Math.max(0, first15End - busyFirst15)),
    idleByAge: idleByWindowsUnion(intervals, ageWindows(uptimes, durationSec)),
    source: 'events',
  };
}
