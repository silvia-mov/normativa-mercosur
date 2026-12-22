// Pruebas locales de la lectura integral (Fase 1A.2), sin IA real ni Cloudflare.
// Uso (desde la raíz del repositorio): node pruebas/lectura/probar_lectura.mjs [ruta del worker anterior para comparar]
// - Simula el repositorio (sirve los .txt locales) y proveedores de IA que registran el mensaje que reciben.
// - Usa el índice real (docs/datos) con la misma configuración de búsqueda que la página.
import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module"; import os from "node:os";
const require = createRequire(import.meta.url);
const RAIZ = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const leer = (p) => fs.readFileSync(path.join(RAIZ, p), "utf8");
const resultados = []; let fallas = 0;
const ok = (nombre, cond, detalle = "") => { resultados.push([cond ? "OK" : "FALLA", nombre, detalle]); if (!cond) fallas++; };

// ---------- Worker (nuevo y, opcional, anterior) ----------
async function cargarWorker(ruta) {
  const tmp = path.join(os.tmpdir(), `w_${path.basename(ruta)}_${Date.now()}.mjs`);
  fs.copyFileSync(ruta, tmp); return (await import(tmp)).default;
}
const W = await cargarWorker(path.join(RAIZ, "asistente/worker_v2.js"));
const WA = process.argv[2] ? await cargarWorker(process.argv[2]) : null;

