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
# Tratados que se citan por su nombre (no tienen número). El Modificatorio va primero para no confundirlo con Olivos.
TRATADOS = [("Protocolo Modificatorio de Olivos", re.compile(r"Protocolo\s+Modificatorio\s+del?\s+Protocolo\s+de\s+Olivos", re.I)),
            ("Protocolo de Olivos", re.compile(r"Protocolo\s+de\s+Olivos", re.I)),
            ("Protocolo de Ouro Preto", re.compile(r"Protocolo\s+(?:Adicional\s+al\s+Tratado\s+de\s+Asunci[oó]n\s+sobre\s+la\s+Estructura\s+Institucional\s+del\s+MERCOSUR\s*[-–(]?\s*)?de\s+Ouro\s+Preto", re.I)),
            ("Protocolo de Brasilia", re.compile(r"Protocolo\s+de\s+Brasilia(?:\s+para\s+la\s+Soluci[oó]n\s+de\s+Controversias)?", re.I)),
            ("Tratado de Asunción", re.compile(r"Tratado\s+de\s+Asunci[oó]n", re.I))]
REGL_TRAT = re.compile(r"reglament(?:a|ar|ase|an|aci[oó]n)\b|reglamento\s+del?\s+(?:art[ií]culo|cap[ií]tulo|protocolo|tratado)", re.I)
TRAT_NOMBRES = {"Tratado de Asunción", "Protocolo de Ouro Preto", "Protocolo de Olivos", "Protocolo de Brasilia", "Protocolo Modificatorio de Olivos"}
RUTA_URL = re.compile(r"^https://github\.com/silvia-mov/normativa-mercosur/blob/main/")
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
    # tratados (fragmentos.json, etiqueta "trat") y documentos del TPR
    for a in ("fragmentos.json", "fragmentos_tpr.json"):
        for n in json.load(open(RAIZ / "docs/datos" / a, encoding="utf-8"))["normas"]:
            if n[4] in ("trat", "tpr"):
                yield n[0], RAIZ / RUTA_URL.sub("", n[3])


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
    for a in ("fragmentos.json", "fragmentos_res.json", "fragmentos_dir.json", "fragmentos_tpr.json"):
        for n in json.load(open(RAIZ / "docs/datos" / a, encoding="utf-8"))["normas"]:
            existentes[n[0]] = n[1]
    aristas = {}
    normas_comunes = {k for k in existentes if k.startswith(("Dec. CMC", "Res. GMC", "Dir. CCM"))}
    for cod, ruta in textos():
        if not ruta.exists():
            continue
        cuerpo = ruta.read_text(encoding="utf-8", errors="ignore").split("-" * 70, 1)[-1]
        cuerpo = re.sub(r"\s+", " ", cuerpo)
        # frases: cortes en punto, punto y coma o comienzo de artículo
        for frase in re.split(r"(?<=[.;:])\s+(?=[A-ZÁÉÍÓÚ\"“])|(?=Art(?:ículo|\.)\s*\d+)", cuerpo):
            refs = [(tipo_de(m.group(1)), n, a, m.start()) for m in REF.finditer(frase) for n, a in NUM.findall(m.group(2))]
            refs += [(tipo_de(m.group(1)), m.group(2), m.group(3), m.start()) for m in REF_COD.finditer(frase)]
            # tratados por su nombre: se usa el primero que coincide en cada lugar (Modificatorio antes que Olivos)
            ocupado = []
            for nombre, rx in TRATADOS:
                for m in rx.finditer(frase):
                    if any(a <= m.start() < b for a, b in ocupado):
                        continue
                    ocupado.append((m.start(), m.end()))
                    refs.append(("trat", nombre, None, m.start()))
            for t, n, a, pos in refs:
                if t == "trat":
                    # Para los tratados se mira solo lo que está justo antes (80 caracteres): una decisión no deroga ni
                    # modifica un tratado (solo otro tratado), y "Reglamento Técnico" no es reglamentar el tratado.
                    previo = frase[max(0, pos - 80):pos]
                    c = "reglamenta" if REGL_TRAT.search(previo) and not re.search(r"Partes\s+del?\s*$", previo, re.I) else "cita"
                    if cod in TRAT_NOMBRES:
                        c = clase(previo, len(previo))
                else:
                    c = clase(frase, pos)
                if cod not in normas_comunes and cod not in TRAT_NOMBRES:
                    c = "cita"          # un laudo u opinión del TPR no deroga ni reglamenta normas: solo las cita
                destino = n if t == "trat" else codigo(t, n, anio4(a))
                # Casi todas las normas nombran los tratados en el VISTO: esas citas no se guardan (solo deroga/modifica/
                # prorroga/reglamenta), salvo cuando quien cita es un laudo u otro documento del TPR
                if t == "trat" and c == "cita" and cod in normas_comunes:
                    continue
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
              ("Dec. CMC 05/22", "Protocolo de Olivos"): "reglamenta",
              ("Protocolo de Olivos", "Protocolo de Brasilia"): "deroga",          # art. 55.1
              ("Protocolo de Ouro Preto", "Tratado de Asunción"): "reglamenta"}     # protocolo adicional (estructura institucional)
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
