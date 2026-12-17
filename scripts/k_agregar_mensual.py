"""Suma las normas nuevas del mes (zip de Cowork en la release normas_nuevas) sin rehacer todo el repositorio.

Entrada: la carpeta del zip descomprimido (con listado.csv y los archivos originales) y una carpeta con el texto de
cada Word (LibreOffice: soffice --convert-to "txt:Text (encoded):UTF8"). Los PDF firmados suelen ser escaneos: el
texto sale del Word; los anexos que solo vienen en PDF se pasan por OCR (tesseract, español).
Escribe decisiones/, resoluciones/, directivas/ (.txt con la misma cabecera de siempre) y agrega filas a
indice_decisiones.csv e indices/indice_normativa_mercosur.csv (+ sus .xlsx). Si una norma ya está, no la repite.
Después correr: e_datos_web.py, h_derogaciones.py, i_mapa_relaciones.py, f_catalogo_web.py.
Uso: python3 scripts/k_agregar_mensual.py <carpeta_zip> <carpeta_txt_word> [AAAA-MM]
"""
import csv, re, subprocess, sys, tempfile, unicodedata
from pathlib import Path
import pandas as pd

RAIZ = Path(__file__).resolve().parent.parent
ZIP, WTXT = Path(sys.argv[1]), Path(sys.argv[2])
MES = sys.argv[3] if len(sys.argv) > 3 else ""
LINEA = "-" * 70
HDR = re.compile(r"(CMC|GMC|CCM)\s*/\s*(DEC|RES|DIR)", re.I)


def slug(titulo, maxc=50):
    t = unicodedata.normalize("NFKD", titulo.lower()).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-z0-9]+", " ", t).split()
    out = []
    for w in t:
        if len("-".join(out + [w])) > maxc:
            break
        out.append(w)
    return "-".join(out)


def ocr_pdf(p):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["pdftoppm", "-r", "200", "-gray", str(p), f"{d}/p"], check=True)
        partes = []
        for i, img in enumerate(sorted(Path(d).glob("p-*.pgm"), key=lambda x: int(re.sub(r"\D", "", x.stem))), 1):
            t = subprocess.run(["tesseract", str(img), "-", "-l", "spa"], capture_output=True, text=True,
                               env={"OMP_THREAD_LIMIT": "1", "PATH": "/usr/bin:/bin"}).stdout
            partes.append(f"[página {i}]\n{t}")
        return "\n".join(partes)


def texto_de(f):
    """(texto, conversión) de un archivo original."""
    p = ZIP / f
    if p.suffix.lower() in (".doc", ".docx"):
        return (WTXT / (p.stem + ".txt")).read_text(encoding="utf-8", errors="replace"), "Word"
    if p.suffix.lower() in (".xls", ".xlsx"):
        hojas = pd.read_excel(p, sheet_name=None, header=None, dtype=str)
        return "\n\n".join(f"[hoja {h}]\n" + df.fillna("").to_csv(sep="\t", index=False, header=False) for h, df in hojas.items()), "planilla"
    t = subprocess.run(["pdftotext", "-layout", str(p), "-"], capture_output=True, text=True).stdout
    if len(t.split()) >= 30:
        return t, "PDF"
    return ocr_pdf(p), "OCR"


listado = list(csv.DictReader(open(ZIP / "listado.csv", encoding="utf-8-sig")))
idx_dec = RAIZ / "indice_decisiones.csv"
idx_nm = RAIZ / "indices" / "indice_normativa_mercosur.csv"
dec = list(csv.DictReader(open(idx_dec, encoding="utf-8-sig")))
nm = list(csv.DictReader(open(idx_nm, encoding="utf-8-sig")))
ya_dec_filas, ya_nm_filas = list(dec), list(nm)
ya_dec = {(r["AÑO"], r["NUMERO"]) for r in dec}
ya_nm = {(r["TIPO"], r["NUMERO"]) for r in nm}
fuente = "Fuente: Secretaría del MERCOSUR, normativa (https://www.mercosur.int/documentos/normativa/)."
nuevas = {"dec": 0, "res": 0, "dir": 0}

