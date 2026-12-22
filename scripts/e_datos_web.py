"""
Arma los datos del buscador y del asistente de la página web (docs/datos/).

Usa los textos en español y, cuando una norma solo tiene texto oficial en portugués (también idioma oficial del
MERCOSUR), ese texto, marcado en el título:
  - Decisiones CMC: el texto principal (la fe de erratas si existe, porque es la versión vigente),
    según indice_decisiones.csv.
  - Resoluciones GMC y Directivas CCM: el texto de cada norma, según indices/indice_normativa_mercosur.csv
    (se dejan afuera los que el control marcó como texto de otra norma).
Indexa el cuerpo COMPLETO de cada norma (sin recortes), en fragmentos de ~1.200 caracteres que respetan artículos,
anexos y filas de tabla: un fragmento que empieza dentro de una tabla repite la fila de encabezado de esa tabla, y un
corte en medio de un párrafo repite la línea anterior (solapamiento). Cada fragmento guarda su posición en el texto
normalizado (en unidades UTF-16, las mismas que usa JavaScript) y el artículo o anexo en el que está.
Por norma se guarda: código, título, año, enlace, tipo, vigencia, versión (hash del texto normalizado), largo y un
aviso de faltante documental (indices/faltantes_documentales.csv). Archivos:
  docs/datos/fragmentos.json (decisiones), fragmentos_res.json, fragmentos_dir.json, fragmentos_tpr.json: el comienzo
  de cada norma (hasta CORTE caracteres), para que la página arranque rápido;
  docs/datos/fragmentos_resto.json: el resto de los fragmentos de las normas largas, que la página carga después.
Uso: python3 scripts/e_datos_web.py
"""
import csv
import hashlib
import json
import re
from collections import defaultdict
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
BASE_URL = "https://github.com/silvia-mov/normativa-mercosur/blob/main/"
CORTE = {"dec": 60_000, "res": 20_000, "dir": 15_000, "tpr": 120_000}   # lo que va en el archivo principal; el resto, aparte
LARGO = 1200
SIGLA = {"Resolución GMC": ("res", "Res. GMC"), "Directiva CCM": ("dir", "Dir. CCM")}
ESTRUCTURA = re.compile(r"^\s*(ART[IÍ]CULO|Art[ií]culo|ART\.|Art\.|A\s?N\s?E\s?X\s?O|Anexo|ANEXO|AP[EÉ]NDICE|Ap[eé]ndice|"
                        r"CAP[IÍ]TULO|Cap[ií]tulo|T[IÍ]TULO|SECCI[OÓ]N|Secci[oó]n|PARTE)\b")


def limpiar(texto):
    """Texto normalizado (el mismo que arma el Worker con normalizar() en asistente/worker_v2.js)."""
    texto = texto.split("-" * 70, 1)[-1]                       # sin la cabecera
    texto = re.sub(r"\[página \d+\]", " ", texto)
    texto = re.sub(r"[ \t]+", " ", texto)
    return re.sub(r"\n[ \t\n\r\f\v]*\n+", "\n", texto).strip(" \t\n\r\f\v")


def u16(t):
    """Largo en unidades UTF-16 (como String.length en JavaScript)."""
    return len(t) + sum(1 for c in t if ord(c) > 0xFFFF)


def version(t):
    return hashlib.sha256(t.encode("utf-8")).hexdigest()[:12]


# Faltantes documentales verificados (anexos o figuras que no están en el texto cargado): se avisan al asistente para que
# no responda como si tuviera el contenido. Lista curada en indices/faltantes_documentales.csv (una detección automática
# daba falsos positivos, por ejemplo en protocolos que son el anexo de su decisión).
FALTANTES = {r["codigo"]: r["falta"] for r in csv.DictReader(open(RAIZ / "indices" / "faltantes_documentales.csv", encoding="utf-8"))}


def titulo_mayus(l):
    """Línea corta casi toda en mayúsculas (p. ej. «SUBGRUPO DE TRABAJO Nº 1 ASUNTOS COMERCIALES»): título de sección."""
    letras = [c for c in l if c.isalpha()]
    return 6 <= len(letras) and u16(l) <= 120 and sum(c.isupper() for c in letras) >= 0.8 * len(letras)


