# Tarea programada de Cowork (en la PC de Silvia): normas nuevas del MERCOSUR, una vez por mes

Frecuencia sugerida: el día 2 de cada mes, 10:00.

Texto para pegar en Cowork:

> Bajá las normas nuevas del MERCOSUR desde el buscador oficial (normas.mercosur.int), como hiciste antes
> (POST /public/normativas/list y /version/lastfiles; los archivos en /simfiles/).
> 1. Tipos: Decisiones CMC, Resoluciones GMC y Directivas CCM. Bajá todas las normas con fecha posterior a la última
>    que ya tenemos. Para saber cuál es, leé https://silvia-mov.github.io/normativa-mercosur/datos/meta.json
>    (campo "ultima_fecha") y revisá también si faltan números anteriores de 2026 (por ejemplo, Decisiones CMC 11 a 19/2026).
> 2. De cada norma, bajá la versión en español (si no hay, la de portugués) y sus anexos. No cambies los nombres originales.
> 3. Armá una planilla listado.csv con: tipo, número/año, fecha, título, nombre de cada archivo.
> 4. Guardá todo en Documentos\normas_mercosur\mensual\normas_AAAA-MM.zip (AAAA-MM = mes en que corrés la tarea).
> 5. Abrí https://github.com/silvia-mov/normativa-mercosur/releases/tag/normas_nuevas, tocá "Edit" y subí el zip
>    (si la release no existe, creala con ese nombre de etiqueta).
> No entres a sitios que pidan resolver captchas ni uses trucos para saltar protecciones: si el sitio no deja bajar algo, anotalo
> en listado.csv con la palabra FALTA.

Después, la tarea de Claude en la nube (día 3 de cada mes) toma el zip de la release, pasa los textos a .txt,
actualiza índices, buscador de Commun[ia], mapa de relaciones y descargas (CSV + Excel), y publica.
