"""Tabla de requisitos específicos de origen (REO) del Régimen de Origen MERCOSUR.
Fuente: Apéndice II de la Dec. CMC 05/23, sustituido por la Dir. CCM 130/24 (NCM 2022, vigente desde 20/12/2025)
y modificado por la Dir. CCM 212/25 (2 líneas). Trato diferencial: Dec. CMC 06/23 (líneas con asterisco).
Salida: origen/requisitos_especificos_origen_mercosur.csv y .xlsx"""
import re
from pathlib import Path
import pandas as pd

R = Path(__file__).resolve().parent.parent
txt = (R / 'directivas/2024/DIR_130-2024_regimen-de-origen-mercosur-actualizacion-de.txt').read_text(encoding='utf-8').splitlines()
i0 = next(i for i, l in enumerate(txt) if l.strip() == '(B)') + 1
fin = next(i for i, l in enumerate(txt) if re.match(r'^1 Ver Nota explicativa', l.strip()))
lin = [l.strip() for l in txt[i0:fin] if l.strip()]
CLAVE = re.compile(r'^(ex )?(Capítulo \d+|\d{4}(\.\d{2}){0,2})')
filas = []
for l in lin:
    if CLAVE.match(l):
        filas.append([l, []])
    else:
        filas[-1][1].append(l)
df = pd.DataFrame([(k, ' '.join(v)) for k, v in filas], columns=['NCM_2022', 'Requisito'])
# Nota al pie 1 pegada al número de capítulo en el texto ("ex Capítulo 871(*)" = ex Capítulo 87 + nota 1)
df['Nota'] = ''
m87 = df.NCM_2022.str.match(r'^ex Capítulo 871\(')
assert m87.sum() == 1
df.loc[m87, 'NCM_2022'] = 'ex Capítulo 87(*)'
df.loc[m87, 'Nota'] = 'Nota 1 de la norma: ver Nota explicativa (Apéndice I) para el sector automotor. Los productos del sector automotor se rigen en materia de origen por los acuerdos bilaterales o, en su ausencia, por la legislación interna, hasta su incorporación al MERCOSUR.'
# Dir. CCM 212/25
mod = {'5902.10.90 a 5903.90.00': ('5902.10.90 a 5903.90.90', 'CP más MaxMNO 45%. No se aplica de minimis, conforme numeral 4o del artículo 6.'),
       '7306.30.00 No se aplica a los tubos de acero aluminizado': ('7306.30.10 y 7306.30.90 No se aplica a los tubos de acero aluminizado.',
       'Deben ser producidos a partir de productos incluidos en la posición 7206 o 7207 o 7218 o 7224, fundidos y moldeados o colados en los Estados Partes.')}
df['Norma'] = 'Dir. CCM 130/24'
for viejo, (nuevo, req) in mod.items():
    m = df.NCM_2022.str.startswith(viejo.split(' No')[0]) & df.NCM_2022.str.contains(viejo.split(' ')[-1] if 'No se' not in viejo else 'aluminizado', regex=False)
    assert m.sum() == 1, viejo
    df.loc[m, ['NCM_2022', 'Requisito', 'Norma']] = [nuevo, req, 'Dir. CCM 212/25']
df['Asterisco'] = df.NCM_2022.str.contains(r'\(\*\)')
df['Alcance'] = df.NCM_2022.str.replace(r'\(\*\)', '', regex=True).str.strip()
def tipo(r):
    t = []
    if re.search(r'\bCP\b', r): t.append('Cambio de partida (CP)')
    if re.search(r'\bCSP\b', r): t.append('Cambio de subpartida (CSP)')
    if re.search(r'\bCCM?\b|cambio de capítulo', r): t.append('Cambio de capítulo')
    if 'MaxMNO' in r: t.append('Máximo de materiales no originarios')
    if re.search(r'producid|elaborad|obtenid|proceso|Montaje|fundidos', r, re.I): t.append('Proceso o material regional exigido')
    return '; '.join(t) or 'Otro'
df['Tipo'] = df.Requisito.map(tipo)
df['MaxMNO_%'] = df.Requisito.str.extract(r'MaxMNO (\d+)%')[0].astype(float)
df['Combinacion'] = df.Requisito.map(lambda r: 'alternativo (o)' if re.search(r'\bo MaxMNO', r) else ('acumulativo (más)' if re.search(r'más MaxMNO', r) else ''))
df['MaxMNO_Paraguay_%'] = df.apply(lambda r: 60.0 if r.Asterisco and pd.notna(r['MaxMNO_%']) else r['MaxMNO_%'], axis=1)
df['Nivel'] = df.Alcance.map(lambda a: 'capítulo' if 'Capítulo' in a else ('partida' if re.match(r'^(ex )?\d{4}( |$)', a) else 'subpartida o ítem NCM'))
col = ['Alcance', 'Nivel', 'Requisito', 'Tipo', 'Combinacion', 'MaxMNO_%', 'Asterisco', 'MaxMNO_Paraguay_%', 'Nota', 'Norma', 'NCM_2022']
df = df[col]
out = R / 'origen'; out.mkdir(exist_ok=True)
df.to_csv(out / 'requisitos_especificos_origen_mercosur.csv', index=False, encoding='utf-8')
notas = pd.DataFrame({'Nota': [
    'Fuente: Apéndice II de la Decisión CMC N.º 05/23 (Régimen de Origen MERCOSUR), sustituido por la Directiva CCM N.º 130/24 (NCM 2022; vigente desde el 20/12/2025) y modificado por la Directiva CCM N.º 212/25 (líneas 5902-5903 y 7306.30).',
    'CP: cambio de partida (4 dígitos). CSP: cambio de subpartida. MaxMNO: valor máximo de materiales no originarios (CIF) sobre el valor FOB del producto. "o": basta uno de los dos requisitos; "más": deben cumplirse ambos.',
    'Asterisco (*): para estas líneas, la Decisión CMC N.º 06/23 fija un MaxMNO de 60% para el Paraguay hasta el 31/12/2038 (50% para Uruguay y para Argentina en sus exportaciones a Uruguay, hasta el 31/12/2032).',
    'Columna "Tipo": clasificación automática del texto del requisito; revisar en la norma ante cualquier duda. "ex Capítulo": el requisito del capítulo vale para las líneas que no tienen un requisito propio.',
    'Productos totalmente obtenidos (art. 5) y de minimis del 10% (art. 6) según el texto del régimen.']})
with pd.ExcelWriter(out / 'requisitos_especificos_origen_mercosur.xlsx') as w:
    df.to_excel(w, sheet_name='Requisitos', index=False)
    notas.to_excel(w, sheet_name='Notas', index=False)
print(len(df)); print(df.Tipo.value_counts().to_string()); print(df.Asterisco.sum(), df.Nivel.value_counts().to_dict())
