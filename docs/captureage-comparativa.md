# Comparativa: CaptureAge vs AoE2 Rival Stats Analyzer

> Resultado de la ingeniería inversa de CaptureAge 1.27.1 (Electron + módulo nativo
> `cade.node`) aplicada a nuestro analizador. Referencia técnica completa en
> `D:\rea-work\INVESTIGACION.md`; este documento traduce lo relevante al dominio
> del analizador.

## 1. Cómo obtiene sus datos CaptureAge (lo que descubrió el RE)

CaptureAge es una app Electron. Su módulo nativo `cade.node` es el puente con
AoE2:DE a través de **gRPC sobre named pipes** (protocolo interno `cade_api`,
35 mensajes protobuf). Lo esencial:

| Mensaje | Contenido |
|---|---|
| `GameState` | NONE / CREATION / PLAYING / DONE |
| `Frame`, `FrameSequence`, `FramesRequest` | estado de simulación en vivo |
| `Event` | eventos del juego |
| `Command` | los **84 tipos de comando** del juego (stop=1001, work=1002, …) |

**Hallazgo central**: la "APM" que CaptureAge muestra (total/eco/militar, con
peak) **no la calcula la app**. La provee el propio juego en
`achievementSnapshots` (46 campos por jugador en el tiempo) y CaptureAge solo
la **interpola** (`findGreatestLTE(hoverTime)`). Lo mismo para el
`workerActivity` (array por tipo de actividad de aldeanos).

### El vocabulario de `achievementSnapshots` (46 campos)

`foodCollected, woodCollected, goldCollected, stoneCollected, totalCollectedRes,
foodStockpile, …, scoreEconomy, scoreMilitary, scoreSociety, scoreTechnology,
explorationScore, researchScore, unitsBuildingsScore, resourcesBankedScore,
totalScore, unitKills, unitDeaths, buildingRazes, buildingLosses, conversions,
desertions, relicGold, tradeProfit, tradeGoldReceived, …, tributeSent/Received,
marketSold/Bought, researchedCount, percentMapExplored,
totalRealEapgm, totalEstimatedEapgm (+ por categoría y + Peak)`

El sufijo `Peak` = "bestIsHighest": el mejor valor de esa métrica en cualquier
momento de la partida.

### `workerActivity` (por qué CaptureAge separa "productivo")

Enum del juego: `100 Null, 101 Idle, 102 GatheringNull, 103 GatheringWood,
104 GatheringFood, 105 GatheringGold, 106 GatheringStone, 107 Fighting,
108 Building, 109 Repairing, 110 MakeObject, 111 MakeTech, 112 Moving,
113 Other`. Tiempo en ms, dividido por 60 000 → minutos.

Definición de "productivo" según modo de vista (la lógica que CaptureAge
copia del juego):
- **Vista estándar**: productivo = recolectar (cualquier recurso) + construir + reparar
- **Vista militar**: productivo = luchar + mover + otros
- **Vista producción**: productivo = crear unidades + investigar techs
- total = todo menos `Null`

## 2. Qué hace hoy nuestro analizador

Consumimos el JSON de análisis de Companion (`/api/matches/{id}/analysis`),
que ya parsea el replay y entrega: eventos (`queuedUnits/Buildings/Techs`),
`eapm` / `eapmPerMinute`, `timeseries` (recursos/objetos), `objects`, `uptimes`
(edades) y **`actions`** (stream completo de comandos con tipo, payload y
timestamp) — este último **no lo usábamos**.

## 3. Comparativa métrica por métrica

| Métrica | CaptureAge | Nuestro analizador (antes) | Gap / oportunidad |
|---|---|---|---|
| APM total | juego (real+estimada, por minuto, peak) | `eapm` de Companion + curva por minuto | ✔ cubierto |
| APM eco vs militar | juego (por categoría de comando) | ❌ no separábamos | ✅ implementado (`captureage_metrics.js`) |
| Peak de APM | juego (bestIsHighest por minuto) | ❌ | ✅ implementado (peak por minuto) |
| Score breakdown (econ/militar/soc/tech) | juego (snapshots) | ❌ Companion no lo trae en el análisis por partida | gap real: requeriría leer el stream de `Event`/snapshots del replay |
| Worker time productivo | juego (workerActivity ms) | ❌ | gap real: el replay local lo tendría a nivel de frames; Companion no lo expone |
| Aperturas | — (no las clasifica) | clasificador propio con features + baselines | nuestro diferenciador; mejorado con señales del stream de acciones |
| Timings de edad | juego (AGE techs en vivo) | `uptimes` del análisis | ✔ equivalente |

## 4. Lo implementado en este repo

1. **`js/captureage_metrics.js`** (nuevo): replica del split EAPGM
   eco/militar/total + peak por minuto, calculado sobre `actions` con la
   semántica del juego (actor define categoría: aldeanos/caravana/pesquero →
   eco; unidades militares → military; construcción por aldeanos → eco).
   Validado contra `eapm` de Companion en una partida real:
   parser 41/28 ↔ réplica 40.84/28.03 EAPGM total.
