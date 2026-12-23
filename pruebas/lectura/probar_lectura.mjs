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
function candidatosPagina(pregunta, nombrada, busquedas) {
  const PAS = new Map(), PUN = new Map(), tipoDe = (n) => NORMAS[n][4];
  const lista = (tipo) => { const ls = [pregunta, ...busquedas].map((q) => { let rs = buscador.search(q, { combineWith: "AND", fuzzy: 0.1, filter: (r) => tipoDe(FRAG[r.id][0]) === tipo });
      if (rs.length < 5) rs = rs.concat(buscador.search(q, { filter: (r) => tipoDe(FRAG[r.id][0]) === tipo }));
      const v = [], mejor = new Set();
      for (const r of rs) { const [n, , a, b] = FRAG[r.id]; if (!mejor.has(n)) { mejor.add(n); PUN.set(n, (PUN.get(n) || 0) + r.score); }
        const p = PAS.get(n) || []; if (p.length < 12 && !p.some((x) => x[0] === a)) p.push([a, b]); PAS.set(n, p); if (!v.includes(n)) v.push(n); if (v.length >= 25) break; }
      return v; });
    const out = []; for (let i = 0; i < 25 && out.length < 25; i++) for (const l of ls) { if (l[i] != null && !out.includes(l[i])) out.push(l[i]); if (out.length >= 25) break; }
    return out; };
  const ns = [...new Set([...(nombrada ? [idx.get(nombrada)] : []), ...["dec", "res", "dir", "tpr"].flatMap(lista)])];
  return ns.map((n) => { const [codigo, titulo, anio, url, tipo, vigencia, version, , aviso] = NORMAS[n];
    return { codigo, titulo, anio, ruta: rutaDe(url), vigencia, tipo, rels: "", version, aviso, nombrada: codigo === nombrada, pasajes: PAS.get(n) || [],
      fuera: (FUERA[codigo] || []).slice(0, 8), puntaje: Math.round((PUN.get(n) || 0) * 100) / 100 }; }).slice(0, 160);
}
const FUERA = JSON.parse(fs.readFileSync(path.join(RAIZ, "docs/datos/fuera_indice.json"), "utf8"));
function candidatos(pregunta, nombrada, busquedas = []) {
  const pas = new Map(), ns = [];
  if (nombrada) ns.push(idx.get(nombrada));
  for (const q of [pregunta, ...busquedas]) {
    let rs = buscador.search(q, { combineWith: "AND", fuzzy: 0.1 }); if (rs.length < 5) rs = rs.concat(buscador.search(q));
    for (const r of rs.slice(0, 400)) { const [n, , a, b] = FRAG[r.id]; const p = pas.get(n) || []; if (p.length < 12 && !p.some((x) => x[0] === a)) p.push([a, b]); pas.set(n, p); if (!ns.includes(n) && ns.length < 12) ns.push(n); }
  }
  return ns.map((n) => { const [codigo, titulo, anio, url, tipo, vigencia, version, , aviso] = NORMAS[n];
    return { codigo, titulo, anio, ruta: rutaDe(url), vigencia, tipo, rels: "", version, aviso, nombrada: NORMAS[n][0] === nombrada, pasajes: pas.get(n) || [],
      fuera: (FUERA[codigo] || []).slice(0, 8) }; });
}

