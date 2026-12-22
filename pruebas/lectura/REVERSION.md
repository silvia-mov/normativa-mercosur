# Reversión de la Fase 1A.2 (lectura integral)

Estado antes de la Fase 1A.2:

- Worker `communia-v2` en producción: versión `6a653bfb-2201-41c2-97e3-01a575304072` (17/12/2026, 100 % del tráfico).
- Página y datos: `main` en el commit `927bf56`.
- Direcciones de prueba del Worker (`previews_enabled`): desactivadas.

## Si la fase NO se fusiona

1. Producción no cambia: las versiones de prueba no reciben tráfico.
2. Volver a desactivar las direcciones de prueba: Cloudflare > Workers > communia-v2 > Settings > Domains & Routes >
   Preview URLs: desactivar (o API `POST /workers/scripts/communia-v2/subdomain` con `{"enabled": true, "previews_enabled": false}`).
3. Borrar el KV de resultados de prueba (`communia-prueba-resultados`) cuando ya no haga falta.

## Si se fusiona y hay que volver atrás

Orden recomendado para fusionar: primero el Worker (es compatible con la página anterior), después la página.

1. Worker: Cloudflare > Workers > communia-v2 > Deployments > versión `6a653bfb…` > Rollback
   (o API `POST /workers/scripts/communia-v2/deployments` con `{"strategy": "percentage", "versions": [{"version_id": "6a653bfb-2201-41c2-97e3-01a575304072", "percentage": 100}]}`).
2. Página y datos: `git revert -m 1 <commit de la fusión>` en `main` y `git push`. GitHub Pages vuelve a servir la página anterior.
3. Importante: la página nueva necesita el Worker nuevo para leer las normas completas. Si se revierte el Worker,
   revertir también la página (con el Worker anterior y la página nueva, el asistente vuelve a leer solo 30.000 caracteres por norma).
