# binance-futures-lectura

Plugin (Agent Plugins 1.0) que envuelve la API **pública, sin clave, solo lectura** de Binance USDⓈ-M Futures
(`https://fapi.binance.com`) para leer posicionamiento de **BTCUSDT** y **ETHUSDT** antes de cada sesión.
Servidor MCP stdio de Node, **cero dependencias** (JSON-RPC 2.0 a mano + `fetch` global, Node ≥ 18).

## 1. Forma de los datos (primero el dominio, después el código)

Cada tool devuelve una forma tipada (`structuredContent`) y un texto corto en español derivado de ella.
El código (`server/domain.js`) convierte el JSON crudo de Binance a estas formas; nada más sale del servidor.

```
Simbolo      = "BTCUSDT" | "ETHUSDT"
Periodo      = "5m" | "15m" | "1h"
Lectura      = "sube" | "baja" | "neutro"
HoraART      = "YYYY-MM-DD HH:mm ART"            // UTC-3, sin horario de verano

Snapshot     = { simbolo, mark, funding, lecturaFunding, proximoFundingART, minutosAFunding, oi, oiUsd }
OiHistoria   = { simbolo, periodo, puntos, desde, hasta, oiInicial, oiFinal, cambioPct, lectura }
Posicion     = { cuentas: Ratio, top: Ratio }
Ratio        = { longPctInicial, longPctFinal, ratioInicial, ratioFinal, cambioPct, lectura }
Posicionamiento = { simbolo, periodo, puntos, desde, hasta, cuentas: Ratio, top: Ratio }
FlujoAgresor = { simbolo, periodo, puntos, desde, hasta, compras, ventas, ratio, ratioInicial, ratioFinal, cambioPct, lectura }
Muro         = { precio, cantidad, notionalUsd, distanciaPct }
Libro        = { simbolo, mid, rangoPct, bidTotal, askTotal, desbalancePct, lectura, medianaNivel, umbralMuro, bids: Muro[≤3], asks: Muro[≤3] }
Error        = texto en español con isError=true (símbolo inválido, parámetro inválido, geo-bloqueo 451/403, límite 429/418, timeout, HTTP != 200)
```

Notas:
- `funding` = `lastFundingRate` de `/fapi/v1/premiumIndex` en % (el vigente; Binance lo liquida cada 8 h).
- `oi` = contratos (BTC / ETH); `oiUsd` = `oi × mark`.
- Ventana de `posicionamiento` y `flujo_agresor`: últimos **12 puntos** del período (1 h para 5m, 3 h para 15m, 12 h para 1h).

## 2. Tools

| Tool | Parámetros | Endpoints |
|---|---|---|
| `snapshot` | `simbolo` | `/fapi/v1/premiumIndex`, `/fapi/v1/openInterest` |
| `oi_historia` | `simbolo`, `periodo` (5m\|15m\|1h), `cantidad` (1–500, default 12) | `/futures/data/openInterestHist` |
| `posicionamiento` | `simbolo`, `periodo` | `/futures/data/globalLongShortAccountRatio`, `/futures/data/topLongShortPositionRatio` |
| `flujo_agresor` | `simbolo`, `periodo` | `/futures/data/takerlongshortRatio` |
| `libro` | `simbolo` | `/fapi/v1/depth?limit=1000` |

`cantidad` > 500 se recorta a 500; < 1 o no entero → error. Binance guarda solo ~30 días de `/futures/data/*`.

## 3. Reglas (documentadas, fijas)

- **Umbral neutro**: `|Δ%| < 0.5` → `neutro`; `Δ ≥ +0.5` → `sube`; `Δ ≤ −0.5` → `baja`.
  - OI: Δ% entre primer y último punto (contratos).
  - Ratios long/short (cuentas, top traders): Δ% del ratio, **primer vs último punto**.
  - `flujo_agresor`: Δ% = `(Σcompras / Σventas − 1) × 100` sobre la ventana (equilibrio = ratio 1). Un solo punto de 5 m es muy ruidoso, por eso se agrega la ventana. `ratioInicial/ratioFinal` se informan como contexto.
  - Libro: `desbalancePct = (bidTotal / askTotal − 1) × 100` dentro del rango; sube = más bids.
  - Funding: `|funding| < 0.005 %` → neutro; ≥ → `sube` (longs pagan); ≤ → `baja` (shorts pagan).
