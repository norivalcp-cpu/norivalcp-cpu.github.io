/* Guarda local do celular (IndexedDB). Usado pela página e pelo service worker. */
self.NDB = (() => {
  let dbp = null;
  function abrir() {
    if (!dbp) dbp = new Promise((ok, erro) => {
      const r = indexedDB.open("norinsane", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("kv"); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => erro(r.error);
    });
    return dbp;
  }
  async function op(modo, f) {
    const db = await abrir();
    return new Promise((ok, erro) => {
      const t = db.transaction("kv", modo);
      const req = f(t.objectStore("kv"));
      t.oncomplete = () => ok(req && req.result);
      t.onerror = () => erro(t.error);
      t.onabort = () => erro(t.error);
    });
  }
  return {
    get: k => op("readonly", s => s.get(k)),
    set: (k, v) => op("readwrite", s => s.put(v, k)),
    del: k => op("readwrite", s => s.delete(k)),
    muitos: async (pares) => op("readwrite", s => { let r; for (const [k, v] of pares) r = s.put(v, k); return r; })
  };
})();
