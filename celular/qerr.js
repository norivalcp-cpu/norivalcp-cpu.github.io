/* Questões que errei — as ações de revisão do Mac (questoes_erradas.py) refeitas para o celular.
   Cadastro, edição e prints continuam só no Mac. */
self.NQERR = (() => {
  const INTERVALOS = [3, 10, 30];
  class Erro extends Error { constructor(msg, status = 422, registro = null) { super(msg); this.status = status; this.registro = registro; } }
  const dois = n => String(n).padStart(2, "0");
  function agora() {           // igual ao Python: 2026-12-14T18:05:00-03:00
    const d = new Date(), off = -d.getTimezoneOffset(), s = off >= 0 ? "+" : "-", a = Math.abs(off);
    return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}T${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}${s}${dois(Math.floor(a / 60))}:${dois(a % 60)}`;
  }
  function hoje() { const d = new Date(); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; }
  function somaDias(iso, dias) {
    const [y, m, d] = iso.split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d + dias));
    return `${t.getUTCFullYear()}-${dois(t.getUTCMonth() + 1)}-${dois(t.getUTCDate())}`;
  }
  function agenda(dataErro, anteriores) {
    const ant = {};
    for (const x of anteriores || []) if (x && INTERVALOS.includes(x.offsetDays)) ant[x.offsetDays] = x;
    return INTERVALOS.map(dias => ({ offsetDays: dias, dueDate: somaDias(dataErro, dias), completedAt: (ant[dias] || {}).completedAt || null }));
  }
  function revisaoEsperada(p, reg) {
    const e = p.expectedRevision;
    if (typeof e !== "number" || !Number.isInteger(e) || e !== Number(reg._rev || 0))
      throw new Erro("O cadastro mudou em outra janela. Recarregue antes de continuar.", 409, reg);
  }
  function card(reg, id) {
    if (typeof id !== "string" || !/^ERR-[A-Z0-9-]{8,80}$/.test(id)) throw new Erro("Card inválido.");
    const it = reg.items[id];
    if (!it || typeof it !== "object") throw new Erro("Card não encontrado.", 404);
    return it;
  }
  function texto(v, nome, limite) {
    const t = String(v || "").trim();
    if (t.length > limite) throw new Erro(nome[0].toUpperCase() + nome.slice(1) + " ultrapassa " + limite + " caracteres.");
    return t;
  }
  const etapaValida = d => typeof d === "number" && INTERVALOS.includes(d);

  function revisar(reg, p) {
    revisaoEsperada(p, reg);
    const item = card(reg, p.cardId);
    if (item.archivedAt) throw new Erro("Este card já está no repositório.", 409);
    if (!etapaValida(p.offsetDays)) throw new Erro("Etapa de revisão inválida.");
    const etapa = (item.reviews || []).find(x => x.offsetDays === p.offsetDays);
    if (!etapa) throw new Erro("A agenda deste card está incompleta.", 500);
    if (etapa.completedAt) return { item, repetida: true, msg: "Esta revisão já estava concluída." };
    if (p.resultado != null && p.resultado !== "acertou") throw new Erro("Resultado inválido.");
    const resposta = texto(p.resposta, "a resposta", 500);
    if (p.resultado) etapa.resultado = p.resultado;
    if (resposta) etapa.resposta = resposta;
    etapa.completedAt = agora();
    item.updatedAt = etapa.completedAt;
    if ((item.reviews || []).every(x => x.completedAt)) item.archivedAt = etapa.completedAt;
    return { item, gravar: true, msg: item.archivedAt ? "Terceira revisão concluída; card arquivado no repositório." : "Revisão concluída." };
  }
  function erreiDeNovo(reg, p) {
    revisaoEsperada(p, reg);
    const item = card(reg, p.cardId);
    if (!etapaValida(p.offsetDays)) throw new Erro("Etapa de revisão inválida.");
    const resposta = texto(p.resposta, "a resposta", 500);
    const ag = agora(), dia = hoje();
    (item.tentativas = item.tentativas || []).push({ quando: ag, etapa: p.offsetDays, resultado: "errou",
      resposta: resposta || null, erroAnterior: item.errorDate, revisoesAnteriores: item.reviews || [] });
    if (!("errorDateOriginal" in item)) item.errorDateOriginal = item.errorDate;
    item.errorDate = dia;
    item.reviews = agenda(dia);
    item.archivedAt = null;
    item.updatedAt = ag;
    return { item, gravar: true, msg: "Errou de novo: o ciclo 3/10/30 recomeçou a partir de hoje." };
  }
  function revisaoManual(reg, p) {
    revisaoEsperada(p, reg);
    const item = card(reg, p.cardId);
    if (!item.archivedAt) throw new Erro("A revisão manual é destinada ao repositório.", 409);
    (item.manualReviews = item.manualReviews || []).push({ completedAt: agora() });
    item.updatedAt = item.manualReviews[item.manualReviews.length - 1].completedAt;
    return { item, gravar: true, msg: "Revisão manual registrada; o card continua arquivado." };
  }
  function reativar(reg, p) {
    revisaoEsperada(p, reg);
    const item = card(reg, p.cardId);
    if (!item.archivedAt) throw new Erro("Este card já está na fila normal.", 409);
    const ag = agora();
    for (const e of item.reviews || []) e.completedAt = null;
    item.archivedAt = null;
    item.reactivatedAt = ag;
    item.reactivationCount = Number(item.reactivationCount || 0) + 1;
    item.updatedAt = ag;
    return { item, gravar: true, msg: "Card reativado com os vencimentos originais visíveis." };
  }
  const ACOES = { revisar, "errei-de-novo": erreiDeNovo, "revisao-manual": revisaoManual, reativar };
  return { ACOES, Erro, agora };
})();
