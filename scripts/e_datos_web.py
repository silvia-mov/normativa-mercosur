"""
Arma los datos del buscador y del asistente de la página web (docs/datos/).

Usa los textos en español y, cuando una norma solo tiene texto oficial en portugués (también idioma oficial del
MERCOSUR), ese texto, marcado en el título:
  - Decisiones CMC: el texto principal (la fe de erratas si existe, porque es la versión vigente),
    según indice_decisiones.csv.
  - Resoluciones GMC y Directivas CCM: el texto de cada norma, según indices/indice_normativa_mercosur.csv
    (se dejan afuera los que el control marcó como texto de otra norma).
Corta cada texto en fragmentos de ~1.200 caracteres y guarda, por norma: código, título, año, enlace,
tipo (dec, res, dir) y vigencia (solo Resoluciones y Directivas). Un archivo por tipo, para que la página
cargue primero las decisiones y sume las demás en segundo plano:
  docs/datos/fragmentos.json (decisiones), fragmentos_res.json, fragmentos_dir.json
Uso: python3 scripts/e_datos_web.py
"""
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
BASE_URL = "https://github.com/silvia-mov/normativa-mercosur/blob/main/"
TOPE = {"dec": 60_000, "res": 20_000, "dir": 15_000, "tpr": 120_000}   # los textos larguísimos son listas y tablas; se recortan
LARGO = 1200
SIGLA = {"Resolución GMC": ("res", "Res. GMC"), "Directiva CCM": ("dir", "Dir. CCM")}


def limpiar(texto, tope):
    texto = texto.split("-" * 70, 1)[-1]                       # sin la cabecera
    texto = re.sub(r"\[página \d+\]", " ", texto)
    texto = re.sub(r"[ \t]+", " ", texto)
    return re.sub(r"\n\s*\n+", "\n", texto).strip()[:tope]


datos = {t: {"normas": [], "fragmentos": []} for t in ("dec", "res", "dir", "tpr")}
RECORTADAS = {"dec": 0, "res": 0, "dir": 0, "tpr": 0}


def agregar(codigo, titulo, anio, ruta, tipo, vig="", etiqueta=None):
    completo = limpiar((RAIZ / ruta).read_text(encoding="utf-8"), 10**9)
    texto = completo[:TOPE[tipo]]
    if len(completo) > len(texto):                              # se avisa que el texto sigue en la norma completa
        texto += "\n[… texto recortado: el resto está en la norma completa]"
        RECORTADAS[tipo] += 1
    normas, fragmentos = datos[tipo]["normas"], datos[tipo]["fragmentos"]
    normas.append([codigo, titulo, anio, BASE_URL + ruta, etiqueta or tipo, vig])
    actual = ""
    for p in texto.split("\n"):
        if len(actual) + len(p) > LARGO and actual:
            fragmentos.append([len(normas) - 1, actual.strip()])
            actual = ""
        actual += p + "\n"
    if actual.strip():
        fragmentos.append([len(normas) - 1, actual.strip()])


# Decisiones CMC
filas = list(csv.DictReader(open(RAIZ / "indice_decisiones.csv", encoding="utf-8-sig")))
por_dec = defaultdict(list)
for r in filas:
    if r["TIPO"] in ("texto", "fe-de-erratas") and r["IDIOMA"] == "ES" and r["TEXTO"]:
        por_dec[(int(r["AÑO"]), int(r["NUMERO"]))].append(r)
for (anio, num), rs in sorted(por_dec.items()):
    r = sorted(rs, key=lambda x: (x["TIPO"] != "fe-de-erratas", -int(x["CARACTERES"])))[0]
    titulo = re.sub(r"\s*\(título del nombre del archivo\)", "", r["TITULO"]).strip().strip("'\" ")
    agregar(f"Dec. CMC {num:02d}/{str(anio)[2:]}", titulo, anio, r["TEXTO"], "dec")

