// Prueba de la página (docs/index.html) con fragmentos_resto.json lento, caído y recuperado. Sin IA: el Worker se simula.
// Uso: node pruebas/lectura/pagina/probar_indice_incompleto.js   (necesita Playwright y Python para servir docs/)
const { chromium } = require("playwright"); const { spawn } = require("child_process"); const path = require("path");
const DOCS = path.resolve(__dirname, "../../../docs"); const PUERTO = 8766;
const res = []; const ok = (n, c, d = "") => { res.push([c ? "OK" : "FALLA", n, d]); };
(async () => {
  const srv = spawn("python3", ["-m", "http.server", String(PUERTO)], { cwd: DOCS, stdio: "ignore" });
  await new Promise((r) => setTimeout(r, 4000));
  const b = await chromium.launch();
  try {
    let modo = "lento", pedidos = [];
    const pagina = async () => {
      const p = await b.newPage(); p.on("pageerror", (e) => res.push(["FALLA", "error de la página", e.message]));
      await p.route("**/datos/fragmentos_resto.json*", async (r) => {
        if (modo === "caido") return r.fulfill({ status: 503, body: "" });
        if (modo === "lento") await new Promise((x) => setTimeout(x, 8000));
        return r.continue();
      });
      await p.route((u) => u.href.startsWith("https://w.prueba/"), async (r) => {
        const d = JSON.parse(r.request().postData() || "{}"); pedidos.push(d);
        if (d.paso === "planear") return r.fulfill({ json: { busquedas: [] } });
        if (d.paso === "responder") return r.fulfill({ json: { respuesta: "No encontré esa información en las 1 normas que se leyeron (el índice de búsqueda estaba incompleto), así que no se puede descartar que el tema esté en la normativa.", usadas: [], modelo: "simulado", agentes: [],
          traza: { candidatas: 3, completas: 1, parciales: 0, sin_leer: 2, no_verificadas: 0, citadas: 0, indice_incompleto: d.indice_incompleto } } });
        return r.fulfill({ json: { total: 0, cupo: 50, quedan: 50 } });
      });
      await p.goto(`http://localhost:${PUERTO}/index.html?worker=https://w.prueba/`);
      await p.waitForSelector("#pregunta:not([disabled])", { timeout: 120000 }).catch(async (e) => { console.log("URL", p.url(), (await p.content()).slice(0, 300)); throw e; });
      return p;
    };
    const visible = (p) => p.evaluate(() => !document.getElementById("estado-resto").hidden ? document.getElementById("estado-resto-txt").textContent : "");
    const preguntar = async (p) => { pedidos = []; await p.fill("#pregunta", "¿Qué dice la Dec. CMC 02/94 sobre NL/VL826?"); await p.click("#enviar");
      for (let i = 0; i < 120 && !pedidos.some((x) => x.paso === "responder"); i++) await p.waitForTimeout(500);
      await p.waitForTimeout(1500);
      return pedidos.find((x) => x.paso === "responder"); };
    // 1) archivo lento
    let p = await pagina();
    const t1 = await visible(p);
    ok("Lento: mientras carga se ve el aviso de índice incompleto", /Índice incompleto: todavía se está cargando/.test(t1), t1);
    const d1 = await preguntar(p);
    ok("Lento: la consulta hecha durante la carga avisa al asistente (indice_incompleto: true)", d1 && d1.indice_incompleto === true);
    ok("Lento: la línea de cobertura de la respuesta muestra que el índice estaba incompleto", /índice de búsqueda estaba incompleto/.test(await p.textContent("#chat")));
    await p.waitForFunction(() => document.getElementById("estado-resto").hidden, null, { timeout: 60000 });
    ok("Lento: al terminar, el aviso desaparece e INDICE_COMPLETO = true", await p.evaluate(() => INDICE_COMPLETO));
    const d1b = await preguntar(p);
    ok("Lento: después de cargar, indice_incompleto: false", d1b && d1b.indice_incompleto === false);
    await p.close();
    // 2) archivo caído y 3) recuperación con «Reintentar»
    modo = "caido"; p = await pagina();
    await p.waitForFunction(() => /no se pudo cargar/.test(document.getElementById("estado-resto-txt").textContent), null, { timeout: 30000 });
    ok("Caído: aviso de índice incompleto con botón Reintentar", await p.evaluate(() => !document.getElementById("reintentar-resto").hidden), await visible(p));
    const d2 = await preguntar(p);
    ok("Caído: la consulta avisa al asistente (indice_incompleto: true)", d2 && d2.indice_incompleto === true);
    modo = "bien"; await p.click("#reintentar-resto");
    await p.waitForFunction(() => document.getElementById("estado-resto").hidden, null, { timeout: 60000 });
    const n = await p.evaluate(() => DATOS.fragmentos.length);
    ok("Recuperación: tras Reintentar el aviso desaparece e INDICE_COMPLETO = true", await p.evaluate(() => INDICE_COMPLETO), `${n} fragmentos`);
    await p.click("#reintentar-resto").catch(() => {});   // un segundo clic (botón oculto) no duplica fragmentos
    ok("Recuperación: no se duplican fragmentos", (await p.evaluate(() => DATOS.fragmentos.length)) === n);
    await p.close();
  } finally { await b.close(); srv.kill(); }
  for (const [e, n2, d] of res) console.log(`  ${e.padEnd(5)} ${n2}${d ? "  [" + d + "]" : ""}`);
  console.log(`\n${res.filter((x) => x[0] === "OK").length} de ${res.length} pruebas de página OK.`);
  process.exit(res.some((x) => x[0] !== "OK") ? 1 : 0);
})();
