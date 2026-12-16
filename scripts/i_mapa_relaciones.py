"""Mapa de relaciones entre normas del MERCOSUR (capa 1 del mapa de Commun[ia]).

Lee el texto en español de cada decisión, resolución y directiva y busca las referencias a otras normas
("VISTO: ... la Decisión CMC N° 10/92", "Derógase la Resolución GMC N° 35/92", "Modifícase el artículo 3 de la
Directiva CCM N° 5/23"...). Cada referencia se clasifica según la frase donde aparece:
  deroga, modifica, prorroga, reglamenta o cita (todo lo demás, sobre todo el VISTO).
Es automático (sin IA): sirve para orientar y para que el asistente lea la "familia" de cada norma, no reemplaza la
revisión de la vigencia oficial.
Salidas: docs/datos/relaciones.json (para la página y el asistente) y indices/relaciones_normas.csv + .xlsx.
Uso: python3 scripts/i_mapa_relaciones.py
"""
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
CARPETA = {"dec": "decisiones", "res": "resoluciones", "dir": "directivas"}
PREF = {"dec": "Dec. CMC", "res": "Res. GMC", "dir": "Dir. CCM"}

TIPO_PAL = r"(Decisi[oó]n(?:es)?|Resoluci[oó]n(?:es)?|Directivas?)"
ORG = r"(?:\s*(?:del?\s+)?(?:CMC|GMC|CCM|Consejo\s+del\s+Mercado\s+Com[uú]n|Grupo\s+Mercado\s+Com[uú]n|Comisi[oó]n\s+de\s+Comercio(?:\s+del\s+MERCOSUR)?))?"
NRO = r"\s*(?:N\s*[°º.o]*\s*s?\.?\s*)?"
LISTA = r"((?:\d{1,3}\s*/\s*\d{2,4}(?:\s*(?:,|y|e|;)\s*(?:N\s*[°º.o]*\s*)?(?=\d))?)+)"
REF = re.compile(TIPO_PAL + ORG + NRO + LISTA, re.I)
REF_COD = re.compile(r"\b(CMC\s*/\s*DEC|GMC\s*/\s*RES|CCM\s*/\s*DIR)\s*\.?\s*N\s*[°º.o]*\s*(\d{1,3})\s*/\s*(\d{2,4})", re.I)
NUM = re.compile(r"(\d{1,3})\s*/\s*(\d{2,4})")
CLASES = [("deroga", re.compile(r"der[oó]g|d[eé]j(?:ase|anse|ar)\s+sin\s+efecto|sin\s+efecto", re.I)),
          ("modifica", re.compile(r"modif[ií]c(?:ase|anse|a\b|ar\b|ó\b|aci[oó]n)|sustit[uú]y|reempl[aá]z|incorp[oó]rase\s+(?:al|a\s+la|el)|agr[eé]gase|apru[eé]base\s+la\s+modificaci", re.I)),
          ("prorroga", re.compile(r"prorr[oó]g|pr[oó]rroga|ext[ií]ende(?:se)?\s+(?:el\s+)?plazo", re.I)),
          ("reglamenta", re.compile(r"reglam[eé]nt", re.I))]


def anio4(a):
    a = int(a)
    return a if a > 99 else (2000 + a if a <= 30 else 1900 + a)


def tipo_de(palabra):
    p = palabra.lower()
    return "dec" if p.startswith("decis") or p.startswith("cmc") else "res" if p.startswith("resol") or p.startswith("gmc") else "dir"


def codigo(t, num, anio):
    return f"{PREF[t]} {int(num):02d}/{anio % 100:02d}"


def textos():
    """(código, ruta del texto principal en español)."""
    cat = json.load(open(RAIZ / "docs/datos/catalogo.json", encoding="utf-8"))
    filas = list(csv.DictReader(open(RAIZ / "indice_decisiones.csv", encoding="utf-8-sig")))
    por = defaultdict(list)
    for r in filas:
        if r["TIPO"] in ("texto", "fe-de-erratas") and r["IDIOMA"] == "ES" and r["TEXTO"]:
            por[(int(r["AÑO"]), int(r["NUMERO"]))].append(r)
    for (anio, num), rs in por.items():
        r = sorted(rs, key=lambda x: (x["TIPO"] != "fe-de-erratas", -int(x["CARACTERES"] or 0)))[0]
        yield codigo("dec", num, anio), RAIZ / r["TEXTO"]
    for t in ("res", "dir"):
        for x in cat[t]:
            yield codigo(t, x[1], x[0]), RAIZ / CARPETA[t] / str(x[0]) / x[3]


