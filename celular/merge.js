/* Junção de 3 vias do estudo (igual à do Mac em celular_sync.py). */
self.NMERGE = (() => {
  const TIPOS = {
    estado: { itens: "cards", topo: ["favs", "ajustes", "reforcoAtual"], hist: "h" },
    montabizu: { itens: "items", topo: ["preferences"], hist: "history" },
    qerr: { itens: "items", topo: [], hist: null }
  };
  function ordena(v) {
    if (Array.isArray(v)) return v.map(ordena);
    if (v && typeof v === "object") { const o = {}; for (const k of Object.keys(v).sort()) o[k] = ordena(v[k]); return o; }
    return v;
  }
  const canon = v => JSON.stringify(ordena(v === undefined ? null : v));
  const igual = (a, b) => canon(a) === canon(b);
  const copia = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));

  function quando(nome, it) {
    if (!it || typeof it !== "object") return "";
    if (nome === "estado") {
      const h = it.h || [];
      const u = h[h.length - 1];
      return Array.isArray(u) && u.length ? String(u[0]) : String(it.ul || "");
    }
    if (nome === "montabizu") return String(it.lastStudiedAt || it.lastAttemptAt || "");
    return String(it.updatedAt || "");
  }
  function somarLista(a, b, chave) {
    const vistos = new Set(), lista = [];
    for (const e of [...(a || []), ...(b || [])]) { const c = canon(e); if (!vistos.has(c)) { vistos.add(c); lista.push(e); } }
    return lista.map((e, i) => [chave(e), i, e]).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : x[1] - y[1]).map(x => x[2]);
  }
  // mac = versão do Mac, cel = do celular. Empate: vale o Mac.
  function unir(nome, mac, cel) {
    const novo = copia(quando(nome, cel) > quando(nome, mac) ? cel : mac);
    const hist = TIPOS[nome].hist;
    if (hist) novo[hist] = somarLista(mac[hist], cel[hist], e => Array.isArray(e) && e.length ? String(e[0]) : "");
    if (nome === "qerr") {
      for (const [campo, data] of [["manualReviews", "completedAt"], ["tentativas", "quando"]]) {
        if ((mac[campo] && mac[campo].length) || (cel[campo] && cel[campo].length))
          novo[campo] = somarLista(mac[campo], cel[campo], e => e && typeof e === "object" ? String(e[data] || "") : "");
      }
    }
    return novo;
  }
  // Resolve um item: base = o que os dois tinham em comum; nosso = celular; deles = Mac.
  function tresVias(nome, base, nosso, deles) {
    if (deles === undefined) return nosso;
    if (nosso === undefined) return deles;
    if (igual(nosso, base)) return deles;
    if (igual(deles, base) || igual(deles, nosso)) return nosso;
    return unir(nome, deles, nosso);
  }

  /* Puxar do Mac.
     base: o estado do Mac que o celular tinha; local: o do celular; mac: o que chegou agora;
     enviado: {id: novo} do último pendente que o Mac CONFIRMOU ter juntado (ou null).
     Devolve {local, mudou}: o novo estado do celular (a base nova passa a ser ``mac``). */
  function puxar(nome, base, local, mac, enviado) {
    const T = TIPOS[nome];
    const res = copia(local);
    const bI = (base && base[T.itens]) || {}, lI = (local && local[T.itens]) || {}, mI = (mac && mac[T.itens]) || {};
    res[T.itens] = {};
    let mudou = false;
    const chaves = new Set([...Object.keys(lI), ...Object.keys(mI)]);
    for (const k of chaves) {
      const b = enviado && Object.prototype.hasOwnProperty.call(enviado, k) ? enviado[k] : bI[k];
      const v = tresVias(nome, b, lI[k], mI[k]);
      res[T.itens][k] = v;
      if (!igual(v, lI[k])) mudou = true;
    }
    for (const k of T.topo) {
      const v = tresVias(nome, base ? base[k] : undefined, local ? local[k] : undefined, mac ? mac[k] : undefined);
      if (v !== undefined) res[k] = v;
      if (!igual(v, local ? local[k] : undefined)) mudou = true;
    }
    for (const k of Object.keys(mac || {})) {         // campos de controle (versao, schemaVersion…) seguem o Mac
      if (k === T.itens || T.topo.includes(k) || k === "_rev") continue;
      if (!igual(res[k], mac[k])) { res[k] = copia(mac[k]); mudou = true; }
    }
    res._rev = (Number(local && local._rev) || 0) + (mudou ? 1 : 0);
    return { local: res, mudou };
  }

  /* O que o celular tem de diferente do Mac (para o pendente). */
  function diferenca(nome, base, local) {
    const T = TIPOS[nome];
    const bI = (base && base[T.itens]) || {}, lI = (local && local[T.itens]) || {};
    const itens = {}, topo = {};
    for (const k of Object.keys(lI)) if (!igual(lI[k], bI[k])) itens[k] = { base: bI[k] === undefined ? null : bI[k], novo: lI[k] };
    for (const k of T.topo) if (local && k in local && !igual(local[k], base ? base[k] : undefined))
      topo[k] = { base: base && k in base ? base[k] : null, novo: local[k] };
    return { itens, topo, n: Object.keys(itens).length + Object.keys(topo).length };
  }

  return { TIPOS, canon, igual, unir, puxar, diferenca, quando };
})();