- **Muro (libro)**: se toma `depth?limit=1000`, `mid = (mejor bid + mejor ask)/2`. Rango = ±1 % del mid **recortado a lo que alcanzan los 1000 niveles** (en BTC 1000 niveles suelen cubrir solo ~0.1–0.3 %; `rangoPct` informa el rango real usado, simétrico). Mediana = mediana del tamaño (cantidad) de los niveles dentro del rango, ambos lados. Muro = nivel con `cantidad ≥ 3 × mediana`. Se devuelven los **3 más grandes por lado** (por cantidad), con notional USD y distancia % al mid.
- **Horas**: todo en ART (UTC-3) fijo.
- **Símbolos**: solo BTCUSDT y ETHUSDT (se acepta minúscula y `BTC/USDT`); otros → `Símbolo no permitido: X. Usá BTCUSDT o ETHUSDT.`
- **Red**: timeout 8 s; HTTP 451/403 → mensaje de geo-bloqueo; 429/418 → límite de peticiones; otros → `Binance respondió HTTP N`.
- **Env**: `BINANCE_FAPI_BASE` cambia la base (default `https://fapi.binance.com`). Solo lectura: el servidor únicamente hace `GET` a rutas fijas de una lista blanca.

## 4. Estructura

```
plugin.json                       manifiesto Agent Plugins
mcp.json                          servidor stdio (node, cwd ${PLUGIN_ROOT})
skills/binance-futures-lectura/SKILL.md   cuándo llamar cada tool (sin datos)
server/index.js                   JSON-RPC 2.0 stdio (initialize, tools/list, tools/call, ping)
server/tools.js                   5 tools: validar → pedir → forma → texto
server/domain.js                  funciones puras: crudo → formas, umbrales, texto
server/binance.js                 GET con timeout, errores en español, lista blanca
test/                             fixtures reales grabados + pruebas offline + prueba stdio
```

## 5. Uso

Requisitos: Node ≥ 18. No necesita API key. El plugin arranca el servidor MCP `binance-futures-lectura` solo.

| Tool | Ejemplo de llamada | Para qué |
|---|---|---|
| `snapshot` | `{"simbolo":"BTCUSDT"}` | mark, funding, próximo funding (ART), OI actual |
| `oi_historia` | `{"simbolo":"BTCUSDT","periodo":"5m","cantidad":12}` | variación de OI en la ventana |
| `posicionamiento` | `{"simbolo":"ETHUSDT","periodo":"15m"}` | long/short de cuentas vs top traders |
| `flujo_agresor` | `{"simbolo":"BTCUSDT","periodo":"5m"}` | compras vs ventas a mercado |
| `libro` | `{"simbolo":"BTCUSDT"}` | muros grandes de bid/ask cerca del precio |

Respuesta: texto corto en español (una línea por métrica: número + cambio % + sube/baja/neutro) más `structuredContent` tipado.
Rutina pre-sesión: `snapshot` → `oi_historia` → `posicionamiento` → `flujo_agresor` → `libro`, para BTCUSDT y luego ETHUSDT.

## 6. Probar

```
node test/run.js            # offline: fixtures + servidor falso (incluye 451, 429, timeout)
node test/live.js           # stdio real contra fapi.binance.com, ambos símbolos, 5 tools
```

## 7. Instalación

- **Desde cursor.directory**: buscá `binance-futures-lectura` e instalalo desde ahí (enlaza a este repositorio).
- **Local (Cursor IDE)**: copiá o enlazá esta carpeta a `~/.cursor/plugins/local/binance-futures-lectura` y recargá la ventana:
  ```
  git clone https://github.com/corralesf1979-glitch/binance-futures-lectura ~/.cursor/plugins/local/binance-futures-lectura
  ```
- **Variable opcional**: `BINANCE_FAPI_BASE` si necesitás otra base (por ejemplo ante un bloqueo geográfico, HTTP 451/403).

## 8. Licencia

MIT © 2026 Fernando Corrales. Ver `LICENSE`. No afiliado a Binance.