def fragmentar(cuerpo):
    """[(texto, ini, fin, contexto)] con posiciones UTF-16 en el texto normalizado."""
    lineas, pos, off = cuerpo.split("\n"), [], 0
    for l in lineas:                                           # partir líneas larguísimas (sin saltos) en pedazos
        while u16(l) > LARGO * 2:
            k = l.rfind(" ", 0, LARGO) if l.rfind(" ", 0, LARGO) > LARGO // 2 else LARGO
            pos.append((l[:k], off)); off += u16(l[:k]); l = l[k:]
        pos.append((l, off)); off += u16(l) + 1
    frags, actual, contexto, ctx_ini, encabezado, previa_tabla, ultima = [], [], "", "", None, False, None
    def cerrar():
        if actual:
            reales = [x for x in actual if not x[2]]
            ini, fin = reales[0][1], reales[-1][1] + u16(reales[-1][0])
            frags.append(("\n".join(x[0] for x in actual).strip(), ini, fin, ctx_ini))
    for l, o in pos:
        tabla = "|" in l
        if tabla and not previa_tabla: encabezado = l
        if not tabla: encabezado = None
        estructural = not tabla and (bool(ESTRUCTURA.match(l)) or titulo_mayus(l))
        largo = sum(u16(x[0]) + 1 for x in actual)
        if actual and (largo + u16(l) > LARGO or (estructural and largo >= LARGO // 2)):
            cerrar()
            previo = actual
            actual = []
            ctx_ini = contexto
            if tabla and encabezado and l != encabezado:
                actual.append((encabezado, o, True))                # repite el encabezado de la tabla
            elif not estructural and not tabla and previo and u16(previo[-1][0]) <= 300 and not previo[-1][2]:
                actual.append((previo[-1][0], previo[-1][1], True))  # solapamiento: la línea anterior
        if estructural: contexto = l.strip()[:120]
        if not actual: ctx_ini = contexto if not estructural else ctx_ini
        actual.append((l, o, False))
        previa_tabla = tabla
    cerrar()
    return [f for f in frags if f[0]]


datos = {t: {"normas": [], "fragmentos": []} for t in ("dec", "res", "dir", "tpr")}
RESTO = {t: [] for t in datos}
LARGOS = {t: [0, 0] for t in datos}                            # caracteres totales y en el archivo principal


def agregar(codigo, titulo, anio, ruta, tipo, vig="", etiqueta=None):
    texto = limpiar((RAIZ / ruta).read_text(encoding="utf-8"))
    normas = datos[tipo]["normas"]
    normas.append([codigo, titulo, anio, BASE_URL + ruta, etiqueta or tipo, vig, version(texto), u16(texto), FALTANTES.get(codigo, "")])
    n = len(normas) - 1
    for t, ini, fin, ctx in fragmentar(texto):
        f = [n, t, ini, fin] + ([ctx] if ctx else [])
        (datos[tipo]["fragmentos"] if ini < CORTE[tipo] else RESTO[tipo]).append(f)
    LARGOS[tipo][0] += u16(texto); LARGOS[tipo][1] += min(u16(texto), CORTE[tipo])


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
    print(f"{nombre}: {len(datos[tipo]['normas'])} normas, {len(datos[tipo]['fragmentos'])} fragmentos "
          f"(+{len(RESTO[tipo])} en el resto), {salida.stat().st_size / 1e6:.1f} MB")
VERSION_INDICE = hashlib.sha256("".join(n[6] for t in datos for n in datos[t]["normas"]).encode()).hexdigest()[:12]
salida = RAIZ / "docs" / "datos" / "fragmentos_resto.json"
salida.write_text(json.dumps({"version": VERSION_INDICE, **RESTO}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(f"fragmentos_resto.json: {sum(len(v) for v in RESTO.values())} fragmentos, {salida.stat().st_size / 1e6:.1f} MB")

# Datos de cobertura para la página (cuántas normas hay, cuántas entran al buscador, fecha de la última)
indice = list(csv.DictReader(open(RAIZ / "indices" / "indice_normativa_mercosur.csv", encoding="utf-8-sig")))
fecha = lambda f: f[-4:] + f[3:5] + f[:2]
ultima = max(indice, key=lambda r: (fecha(r["FECHA"]), int(r["NUMERO"].split("/")[0])))
meta = {"ultima_norma": f'{ultima["TIPO"]} {ultima["NUMERO"]}', "ultima_fecha": ultima["FECHA"],
        "publicadas": {"res": sum(r["TIPO"].startswith("Res") for r in indice), "dir": sum(r["TIPO"].startswith("Dir") for r in indice)},
        "con_texto": {"res": sum(r["TIPO"].startswith("Res") and bool(r["TEXTO"]) for r in indice),
                      "dir": sum(r["TIPO"].startswith("Dir") and bool(r["TEXTO"]) for r in indice)},
        "en_buscador": {t: len(datos[t]["normas"]) for t in datos}, "recortadas": {t: 0 for t in datos},
        "version_indice": VERSION_INDICE, "caracteres_indexados": {t: LARGOS[t][0] for t in datos},
        "en_portugues": {"res": sum(r["TIPO"].startswith("Res") and r["IDIOMA_TEXTO"] == "PT" for r in indice),
                         "dir": sum(r["TIPO"].startswith("Dir") and r["IDIOMA_TEXTO"] == "PT" for r in indice)}}
(RAIZ / "docs" / "datos" / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
print(meta)