def clase(frase, pos):
    """Relación de una referencia: la palabra clave (deroga, modifica…) más cercana ANTES de la referencia en la frase."""
    mejor, donde = "cita", -1
    for nombre, rx in CLASES:
        for m in rx.finditer(frase[:pos]):
            if m.start() > donde:
                mejor, donde = nombre, m.start()
    return mejor


def main():
    existentes = {}
    for a in ("fragmentos.json", "fragmentos_res.json", "fragmentos_dir.json"):
        for n in json.load(open(RAIZ / "docs/datos" / a, encoding="utf-8"))["normas"]:
            existentes[n[0]] = n[1]
    aristas = {}
    for cod, ruta in textos():
        if not ruta.exists():
            continue
        cuerpo = ruta.read_text(encoding="utf-8", errors="ignore").split("-" * 70, 1)[-1]
        cuerpo = re.sub(r"\s+", " ", cuerpo)
        # frases: cortes en punto, punto y coma o comienzo de artículo
        for frase in re.split(r"(?<=[.;:])\s+(?=[A-ZÁÉÍÓÚ\"“])|(?=Art(?:ículo|\.)\s*\d+)", cuerpo):
            refs = [(tipo_de(m.group(1)), n, a, m.start()) for m in REF.finditer(frase) for n, a in NUM.findall(m.group(2))]
            refs += [(tipo_de(m.group(1)), m.group(2), m.group(3), m.start()) for m in REF_COD.finditer(frase)]
            for t, n, a, pos in refs:
                c = clase(frase, pos)
                destino = codigo(t, n, anio4(a))
                if destino == cod or destino not in existentes:
                    continue
                k = (cod, destino)
                orden = ["cita", "reglamenta", "prorroga", "modifica", "deroga"]   # se queda con la relación más fuerte
                if k not in aristas or orden.index(c) > orden.index(aristas[k]):
                    aristas[k] = c
    # Relaciones de los tratados de la carpeta tratados/ (no salen del texto de las decisiones)
    MANUAL = {("Protocolo de Olivos", "Dec. CMC 01/91"): "deroga",          # art. 55.1 (Protocolo de Brasilia)
              ("Protocolo de Olivos", "Dec. CMC 17/98"): "deroga",          # art. 55.1 (Reglamento de Brasilia)
              ("Protocolo Modificatorio de Olivos", "Protocolo de Olivos"): "modifica",   # arts. 18, 20 y 43
              ("Dec. CMC 37/03", "Protocolo de Olivos"): "reglamenta",
              ("Dec. CMC 05/22", "Protocolo de Olivos"): "reglamenta"}
    aristas.update(MANUAL)
    # JSON compacto: por norma, lo que hace y lo que le hacen
    mapa = defaultdict(lambda: {"sale": [], "entra": []})
    for (o, d), c in sorted(aristas.items()):
        mapa[o]["sale"].append([d, c])
        mapa[d]["entra"].append([o, c])
    json.dump(mapa, open(RAIZ / "docs/datos/relaciones.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    df = pd.DataFrame([{"NORMA": o, "TITULO_NORMA": existentes.get(o, ""), "RELACION": c, "NORMA_REFERIDA": d,
                        "TITULO_REFERIDA": existentes[d]} for (o, d), c in sorted(aristas.items())])
    df.to_csv(RAIZ / "indices/relaciones_normas.csv", index=False, encoding="utf-8-sig")
    df.to_excel(RAIZ / "indices/relaciones_normas.xlsx", index=False, sheet_name="Relaciones")
    print(f"{len(aristas)} relaciones entre {len(mapa)} normas")
    print(df["RELACION"].value_counts().to_string())


if __name__ == "__main__":
    main()
