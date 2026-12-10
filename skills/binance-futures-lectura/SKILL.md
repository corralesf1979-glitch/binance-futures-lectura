---
name: binance-futures-lectura
description: Lectura previa a la sesión del posicionamiento en Binance Futures (BTCUSDT/ETHUSDT) — funding, open interest, long/short, flujo agresor y muros del libro. Usar antes de operar o de armar un plan de sesión, liquidaciones o ballenas.
---

# Lectura pre-sesión de Binance Futures

Solo BTCUSDT y ETHUSDT. Solo lectura. Las tools devuelven datos en vivo: **no copies cifras a memoria ni a este archivo**; llamalas cada vez.

## Cuándo llamar cada tool

1. `snapshot(simbolo)` — siempre primero: precio mark, funding y hora del próximo funding (ART), OI actual. Úsalo para ubicar el contexto y saber si falta poco para el funding.
2. `oi_historia(simbolo, periodo, cantidad)` — para saber si entra o sale dinero: OI subiendo con precio subiendo = entrada de longs; OI subiendo con precio bajando = entrada de shorts; OI cayendo = cierre de posiciones. Default 1 h de 5m (12 puntos); `1h` con 24 para el día.
3. `posicionamiento(simbolo, periodo)` — long/short de cuentas (retail) vs top traders por posición. Divergencia entre ambos = señal de crowding contra el retail.
4. `flujo_agresor(simbolo, periodo)` — quién empuja a mercado (compras vs ventas). Confirma o desmiente el movimiento del OI.
5. `libro(simbolo)` — muros grandes de bid/ask cerca del precio; útil para CAPI LIQUIDEZ al contrastar con zonas de liquidación.

## Rutina pre-sesión sugerida

`snapshot` → `oi_historia` (5m×12 y 1h×24) → `posicionamiento` (15m) → `flujo_agresor` (5m) → `libro`, para BTCUSDT y luego ETHUSDT.

## Cómo informar

Una línea por métrica: número + cambio % + una palabra (sube/baja/neutro). Neutro = |Δ| < 0.5 %. No pegues tablas largas. Si una tool devuelve error (por ejemplo geo-bloqueo 451/403 o timeout), decilo tal cual y no inventes datos.