2. **`js/analysis.js`**: adjunta el split por jugador en `parseGameJson` y
   añade features nuevas al clasificador:
   `eapgm_eco`, `eapgm_military`, `eapgm_total`,
   `military_command_share_feudal` (proporción de comandos militares en Feudal)
   y `first_military_production`.
3. **`js/analysis.js` → `classifyOpening`**: la apertura `fast_feudal_aggressive`
   ahora también pondera la carga militar durante Feudal (señal CaptureAge:
   comandos, no solo unidades producidas).
4. **`js/stats.js`**: agrega `avg_eapgm.{eco,military,total}`,
   `avg_eapgm_peak.*` y desglose wins/losses por categoría.
5. **`js/dashboard.js` / `js/dashboard_views.js`**: tarjetas EAPGM (eco/militar/total
   con peak y V/D) en la pestaña economía, comparación "tú vs rival" en la pestaña
   militar, y paneles **APM por tipo (EAPGM)** + **TC inactivo** en la cara Overview
   (más la curva EAPM del rival en Curvas y filas propias en la firma victorias–derrotas).
6. **`js/stream_cards.js` (overlay)**: las tarjetas de APM muestran el reparto
   eco/militar y el pico (con aviso de estimado); se añaden tarjetas de **TC
   inactivo** (rival y tú, con V/D y aproximado) y de **punto de quiebre de
   tiempos** del rival.
7. **`data/i18n.json`**: claves `summary.peak`, `summary.eapgmEco/Military/Total`
   y claves `stream.*` para las nuevas tarjetas.

## 5. Idle TC (implementado)

**Definición RE**: CaptureAge muestra "Idle Town Center Time" leyendo
`tcActivityRecord[101]` del juego — el tiempo acumulado en que los TCs no
producen unidades ni investigan (índice 101 = `Idle` del mismo enum de
actividades de `workerActivity`). Variante `idleTcHoused` = idle TC combinado
con tiempo bloqueado por población (`housedTime`).

**Réplica** (`computeTcIdle` en `captureage_metrics.js`): reconstrucción desde
el stream de acciones de Companion:
- `DE_QUEUE` (object_ids[0] = edificio productor) ocupa el TC por el tiempo de
  entrenamiento (aldeano = 25 s a velocidad estándar, escalado por `speed`)
- `RESEARCH` ocupa el TC por la duración de la tech (los avanques de edad se
  cierran con la `uptimes` exacta)
- Se fusionan intervalos solapados por TC; el juego acumula idle por TC
- Salida: `idleTcTotal` (toda la partida) e `idleTcFirst15` (los primeros 15
  min — CaptureAge lo marca como métrica clave del early-mid game)

Es una aproximación documentada: no conocemos el backlog real de la cola del
TC, solo los momentos de encolado. En la partida de prueba: idle 15min
6.5 min (tú) vs 5.8 min (rival).

**Bonus — bug corregido**: `extractEarlyFeatures` buscaba `'feudal_age'` en
minúscula pero el análisis trae `'FEUDAL_AGE'`, y las `uptimes` venían a nivel
raíz sin adjuntarse al jugador. Con el fix, `t_feudal`/`t_castle` vuelven a
funcionar y el clasificador recupera los criterios de Fast Feudal/Castle.

## 7. Fuentes de datos: API viva vs parser local (importante)

La API en vivo de Companion (`/api/matches/{id}/analysis`) **no** incluye el
stream crudo de acciones: trae por jugador `queuedUnits`, `queuedTechs`,
`queuedBuildings`, `market`, `uptimes`, `timeseries` y `eapm`/`eapmPerMinute`.
El stream completo (`actions` con MOVE/PATROL/ORDER y el id del edificio
productor) solo está disponible en respuestas del parser local.

Por eso `captureage_metrics.js` tiene dos rutas, marcadas en `source`:

| Fuente | Split EAPGM | Idle TC | Etiqueta en la UI |
|---|---|---|---|
| `actions` (parser local) | Réplica completa (eco/militar/other con micro) | Por TC, con id de edificio | sin etiqueta |
| `events` (API viva) | **Estimado**: la APM real de Companion (`eapm` + curva `eapmPerMinute`) repartida por la proporción eco/militar de la producción | Pool: tiempo sin NINGÚN TC produciendo (con 1 TC es exacto) | "(estimado)" / "(sin TC produciendo)" |

Ambas escalas NO son comparables entre sí (la estimada parte de la APM real
completa; la otra del stream crudo). La comparación válida es tú vs rival con
la misma fuente. El idle TC se desglosa **por edad** (Oscura/Feudal/Castillo/
Imperial, mediana por partida) en ambas rutas.

## 8. Límites honestos (nada de humo)

- Nuestro split EAPGM es una **aproximación de la definición del juego**: sin
  los snapshots de `achievementSnapshots` no podemos distinguir actor por
  comando en todos los casos (`MOVE`/`DELETE` quedan en "other"). El total sí
  replica el conteo efectivo (validado arriba).
- Score breakdown y worker-activity real siguen siendo exclusivos del juego;
  para igualarlos habría que parsear el `.aoe2record` a nivel de frames
  (posible a futuro: el formato está documentado en la referencia RE).
