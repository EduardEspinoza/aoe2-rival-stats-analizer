# AoE2 Rival Stats Analyzer

**Asistente de decisiones para Age of Empires II 1v1.** Analiza tu historial y el de tu rival (API pública de AoE2 Companion) para responder una sola pregunta: *¿cómo le gano a este jugador?*

Funciona 100% en tu navegador. Sin backend, sin instalar nada.

---

## ¿Qué hace?

### 1. Dashboard — dos caras: Overview y análisis técnico
Abre `index.html?player_id=PROFILE_ID` y elige entre dos vistas (se recuerda en la URL con `?view=detail`):

- **Overview (resumen de scouting en ~10 s)**:
  - Tira superior: winrate, apertura principal y estabilidad, composición del ejército, tiempos de edad, EAPM (victorias vs derrotas) y % de civ aleatoria.
  - Paneles de patrones: aperturas con WR y muestra, ejército (categorías + unidades más producidas), ritmo (tus tiempos vs los del rival + breakpoints donde ganar cambia) y economía (2º/3º TC, Carretilla, Carro de mano).
  - **APM por tipo (EAPGM, estilo CaptureAge)**: eco vs militar vs total, pico por minuto y comparación victorias/derrotas (marcado como *estimado* cuando reparte tu APM real por proporción de comandos).
  - **TC inactivo (Idle TC, estilo CaptureAge)**: tiempo sin ningún TC produciendo (total y primeros 15 min), mediana por edad (Oscura/Feudal/Castillo/Imperial) y comparación victorias vs derrotas.
  - **Firma victorias–derrotas**: qué cambia entre ganar y perder (duración, aldeanos/militares al llegar a Castle, EAPM, APM eco/militar, TC inactivo, presión temprana, tiempos de edad) con la muestra de partidas.
  - **Cómo atacarlo**: debilidades accionables solo si tienen muestra suficiente (apertura rival, unidad débil, timing lento, civ).
- **Análisis técnico** (pestañas): aperturas (incluye matrices apertura × mapa y apertura × apertura del rival), unidades (incluye unidades por edad), economía (incluye build order: primeros edificios y tecnologías en victorias/derrotas/rival), techs, **Curvas** (EAPM, recursos y objetos minuto a minuto: victorias vs derrotas vs rival), **Patrones** (breakpoints, tramos de tiempo a Feudal, orden de avance vs rival, consistencia de tiempos, factores determinantes con tamaño de efecto) y resultados por apertura del rival / dependencia de civ, matchups e historial.

Todo se calcula desde las partidas reales y **oculta lo que tiene poca muestra** (cada métrica muestra sus partidas `g`).

### 2. Overlay de stream (`overlay.html`)
Pensado como **Browser Source de OBS** durante tus partidas:

- Tarjetas cortas y legibles que van apareciendo **durante los primeros 5 minutos** (1 cada 30s): winrate inicial, apertura esperada de tu rival, su ritmo, su civ, dónde falla, su unidad peligrosa, cómo pierde.
- Métricas CaptureAge en las tarjetas: **APM efectiva** con reparto eco/militar y pico (marcado como estimado si aplica), **TC inactivo** de ambos jugadores (con comparación victorias/derrotas y aviso de aproximado) y **punto de quiebre de tiempos** del rival (a partir de qué tiempo de Castle su WR se desploma).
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