// ---------- Simulación de red ----------
let RESP_FN = () => "Respuesta simulada.", NOTAS_EXTRA = "";
let LOG = [], FALLAR = () => false, RAW_HOOK = () => undefined, SIN_DATOS = false;
const PROV = { "api.deepseek.com": "deepseek", "api.cerebras.ai": "cerebras", "api.groq.com": "groq", "openrouter.ai": "openrouter", "integrate.api.nvidia.com": "nvidia", "generativelanguage.googleapis.com": "gemini" };
let RAW_ACT = 0, RAW_MAX = 0, RAW_DEMORA = 0;
let PEDIDOS = 0, LIMITE = 50;   // como el plan gratuito de Cloudflare: 50 pedidos externos por consulta
globalThis.fetch = async (url, op = {}) => {
  if (++PEDIDOS > LIMITE) throw new Error("Too many subrequests");
  const u = new URL(String(url));
  if (u.hostname === "raw.githubusercontent.com") {
    const ruta = decodeURIComponent(u.pathname.replace("/silvia-mov/normativa-mercosur/main/", ""));
    RAW_ACT++; RAW_MAX = Math.max(RAW_MAX, RAW_ACT);
    try { if (RAW_DEMORA) await new Promise((x) => setTimeout(x, RAW_DEMORA)); } finally { RAW_ACT--; }
    const otro = RAW_HOOK(ruta, String(url));   // para simular cachés viejas y cambios de versión
    if (otro !== undefined) return new Response(otro, { status: 200 });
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
    resp = cods.length && !SIN_DATOS ? cods.map((c) => `${c}: dispone lo pertinente.`).join("\n") + NOTAS_EXTRA : "SIN DATOS";
  } else resp = tarea === "enlazar" ? "Esquema." : RESP_FN(usu);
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
// PERFIL=1: mide CPU y memoria del Worker (sin la red simulada) en las consultas reales, con candidatos como la página
if (process.env.PERFIL) {
  const casos = JSON.parse(fs.readFileSync(path.join(RAIZ, "pruebas/lectura/cloudflare/consultas.json"), "utf8"));
  const filas = [];
  for (const [id, preg, nombrada, bq] of casos) {
    const cs = candidatosPagina(preg, nombrada, bq || []);
    global.gc?.(); const m0 = process.memoryUsage().heapUsed; let pico = m0;
    const timer = setInterval(() => { pico = Math.max(pico, process.memoryUsage().heapUsed); }, 5);
    const c0 = process.cpuUsage(), t0 = Date.now();
    const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: bq || [], candidatos: cs });
    const c = process.cpuUsage(c0); clearInterval(timer);
    filas.push({ id, estado: r.estado, cpu_ms: Math.round((c.user + c.system) / 1000), pared_ms: Date.now() - t0, memoria_pico_mb: Math.round((pico - m0) / 1e5) / 10,
      pedidos: r.j.traza?.pedidos, etapas: r.j.traza?.pedidos_por_etapa, tiempos: r.j.traza?.tiempos_ms, descargadas: r.j.traza?.descargadas });
  }
  console.log(JSON.stringify(filas, null, 1)); process.exit(0);
}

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
  tabla.push({ cod, largo: t.length, posicion: pos, antes, despues: leido(desp.log, obj), enviado: det.car_procesados, parcial: det.estado !== "completa", obj });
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
  ok("Pregunta exhaustiva: la 03/94 nombrada se lee completa (todos los bloques)", env2.find((t) => t.codigo === "Dec. CMC 03/94")?.bloques_procesados === env2.find((t) => t.codigo === "Dec. CMC 03/94")?.bloques, JSON.stringify(a.j.traza));
  ok("Pregunta exhaustiva con 30.000: cada bloque enviado se procesó o su norma quedó marcada con el motivo (nada se pierde en silencio)",
    env2.filter((t) => t.bloques_seleccionados).every((t) => t.bloques_procesados === t.bloques_seleccionados || t.motivos.length), `${enviados} bloques; con motivo: ${env2.filter((t) => t.bloques_procesados < t.bloques_seleccionados).map((t) => t.codigo + " (" + t.motivos.join("; ") + ")").join("; ") || "ninguno"}`);
  ok("Tope de 24 llamadas de lectura: no se supera y lo que quedó fuera lleva el motivo", a.j.traza.llamadas_lectura <= 24 && (a.j.traza.llamadas_lectura < 24 || env2.some((t) => t.motivos.some((m) => /24 llamadas/.test(m)))), `llamadas ${a.j.traza.llamadas_lectura}`);
  const resp30 = a.log.find((x) => x.tarea === "responder");
  ok("Cifras de la interfaz = cifras que recibe el agente que responde", !!resp30 && resp30.texto.includes(`Normas candidatas: ${a.j.traza.candidatas}; leídas completas: ${a.j.traza.completas}; leídas en parte: ${a.j.traza.parciales}; sin leer: ${a.j.traza.sin_leer}; con versión no verificada: ${a.j.traza.no_verificadas}.`));
  ok("Conteo por rangos únicos: procesado ≤ enviado ≤ seleccionado ≤ texto, y una norma completa suma exactamente su largo",
    env2.every((t) => t.car_procesados <= t.car_enviados && t.car_enviados <= t.car_seleccionados && t.car_seleccionados <= t.caracteres) &&
    env2.filter((t) => t.estado === "completa").every((t) => Math.abs(t.car_procesados - t.caracteres) <= t.bloques), "");
  // b) cambio de proveedor: deepseek (300.000) falla siempre, responde groq (30.000): los lotes se rearman, nada se pierde
  FALLAR = (p) => p === "deepseek";
  const b = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  FALLAR = () => false;
  const nb = b.j.normas || [];
  ok("Cambio de proveedor (300.000 → 30.000): lo que no entra pasa a otro lote; todo se procesa o queda marcado con el motivo",
    nb.filter((t) => t.bloques_seleccionados).every((t) => t.bloques_procesados === t.bloques_seleccionados || t.motivos.length), JSON.stringify(b.j.traza));
  ok("Reintento con otro proveedor no infla el conteo (bloques procesados ≤ bloques del texto)", nb.every((t) => t.bloques_procesados <= t.bloques && t.car_procesados <= t.caracteres));
  // misma prueba con una pregunta puntual (sin lectura completa): debe procesarse todo
  FALLAR = (p) => p === "deepseek";
  const b2 = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: "¿Qué restricciones tiene la posición 9701 a 9705?", busquedas: ["9701 a 9705"], candidatos: cs });
  FALLAR = () => false;
  const nb2 = b2.j.normas || [];
  ok("Cambio de proveedor en pregunta puntual: todos los bloques enviados se procesan", nb2.filter((t) => t.bloques_seleccionados).every((t) => t.bloques_procesados === t.bloques_seleccionados), JSON.stringify(b2.j.traza));
  ok("Cambio de proveedor: groq nunca recibe más de 30.000", b.log.filter((x) => x.prov === "groq" && x.tarea === "leer").every((x) => x.sis + x.usu <= 30000));
  // c) fallo de un lote en todos los proveedores: se informa como error de lectura, no como ausencia
  FALLAR = (p, t, u) => t === "leer" && u.includes("===== Dec. CMC 03/94");
  const c = await preguntar(W, ENV(["deepseek", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  FALLAR = () => false;
  const resp = c.log.find((x) => x.tarea === "responder");
  ok("Fallo de un lote: la traza lo marca como error y el agente que responde recibe el aviso (no «no existe»)",
    (c.j.normas || []).some((t) => t.codigo === "Dec. CMC 03/94" && t.motivos.some((m) => /falló la lectura/.test(m))) && !!resp && /03\/94[^\n]*(NO se leyó|EN PARTE)/.test(resp.texto) && !/No encontré esa información/.test(c.j.respuesta || ""),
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

// ---------- 4c. Versiones: caché vieja, cambio persistente y cambio durante la consulta ----------
{ const cod = "Dec. CMC 19/94", c0 = candidatos("azúcar", cod)[0], ruta = c0.ruta;
  const orig = leer(ruta), viejo = orig.replace("1701", "1799"), otro = orig.replace("1701", "1788");
  const preg = "¿Qué posiciones de azúcar comprende la Dec. CMC 19/94?";
  // a) la caché tiene una versión vieja; al pedir sin caché llega la correcta
  RAW_HOOK = (r, url) => r === ruta && !url.includes("&f=") ? viejo : undefined;
  let r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: [c0] });
  let t = r.j.normas.find((x) => x.ruta === ruta);
  ok("Versión: caché vieja → se pide sin caché y queda verificada", t.verificada === true && t.version_leida === c0.version && leido(r.log, "1701"), `versión ${t.version_leida} = índice ${c0.version}`);
  // b) el archivo cambió de forma persistente
  RAW_HOOK = (r) => r === ruta ? viejo : undefined;
  r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: [{ ...c0, pasajes: [[2000, 2581]] }] });
  t = r.j.normas.find((x) => x.ruta === ruta); const lect = r.log.find((x) => x.tarea === "leer"), resp = r.log.find((x) => x.tarea === "responder");
  ok("Versión: cambio persistente → no verificada, posiciones descartadas y aviso al lector y al que responde",
    t.verificada === false && t.motivos.some((m) => /posiciones descartadas/.test(m)) && lect.texto.includes("[VERSIÓN NO VERIFICADA") && resp.texto.includes("VERSIÓN NO VERIFICADA") && r.j.no_verificadas.includes(cod),
    `versión leída ${t.version_leida} ≠ índice ${c0.version}; no_verificadas ${JSON.stringify(r.j.no_verificadas)}`);
  // c) cambia entre la primera descarga y el reintento
  let n = 0; RAW_HOOK = (r) => r === ruta ? (n++ === 0 ? viejo : otro) : undefined;
  r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: [c0] });
  t = r.j.normas.find((x) => x.ruta === ruta);
  ok("Versión: cambio durante la consulta → no verificada (no se cita como verificada)", t.verificada === false && r.j.traza.no_verificadas === 1 && n === 2, `descargas ${n}`);
  RAW_HOOK = () => undefined;
}

