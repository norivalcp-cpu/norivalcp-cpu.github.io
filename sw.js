/* Service worker do Norinsane no celular.
   - Serve a tela do app (index.html e scripts) e as imagens a partir do cache do aparelho.
   - Faz o papel do servidor.py do Mac nas rotas de estudo (api/...), guardando no aparelho.
   - O que falta no cache e houver internet: busca no Dropbox na hora. */
const VERSAO = "casca-2026-12-14c";
importScripts("/celular/config.js", "/celular/idb.js", "/celular/dbx.js", "/celular/merge.js", "/celular/qerr.js");

const CASCA = ["/", "/index.html", "/manifest.webmanifest", "/icone-192.png", "/icone-512.png", "/apple-touch-icon.png",
  "/celular/config.js", "/celular/idb.js", "/celular/dbx.js", "/celular/merge.js", "/celular/qerr.js",
  "/celular/sync.js", "/celular/ponte.js", "/celular/celular.css"];
const CACHE_CASCA = "norin-casca-" + VERSAO;
const CACHE_ARQ = "norin-arquivos";
const CFG = self.NORIN_CFG;

self.addEventListener("install", ev => {
  ev.waitUntil(caches.open(CACHE_CASCA).then(c => c.addAll(CASCA)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", ev => {
  ev.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("norin-casca-") && k !== CACHE_CASCA) await caches.delete(k);
    await self.clients.claim();
  })());
});

// ------------------------------------------------------------------ arquivos
const TIPO = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp",
  gif: "image/gif", svg: "image/svg+xml", ico: "image/x-icon" };
const tipoDe = k => TIPO[(k.split(".").pop() || "").toLowerCase()] || "application/octet-stream";
const urlArq = k => self.location.origin + "/__f/" + encodeURI(k.normalize("NFC"));

function chaveDaUrl(p) {
  const dec = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
  const pref = [["/app/", "mne/"], ["/central-assets/", "acervo/"], ["/apoios-assets/", "apoios/"],
    ["/questoes-erradas-assets/", "mne/questoes_erradas_img/"], ["/entrada-mne/", "entrada/"]];
  for (const [u, k] of pref) if (p.startsWith(u)) return (k + dec(p.slice(u.length))).normalize("NFC");
  return null;
}
async function caminhoDropbox(k) {
  const man = await NDB.get("manifesto:mapa");
  if (man && man[k]) return man[k];
  const [p, ...r] = k.split("/"); const resto = r.join("/");
  return { mne: CFG.mne + "/", acervo: "CENTRAL_MNEMONICOS/ACERVO/", apoios: "CENTRAL_MNEMONICOS/ACERVO/APOIOS_APP/",
    entrada: "CENTRAL_MNEMONICOS/ENTRADA MNE/", snap: CFG.mne + "/CELULAR/snap/" }[p] + resto;
}
async function lerArquivo(k) {
  const c = await caches.open(CACHE_ARQ);
  let r = await c.match(urlArq(k));
  if (r) return r;
  try {                                    // não está no aparelho: tenta o Dropbox
    const b = await NDBX.baixar(await caminhoDropbox(k));
    if (!b) return null;
    r = new Response(b.blob, { headers: { "Content-Type": tipoDe(k) } });
    await c.put(urlArq(k), r.clone());
    return r;
  } catch (e) { return null; }
}

const INJETA_HEAD = '<meta name="apple-mobile-web-app-capable" content="yes"><link rel="stylesheet" href="/celular/celular.css">';
const INJETA_FIM = '<script src="/celular/config.js"></script><script src="/celular/idb.js"></script>' +
  '<script src="/celular/dbx.js"></script><script src="/celular/merge.js"></script>' +
  '<script src="/celular/sync.js"></script><script src="/celular/ponte.js"></script>';
async function servirArquivo(k) {
  const r = await lerArquivo(k);
  if (!r) return new Response("Arquivo ainda não baixado: " + k, { status: 404 });
  if (k === "mne/index.html") {
    let html = await r.text();
    html = html.replace(/<\/head>/i, INJETA_HEAD + "</head>").replace(/<\/body>(?![\s\S]*<\/body>)/i, INJETA_FIM + "</body>");
    return new Response(html, { headers: { "Content-Type": TIPO.html, "Cache-Control": "no-store" } });
  }
  return new Response(r.body, { headers: { "Content-Type": tipoDe(k) } });
}