// ---------- Índice y buscador (como docs/index.html) ----------
const _ms = require(path.join(RAIZ, "docs", "minisearch.min.js"));
const MiniSearch = _ms.default || _ms.MiniSearch || _ms;
const sinT = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const html = leer("docs/index.html");
const VACIAS = new Set(html.match(/const VACIAS = new Set\("([^"]+)"/)[1].split(" ").map(sinT));
const buscador = new MiniSearch({ fields: ["texto", "titulo"], storeFields: [],
  processTerm: (t) => { const s = sinT(t); return s.length < 2 || VACIAS.has(s) ? null : s; },
  searchOptions: { boost: { titulo: 3 }, fuzzy: 0.15, prefix: true, combineWith: "OR" } });
const NORMAS = [], FRAG = [], BASE = [];
const sumar = (d, base) => buscador.addAll(d.fragmentos.map(([n, t, a, b, c]) => { FRAG.push([base + n, t, a, b]); return { id: FRAG.length - 1, texto: c ? c + "\n" + t : t, titulo: NORMAS[base + n][1] + " " + NORMAS[base + n][0] }; }));
for (const a of ["fragmentos", "fragmentos_res", "fragmentos_dir", "fragmentos_tpr"]) {
  const d = JSON.parse(leer(`docs/datos/${a}.json`)); BASE.push(NORMAS.length); NORMAS.push(...d.normas); sumar(d, BASE.at(-1));
}
const RESTO = JSON.parse(leer("docs/datos/fragmentos_resto.json"));
["dec", "res", "dir", "tpr"].forEach((t, k) => sumar({ fragmentos: RESTO[t] }, BASE[k]));
const idx = new Map(NORMAS.map((x, i) => [x[0], i]));
const rutaDe = (u) => u.replace(/^https:\/\/github\.com\/silvia-mov\/normativa-mercosur\/blob\/main\//, "");

// candidatos como la página: búsquedas -> normas + pasajes; la norma nombrada va primera
function candidatos(pregunta, nombrada, busquedas = []) {
  const pas = new Map(), ns = [];
  if (nombrada) ns.push(idx.get(nombrada));
  for (const q of [pregunta, ...busquedas]) {
    let rs = buscador.search(q, { combineWith: "AND", fuzzy: 0.1 }); if (rs.length < 5) rs = rs.concat(buscador.search(q));
    for (const r of rs.slice(0, 400)) { const [n, , a, b] = FRAG[r.id]; const p = pas.get(n) || []; if (p.length < 12 && !p.some((x) => x[0] === a)) p.push([a, b]); pas.set(n, p); if (!ns.includes(n) && ns.length < 12) ns.push(n); }
  }
  return ns.map((n) => { const [codigo, titulo, anio, url, tipo, vigencia, version, , aviso] = NORMAS[n];
    return { codigo, titulo, anio, ruta: rutaDe(url), vigencia, tipo, rels: "", version, aviso, nombrada: NORMAS[n][0] === nombrada, pasajes: pas.get(n) || [] }; });
}

// ---------- Simulación de red ----------
let LOG = [], FALLAR = () => false;
const PROV = { "api.deepseek.com": "deepseek", "api.cerebras.ai": "cerebras", "api.groq.com": "groq", "openrouter.ai": "openrouter", "integrate.api.nvidia.com": "nvidia", "generativelanguage.googleapis.com": "gemini" };
let PEDIDOS = 0, LIMITE = 50;   // como el plan gratuito de Cloudflare: 50 pedidos externos por consulta
globalThis.fetch = async (url, op = {}) => {
  if (++PEDIDOS > LIMITE) throw new Error("Too many subrequests");
  const u = new URL(String(url));
  if (u.hostname === "raw.githubusercontent.com") {
    const ruta = decodeURIComponent(u.pathname.replace("/silvia-mov/normativa-mercosur/main/", ""));
    try { return new Response(fs.readFileSync(path.join(RAIZ, ruta), "utf8"), { status: 200 }); } catch { return new Response("", { status: 404 }); }
  }
  const prov = PROV[u.hostname];
  const cuerpo = JSON.parse(op.body), sis = cuerpo.messages[0].content, usu = cuerpo.messages[1].content;
  const tarea = sis.startsWith("Sos un agente lector") ? "leer" : sis.startsWith("Sos el agente enlazador") ? "enlazar" : sis.startsWith("Sos Commun[ia]") ? "responder" : "otra";
  LOG.push({ prov, tarea, sis: sis.length, usu: usu.length, texto: usu });
  if (FALLAR(prov, tarea, usu)) return new Response("{}", { status: 503 });
  let resp;
  if (tarea === "leer") {   // "notas": las normas que vio, para poder contar las citadas
    const cods = [...new Set([...usu.matchAll(/^===== (.+?) \(\d{4}\)/gm)].map((m) => m[1]))];
    resp = cods.length ? cods.map((c) => `${c}: dispone lo pertinente.`).join("\n") : "SIN DATOS";
  } else resp = tarea === "enlazar" ? "Esquema." : "Respuesta simulada.";
  return new Response(JSON.stringify({ choices: [{ message: { content: resp } }] }), { status: 200 });
};
const ENV = (claves, extra = {}) => Object.fromEntries([...claves.map((k) => [k.toUpperCase() + "_API_KEY", "x"]), ...Object.entries(extra)]);
async function preguntar(worker, env, cuerpo) {
  LOG = []; PEDIDOS = 0;
  const r = await worker.fetch(new Request("https://w.local/", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://silvia-mov.github.io" }, body: JSON.stringify(cuerpo) }), env, { waitUntil() {} });
  return { j: await r.json(), estado: r.status, log: LOG };
}
const leido = (log, s) => log.some((x) => x.tarea === "leer" && x.texto.split("\n\nPREGUNTA:")[0].includes(s));   // sin contar la pregunta
const caracteresLeidos = (log) => log.filter((x) => x.tarea === "leer").reduce((a, x) => a + x.usu, 0);

// ---------- 1. Normalización: el Worker arma el mismo texto (versión y largo) que el índice ----------
{ const { normalizar, sha12 } = W._pruebas; let mal = [];
  for (const n of NORMAS) { const t = normalizar(leer(rutaDe(n[3]))); if (t.length !== n[7] || (await sha12(t)) !== n[6]) mal.push(n[0]); }
  ok(`Normalización igual que el índice en las ${NORMAS.length} normas (versión SHA-256 y largo UTF-16)`, !mal.length, mal.slice(0, 5).join(", ")); }

// ---------- 2. Índice: casos del prompt ----------
const CASOS = [["Dec. CMC 01/92", "5.2 Identificación de asimetrías", "Set/94"], ["Dec. CMC 02/94", "NL/VL826"], ["Dec. CMC 03/94", "9701 a 9705"], ["Dec. CMC 16/94", "ARTICULO 84"]];
for (const [cod, s, s2] of CASOS) {
  const n = idx.get(cod); const fr = FRAG.filter((f) => f[0] === n && f[1].includes(s) && (!s2 || f[1].includes(s2)));
  ok(`Índice: «${s}»${s2 ? " + " + s2 : ""} en ${cod}`, fr.length > 0, fr.length ? `fragmento en posición ${fr[0][2]}–${fr[0][3]} de ${NORMAS[n][7]}${fr[0][2] >= 60000 ? " (archivo del resto)" : ""}` : "no está");
  const hits = buscador.search(s2 ? `${s} ${s2}` : s, { combineWith: "AND", fuzzy: 0.1 }).filter((r) => FRAG[r.id][0] === n);
  ok(`Buscador: la consulta «${s}» recupera el pasaje en ${cod}`, hits.some((r) => FRAG[r.id][1].includes(s)), `${hits.length} fragmentos de la norma`);
}
{ // tablas: un fragmento que empieza dentro de una tabla repite el encabezado
  const n = idx.get("Dec. CMC 09/93"), fr = FRAG.filter((f) => f[0] === n && f[1].includes("|"));
  ok("Índice: fragmentos de tabla de 09/93 conservan filas completas (celdas con |)", fr.every((f) => f[1].split("\n").filter((l) => l.includes("|")).every((l) => l.split("|").length >= 2)), `${fr.length} fragmentos con tabla`); }

// ---------- 3. Mensaje al lector: antes y después, nueve casos largos + control corto ----------
const COB = leer("pruebas/lectura/cobertura_lector.csv").trim().split("\n").slice(1).map((l) => l.split(","));
const largos = COB.filter((c) => +c[3] > 0).map((c) => c[0]);
const control = "decisiones/1994/DEC_019-1994_ES_texto_sector-azucarero.txt";
const objetivo = { "decisiones/1992/DEC_001-1992_ES_texto_cronog-de-medidas-titulo-del-nombre-del-archivo.txt": "5.2 Identificación de asimetrías",
  "decisiones/1994/DEC_002-1994_ES_texto_acuerdo-sobre-transporte-de-mercancias-peligrosas-en-el.txt": "NL/VL826",
  "decisiones/1994/DEC_003-1994_ES_texto_restricciones-no-arancelarias.txt": "9701 a 9705",
  "decisiones/1994/DEC_016-1994_ES_texto_norma-de-aplicacion-sobre-despacho-aduanero-de-mercaderias.txt": "ARTICULO 84" };
const { normalizar } = W._pruebas;
const tabla = [];
for (const ruta of [...largos, control]) {
  const n = NORMAS.findIndex((x) => rutaDe(x[3]) === ruta), cod = NORMAS[n][0], t = normalizar(leer(ruta));
  // si no hay objetivo dado: una línea con números del último 15 % del texto (pasado el recorte anterior)
  let obj = objetivo[ruta];
  if (!obj) { const lineas = t.slice(Math.floor(t.length * 0.85)).split("\n").filter((l) => /\d/.test(l) && l.trim().length > 25); obj = (lineas[Math.floor(lineas.length / 2)] || t.slice(-60)).split("|")[0].trim().slice(0, 60); }
  const pos = t.indexOf(obj), pregunta = `¿Qué dispone la ${cod} sobre «${obj}»?`;
  const desp = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta, busquedas: [obj], candidatos: candidatos(pregunta, cod, [obj]) });
  let antes = null;
  if (WA) { // anterior: la página mandaba el texto del índice viejo (recortado) y el Worker cortaba a 30.000
    const viejo = JSON.parse(fs.readFileSync(process.env.INDICE_VIEJO, "utf8")); const nv = viejo.normas.findIndex((x) => x[0] === cod);
    const texto = viejo.fragmentos.filter((f) => f[0] === nv).map((f) => f[1]).join("\n");
    const a = await preguntar(WA, ENV(["deepseek"]), { paso: "responder", pregunta, candidatos: [{ codigo: cod, titulo: NORMAS[n][1], anio: NORMAS[n][2], ruta, tipo: "dec", texto }] });
    antes = leido(a.log, obj);
  }
  const det = desp.j.normas?.find((x) => x.codigo === cod) || {};
  tabla.push({ cod, largo: t.length, posicion: pos, antes, despues: leido(desp.log, obj), enviado: det.enviados, parcial: det.parcial, obj });
  ok(`Lectura: ${cod} — «${obj.slice(0, 40)}» (posición ${pos} de ${t.length}) llega al lector`, leido(desp.log, obj), `antes: ${antes == null ? "no comparado" : antes ? "sí" : "NO"}`);
}

// ---------- 4. Proveedor limitado a 30.000, cambio de proveedor, fallo de un lote, norma después de un bloque que no entra ----------
{ const preg = "¿Qué restricciones no arancelarias se aplican a todas las posiciones del capítulo 97, 9701 a 9705?";
  const cs = candidatos(preg, "Dec. CMC 03/94", ["9701 a 9705 restricciones"]);
  // a) solo un proveedor de 30.000 (groq)
  const a = await preguntar(W, ENV(["groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  const lect = a.log.filter((x) => x.tarea === "leer");
  ok("Proveedor limitado a 30.000: ningún mensaje de lectura supera 30.000 caracteres (instrucciones + texto)", lect.every((x) => x.sis + x.usu <= 30000), `${lect.length} lotes, máximo ${Math.max(...lect.map((x) => x.sis + x.usu))}`);
  ok("Proveedor limitado a 30.000: ningún lote vacío", lect.every((x) => /=====/.test(x.texto)));
  const env2 = a.j.normas || [], enviados = env2.reduce((s, t) => s + t.bloques_enviados, 0);
  ok("Pregunta exhaustiva: la 03/94 nombrada se lee completa (todos los bloques)", env2.find((t) => t.codigo === "Dec. CMC 03/94")?.bloques_enviados === env2.find((t) => t.codigo === "Dec. CMC 03/94")?.bloques, JSON.stringify(a.j.traza));
  ok("Pregunta exhaustiva con 30.000: cada bloque enviado se procesó o su norma quedó marcada con el motivo (nada se pierde en silencio)",
    env2.filter((t) => t.bloques_enviados).every((t) => t.procesados === t.bloques_enviados || t.error), `${enviados} bloques; sin leer por el tope de costo: ${env2.filter((t) => t.error).map((t) => t.codigo + " (" + t.error + ")").join("; ") || "ninguno"}`);
  // b) cambio de proveedor: deepseek (300.000) falla siempre, responde groq (30.000): los lotes se rearman, nada se pierde
  FALLAR = (p) => p === "deepseek";
  const b = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  FALLAR = () => false;
  const nb = b.j.normas || [];
  ok("Cambio de proveedor (300.000 → 30.000): lo que no entra pasa a otro lote; todo se procesa o queda marcado con el motivo",
    nb.filter((t) => t.bloques_enviados).every((t) => t.procesados === t.bloques_enviados || t.error), JSON.stringify(b.j.traza));
  // misma prueba con una pregunta puntual (sin lectura completa): debe procesarse todo
  FALLAR = (p) => p === "deepseek";
  const b2 = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: "¿Qué restricciones tiene la posición 9701 a 9705?", busquedas: ["9701 a 9705"], candidatos: cs });
  FALLAR = () => false;
  const nb2 = b2.j.normas || [];
  ok("Cambio de proveedor en pregunta puntual: todos los bloques enviados se procesan", nb2.filter((t) => t.bloques_enviados).every((t) => t.procesados === t.bloques_enviados), JSON.stringify(b2.j.traza));
  ok("Cambio de proveedor: groq nunca recibe más de 30.000", b.log.filter((x) => x.prov === "groq" && x.tarea === "leer").every((x) => x.sis + x.usu <= 30000));
  // c) fallo de un lote en todos los proveedores: se informa como error de lectura, no como ausencia
  FALLAR = (p, t, u) => t === "leer" && u.includes("===== Dec. CMC 03/94");
  const c = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  FALLAR = () => false;
  const resp = c.log.find((x) => x.tarea === "responder");
  ok("Fallo de un lote: la traza lo marca como error y el agente que responde recibe el aviso (no «no existe»)",
    (c.j.normas || []).some((t) => t.codigo === "Dec. CMC 03/94" && t.error) && !!resp && /NO se pudo leer|EN PARTE porque una parte falló/.test(resp.texto) && !/No encontré esa información/.test(c.j.respuesta || ""),
    `estado ${c.estado}; ${JSON.stringify(c.j.traza)}`);
  // d) norma posterior a un bloque que no entra (el Worker anterior la perdía): con groq, varias normas largas seguidas
  const varias = ["Dec. CMC 02/94", "Dec. CMC 09/93", "Dec. CMC 19/94"].map((cod) => candidatos("azúcar", cod)[0]);
  const d = await preguntar(W, ENV(["groq"]), { paso: "responder", pregunta: "¿Qué posiciones de azúcar comprende la Dec. CMC 19/94?", busquedas: [], candidatos: varias });
  ok("Norma posterior a un bloque que no entra: la 19/94 (última) se lee igual", leido(d.log, "1701.11.01"), JSON.stringify(d.j.traza));
  if (WA) { const old = await preguntar(WA, ENV(["groq"]), { paso: "responder", pregunta: "¿Qué posiciones de azúcar comprende la Dec. CMC 19/94?",
      candidatos: varias.map((v) => ({ ...v, texto: "" })) });
    ok("(antes) con el Worker anterior la 19/94 se perdía detrás de un bloque que no entraba", !leido(old.log, "1701.11.01"), "esperado: no se leía"); }
}

// ---------- 4b. Consulta real con 160 candidatas y límite de 50 pedidos (plan gratuito de Cloudflare) ----------
{ const preg = "¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?";
  const pas = new Map(), ns = [idx.get("Dec. CMC 01/92")];
  for (const r of buscador.search("identificación asimetrías cronograma medidas")) { const n = FRAG[r.id][0]; if (!ns.includes(n)) ns.push(n); if (ns.length >= 160) break; }
  const cs = ns.map((n) => { const c = candidatos(preg, NORMAS[n][0])[0]; return { ...c, nombrada: NORMAS[n][0] === "Dec. CMC 01/92" }; });
  const r = await preguntar(W, ENV(["deepseek", "gemini"]), { paso: "responder", pregunta: preg, busquedas: ["5.2 Identificación de asimetrías"], candidatos: cs });
  ok(`160 candidatas con límite de 50 pedidos: responde (estado ${r.estado}) y no pasa el límite`, r.estado === 200 && r.j.traza.pedidos <= 50 && !!r.j.respuesta, JSON.stringify(r.j.traza));
  ok("160 candidatas: el pasaje 5.2 de la 01/92 llega al lector", leido(r.log, "5.2 Identificación de asimetrías"));
  ok("160 candidatas: las no descargadas quedan marcadas con el motivo (no como ausencia)", (r.j.normas || []).filter((t) => !t.descargada).every((t) => /límite de pedidos/.test(t.error)));
  if (WA) { const viejo = JSON.parse(fs.readFileSync(process.env.INDICE_VIEJO, "utf8")); const T = new Map();
    viejo.fragmentos.forEach(([n, t]) => T.set(n, (T.get(n) ? T.get(n) + "\n" : "") + t));
    const a = await preguntar(WA, ENV(["deepseek", "gemini"]), { paso: "responder", pregunta: preg, candidatos: cs.map((c) => ({ ...c, texto: (T.get(viejo.normas.findIndex((x) => x[0] === c.codigo)) || "").slice(0, 70000) })) });
    console.log(`(antes, 160 candidatas) estado ${a.estado}, pedidos ${PEDIDOS}, normas leídas ${JSON.stringify(a.j.agentes?.map((g) => g.leidas))}`); }
}

// ---------- 5. Código Aduanero (25/94): no inventar el art. 185 ----------
{ const preg = "¿Cuál es el contenido del artículo 185 del Código Aduanero aprobado por la DEC 25/94?";
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: ["Código Aduanero artículo 185"], candidatos: candidatos(preg, "Dec. CMC 25/94", ["Código Aduanero"]) });
  const l = r.log.find((x) => x.tarea === "leer" && x.texto.includes("===== Dec. CMC 25/94"));
  const resp = r.log.find((x) => x.tarea === "responder");
  ok("25/94: el lector recibe la norma completa con [AVISO DOCUMENTAL] (el Código no está cargado)", !!l && l.texto.includes("[AVISO DOCUMENTAL: El Código Aduanero"));
  ok("25/94: el texto enviado no tiene un artículo 185", !!l && !/art[íi]culo\s+185|art\.\s*185/i.test(l.texto.split("PREGUNTA:")[0]));
  ok("25/94: el agente que responde recibe la cobertura con el faltante", !!resp && resp.texto.includes("Dec. CMC 25/94: El Código Aduanero del MERCOSUR (anexo, art. 1) no está"), resp ? resp.texto.slice(-300).replace(/\n/g, " ") : "sin llamada de respuesta: " + JSON.stringify(r.j).slice(0, 200));
}

// ---------- 6. Costo: caracteres de lectura por consulta típica (antes y después) ----------
{ const preg = "¿Qué plazo establecía la Decisión 01/92 para la armonización de normas técnicas?";
  const cs = candidatos(preg, "Dec. CMC 01/92", ["armonización normas técnicas plazo"]);
  const d = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  console.log(`\nCosto (consulta puntual, ${cs.length} candidatas): ${caracteresLeidos(d.log)} caracteres a los lectores en ${d.log.filter((x) => x.tarea === "leer").length} llamadas.`);
  if (WA) { const viejo = JSON.parse(fs.readFileSync(process.env.INDICE_VIEJO, "utf8")); const T = new Map();
    viejo.fragmentos.forEach(([n, t]) => T.set(n, (T.get(n) ? T.get(n) + "\n" : "") + t));
    const a = await preguntar(WA, ENV(["deepseek"]), { paso: "responder", pregunta: preg, candidatos: cs.map((c) => ({ ...c, texto: (T.get(viejo.normas.findIndex((x) => x[0] === c.codigo)) || "").slice(0, 70000) })) });
    console.log(`Antes: ${caracteresLeidos(a.log)} caracteres en ${a.log.filter((x) => x.tarea === "leer").length} llamadas.`); }
}

console.log("\nCobertura por caso (antes = ¿el texto buscado llegaba al lector con el Worker anterior?):");
for (const x of tabla) console.log(`  ${x.cod.padEnd(15)} largo ${String(x.largo).padStart(6)}  posición ${String(x.posicion).padStart(6)}  antes ${x.antes == null ? "-" : x.antes ? "sí" : "NO"}  después ${x.despues ? "sí" : "NO"}  enviado ${x.enviado} (${x.parcial ? "parcial" : "completa"})`);
console.log("\nResultados:"); for (const [e, n, d] of resultados) console.log(`  ${e.padEnd(5)} ${n}${d ? "  [" + d + "]" : ""}`);
console.log(`\n${resultados.length - fallas} de ${resultados.length} pruebas OK.`);
process.exit(fallas ? 1 : 0);