// ---------- 4d. Mismo código, archivos distintos (ruta y versión por separado) ----------
{ // el índice tiene un archivo por norma; el Worker igual debe separar archivos de la misma norma (p. ej. texto y anexo)
  const cod = "Dec. CMC 06/10", base = candidatos("x", cod)[0];
  const anexo = fs.readdirSync(path.join(RAIZ, "decisiones/2010")).find((f) => f.startsWith("DEC_006-2010_ES_anexo"));
  const cs = [base, { ...base, ruta: "decisiones/2010/" + anexo, version: "", pasajes: [] }];
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: `¿Qué dispone la ${cod}?`, busquedas: [], candidatos: cs });
  const ts = r.j.normas.filter((t) => t.codigo === cod);
  ok(`Mismo código (${cod}), dos archivos: la traza los separa por ruta y versión`, ts.length === 2 && ts[0].ruta !== ts[1].ruta && ts[0].version_leida !== ts[1].version_leida && ts[0].verificada === true && ts[1].verificada === null, ts.map((t) => t.ruta.split("/").pop() + "@" + t.version_leida).join(" · "));
}

// ---------- 4e. Pregunta exhaustiva que supera el tope de 600.000 caracteres ----------
{ const cods = ["Dec. CMC 02/94", "Dec. CMC 03/94", "Dec. CMC 29/00", "Dec. CMC 01/93"];
  const cs = cods.map((c) => ({ ...candidatos("lista", c)[0], nombrada: true }));
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: "Enumerá todas las medidas que establecen las decisiones 02/94, 03/94, 29/00 y 01/93", busquedas: [], candidatos: cs });
  const resp = r.log.find((x) => x.tarea === "responder");
  const completas = r.j.normas.filter((t) => t.bloques_seleccionados === t.bloques).reduce((s, t) => s + t.caracteres, 0);
  ok("Exhaustiva > 600.000: se marca lista incompleta, el motivo queda por norma y se avisa al que responde",
    r.j.traza.exhaustiva_incompleta && r.j.normas.some((t) => t.motivos.some((m) => /600\.000/.test(m))) && !!resp && /lista completa pero se superó/.test(resp.texto) && completas <= 600000,
    `leídas completas ${completas} caracteres; ${JSON.stringify(r.j.traza)}`);
}

// ---------- 4f. Artículo o nota al final de una norma larga, pregunta puntual ----------
{ const preg = "¿Qué dice la nota (4) de la Dec. CMC 70/00 para el código 9613.90.00(4)?";
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: ["9613.90.00 encendedores partes nota 4"], candidatos: candidatos(preg, "Dec. CMC 70/00", ["9613.90.00"]) });
  const t = r.j.normas.find((x) => x.codigo === "Dec. CMC 70/00");
  ok("70/00 (88.000 caracteres): el código 9613.90.00(4) y su nota (4) del final llegan al lector", leido(r.log, "9613.90.00(4)") && leido(r.log, "(4) No se contabilizarán"), `cobertura ${t.cobertura} %, ${t.estado}`);
  const p2 = "¿Qué establece el artículo 137 de la Dec. CMC 29/00?";
  const r2 = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: p2, busquedas: ["Art. 137 subvenciones prohibidas Miembros"], candidatos: candidatos(p2, "Dec. CMC 29/00", ["Art. 137 subvenciones"]) });
  ok("29/00 (145.000 caracteres): el art. 137 llega al lector", leido(r2.log, "Art. 137 - Para estos Miembros"));
}

