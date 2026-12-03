"""Requisito específico de origen (ROM) para cada ítem NCM de 8 dígitos.
Cruza las 585 líneas del Apéndice II (Dir. CCM 130/24 + 212/25; ver origen_tabla_reo.py) con la NCM vigente
(SAREM, versión noviembre de 2026). Regla: vale la línea más específica que comprende al código; si no hay, la del capítulo.
Uso: python3 scripts/origen_reo_por_ncm.py <NCM_xxxx.xlsx del SAREM>"""
import re, sys
from pathlib import Path
import pandas as pd

R = Path(__file__).resolve().parent.parent
ncm_xlsx = Path(sys.argv[1])
reo = pd.read_csv(R / 'origen/requisitos_especificos_origen_mercosur.csv')

def limpio(s):
    return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', str(s))).strip()

n = pd.read_excel(ncm_xlsx, header=None, dtype=str, skiprows=3).iloc[:, :2]
n.columns = ['NCM', 'Descripcion']
n['c'] = n.NCM.astype(str).str.replace('.', '', regex=False).str.strip()
n['Descripcion'] = n.Descripcion.map(limpio)
partida = dict(zip(n.c[n.c.str.len() == 4], n.Descripcion[n.c.str.len() == 4]))
items = n[n.c.str.fullmatch(r'\d{8}')].copy()
version = limpio(pd.read_excel(ncm_xlsx, header=None, dtype=str, nrows=1).iloc[0, 0])

def rangos(alc):
    """Devuelve [(desde, hasta)] en códigos de 8 dígitos, y el texto de condición (si lo hay)."""
    a = alc.replace('84.24.82.29', '8424.82.29')
    cond = ''
    m = re.search(r'(No se aplica.*|Se aplica exclusivamente.*)$', a)
    if m:
        cond = m.group(1).strip(); a = a[:m.start()]
    if re.match(r'^(ex )?Capítulo', a):
        cap = int(re.search(r'\d+', a).group()); c = f'{cap:02d}'
        return [(c + '000000', c + '999999')], cond, 'capitulo'
    cods = re.findall(r'\d{4}(?:\.\d{2}){0,2}', a)
    norm = lambda x, rel: x.replace('.', '').ljust(8, rel)
    if ' a ' in a and len(cods) == 2:
        return [(norm(cods[0], '0'), norm(cods[1], '9'))], cond, 'linea'
    return [(norm(c, '0'), norm(c, '9')) for c in cods], cond, 'linea'

reglas = []
for i, r in reo.iterrows():
    rg, cond, niv = rangos(r.Alcance)
    for d, h in rg:
        reglas.append(dict(i=i, d=d, h=h, cond=cond, niv=niv, ancho=int(h) - int(d)))
reglas = pd.DataFrame(reglas)

def ex_cap(code):
    c = reglas[(reglas.niv == 'capitulo') & (reglas.d <= code) & (reglas.h >= code)]
    return c.iloc[0] if len(c) else None

out = []
for _, it in items.iterrows():
    code = it.c
    lin = reglas[(reglas.niv == 'linea') & (reglas.d <= code) & (reglas.h >= code)].sort_values('ancho')
    cap = ex_cap(code)
    if len(lin):
        mins = lin[lin.ancho == lin.ancho.min()].drop_duplicates('i')
        g = mins.iloc[0]; r = reo.loc[g.i]
        nota = ''
        if len(mins) > 1:  # el ítem está dividido entre dos líneas del Apéndice II (p. ej. 3006.10.90)
            r = r.copy()
            r['Requisito'] = ' || '.join(f'Según la línea "{reo.loc[k].Alcance}": {reo.loc[k].Requisito}' for k in mins.i)
            r['Alcance'] = ' || '.join(reo.loc[k].Alcance for k in mins.i)
            nota = 'El ítem tiene dos requisitos según el producto; ver cada línea.'
        elif g.cond:
            alt = reo.loc[cap.i].Requisito if cap is not None else 'sin requisito de capítulo'
            nota = f'{g.cond} Para los demás productos del ítem: {alt}'
        elif re.search(r'\bex ?' + re.escape(it.NCM[:4]), r.Alcance):
            alt = reo.loc[cap.i].Requisito if cap is not None else 'sin requisito de capítulo'
            nota = f'La línea comprende solo una parte del ítem ("ex"). Para el resto: {alt}'
    elif cap is not None:
        r = reo.loc[cap.i]; nota = ''
    else:
        r = None
    if code.startswith('87'):
        nota = (nota + ' ' if nota else '') + reo.loc[cap.i].Nota
    out.append({'Codigo': f'{code[:4]}.{code[4:6]}.{code[6:]}', 'Descripcion': it.Descripcion, 'Partida': partida.get(code[:4], ''),
                'Requisito': r.Requisito if r is not None else 'SIN REQUISITO IDENTIFICADO',
                'Linea_del_Apendice_II': r.Alcance if r is not None else '',
                'Asterisco': bool(r.Asterisco) if r is not None else False,
                'MaxMNO_%': r['MaxMNO_%'] if r is not None else None,
                'MaxMNO_Paraguay_%': r['MaxMNO_Paraguay_%'] if r is not None else None,
                'Condicion': nota, 'Norma': r.Norma if r is not None else ''})
o = pd.DataFrame(out)
o.to_csv(R / 'origen/requisitos_origen_por_ncm.csv', index=False, encoding='utf-8')
notas = pd.DataFrame({'Nota': [
    f'Nomenclatura: NCM, {version} (SAREM, Secretaría del MERCOSUR). {len(o):,} ítems de 8 dígitos.'.replace(',', '.'),
    'Requisitos: Apéndice II de la Decisión CMC N.º 05/23, en la versión de la Directiva CCM N.º 130/24 (NCM 2022, vigente desde el 20/12/2025) con las modificaciones de la Directiva CCM N.º 212/25.',
    'Cada ítem recibe la línea más específica del Apéndice II que lo comprende (ítem, subpartida, partida o rango); si no hay ninguna, la del capítulo ("Capítulo" o "ex Capítulo").',
    'Condición: algunas líneas valen solo para parte de los productos del ítem ("Se aplica exclusivamente a..." o "No se aplica a..."); en esos casos se indica también el requisito del capítulo para el resto.',
    'CP: cambio de partida. CSP: cambio de subpartida. MaxMNO: valor CIF máximo de materiales no originarios sobre el valor FOB. Asterisco: la Decisión CMC N.º 06/23 fija 60% para el Paraguay hasta el 31/12/2038.',
    'Elaboración propia para consulta. Ante cualquier diferencia vale el texto oficial de las normas y la consulta de la Secretaría del MERCOSUR (polcom.mercosur.int/public/rom/reos).']})
with pd.ExcelWriter(R / 'origen/requisitos_origen_por_ncm.xlsx') as w:
    o.to_excel(w, sheet_name='Requisitos por NCM', index=False)
    notas.to_excel(w, sheet_name='Notas', index=False)
print(version, len(o)); print((o.Requisito == 'SIN REQUISITO IDENTIFICADO').sum(), 'sin requisito'); print((o.Condicion != '').sum(), 'con condición'); print(o.Asterisco.sum(), 'con asterisco')
