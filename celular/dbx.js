/* Cliente mínimo do Dropbox (login PKCE, sem servidor). Página e service worker. */
self.NDBX = (() => {
  const CFG = self.NORIN_CFG;
  const API = (CFG.apiBase || "https://api.dropboxapi.com") + "/2/";
  const CONT = (CFG.contBase || "https://content.dropboxapi.com") + "/2/";
  const TOKEN = (CFG.apiBase || "https://api.dropboxapi.com") + "/oauth2/token";

  // Cabeçalho Dropbox-API-Arg só aceita ASCII: acentos viram \uXXXX.
  const argHeader = o => JSON.stringify(o).replace(/[\u007f-￿]/g,
    c => "\\u" + ("000" + c.charCodeAt(0).toString(16)).slice(-4));
  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const espera = ms => new Promise(r => setTimeout(r, ms));

  /* Login sem redirecionamento: o Dropbox mostra um código e você cola no app.
     (No ícone da tela de início do iPhone, voltar de outro site para o app é instável.) */
  async function linkDeLogin(novo) {
    // Mantém o mesmo link enquanto o login não termina: se o app recarregar no meio, o código continua valendo.
    const salvo = await NDB.get("dbx:link");
    if (!novo && salvo && await NDB.get("dbx:verifier")) return salvo;
    const bytes = crypto.getRandomValues(new Uint8Array(48));
    const verifier = b64url(bytes);
    const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    await NDB.set("dbx:verifier", verifier);
    const u = new URL("https://www.dropbox.com/oauth2/authorize");
    u.search = new URLSearchParams({
      client_id: CFG.appKey, response_type: "code", code_challenge: challenge,
      code_challenge_method: "S256", token_access_type: "offline"
    });
    await NDB.set("dbx:link", u.toString());
    return u.toString();
  }

  async function tokenPost(params) {
    const r = await fetch(TOKEN, {
      method: "POST", body: new URLSearchParams(params)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error("Dropbox recusou o login: " + (j.error_description || j.error || r.status));
    return j;
  }

  async function concluirLogin(code) {
    const verifier = await NDB.get("dbx:verifier");
    if (!verifier) throw new Error("Toque de novo em \u201cAbrir o Dropbox\u201d e copie o código novo.");
    const j = await tokenPost({ code: String(code).trim(), grant_type: "authorization_code", client_id: CFG.appKey,
      code_verifier: verifier });
    await NDB.set("dbx:auth", { access: j.access_token, refresh: j.refresh_token,
      expira: Date.now() + (j.expires_in - 120) * 1000, conta: j.account_id });
    await NDB.del("dbx:verifier"); await NDB.del("dbx:link");
  }

  let renovando = null;
  async function token() {
    const a = await NDB.get("dbx:auth");
    if (!a || !a.refresh) throw Object.assign(new Error("Sem login no Dropbox"), { semLogin: true });
    if (a.access && a.expira > Date.now()) return a.access;
    if (!renovando) renovando = (async () => {
      const j = await tokenPost({ grant_type: "refresh_token", refresh_token: a.refresh, client_id: CFG.appKey });
      await NDB.set("dbx:auth", { ...a, access: j.access_token, expira: Date.now() + (j.expires_in - 120) * 1000 });
      return j.access_token;
    })().finally(() => { renovando = null; });
    return renovando;
  }

  async function chamar(url, init, tentativa = 0) {
    const tk = await token();
    init.headers = { ...(init.headers || {}), Authorization: "Bearer " + tk };
    let r;
    try { r = await fetch(url, init); }
    catch (e) { if (tentativa < 3) { await espera(800 * (tentativa + 1)); return chamar(url, init, tentativa + 1); } throw e; }
    if (r.status === 401 && tentativa < 1) {
      const a = await NDB.get("dbx:auth"); if (a) { a.expira = 0; await NDB.set("dbx:auth", a); }
      return chamar(url, init, tentativa + 1);
    }
    if ((r.status === 429 || r.status >= 500) && tentativa < 5) {
      const ra = +(r.headers.get("Retry-After") || 0);
      await espera(Math.max(ra * 1000, 700 * 2 ** tentativa));
      return chamar(url, init, tentativa + 1);
    }
    return r;
  }

  async function rpc(rota, args) {
    const r = await chamar(API + rota, { method: "POST", headers: { "Content-Type": "application/json" },
      body: args === undefined ? "null" : JSON.stringify(args) });
    const j = await r.json().catch(() => null);
    if (!r.ok) { const e = new Error("Dropbox " + rota + ": " + (j && j.error_summary || r.status)); e.status = r.status; e.detalhe = j; throw e; }
    return j;
  }

  // Pasta raiz (Prático): o nome no Dropbox pode vir em outra forma Unicode; achamos pela lista.
  async function raiz() {
    const salvo = await NDB.get("dbx:raiz");
    if (salvo) return salvo;
    let j = await rpc("files/list_folder", { path: "", limit: 2000 });
    const alvo = CFG.raizNome.normalize("NFC").toLowerCase();
    for (;;) {
      const e = j.entries.find(x => x[".tag"] === "folder" && x.name.normalize("NFC").toLowerCase() === alvo);
      if (e) { await NDB.set("dbx:raiz", e.path_lower); return e.path_lower; }
      if (!j.has_more) break;
      j = await rpc("files/list_folder/continue", { cursor: j.cursor });
    }
    throw new Error("Não achei a pasta " + CFG.raizNome + " no seu Dropbox.");
  }
  const caminho = async rel => (await raiz()) + "/" + rel.replace(/^\/+/, "");

  // Baixa um arquivo (rel = caminho dentro de Prático). null se não existe.
  async function baixar(rel) {
    const r = await chamar(CONT + "files/download", { method: "POST",
      headers: { "Dropbox-API-Arg": argHeader({ path: await caminho(rel) }) } });
    if (r.status === 409) return null;
    if (!r.ok) throw new Error("Dropbox download " + rel + ": " + r.status);
    let meta = null; try { meta = JSON.parse(r.headers.get("Dropbox-API-Result")); } catch (e) {}
    return { blob: await r.blob(), meta };
  }
  async function baixarJSON(rel) {
    const b = await baixar(rel);
    if (!b) return null;
    return { dados: JSON.parse(await b.blob.text()), meta: b.meta };
  }
  async function meta(rel) {
    try { return await rpc("files/get_metadata", { path: await caminho(rel) }); }
    catch (e) { if (e.status === 409) return null; throw e; }
  }
  async function enviar(rel, conteudo) {
    const corpo = typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo);
    const r = await chamar(CONT + "files/upload", { method: "POST",
      headers: { "Content-Type": "application/octet-stream",
        "Dropbox-API-Arg": argHeader({ path: await caminho(rel), mode: "overwrite", mute: true, autorename: false }) },
      body: new Blob([corpo]) });
    if (!r.ok) throw new Error("Dropbox upload " + rel + ": " + r.status);
    return r.json();
  }
  async function conta() { return rpc("users/get_current_account"); }
  async function logado() { const a = await NDB.get("dbx:auth"); return !!(a && a.refresh); }
  async function sair() { await NDB.del("dbx:auth"); await NDB.del("dbx:raiz"); }

  return { linkDeLogin, concluirLogin, token, raiz, baixar, baixarJSON, meta, enviar, conta, logado, sair };
})();