// ---------- 4g. Índice incompleto en la página ----------
{ SIN_DATOS = true;
  const preg = "¿Qué dice la Dec. CMC 19/94 sobre el cacao?";
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], indice_incompleto: true, candidatos: [candidatos(preg, "Dec. CMC 19/94")[0]] });
  SIN_DATOS = false;
  ok("Índice incompleto: sin datos no se informa como ausencia definitiva", /índice de búsqueda estaba incompleto/.test(r.j.respuesta || "") && /no se puede descartar/.test(r.j.respuesta || ""), r.j.respuesta);
}

// ---------- 4h. Límite de 50 pedidos con reintentos y cambio de proveedor ----------
{ const preg = "¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?";
  const ns = [idx.get("Dec. CMC 01/92")];
  for (const r of buscador.search("asimetrías cronograma medidas plazos")) { const n = FRAG[r.id][0]; if (!ns.includes(n)) ns.push(n); if (ns.length >= 160) break; }
  const cs = ns.map((n) => ({ ...candidatos(preg, NORMAS[n][0])[0], nombrada: NORMAS[n][0] === "Dec. CMC 01/92" }));
  FALLAR = (p) => p === "deepseek";                                       // cada lote reintenta con otro proveedor
  RAW_HOOK = (r, url) => r === cs[1].ruta && !url.includes("&f=") ? "viejo" : undefined;   // y una descarga se repite sin caché
  let maxPedidos = 0; const f0 = globalThis.fetch;
  const r = await preguntar(W, ENV(["deepseek", "gemini", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  maxPedidos = PEDIDOS; FALLAR = () => false; RAW_HOOK = () => undefined;
  ok("50 pedidos con reintentos de proveedor y de descarga: nunca se supera y responde", maxPedidos <= 50 && r.estado === 200 && !!r.j.respuesta, `pedidos ${maxPedidos} (traza ${r.j.traza?.pedidos}); estado ${r.estado}; ${JSON.stringify(r.j.traza)}`);
}

// ---------- 4h2. Lectura que agota los pedidos: enlazador y respuesta igual entran en 50 ----------
{ const preg = "Enumerá todas las restricciones de la Dec. CMC 03/94 y la Dec. CMC 02/94";
  const cs = ["Dec. CMC 03/94", "Dec. CMC 02/94"].map((c) => ({ ...candidatos("x", c)[0], nombrada: true }));
  FALLAR = (p, t) => t === "leer" && p !== "groq";                   // cada lote prueba 3 proveedores y solo responde el más chico
  const r = await preguntar(W, ENV(["deepseek", "gemini", "groq"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: cs });
  const total = PEDIDOS; FALLAR = () => false;
  const resp = r.log.find((x) => x.tarea === "responder");
  ok("Lectura que agota el presupuesto: total ≤ 50, la respuesta se genera y avisa la cobertura parcial con el motivo",
    total <= 50 && r.estado === 200 && !!resp && /EN PARTE|NO se leyó/.test(resp.texto) && r.j.normas.some((t) => t.motivos.some((m) => /límite de pedidos|24 llamadas/.test(m))),
    `pedidos ${total}; ${JSON.stringify(r.j.traza)}`);
}

// ---------- 4j. Hallazgos de la prueba real en Cloudflare (23/12) ----------
{ // a) memoria: como mucho 6 descargas a la vez (antes las 32 juntas: "exceededResources" en Cloudflare)
  const preg = "¿Qué dice la Dec. CMC 70/00 sobre el código 9613.90.00(4) y su nota (4)?";
  RAW_MAX = 0; RAW_DEMORA = 30;
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 70/00") });
  RAW_DEMORA = 0;
  ok("Memoria: como mucho 6 normas descargándose a la vez", RAW_MAX <= 6 && r.estado === 200, `máximo simultáneo ${RAW_MAX}; descargadas ${r.j.traza?.descargadas}`);
}
{ // b) elección de bloques: la fila «5.2 Identificación de asimetrías | Set/94» (último bloque de la Dec. CMC 01/92) llega al lector
  for (const preg of ["¿Qué plazo indica la Dec. CMC 01/92 con la fecha Set/94 para la identificación de asimetrías?",
                      "¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?"]) {
    const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: [candidatos(preg, "Dec. CMC 01/92")[0]] });
    const leido = r.log.filter((x) => x.tarea === "leer").map((x) => x.texto).join("\n");
    ok(`Elección de bloques: llega «5.2 Identificación de asimetrías | Set/94» (${preg.slice(0, 40)}…)`, /5\.2 Identificación de asimetrías \| Set\/94/.test(leido), r.j.normas?.[0]?.cobertura + " %");
  }
}
{ // c) aviso documental también cuando ningún lector encuentra datos (caso 25/94: el Código está en un anexo no cargado)
  SIN_DATOS = true;
  const preg = "¿Cuál es el contenido del artículo 185 del Código Aduanero aprobado por la Dec. CMC 25/94?";
  const c = { ...candidatos(preg, "Dec. CMC 25/94")[0], aviso: "el texto del Código Aduanero (anexo) no está cargado" };
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: [c] });
  SIN_DATOS = false;
  ok("Sin datos: la respuesta incluye el aviso documental de la norma", /Aviso: en Dec\. CMC 25\/94, el texto del Código Aduanero/.test(r.j.respuesta || ""), r.j.respuesta);
}