// ------------------------------------------------------------------ rotas de estudo
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": TIPO.json, "Cache-Control": "no-store" } });
let fila = Promise.resolve();
const emFila = f => { const p = fila.then(f, f); fila = p.catch(() => {}); return p; };
const VAZIO = { schemaVersion: 1, _rev: 0, items: {} };
const SO_NO_MAC = "No celular dá para estudar. Cadastrar, editar e mexer em imagens você faz no Mac.";

async function avisar(nome) {
  await NDB.set("sujo:" + nome, Date.now());
  for (const c of await self.clients.matchAll({ includeUncontrolled: true })) c.postMessage({ tipo: "sujo", nome });
}
async function snap(nome) {
  const r = await lerArquivo("snap/" + nome + ".json");
  if (!r) return json(VAZIO);
  try { return json(await r.json()); } catch (e) { return json(VAZIO); }
}
async function gravarEstado(nome, req) {
  let pedido;
  try { pedido = await req.json(); } catch (e) { return json({ ok: false, msg: "json invalido" }, 400); }
  return emFila(async () => {
    const atual = (await NDB.get("st:" + nome)) || {};
    const revAtual = Number(atual._rev || 0);
    if (Number(pedido._rev || 0) !== revAtual) return json({ ok: false, conflito: true, revision: revAtual }, 409);
    if (nome === "estado" && (!pedido.cards || !Object.keys(pedido.cards).length)) return json({ ok: false, msg: "estado sem cards" }, 422);
    pedido._rev = revAtual + 1;
    await NDB.set("st:" + nome, pedido);
    if (nome !== "resumos") await avisar(nome);
    return json({ ok: true, revision: pedido._rev });
  });
}
async function acaoQerr(acao, req) {
  const f = NQERR.ACOES[acao];
  if (!f) return json({ ok: false, msg: SO_NO_MAC }, 403);
  let pedido;
  try { pedido = await req.json(); } catch (e) { return json({ ok: false, msg: "json invalido" }, 400); }
  return emFila(async () => {
    const reg = (await NDB.get("st:qerr")) || JSON.parse(JSON.stringify(VAZIO));
    try {
      const r = f(reg, pedido);
      if (r.gravar) { reg._rev = Number(reg._rev || 0) + 1; await NDB.set("st:qerr", reg); await avisar("qerr"); }
      return json({ ok: true, registro: reg, item: r.item, msg: r.msg });
    } catch (e) {
      if (e instanceof NQERR.Erro) { const o = { ok: false, msg: e.message }; if (e.registro) o.registro = e.registro; return json(o, e.status); }
      throw e;
    }
  });
}
async function api(rota, req) {
  const get = req.method === "GET";
  if (get) {
    if (rota === "api/estado") { const s = await NDB.get("st:estado"); return s ? json(s) : json({ ok: false, msg: "Histórico ainda não baixado" }, 503); }
    if (rota === "api/montabizu/estado") return json((await NDB.get("st:montabizu")) || {});
    if (rota === "api/resumos") return json((await NDB.get("st:resumos")) || {});
    if (rota === "api/questoes-erradas") return json((await NDB.get("st:qerr")) || VAZIO);
    if (rota === "api/edicoes") return snap("edicoes");
    if (rota === "api/apoios") return snap("apoios");
    if (rota === "api/reconhecimento") return snap("reconhecimento");
    if (rota === "api/questoes-corretor") return json({ ok: true, itens: [] });
    if (rota === "api/questoes/status") return json({ ok: false, msg: "Bancos de questões: só no Mac." });
    return json({ ok: false, msg: "rota desconhecida" }, 404);
  }
  if (rota === "api/estado") return gravarEstado("estado", req);
  if (rota === "api/montabizu/estado") return gravarEstado("montabizu", req);
  if (rota === "api/resumos") return gravarEstado("resumos", req);
  if (rota.startsWith("api/questoes-erradas/")) return acaoQerr(rota.slice("api/questoes-erradas/".length), req);
  return json({ ok: false, msg: SO_NO_MAC }, 403);
}

self.addEventListener("fetch", ev => {
  const u = new URL(ev.request.url);
  if (u.origin !== self.location.origin) return;
  const p = u.pathname;
  if (p.startsWith("/app/api/")) {
    ev.respondWith(api(p.slice("/app/".length).replace(/\/+$/, ""), ev.request).catch(e => json({ ok: false, msg: String(e) }, 500)));
    return;
  }
  const k = chaveDaUrl(p);
  if (k && ev.request.method === "GET") { ev.respondWith(servirArquivo(k)); return; }
  if (ev.request.method === "GET") {
    ev.respondWith((async () => {
      const c = await caches.open(CACHE_CASCA);
      const alvo = p === "/" || p === "/index.html" ? "/index.html" : p;
      const hit = await c.match(alvo, { ignoreSearch: true });
      if (hit) return hit;
      try { return await fetch(ev.request); } catch (e) { return new Response("offline", { status: 503 }); }
    })());
  }
});