for r in listado:
    num, anio = (int(x) for x in r["número/año"].split("/"))
    titulo, fecha = r["título"].strip(), r["fecha"].strip()
    archivos = [x.strip() for x in r["archivos"].split(";") if x.strip()]
    class Perezoso(dict):          # el texto de cada archivo se calcula recién cuando se usa (el OCR es lento)
        def __missing__(self, f):
            self[f] = texto_de(f); return self[f]
    textos = Perezoso()
    es_word = lambda f: f.lower().endswith((".doc", ".docx"))
    es_hoja = lambda f: f.lower().endswith((".xls", ".xlsx"))
    # texto principal: el Word con el encabezado de la norma y "VISTO" (el más corto si hay varios)
    cand = [f for f in archivos if es_word(f) and HDR.search(textos[f][0][:3000]) and "VISTO" in textos[f][0].upper()]
    cand = cand or [f for f in archivos if es_word(f)] or archivos
    principal = min(cand, key=lambda f: len(textos[f][0]))
    pdf_firmado = next((f for f in archivos if f.lower().endswith(".pdf") and "ANEXO" not in f.upper()), principal)
    id_sitio = principal.split("_")[0]
    # anexos: los otros Word que no son copia del principal, los PDF con "ANEXO" que no tienen su Word y las planillas
    words_extra = [f for f in archivos if f != principal and es_word(f)]
    anexos = words_extra + [f for f in archivos if "ANEXO" in f.upper() and f.lower().endswith(".pdf") and not words_extra] \
        + [f for f in archivos if es_hoja(f)]

    if r["tipo"].startswith("Decisi"):
        if (str(anio), str(num)) in ya_dec:
            continue
        base = f"DEC_{num:03d}-{anio}"
        piezas = [("texto", principal)] + [(("planilla" if es_hoja(f) else "anexo") + f"-{i}", f) for i, f in enumerate(anexos, 1)]
        for tipo, f in piezas:
            nombre = f"{base}_ES_{tipo}_{slug(titulo)}"
            t, conv = textos[f]
            cab = (f"Decisión CMC N° {num:02d}/{anio % 100:02d}\nTítulo: {titulo}\nTipo de documento: {tipo}\n"
                   f"Archivo original: {f}\nConversión a texto: {conv}\n{fuente}\n{LINEA}\n")
            ruta = RAIZ / "decisiones" / str(anio) / f"{nombre}.txt"
            ruta.parent.mkdir(parents=True, exist_ok=True)
            ruta.write_text(cab + t.strip() + "\n", encoding="utf-8")
            dec.append({"AÑO": anio, "NUMERO": num, "CODIGO": base, "TITULO": titulo, "TIPO": tipo, "IDIOMA": "ES",
                        "ARCHIVO_NUEVO": nombre + Path(f).suffix.lower(), "TEXTO": str(ruta.relative_to(RAIZ)),
                        "ARCHIVO_ORIGINAL": pdf_firmado if tipo == "texto" else f, "ID_SITIO": id_sitio,
                        "CONVERSION": conv, "CARACTERES": len(t), "NOTA": f"normas_nuevas {MES}".strip()})
        nuevas["dec"] += 1
    else:
        es_res = r["tipo"].startswith("Resoluci")
        tipo_nm, sig, carpeta, corto = (("Resolución GMC", "RES", "resoluciones", "res") if es_res
                                        else ("Directiva CCM", "DIR", "directivas", "dir"))
        clave = f"{num}/{anio}"
        if (tipo_nm, clave) in ya_nm:
            continue
        nombre = f"{sig}_{num:03d}-{anio}_{slug(titulo, 45)}"
        t, conv = textos[principal]
        for f in anexos:
            t += f"\n\n[ANEXO: {f}]\n" + textos[f][0]
        cab = (f"{tipo_nm} N° {num}/{anio % 100:02d}\nTítulo: {titulo}\nFecha de aprobación: {fecha}\n"
               f"Vigencia: sin dato (se completa con la ficha oficial)\nIdioma del texto: ES\nArchivo original: {principal}\n"
               f"Conversión a texto: {conv}\n{fuente}\n{LINEA}\n")
        ruta = RAIZ / carpeta / str(anio) / f"{nombre}.txt"
        ruta.parent.mkdir(parents=True, exist_ok=True)
        ruta.write_text(cab + t.strip() + "\n", encoding="utf-8")
        nm.append({"TIPO": tipo_nm, "AÑO": anio, "NUMERO": clave, "TITULO": titulo, "FECHA": fecha, "IDIOMA": "ES",
                   "ARCHIVO": f"{'resoluciones_gmc' if es_res else 'directivas_ccm'}/{anio}/{nombre}{Path(principal).suffix.lower()}",
                   "VIGENCIA": "", "DEROGADA_POR": "", "TEXTO": str(ruta.relative_to(RAIZ)), "IDIOMA_TEXTO": "ES",
                   "CONVERSION": conv, "CARACTERES": len(t), "NOTA": f"normas_nuevas {MES}; sin número de ficha".strip(),
                   "ID_SITIO": 0})
        nuevas[corto] += 1

import openpyxl
for filas, ruta, viejas in ((dec, idx_dec, len(ya_dec_filas)), (nm, idx_nm, len(ya_nm_filas))):
    cols = list(filas[0].keys())
    with open(ruta, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=cols, lineterminator=("\r\n" if b"\r\n" in ruta.read_bytes()[:4000] else "\n")); w.writeheader(); w.writerows(filas)
    # Excel: se agregan las filas nuevas al libro existente (conserva formato, filtros y panel fijo)
    wb = openpyxl.load_workbook(ruta.with_suffix(".xlsx")); ws = wb.active
    for f in filas[viejas:]:
        ws.append([f[c] for c in cols])
    ws.auto_filter.ref = f"A1:{openpyxl.utils.get_column_letter(len(cols))}{ws.max_row}"
    wb.save(ruta.with_suffix(".xlsx"))
print("normas nuevas:", nuevas)