// ---------- 4k. Dictamen 1A.2 ----------
{ // Punto 3: pedidos contados hasta el final = registro independiente de la red simulada, con y sin reintentos
  for (const [nombre, falla] of [["sin fallas", () => false], ["con reintentos en lectura, enlace y respuesta", (p) => p === "deepseek"]]) {
    const preg = "¿Qué dispone el ARTICULO 84 de la Dec. CMC 16/94?";
    FALLAR = falla;
    const r = await preguntar(W, ENV(["deepseek", "gemini"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 16/94") });
    FALLAR = () => false;
    const t = r.j.traza || {}, sumaEt = Object.values(t.pedidos_por_etapa || {}).reduce((a, b) => a + b, 0);
    const fallasRed = r.log.filter((x) => x.prov === "deepseek").length * (nombre.startsWith("con") ? 1 : 0);
    const fallasTraza = Object.values(t.intentos_fallidos || {}).reduce((a, b) => a + b, 0);
    ok(`Pedidos (${nombre}): traza = registro independiente, incluye enlazador y respuesta, suma por etapa = total`,
      r.estado === 200 && t.pedidos === PEDIDOS && sumaEt === t.pedidos && t.pedidos_por_etapa.enlazar >= 1 && t.pedidos_por_etapa.responder >= 1 && fallasTraza === fallasRed,
      `traza ${t.pedidos}, red ${PEDIDOS}, etapas ${JSON.stringify(t.pedidos_por_etapa)}, fallidos ${JSON.stringify(t.intentos_fallidos)} (red ${fallasRed}), límite ${t.limite_pedidos}, ${t.entorno}`);
  }
  // planificación: otra invocación, con su propio conteo
  const rp = await (async () => { LOG = []; PEDIDOS = 0; const x = await W.fetch(new Request("https://w.local/", { method: "POST", headers: { Origin: "https://silvia-mov.github.io" }, body: JSON.stringify({ paso: "planear", pregunta: "¿Qué es el FOCEM?" }) }), ENV(["deepseek"]), { waitUntil() {} }); return x.json(); })();
  ok("Planificación: informa sus propios pedidos (otra invocación)", rp.pedidos === PEDIDOS && rp.pedidos >= 1, `planear ${rp.pedidos}, red ${PEDIDOS}`);
}
{ // Punto 2: coincidencias literales (01/92: dos filas «5.2 Identificación de asimetrías», Jun/93 y Set/94)
  const preg = "¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?";
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 01/92") });
  const ev = r.j.evidencia || [], resp = r.log.find((x) => x.tarea === "responder")?.texto || "";
  ok("Evidencia literal: las dos filas (Jun/93 y Set/94) con encabezado, llegan seleccionadas, enviadas y procesadas, y al agente que responde",
    ev.length === 2 && ev.map((e) => e.clave).join() === "Jun/93,Set/94" && ev.every((e) => e.en_seleccion && e.enviado && e.procesado && e.superior) &&
    /\| Jun\/93/.test(resp) && /\| Set\/94/.test(resp), JSON.stringify(ev.map((e) => [e.id, e.bloque, e.clave, e.en_seleccion, e.enviado, e.procesado, e.superior?.lineas_antes])));
  ok("Evidencia literal: si la respuesta omite una fila, se agrega tal como está en la norma (sin inventar)",
    /Coincidencias literales que la respuesta no menciona/.test(r.j.respuesta) && /Set\/94/.test(r.j.respuesta) && ev.every((e) => e.en_respuesta === false), r.j.respuesta.slice(-300));
  RESP_FN = () => "La fila «5.2 Identificación de asimetrías» figura con Jun/93 y, en otro bloque, con Set/94 (encabezado superior más cercano a 113 líneas) [Dec. CMC 01/92, Anexo].";
  const r2 = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 01/92") });
  RESP_FN = () => "Respuesta simulada.";
  ok("Evidencia literal: si la respuesta menciona ambas, no se agrega nada", !/Coincidencias literales/.test(r2.j.respuesta) && r2.j.evidencia.every((e) => e.en_respuesta), r2.j.respuesta);
  const pr = "¿Qué plazo indica la Dec. CMC 01/92 con la fecha Set/94 para la identificación de asimetrías?";
  const r3 = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: pr, busquedas: [], candidatos: candidatos(pr, "Dec. CMC 01/92") });
  ok("Evidencia literal: «Set/94» se trata como fecha y recupera la fila 5.2", (r3.j.evidencia || []).some((e) => /5\.2 Identificación de asimetrías \| Set\/94/.test(e.texto)), JSON.stringify((r3.j.evidencia || []).map((e) => e.texto)));
  const p9 = "¿Qué plazo fija la Dec. CMC 09/93 para el punto «5.2 Identificación de asimetrías» de la Comisión de Seguridad e Higiene en el Trabajo?";
  const r9 = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: p9, busquedas: [], candidatos: candidatos(p9, "Dec. CMC 09/93") });
  ok("Evidencia literal: 09/93 «Setiembre 94»", (r9.j.evidencia || []).some((e) => /Setiembre 94/.test(e.texto)), JSON.stringify((r9.j.evidencia || []).map((e) => e.texto)));
  const p3 = "¿Qué restricciones establece la Dec. CMC 03/94 para las posiciones 9701 a 9705?";
  const r4 = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: p3, busquedas: [], candidatos: candidatos(p3, "Dec. CMC 03/94") });
  ok("Evidencia literal: 03/94 intervalo exacto «9701 a 9705» marcado como exacto (4 filas)", (r4.j.evidencia || []).filter((e) => e.exacta).length === 4, JSON.stringify((r4.j.evidencia || []).map((e) => [e.texto.slice(0, 40), e.exacta])));
}
{ // Punto 4: archivos fuera del índice
  for (const [cod, preg, re] of [["Dec. CMC 06/10", "¿Qué obras viales en Paraguay financia la Dec. CMC 06/10?", /anexo-2 ES/],
                                  ["Dec. CMC 56/00", "¿Qué compromisos específicos de servicios contiene la Dec. CMC 56/00?", /anexo-1 ES.*anexo-3 ES/]]) {
    const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, cod) });
    const resp = r.log.find((x) => x.tarea === "responder")?.texto || "";
    ok(`Fuera del índice: ${cod} avisa sus anexos no leídos y no se presenta como exhaustiva`,
      new RegExp(cod.replace(/[.\/]/g, "\\$&") + " tiene \\d+ archivo\\(s\\) FUERA DEL ÍNDICE").test(resp) && re.test(resp) && r.j.traza.con_archivos_fuera_del_indice >= 1, resp.split("COBERTURA")[1]?.slice(0, 400));
  }
}

