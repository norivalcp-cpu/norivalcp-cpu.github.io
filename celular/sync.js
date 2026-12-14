/* Sincronia vista pela página: baixa o conteúdo (cards, imagens) e pede ao service worker
   para puxar/empurrar o estudo. */
self.NSYNC = (() => {
  const CFG = self.NORIN_CFG;
  const CACHE_ARQ = "norin-arquivos";
  const urlArq = k => location.origin + "/__f/" + encodeURI(k.normalize("NFC"));
  const TIPO = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
    json: "application/json; charset=utf-8", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
    gif: "image/gif", svg: "image/svg+xml" };
  const tipoDe = k => TIPO[(k.split(".").pop() || "").toLowerCase()] || "application/octet-stream";

  async function sw(msg, limite) {
    const reg = await navigator.serviceWorker.ready;
    const alvo = navigator.serviceWorker.controller || reg.active;
    return new Promise((ok, erro) => {
      const ch = new MessageChannel();
      const t = setTimeout(() => erro(new Error("O celular demorou demais para responder. Tente de novo.")), limite);
      ch.port1.onmessage = e => { clearTimeout(t); e.data && e.data.ok ? ok(e.data.r) : erro(Object.assign(new Error(e.data && e.data.msg || "falhou"), { semLogin: e.data && e.data.semLogin })); };
      alvo.postMessage(msg, [ch.port2]);
    });
  }
  const puxar = () => sw({ tipo: "puxar" }, 120000);
  const empurrar = () => sw({ tipo: "empurrar" }, 90000);

  async function manifesto() {
    const b = await NDBX.baixarJSON(CFG.mne + "/CELULAR/manifesto.json");
    if (!b) throw new Error("O Mac ainda não preparou o pacote do celular. Abra o Norinsane no Mac e espere 1 minuto.");
    return b.dados;
  }
  async function plano(man) {
    const ver = (await NDB.get("arq:versoes")) || {};
    const falta = man.arquivos.filter(e => ver[e.k] !== e.t + ":" + e.m);
    return { falta, bytes: falta.reduce((s, e) => s + e.t, 0), ver };
  }

  async function baixarConteudo(progresso, man) {
    man = man || await manifesto();
    await NDB.set("manifesto:mapa", Object.fromEntries(man.arquivos.map(e => [e.k, e.d])));
    const { falta, bytes, ver } = await plano(man);
    const cache = await caches.open(CACHE_ARQ);
    let feitos = 0, feitosBytes = 0, erros = 0, desdeSalvo = 0;
    const fila = falta.slice().sort((a, b) => (a.k.endsWith(".js") || a.k.endsWith(".html") ? -1 : 0) - (b.k.endsWith(".js") || b.k.endsWith(".html") ? -1 : 0));
    async function trabalhador() {
      while (fila.length) {
        const e = fila.shift();
        try {
          const b = await NDBX.baixar(e.d);
          if (!b || b.blob.size !== e.t) { erros++; }
          else {
            await cache.put(urlArq(e.k), new Response(b.blob, { headers: { "Content-Type": tipoDe(e.k) } }));
            ver[e.k] = e.t + ":" + e.m; feitos++; feitosBytes += e.t;
            if (++desdeSalvo >= 25) { desdeSalvo = 0; await NDB.set("arq:versoes", ver); }
          }
        } catch (err) {
          erros++;
          if (err && err.semLogin) throw err;
        }
        progresso && progresso({ feitos, total: falta.length, feitosBytes, bytes, erros });
      }
    }
    await Promise.all(Array.from({ length: 6 }, trabalhador));
    const validos = new Set(man.arquivos.map(e => e.k));
    for (const k of Object.keys(ver)) if (!validos.has(k)) { delete ver[k]; await cache.delete(urlArq(k)); }
    await NDB.set("arq:versoes", ver);
    await NDB.set("arq:baixado", { quando: Date.now(), gerado: man.gerado, erros, total: man.arquivos.length });
    return { feitos, erros, total: falta.length };
  }

  async function resumo() {
    const [ult, emp, baix] = await Promise.all([NDB.get("sync:puxado"), NDB.get("sync:empurrado"), NDB.get("arq:baixado")]);
    let pend = 0;
    for (const n of ["estado", "montabizu", "qerr"]) if (await NDB.get("sujo:" + n)) pend++;
    return { puxado: ult || 0, empurrado: emp || 0, baixado: baix || null, sujo: pend };
  }

  return { puxar, empurrar, manifesto, plano, baixarConteudo, resumo };
})();