// ------------------------------------------------------------------ sincronia com o Mac (pelo Dropbox)
const ARQ_ESTADO = { estado: "estado.json", montabizu: "estado_montabizu.json", qerr: "estado_questoes_erradas.json" };
const NOMES = Object.keys(ARQ_ESTADO);

async function empurrarTudo() {
  const res = {};
  for (const nome of NOMES) {
    const d = await emFila(async () => {
      const local = await NDB.get("st:" + nome), base = await NDB.get("st:" + nome + ":base");
      return local && base ? NMERGE.diferenca(nome, base, local) : null;
    });
    if (!d) continue;
    const env = await NDB.get("env:" + nome);
    const can = NMERGE.canon({ itens: d.itens, topo: d.topo });
    if (env && env.canon === can) { await NDB.del("sujo:" + nome); res[nome] = { pendentes: d.n, enviado: false }; continue; }
    if (d.n === 0 && (!env || !env.n)) { await NDB.del("sujo:" + nome); res[nome] = { pendentes: 0 }; continue; }
    const id = (self.crypto.randomUUID && self.crypto.randomUUID()) || (Date.now() + "-" + Math.random().toString(16).slice(2));
    await NDBX.enviar(CFG.mne + "/CELULAR/pendente_" + nome + ".json",
      { id, aparelho: "iPhone", criado: NQERR.agora(), itens: d.itens, topo: d.topo });
    const novos = {}; for (const k of Object.keys(d.itens)) novos[k] = d.itens[k].novo;
    await NDB.set("env:" + nome, { id, itens: novos, canon: can, n: d.n, confirmado: false, quando: Date.now() });
    await NDB.del("sujo:" + nome);
    res[nome] = { pendentes: d.n, enviado: true };
  }
  await NDB.set("sync:empurrado", Date.now());
  return res;
}

async function puxarTudo() {
  const rec = await NDBX.baixarJSON(CFG.mne + "/CELULAR/recibo.json");
  const recibo = (rec && rec.dados) || {};
  const res = {};
  for (const nome of NOMES) {
    const b = await NDBX.baixarJSON(CFG.mne + "/" + ARQ_ESTADO[nome]);
    if (!b || !b.dados || typeof b.dados !== "object") { res[nome] = { erro: "não achei no Dropbox" }; continue; }
    const mac = b.dados;
    res[nome] = await emFila(async () => {
      const local = await NDB.get("st:" + nome);
      if (!local) {
        await NDB.set("st:" + nome, mac); await NDB.set("st:" + nome + ":base", mac);
        return { mudou: true, primeira: true };
      }
      const base = await NDB.get("st:" + nome + ":base");
      const env = await NDB.get("env:" + nome);
      const r = recibo[nome];
      const confirmado = !!(env && !env.confirmado && r && r.id === env.id && Number(mac._rev || 0) >= Number(r.rev || 0));
      const out = NMERGE.puxar(nome, base, local, mac, confirmado ? env.itens : null);
      if (out.mudou) await NDB.set("st:" + nome, out.local);
      await NDB.set("st:" + nome + ":base", mac);
      if (confirmado) await NDB.set("env:" + nome, { ...env, confirmado: true });
      return { mudou: out.mudou, confirmado };
    });
  }
  res.envio = await empurrarTudo();
  await NDB.set("sync:puxado", Date.now());
  return res;
}

let filaSync = Promise.resolve();
function sincronizar(tipo) {
  const p = filaSync.then(() => tipo === "puxar" ? puxarTudo() : empurrarTudo());
  filaSync = p.catch(() => {});
  return p;
}

self.addEventListener("message", ev => {
  const d = ev.data || {}, porta = ev.ports && ev.ports[0];
  const responder = o => porta ? porta.postMessage(o) : (ev.source && ev.source.postMessage(o));
  if (d.tipo === "versao") { responder({ tipo: "versao", versao: VERSAO }); return; }
  if (d.tipo === "puxar" || d.tipo === "empurrar") {
    ev.waitUntil(sincronizar(d.tipo).then(r => responder({ ok: true, r }), e => responder({ ok: false, msg: String(e && e.message || e), semLogin: !!(e && e.semLogin) })));
  }
});
