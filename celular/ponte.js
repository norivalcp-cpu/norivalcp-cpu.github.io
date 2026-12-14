/* Injetado na tela do app no celular: selo de sincronia + envio automático do estudo. */
(() => {
  if (!("serviceWorker" in navigator)) return;
  const selo = document.createElement("button");
  selo.id = "norin-selo";
  selo.type = "button";
  selo.title = "Sincronia com o Mac";
  selo.onclick = () => { location.href = "/?menu=1"; };
  const pintar = (txt, cls) => { selo.textContent = txt; selo.className = cls || ""; };
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(selo));
  if (document.body) document.body.appendChild(selo);

  let timer = null, enviando = false, escondidoEm = 0;
  async function atualizarSelo() {
    try {
      const r = await NSYNC.resumo();
      if (!navigator.onLine) pintar(r.sujo ? "📵 guardado no celular" : "📵 sem internet", "off");
      else if (r.sujo) pintar("⏳ enviando…", "pend");
      else pintar("✓ Mac", "ok");
    } catch (e) { pintar("⚠︎", "off"); }
  }
  async function empurrar() {
    if (enviando || !navigator.onLine) return atualizarSelo();
    enviando = true;
    try { await NSYNC.empurrar(); } catch (e) { /* tenta de novo depois */ }
    enviando = false;
    atualizarSelo();
  }
  const agendar = (ms = 8000) => { clearTimeout(timer); timer = setTimeout(empurrar, ms); };

  navigator.serviceWorker.addEventListener("message", ev => {
    if (ev.data && ev.data.tipo === "sujo") { pintar(navigator.onLine ? "⏳ enviando…" : "📵 guardado no celular", navigator.onLine ? "pend" : "off"); agendar(); }
  });
  addEventListener("online", () => agendar(1000));
  addEventListener("offline", atualizarSelo);

  // Voltou ao app depois de um tempo: puxa o que você estudou no Mac e recarrega a tela.
  const salvandoAgora = () => {
    try { return (typeof salvando !== "undefined" && salvando) || (typeof salvarPendente !== "undefined" && salvarPendente); }
    catch (e) { return false; }
  };
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState === "hidden") { escondidoEm = Date.now(); empurrar(); return; }
    if (!escondidoEm || Date.now() - escondidoEm < 8 * 60 * 1000 || !navigator.onLine) return;
    pintar("🔄 puxando do Mac…", "pend");
    try {
      const r = await NSYNC.puxar();
      const mudou = ["estado", "montabizu", "qerr"].some(n => r[n] && r[n].mudou);
      if (mudou) { for (let i = 0; i < 20 && salvandoAgora(); i++) await new Promise(ok => setTimeout(ok, 250)); location.reload(); return; }
    } catch (e) { /* segue offline */ }
    atualizarSelo();
  });
  setInterval(() => { NSYNC.resumo().then(r => { if (r.sujo && navigator.onLine) empurrar(); }); }, 120000);
  atualizarSelo();
})();
