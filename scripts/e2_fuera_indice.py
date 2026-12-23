"""Archivos de cada decisión que NO entran en el índice del buscador (anexos, planillas, otras versiones o idiomas).

El índice (scripts/e_datos_web.py) toma un solo archivo por decisión: el texto o fe de erratas en español más largo. Hasta
indexar todos los anexos, este script lista los demás archivos con texto para que la página y el asistente avisen que la
norma tiene contenido fuera del índice y no presenten una lista como exhaustiva. Salida: docs/datos/fuera_indice.json
{codigo: [[ruta, tipo, idioma, caracteres], ...]}. Correr después de e_datos_web.py.
"""
import csv, json
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
filas = list(csv.DictReader(open(RAIZ / "indice_decisiones.csv", encoding="utf-8-sig")))
por_dec = defaultdict(list)
for r in filas:
    if r["TEXTO"] and r["TIPO"] != "duplicado" and r["AÑO"] and r["NUMERO"]:
        por_dec[(int(r["AÑO"]), int(r["NUMERO"]))].append(r)
salida = {}
for (anio, num), rs in sorted(por_dec.items()):
    es = [r for r in rs if r["TIPO"] in ("texto", "fe-de-erratas") and r["IDIOMA"] == "ES"]
    if not es:
        continue
    elegido = sorted(es, key=lambda x: (x["TIPO"] != "fe-de-erratas", -int(x["CARACTERES"])))[0]["TEXTO"]   # igual que e_datos_web.py
    otros = [[r["TEXTO"], r["TIPO"], r["IDIOMA"] or "?", int(r["CARACTERES"] or 0)] for r in rs if r["TEXTO"] != elegido]
    if otros:
        salida[f"Dec. CMC {num:02d}/{str(anio)[2:]}"] = otros
(RAIZ / "docs" / "datos" / "fuera_indice.json").write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(salida), "decisiones con archivos fuera del índice;", sum(len(v) for v in salida.values()), "archivos")