// ---------- 4m. Segunda revisión del dictamen: verificación por identidad de fila ----------
{ const { evidenciaLiteral, anclasDe, verificarRespuesta, noAcreditadasDe } = W._pruebas;
  const txt = W._pruebas.normalizar(leer(rutaDe(NORMAS[idx.get("Dec. CMC 01/92")][3])));
  const bl = W._pruebas.bloquesDe(txt);
  const pq = (preg) => W._pruebas.terminosDe([preg]).filter((w) => !/\d/.test(w));          // como el Worker
  const mk = (preg) => evidenciaLiteral(txt, bl, anclasDe(preg, ["01/92"]), pq(preg)).map((e) => ({ ...e, codigo: "Dec. CMC 01/92" }));
  const ev = mk("¿Qué plazo indica la Dec. CMC 01/92 con la fecha Set/94 para la identificación de asimetrías?");
  const V = (t, extra = {}) => verificarRespuesta(t, { evidencia: ev, ...extra });
  const m1 = V("La fila «3.2.3 Presentación de propuestas» tiene plazo Set/94 [Dec. CMC 01/92, Anexo].").mencionadas;
  const m2 = V("La fila «5.2 Identificación de asimetrías» tiene plazo Set/94 [Dec. CMC 01/92, Anexo].").mencionadas;
  const m3 = V("En la Dec. CMC 01/92 aparece Set/94.").mencionadas;
  const m4 = V("La Dec. CMC 01/92 fija Set/94 para «3.2.3 Presentación de propuestas» y para «5.2 Identificación de asimetrías».").mencionadas;
  const m5 = V("La fila «5.2 Identificación de asimetrías» tiene plazo Set/94 [Dec. CMC 09/93, Anexo]. La Dec. CMC 01/92 también se menciona.");
  ok("Evidencia negativa: E1 (3.2.3 | Set/94) y E2 (5.2 | Set/94) son filas distintas; solo E1 → E2 ausente, y viceversa; la fecha sola no acredita ninguna; ambas → ambas; citada a otra norma → no cuenta",
    ev.length === 2 && m1.E1 && !m1.E2 && !m2.E1 && m2.E2 && !m3.E1 && !m3.E2 && m4.E1 && m4.E2 && !m5.mencionadas.E2 && m5.problemas.some((x) => x.tipo === "atribuida a otra norma"),
    JSON.stringify([ev.map((e) => [e.id, e.punto?.texto, e.descripcion, e.valor]), m1, m2, m3, m4, m5.mencionadas]));
  const evq = mk("¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?");
  const Vq = (t) => verificarRespuesta(t, { evidencia: evq });
  const q1 = Vq("Aparece «5.2 Identificación de asimetrías» con plazo Jun/93 [Dec. CMC 01/92].").mencionadas, q2 = Vq("Aparece «5.2 Identificación de asimetrías» con plazo Set/94 [Dec. CMC 01/92].").mencionadas;
  ok("Evidencia negativa: misma frase con Jun/93 y Set/94: cada valor acredita solo su fila", q1.E1 && !q1.E2 && !q2.E1 && q2.E2, JSON.stringify([q1, q2]));
  const c1 = Vq("La Dec. CMC 01/92 no contiene una fila «5.2 Identificación de asimetrías».").problemas;
  ok("Contradicción: negar una fila que la norma contiene se detecta", c1.some((x) => x.tipo === "posible contradicción"), JSON.stringify(c1));
  const at = V("El plazo es Set/94 para el punto «5.2 Identificación de asimetrías» [Dec. CMC 01/92, SGT Nº 11, punto 5.2].").problemas;
  const atOk = V("El plazo es Set/94 para el punto «5.2 Identificación de asimetrías»; el encabezado superior más cercano es el SGT Nº 11, 113 líneas antes [Dec. CMC 01/92].").problemas;
  ok("Atribución: citar SGT 11 como ubicación cierta de la fila sin encabezado inmediato se detecta; con la salvedad, no",
    at.some((x) => x.tipo === "atribución no acreditada") && !atOk.some((x) => x.tipo === "atribución no acreditada"), JSON.stringify([ev.map((e) => e.atribucion), at, atOk]));
  // c11: tercera coincidencia que solo está en las notas
  const txt3 = W._pruebas.normalizar(leer(rutaDe(NORMAS[idx.get("Dec. CMC 01/93")][3])));
  const a3 = anclasDe("¿Qué dice la Dec. CMC 01/93 sobre «1.2.4 Remisión al GMC para su consideración e instrumentación»?", ["01/93"]);
  const ev3 = evidenciaLiteral(txt3, W._pruebas.bloquesDe(txt3), a3, []).map((e) => ({ ...e, codigo: "Dec. CMC 01/93" }));
  const na = noAcreditadasDe("SGT Nº 2 – Asuntos Aduaneros: 1.2.4 Remisión al GMC para su consideración e instrumentación | Jun/94.", ev3, a3);
  const p3 = verificarRespuesta("Además, las notas reportan esa fila en el SGT Nº 2 con plazo Jun/94 [Dec. CMC 01/93].", { evidencia: ev3, noAcreditadas: na }).problemas;
  ok("Coincidencia solo en las notas (01/93, SGT 2, Jun/94): marcada NO ACREDITADA y, si la respuesta la presenta, se detecta",
    ev3.length === 2 && na.length === 1 && na[0].valor.startsWith("jun") && p3.some((x) => x.tipo === "coincidencia no acreditada"), JSON.stringify([ev3.map((e) => e.valor), na, p3]));
  const cands = [{ codigo: "Dec. CMC 45/04", ruta: "decisiones/2004/x.txt", aviso: "" }, { codigo: "Dec. CMC 25/94", ruta: "y", aviso: "falta el Código" }];
  const pc = verificarRespuesta("No están cargados los textos de la Dec. CMC 45/04 [esquema del enlazador]. La 56/00 fue derogada por la Dec. CMC 29/04. El Código de la Dec. CMC 25/94 no está cargado.", { cands, T: [] }).problemas;
  ok("«No cargado» sin faltante documental, cita interna como fuente y derogación afirmada como efecto se detectan; con faltante confirmado, no",
    pc.some((x) => x.tipo.startsWith("«no cargado»") && x.codigo === "Dec. CMC 45/04" && /no se descargó/.test(x.detalle)) && !pc.some((x) => x.codigo === "Dec. CMC 25/94") &&
    pc.some((x) => x.tipo === "cita interna como fuente") && pc.some((x) => x.tipo.startsWith("derogación")), JSON.stringify(pc));
  const lim = evidenciaLiteral(txt, bl, anclasDe("¿Qué dice la Dec. CMC 01/92 sobre «5.2 Identificación de asimetrías»?", ["01/92"]), [], 1);
  ok("Límite de coincidencias: se informa el total y cuántas se muestran", lim.length === 1 && lim[0].de_total === 2 && lim[0].mostradas === 1, JSON.stringify(lim.map((e) => [e.de_total, e.mostradas])));
}
{ // Revisión del borrador antes de entregar (una vez) y diferencia entre respuesta original y agregado
  const preg = "¿Qué plazo indica la Dec. CMC 01/92 con la fecha Set/94 para la identificación de asimetrías?";
  let n = 0; RESP_FN = (u) => (++n === 1 ? "El plazo es Set/94 para «5.2 Identificación de asimetrías» [Dec. CMC 01/92, SGT Nº 11, punto 5.2]."
    : "El plazo es Set/94 para «5.2 Identificación de asimetrías»; el encabezado superior más cercano está 113 líneas antes [Dec. CMC 01/92].");
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 01/92") });
  RESP_FN = () => "Respuesta simulada.";
  const t = r.j.traza, ev = r.j.evidencia, e2 = ev.find((e) => e.punto?.texto === "5.2"), e1 = ev.find((e) => e.punto?.texto === "3.2.3");
  ok("Revisión: el borrador con atribución no acreditada se reescribe una vez (pedido de revisión contado), sin advertencias finales; E2 en la respuesta original, E1 agregada",
    r.estado === 200 && r.j.revision.revisada && r.j.revision.problemas_borrador.length && !r.j.revision.problemas_final.length && t.pedidos_por_etapa.revision === 1 &&
    t.pedidos === PEDIDOS && e2.en_respuesta_original && e2.en_respuesta_final && !e2.agregada && e1.agregada && !e1.en_respuesta_original && /agregadas por la verificación/.test(r.j.respuesta) && t.tiempos_ms.total >= 0,
    JSON.stringify([r.j.revision, t.pedidos_por_etapa, ev.map((e) => [e.id, e.en_respuesta_original, e.agregada])]));
}
{ // c11 completo: la lectura informa una tercera fila que no está en el texto; llega marcada NO ACREDITADA al agente que responde
  const preg = "¿Qué dice la Dec. CMC 01/93 sobre «1.2.4 Remisión al GMC para su consideración e instrumentación»?";
  NOTAS_EXTRA = "\nSGT Nº 2: 1.2.4 Remisión al GMC para su consideración e instrumentación | Jun/94";
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: [], candidatos: candidatos(preg, "Dec. CMC 01/93") });
  NOTAS_EXTRA = "";
  const resp = r.log.filter((x) => x.tarea === "responder")[0]?.texto || "";
  ok("c11: la fila de las notas (Jun/94) llega al agente marcada NO ACREDITADA", /NO ACREDITADAS[^\n]*jun\/94/i.test(resp), resp.split("NO ACREDITADAS")[1]?.slice(0, 200));
}
{ // FOCEM con candidatos como la página: las normas fundacionales se descargan y se procesan
  const preg = "¿Qué es el Fondo para la Convergencia Estructural del MERCOSUR (FOCEM)?";
  const bq = ["Fondo para la Convergencia Estructural del MERCOSUR", "FOCEM creación objetivos financiamiento proyectos", "Convergencia estructural y cohesión social MERCOSUR",
    "FOCEM contribución Estados Partes presupuesto", "Fondo Convergencia Estructural MERCOSUR reglamento"];
  const cs = candidatosPagina(preg, null, bq);
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: bq, candidatos: cs });
  const est = ["Dec. CMC 45/04", "Dec. CMC 18/05", "Dec. CMC 01/10"].map((c) => { const t = r.j.normas?.find((x) => x.codigo === c); return [c, !!cs.find((x) => x.codigo === c), t?.descargada, t?.estado]; });
  const sinP = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, busquedas: bq, candidatos: cs.map(({ puntaje, ...c }) => c) });
  const estSin = ["Dec. CMC 45/04", "Dec. CMC 01/10"].map((c) => sinP.j.normas?.find((x) => x.codigo === c)?.descargada);
  ok("FOCEM (candidatos como la página): 45/04, 18/05 y 01/10 se descargan y se procesan con el puntaje de búsqueda (sin puntaje, el reparto viejo no las bajaba)",
    est.every((x) => x[1] && x[2] && x[3] !== "sin leer") && r.j.traza.descargadas <= 32, JSON.stringify([est, "sin puntaje:", estSin, r.j.traza.descargadas]));
}

