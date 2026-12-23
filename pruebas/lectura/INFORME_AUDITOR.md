# Fase 1A.2 — Informe para revisión del auditor (23/12/2026)

Rama `revision/fase1a2-lectura-integral`. **No fusionada, no desplegada, sin tráfico asignado.** Producción sigue en la versión
`6a653bfb-2201-41c2-97e3-01a575304072` de communia-v2 (100 %). No se modificaron textos jurídicos, vigencias ni controles de acceso.

## 1. Commits (en orden)

| Commit | Contenido |
|---|---|
| 952fa65 | Base Fase 1A.2 (índice completo por secciones, lectura integral, página). |
| 4ea37d4 | Límite de 50 pedidos por consulta de Cloudflare (descargas priorizadas; reintentos y proveedores dentro del presupuesto; registro técnico sin la pregunta). Commit separado, como se pidió. |
| 2522708 | Verificación de versión (posiciones descartadas y «VERSIÓN NO VERIFICADA» si el texto no coincide), conteo por rangos únicos y por archivo (seleccionados / enviados / procesados), aviso de índice incompleto con «Reintentar» en `docs/index.html`, modo de prueba aislado (solo con `PRUEBA=1`), pruebas nuevas. |
| 36c0620 | Pedidos reservados para enlazar y responder; sin doble conteo de llamadas; motivo «límite de pedidos» tras reintentos. |
| 03fa083 | Hallazgos de la prueba real: memoria (6 descargas a la vez, solo se guardan los bloques elegidos); elección de bloques (códigos tipo «Set/94», frases citadas, bloques que reúnen todos los términos); aviso documental también cuando no hay datos. |

Las correcciones documentales 1996–2000 (manifest de 21 TXT y fase2_1996-2000.zip) se recibieron y **no se aplicaron**: el ZIP no se abrió. Quedan pendientes hasta cerrar la validación técnica.

## 2. Pruebas simuladas (locales, sin IA real)

- `pruebas/lectura/probar_lectura.mjs`: **55 de 55 OK** (salida en `pruebas/lectura/resultado.txt`). Incluyen las 33 pruebas originales y:
  versión: caché vieja (se recupera → verificada), cambio persistente (no verificada, posiciones descartadas, aviso, `no_verificadas`),
  cambio durante la consulta; archivos de la misma norma separados por ruta y versión (06/10 texto y anexo); tope de 24 llamadas;
  tope de 600.000 caracteres con pregunta exhaustiva que lo supera (avisa lista incompleta); cifras de interfaz = cifras del agente;
  reintento con otro proveedor sin inflar conteos; artículo al final de una norma de más de 30.000 caracteres (29/00 art. 137, 70/00
  9613.90.00(4) y nota (4)); límite de 50 pedidos con 160 candidatas, fallas de proveedor y descarga repetida (≤ 50, responde); lectura
  que agota el presupuesto (≤ 50, la respuesta igual se genera y avisa cobertura parcial con motivo); como mucho 6 descargas a la vez;
  compatibilidad con la página anterior (texto sin versión → responde, `verificada: null`).
- `pruebas/lectura/pagina/probar_indice_incompleto.js` (Playwright): **9 de 9 OK** — archivo `fragmentos_resto.json` lento, caído y
  recuperación con «Reintentar»; durante la carga la consulta envía `indice_incompleto: true` y la respuesta lo dice; sin fragmentos duplicados.
- `pruebas/probar_buscador.js`: **35 de 37** (igual que antes del cambio). Los 2 casos fallidos:
  - **Caso 3 (normas de creación del FOCEM)**: 18/05, 01/10 y 45/04 quedan en los puestos 14, 19 y 22 de las decisiones porque los
    presupuestos anuales del FOCEM nombran «FOCEM» más veces. Están entre las 25 candidatas que la página envía al asistente.
  - **Caso 40 (06/10, rutas de Paraguay)**: el texto principal dice «pavimentación… tramo Concepción–Puerto Vallemí» y no «ruta»;
    «rutas» y «Paraguay» están en `DEC_006-2010_ES_anexo-2.txt`, que no se indexa (el índice toma un archivo por decisión).
  - Conclusión: vocabulario y anexos no indexados, no una regresión.

## 3. Pruebas reales en Cloudflare (IA real)

Versión de prueba dentro de communia-v2 (como se pidió): **sin tráfico**, **sin el KV CONTADOR** (no gasta cupo), con las claves
existentes heredadas (DeepSeek, Gemini). Sirve la página del commit indicado en `/prueba/...` y guarda resultados en un KV propio
(`communia-prueba-resultados`). Página de ejecución: `pruebas/lectura/cloudflare/correr.html` (abierta por Silvia en su teléfono).

### Corrida 1 — versión 34 (commit 36c0620), 23/12 09:32 UTC

- 01/92 (dos preguntas), 02/94, 03/94 y 16/94: estado 200.
- 25/94: «No encontré…» **sin** el aviso de que el Código Aduanero no está cargado (corregido en 03fa083).
- 19/94, 29/00 y 70/00: **error 503 en 8 s**. Las métricas de Cloudflare marcan `exceededResources` (3 consultas, uso de CPU/memoria
  por descargar las 32 normas a la vez; P99 de CPU de 200–585 ms en las que sí terminaron). Corregido en 03fa083.

### Corrida 2 — versión 35 (commit 03fa083), 23/12 09:52 UTC: **9 de 9 con estado 200**

