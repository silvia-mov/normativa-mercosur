"""TPR del MERCOSUR (tprmercosur.org): laudos, opiniones consultivas, resoluciones, sentencias del TAL y acordadas.
Uso: python scripts/j_tpr.py <carpeta>  (txt/ = documentos de docum/; txt2/ = rutas completas desde es/; pdftotext u OCR spa)
Escribe tpr/<año>/<archivo>.txt y indices/tpr.csv + .xlsx. Los tratados fundacionales van a tratados/."""
import csv, re, sys, shutil, pathlib, subprocess
import pandas as pd
src = pathlib.Path(sys.argv[1]); raiz = pathlib.Path(__file__).resolve().parents[1]
BASE = "https://www.tprmercosur.org/es/"
ANIO = {"Laudo_arb_omision_estado_arg": 2006, "Laudo_arb_revocado_tpr": 2005, "Laudo_br_01": 1999, "Laudo_br_02": 1999,
        "Laudo_br_03": 2000, "Laudo_br_04": 2001, "Laudo_br_05": 2001, "Laudo_br_06": 2002, "Laudo_br_07": 2002,
        "Laudo_br_08": 2002, "Laudo_br_09": 2003, "Laudo_br_10": 2005, "Acordada_Corte_ar_13_08": 2008,
        "Acordada_Corte_py_549": 2008, "Memoria_de_actividades_TPR_2008": 2008, "acta_instalacion": 2004,
        "Decreto_2070": 2004, "Ley_3035": 2006, "Mat_OC_": 2026, "Protocolo_de_Brasilia": 1991, "Protocolo_de_Ouro_Preto": 1994, "Tratado_de_Asuncion": 1991}
TRAT = {"Protocolo_de_Brasilia_es": "protocolo_de_brasilia", "Protocolo_de_Ouro_Preto_es": "protocolo_de_ouro_preto",
        "Tratado_de_Asuncion_y_anexos_es": "tratado_de_asuncion"}
def tipo(n):
    if "Informe" in n or "Memoria" in n: return "Informe anual de actividades del TPR"
    if "acta_instalacion" in n: return "Acta de instalación del TPR"
    if "Ley_3035" in n or "Decreto_2070" in n: return "Norma paraguaya sobre la sede del TPR"
    if "Mat_OC_" in n: return "Material informativo sobre opiniones consultivas (sin fecha)"
    if n.startswith("laudos__bras"): return "Laudo arbitral ad hoc (Protocolo de Brasilia)"
    if n.startswith("laudos__Laudo_arb"): return "Laudo arbitral ad hoc (Protocolo de Olivos)"
    if n.startswith("laudos"): return "Laudo del TPR"
    if n.startswith("opin"): return "Opinión consultiva del TPR"
    if n.startswith(("res__", "otros_docs")): return "Resolución del TPR"
    if n.startswith("tal__Sent"): return "Sentencia del Tribunal Administrativo-Laboral"
    if n.startswith("tal__Reglas"): return "Reglas de procedimiento del TAL"
    if n.startswith("otros"): return "Acordada o norma judicial sobre opiniones consultivas"
    return "Tratado"
filas = []
for t in sorted(list((src / "txt").glob("*.txt")) + list((src / "txt2").glob("*.txt"))):
    n = t.stem; corto = n.split("__")[-1]
    ruta = n.replace("__", "/") if t.parent.name == "txt2" else "docum/" + n.replace("__", "/")
    a = next((v for k, v in ANIO.items() if k in n), None) or int(re.search(r"(19|20)\d\d", corto).group())
    texto = t.read_text(errors="replace")
    ocr = "[página 1]" in texto
    url = BASE + ruta + ".pdf"
    if n in TRAT:
        destino = raiz / "tratados" / str(a) / (TRAT[n] + ".txt")
    else:
        destino = raiz / "tpr" / str(a) / (corto + ".txt")
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(f"Fuente: {url}\n\n" + texto)
    filas.append({"anio": a, "tipo": tipo(n), "titulo": re.sub(r"_es(_|$)", r"\1", corto).replace("_", " ").strip(),
                  "archivo": str(destino.relative_to(raiz)), "url": url, "palabras": len(texto.split()),
                  "texto": "OCR" if ocr else "PDF digital"})
df = pd.DataFrame(filas).sort_values(["tipo", "anio", "titulo"])
(raiz / "indices").mkdir(exist_ok=True)
df.to_csv(raiz / "indices/tpr.csv", index=False, encoding="utf-8")
df.to_excel(raiz / "indices/tpr.xlsx", index=False)
print(df.groupby("tipo").size(), len(df))