// ---------- 4l. Puerta de la versión de prueba ----------
{ const kv = new Map(), KV = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => { kv.set(k, v); } };
  const CLAVE = "mi clave con espacios, tildes y ñ; 2026";   // caracteres que una cookie no admite tal cual
  const env = { ...ENV(["deepseek"]), PRUEBA: "1", PRUEBA_TOKEN: CLAVE, PRUEBA_KV: KV, PRUEBA_CUPO: "2", PRUEBA_REF: "0".repeat(40) };
  const f = (u, op = {}) => W.fetch(new Request("https://p.local" + u, op), env, { waitUntil() {} });
  const sin = await f("/prueba/docs/index.html"), sinPost = await f("/", { method: "POST", body: "{}" });
  const form = (v) => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "t=" + v });
  const enUrl = await f("/prueba/entrar?t=" + encodeURIComponent(CLAVE));          // la clave en la dirección no sirve
  const mal = await f("/prueba/entrar", form("otra")), bien = await f("/prueba/entrar?desde=c9", form(encodeURIComponent(CLAVE)));
  const galleta = (bien.headers.get("Set-Cookie") || "").match(/prueba=([^;]+)/)?.[1] || "";
  const conClave = await f("/prueba/docs/index.html", { headers: { Cookie: "prueba=" + CLAVE } });   // la clave misma no sirve de cookie
  const ck = { Cookie: "prueba=" + galleta, Origin: "https://p.local" };
  const q = () => f("/", { method: "POST", headers: ck, body: JSON.stringify({ paso: "planear", pregunta: "hola" }) });
  const a1 = await q(), a2 = await q(), a3 = await q();
  const sinClave = await W.fetch(new Request("https://p.local/", { method: "POST", body: "{}" }), { ...env, PRUEBA_TOKEN: "" }, { waitUntil() {} });
  ok("Puerta de prueba: sin cookie 403 (página y consultas), clave en la dirección no entra, clave mala 403, clave buena con espacios/tildes/ñ (formulario POST) fija cookie HttpOnly con la huella (no la clave), tope diario 429, sin secreto configurado 403",
    sin.status === 403 && sinPost.status === 403 && mal.status === 403 && bien.status === 200 && /location.replace\("\/prueba\/pruebas\/lectura\/cloudflare\/correr.html\?desde=c9"\)/.test(await bien.text()) && enUrl.status === 200 && !enUrl.headers.get("Set-Cookie") && /HttpOnly; Secure; SameSite=Strict/.test(bien.headers.get("Set-Cookie")) &&
    /^[0-9a-f]{64}$/.test(galleta) && !galleta.includes(CLAVE) && conClave.status === 403 &&
    a1.status === 200 && a2.status === 200 && a3.status === 429 && sinClave.status === 403,
    [sin.status, sinPost.status, mal.status, bien.status, a1.status, a2.status, a3.status, sinClave.status].join(","));
  const prod = await W.fetch(new Request("https://p.local/prueba/docs/index.html"), ENV(["deepseek"]), { waitUntil() {} });
  ok("Producción (sin PRUEBA): /prueba/ no existe (405)", prod.status === 405, prod.status);
}

// ---------- 4i. Compatibilidad con la página anterior (manda texto recortado, sin versión ni pasajes) ----------
{ const preg = "¿Qué dice la Dec. CMC 16/94 en su ARTICULO 84?";
  const c = candidatos(preg, "Dec. CMC 16/94")[0];
  const viejo = { codigo: c.codigo, titulo: c.titulo, anio: c.anio, ruta: c.ruta, vigencia: c.vigencia, tipo: c.tipo, rels: "", texto: leer(c.ruta).slice(0, 30000) };
  const r = await preguntar(W, ENV(["deepseek"]), { paso: "responder", pregunta: preg, candidatos: [viejo] });
  const t = (r.j.normas || [])[0] || {};
  ok("Página anterior + Worker nuevo: responde, descarga la norma completa y llega al ARTICULO 84 (versión sin verificar = null)", r.estado === 200 && leido(r.log, "ARTICULO 84") && t.verificada === null, `estado ${r.estado}; ${JSON.stringify(r.j.traza)}`);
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