En todas: respondió DeepSeek (`deepseek-flash`) en lectura, enlace y respuesta; sin saltos de proveedor; 32 descargas; 4 llamadas de
lectura; **36 pedidos** (límite 50); versión leída = versión del índice (verificada) en la norma consultada. Costo: no disponible
desde aquí (el panel de DeepSeek lo muestra; son 6 llamadas por consulta).

| # | Consulta literal | Norma (versión) · cobertura | Resultado | Ubicación verificable en el TXT |
|---|---|---|---|---|
| 1 | ¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»? | 01/92 (3c172e0cace0) · 62,1 %, 9/14 bloques | Cita SGT 11, 5.2, Jun/93. **No menciona** la fila «5.2 Identificación de asimetrías \| Set/94». Avisa lectura parcial. | líneas 869 (Jun/93) y 949 (Set/94) |
| 2 | ¿Qué plazo indica la Dec. CMC 01/92 con la fecha Set/94 para la identificación de asimetrías? | 01/92 · 60,6 %, 8/14 | Dice que en lo leído **no consta**; avisa que no puede afirmar que no exista. **Incompleta**: la fila existe (línea 949). | línea 949 |
| 3 | ¿Qué dice la Dec. CMC 02/94 sobre NL/VL826? | 02/94 (23be80aa68a7) · 9,4 % | Correcta: ejemplo «4HW/y136/ S/92 NL/VL826» de la tabla de marcado; NL = Estado, VL826 = fabricante (8.15.4); avisa figuras faltantes. | línea 2990 |
| 4 | ¿Qué restricciones establece la Dec. CMC 03/94 para las posiciones 9701 a 9705? | 03/94 (bd9918f5b064) · 20,6 % | Brasil, Anexo II, medidas 12, 13 y 52 (permisos previos). En la corrida 1 también mencionó la medida 15 del Anexo I: la respuesta varía entre corridas. | Anexo II, Brasil |
| 5 | ¿Qué dispone el ARTICULO 84 de la Dec. CMC 16/94? | 16/94 (90741818cf46) · 93 % | Correcta, con cita textual; avisa que el formulario posterior es una imagen no transcripta. | línea 609 |
| 6 | ¿Cuál es el contenido del artículo 185 del Código Aduanero aprobado por la Dec. CMC 25/94? | 25/94 (c75033e59991) · 100 % (834 caracteres) | «No encontré…» + **aviso**: el Código Aduanero (anexo) no está cargado. No inventa el artículo. | faltante documental |
| 7 | ¿Qué posiciones de azúcar comprende la Dec. CMC 19/94? | 19/94 (9f54e5814028) · 100 % | Correcta: 1701.11.01, 1701.12.00, 1701.91.00, 1701.99.00 (art. 4 y Anexo). | líneas 50–53 |
| 8 | ¿Qué establece el artículo 137 de la Dec. CMC 29/00? | 29/00 (5d78a92184af) · 20,7 % | Correcta (art. 137 estaba entre los bloques leídos). | línea 947 |
| 9 | ¿Qué dice la Dec. CMC 70/00 sobre el código 9613.90.00(4) y su nota (4)? | 70/00 (b9d4cc27407e) · 34,6 % | Correcta: Apéndice I, Lista 2, «-Partes», nota (4) sobre cuotas de Uruguay. | líneas 2313 y 2322 |

## 4. Hallazgos y limitaciones

1. **01/92 (casos 1 y 2)**: en la simulación con la misma pregunta, búsquedas y pasajes que mandó la página, el bloque con la línea 949
   **sí se selecciona** (prueba 4j). La omisión parece del agente lector (DeepSeek), no de la selección. Además, el TXT de la 01/92 tiene
   **dos tablas del SGT Nº 11** (cerca de la línea 869, con Jun/93, y cerca de la 949, con Set/94 y «CIGIENE EN EL TRABAJO»): conviene
   revisar a mano si la segunda tabla pertenece a la 01/92 o a otra norma (01/93 o 09/93). No se modificó el texto.
2. **Recursos de Cloudflare**: con la corrección, 9 de 9 terminaron; el plan gratuito sigue siendo un límite a vigilar
   (normas muy largas entre las candidatas). El registro técnico está en `console.log` (sin la pregunta).
3. **Anexos no indexados**: el índice usa un solo archivo por decisión (06/10 anexo-2, 56/00 anexos, etc.). Hallazgo previo, para Fase 2.
4. **70/00**: la cadena «7dichos» de la nota (4) ya está en el documento original aportado (corrección del auditor, 23/12): no se corrige ni se clasifica como error de OCR.
5. **Variación entre corridas** (caso 4): la misma pregunta dio respuestas con distinto detalle.
6. Lectura parcial: en preguntas puntuales cada norma se lee hasta 30.000 caracteres elegidos; las respuestas lo avisan con el %.

## 5. Compatibilidad y reversión

- Página anterior + Worker nuevo: compatible (prueba 4i). Página nueva + Worker anterior: el asistente vuelve a leer solo 30.000
  caracteres → **fusionar primero el Worker y después la página**.
- Reversión: ver `pruebas/lectura/REVERSION.md` (redesplegar `6a653bfb…` y `git revert` de la fusión).
- Estado de Cloudflare a limpiar después de la revisión: versiones de prueba 33, 34 y 35 (no desplegadas), `previews_enabled: true`
  (activado para estas pruebas) y el KV `communia-prueba-resultados`.

## 6. Esperando decisión

No se fusiona ni se despliega hasta la autorización expresa.
