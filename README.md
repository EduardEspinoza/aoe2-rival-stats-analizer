# AoE2 Rival Stats Analyzer

**Asistente de decisiones para Age of Empires II 1v1.** Analiza tu historial y el de tu rival (API pública de AoE2 Companion) para responder una sola pregunta: *¿cómo le gano a este jugador?*

Funciona 100% en tu navegador. Sin backend, sin instalar nada.

---

## ¿Qué hace?

### 1. Dashboard — resumen de cualquier jugador
Abre `index.html?player_id=PROFILE_ID` y obtén, en una sola pantalla:

- **Resumen de scouting**: winrate, apertura principal, composición de ejército, ritmo (tiempos de edad) y "qué esperar" con datos reales + tamaño de muestra.
- **Breakpoints**: si tus timings Feudal/Castle/Imperial ganan o pierden más.
- **Cómo pierde**: duración de derrotas vs victorias y contra qué apertura cae.
- Pestañas de detalle: aperturas, unidades, economía, techs, matchups, historial.

### 2. Overlay de stream (`overlay.html`)
Pensado como **Browser Source de OBS** durante tus partidas:

- Tarjetas cortas y legibles que van apareciendo **durante los primeros 5 minutos** (1 cada 30s): winrate inicial, apertura esperada de tu rival, su ritmo, su civ, dónde falla, su unidad peligrosa, cómo pierde.
- **Tus tarjetas salen a la izquierda** de la pantalla; **las del rival a la derecha**, pegadas al borde, con el nombre de cada jugador.

### 3. Banner permanente (`banner.html`)
Pequeño banner estilo AoE2Recs con **ELO actual, highest ELO (peak), nombre y civ** de ambos jugadores. Aparece cuando detecta una partida en vivo y se oculta solo al terminar.

Se usa como Source independiente en OBS:

```
banner.html?player_id=TU_ID        → source pequeño, colócalo donde quieras
overlay.html?player_id=TU_ID       → source principal (tarjetas)
```

---

## ¿Cómo lo uso?

1. Abre la web (o un desarrollo local con `npm start`) y busca tu perfil o el de tu rival.
2. Para el modo stream, agrega las URLs de `overlay.html` y `banner.html` como Browser Sources en OBS.
3. Cuando entres a una partida, la detección es automática (WebSocket de AoE2 Companion).

### Opciones por URL

| Parámetro | Descripción | Ejemplo |
|---|---|---|
| `player_id` | ID de perfil (obligatorio) | `?player_id=2783660` |
| `pages` / `per_page` | Profundidad del análisis | `&pages=2&per_page=10` |
| `leaderboard` | `rm_1v1` o `unranked` | `&leaderboard=rm_1v1` |
| `lang` | `es` o `en` | `&lang=es` |
| `preview=1` (banner/overlay) | Datos de demo: el banner muestra jugadores de ejemplo y el overlay reproduce la secuencia completa acelerada (×6) en bucle — sirve para calibrar OBS sin esperar partida | `overlay.html?player_id=1&preview=1` |

### Desarrollo local

```bash
npm start        # http://localhost:8899 (servidor estático sin dependencias)
npm start -- --port 3000
```

---

## Datos y crédito

- **Datos y análisis de partidas**: [AoE2 Companion](https://aoe2companion.com) (API pública).
- **Creado por** [EduardR10](https://www.youtube.com/@EduardR10) — [Ko-fi](https://ko-fi.com/V7V12KZ5U).
- El análisis encuentra patrones a partir de tus partidas reales (cada métrica muestra su tamaño de muestra: nada de humo).

---

*Herramienta gratuita para la comunidad de AoE2. No está afiliada a Microsoft ni a Age of Empires.*