# Tratados y protocolos (no son decisiones; van en el mismo archivo para buscarlos juntos)
TRATADOS = [("Protocolo de Olivos", "PROTOCOLO DE OLIVOS PARA LA SOLUCIÓN DE CONTROVERSIAS EN EL MERCOSUR (deroga el Protocolo de Brasilia)",
             2002, "tratados/2002/protocolo_de_olivos.txt", "Vigente"),
            ("Protocolo Modificatorio de Olivos", "PROTOCOLO MODIFICATORIO DEL PROTOCOLO DE OLIVOS PARA LA SOLUCIÓN DE CONTROVERSIAS EN EL MERCOSUR",
             2007, "tratados/2007/protocolo_modificatorio_de_olivos.txt", "Vigente"),
            ("Tratado de Asunción", "TRATADO PARA LA CONSTITUCIÓN DE UN MERCADO COMÚN (TRATADO DE ASUNCIÓN) Y SUS ANEXOS",
             1991, "tratados/1991/tratado_de_asuncion.txt", "Vigente"),
            ("Protocolo de Ouro Preto", "PROTOCOLO ADICIONAL AL TRATADO DE ASUNCIÓN SOBRE LA ESTRUCTURA INSTITUCIONAL DEL MERCOSUR (PROTOCOLO DE OURO PRETO)",
             1994, "tratados/1994/protocolo_de_ouro_preto.txt", "Vigente"),
            ("Protocolo de Brasilia", "PROTOCOLO DE BRASILIA PARA LA SOLUCIÓN DE CONTROVERSIAS (derogado por el Protocolo de Olivos)",
             1991, "tratados/1991/protocolo_de_brasilia.txt", "Derogada")]
for cod, tit, anio, ruta, vig in TRATADOS:
    agregar(cod, tit, anio, ruta, "dec", vig, etiqueta="trat")

# Resoluciones GMC y Directivas CCM
for r in csv.DictReader(open(RAIZ / "indices" / "indice_normativa_mercosur.csv", encoding="utf-8-sig")):
    if not r["TEXTO"] or r["IDIOMA_TEXTO"] not in ("ES", "PT") or "otra norma" in r["NOTA"]:
        continue
    tipo, sigla = SIGLA[r["TIPO"]]
    num, anio = (int(x) for x in r["NUMERO"].split("/"))
    titulo = r["TITULO"] + (" (texto oficial en portugués)" if r["IDIOMA_TEXTO"] == "PT" else "")
    agregar(f"{sigla} {num:02d}/{anio % 100:02d}", titulo, anio, r["TEXTO"], tipo,
            r["VIGENCIA"] if r["VIGENCIA"] in ("Vigente", "Derogada") else "")

# Tribunal Permanente de Revisión (scripts/j_tpr.py): laudos, opiniones consultivas, resoluciones, TAL, informes
def codigo_tpr(r):
    t, a = r["titulo"], r["anio"]
    m = re.search(r"(\d+)\D+(\d{4})", t)
    n = f"{int(m.group(1)):02d}/{m.group(2)}" if m else ""
    if r["tipo"] == "Laudo del TPR": return f"Laudo TPR {n}"
    if r["tipo"].startswith("Laudo arbitral ad hoc (Protocolo de Brasilia)"):
        k = re.search(r"br (\d+)", t).group(1)
        return f"Laudo ad hoc {int(k):02d} ({a})" + (" aclaratoria" if "Aclarac" in t else "")
    if r["tipo"].startswith("Laudo arbitral ad hoc"): return f"Laudo ad hoc ({a}) " + ("puentes" if "omision" in t else "neumáticos")
    if r["tipo"].startswith("Opinión"): return f"Opinión Consultiva {n}"
    if r["tipo"] == "Resolución del TPR": return f"Res. TPR {n}"
    if r["tipo"].startswith("Sentencia"): return f"Sentencia TAL {int(re.search(r'Sent(\d+)', t).group(1)):02d}/{a}"
    otros = {"Circular Corte uy": "Circular SCJ Uruguay 86/2007", "Acordada Corte ar": "Acordada CSJN Argentina 13/2008",
             "Acordada Corte py": "Acordada CSJ Paraguay 549/2008", "Enmienda regimental": "Enmienda regimental STF Brasil 48/2012",
             "acta instalacion": "Acta de instalación del TPR (2004)", "Memoria de actividades": "Informe anual TPR 2008",
             "Informe 2009": "Informe anual TPR 2009", "Informe 2010": "Informe anual TPR 2010", "InformeAnual": "Informe anual TPR 2018",
             "Mat OC Parlasur": "Guía de opiniones consultivas para el Parlasur", "Mat OC jueces": "Guía de opiniones consultivas para jueces",
             "Decreto 2070": "Decreto PY 2070/2004 (sede del TPR)", "Ley 3035": "Ley PY 3035 (Acuerdo de Sede del TPR)"}
    if t.startswith("Reglas tal"): return f"Reglas del TAL ({a})"
    return next((v for k, v in otros.items() if k in t), t)
CASOS = {"Laudo br 01": "Licencias de importación: Comunicados DECEX 37/97 y SECEX 7/98 (Argentina c/ Brasil)",
         "Laudo br 02": "Subsidios a la producción y exportación de carne de cerdo (Argentina c/ Brasil)",
         "Laudo br 03": "Salvaguardia sobre productos textiles, Res. 861/99 (Brasil c/ Argentina)",
         "Laudo br 04": "Antidumping a pollos enteros de Brasil, Res. 574/2000 (Brasil c/ Argentina)",
         "Laudo br 05": "Restricciones de acceso al mercado argentino de bicicletas uruguayas (Uruguay c/ Argentina)",
         "Laudo br 06": "Prohibición de importar neumáticos remoldeados (Uruguay c/ Brasil)",
         "Laudo br 07": "Obstáculos al ingreso de fitosanitarios argentinos; no incorporación de Res. GMC (Argentina c/ Brasil)",
         "Laudo br 08": "IMESI (impuesto específico interno) a los cigarrillos (Paraguay c/ Uruguay)",
         "Laudo br 09": "Régimen de estímulo a la industrialización de lana (Argentina c/ Uruguay)",
         "Laudo br 10": "Medidas discriminatorias y restrictivas al comercio de tabaco (Uruguay c/ Brasil)",
         "Laudo arb revocado": "Prohibición de importar neumáticos remoldeados (Uruguay c/ Argentina); revocado por el Laudo TPR 01/2005",
         "Laudo arb omision": "Cortes de rutas de acceso a los puentes internacionales San Martín y Artigas (Uruguay c/ Argentina)",
         "Laudo 01 2005": "Neumáticos remoldeados (Uruguay c/ Argentina): recurso de revisión",
         "Laudo 01 2006": "Neumáticos remoldeados (Uruguay c/ Argentina): aclaratoria",
         "Laudo 02 2006": "Cortes de rutas de acceso a los puentes internacionales (Uruguay c/ Argentina): recurso de revisión",
         "Laudo 01 2007": "Neumáticos remoldeados: proporcionalidad de las medidas compensatorias de Uruguay",
         "Laudo 01 2008": "Neumáticos remoldeados: divergencia sobre el cumplimiento del Laudo 01/2005 (Ley argentina 26.329)",
         "Laudo 01 2012": "Suspensión de Paraguay e incorporación de Venezuela: pedido de medidas de urgencia (Paraguay)"}
def titulo_tpr(r):
    t = r["titulo"]
    caso = next((v for k, v in CASOS.items() if t.startswith(k)), None)
    if caso: return caso + (" — aclaratoria" if "Aclarac" in t else "")
    return f'{r["tipo"]}: {t}'
for r in csv.DictReader(open(RAIZ / "indices" / "tpr.csv", encoding="utf-8")):
    if r["tipo"] == "Tratado": continue
    agregar(codigo_tpr(r), titulo_tpr(r), int(r["anio"]), r["archivo"], "tpr")

for tipo, nombre in (("dec", "fragmentos.json"), ("res", "fragmentos_res.json"), ("dir", "fragmentos_dir.json"), ("tpr", "fragmentos_tpr.json")):
    salida = RAIZ / "docs" / "datos" / nombre
    salida.parent.mkdir(parents=True, exist_ok=True)
    salida.write_text(json.dumps(datos[tipo], ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{nombre}: {len(datos[tipo]['normas'])} normas, {len(datos[tipo]['fragmentos'])} fragmentos, "
          f"{salida.stat().st_size / 1e6:.1f} MB")

# Datos de cobertura para la página (cuántas normas hay, cuántas entran al buscador, fecha de la última)
indice = list(csv.DictReader(open(RAIZ / "indices" / "indice_normativa_mercosur.csv", encoding="utf-8-sig")))
fecha = lambda f: f[-4:] + f[3:5] + f[:2]
ultima = max(indice, key=lambda r: (fecha(r["FECHA"]), int(r["NUMERO"].split("/")[0])))
meta = {"ultima_norma": f'{ultima["TIPO"]} {ultima["NUMERO"]}', "ultima_fecha": ultima["FECHA"],
        "publicadas": {"res": sum(r["TIPO"].startswith("Res") for r in indice), "dir": sum(r["TIPO"].startswith("Dir") for r in indice)},
        "con_texto": {"res": sum(r["TIPO"].startswith("Res") and bool(r["TEXTO"]) for r in indice),
                      "dir": sum(r["TIPO"].startswith("Dir") and bool(r["TEXTO"]) for r in indice)},
        "en_buscador": {t: len(datos[t]["normas"]) for t in datos}, "recortadas": RECORTADAS,
        "en_portugues": {"res": sum(r["TIPO"].startswith("Res") and r["IDIOMA_TEXTO"] == "PT" for r in indice),
                         "dir": sum(r["TIPO"].startswith("Dir") and r["IDIOMA_TEXTO"] == "PT" for r in indice)}}
(RAIZ / "docs" / "datos" / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
print(meta)
