/* Aurora Tab — state & chrome.storage.sync persistence
 * State is serialized to JSON and split into <=7 KB UTF-8 chunks (Chrome Sync per-item quota is 8 KB).
 * Keys: auroraMeta (index) + auroraChunk0..N. Falls back to localStorage outside the extension (local preview).
 */
(function () {
  'use strict';
  const A = (window.Aurora = window.Aurora || {});

  const META_KEY = 'auroraMeta';
  const CHUNK_PREFIX = 'auroraChunk';
  const CHUNK_LIMIT = 7000; // bytes per sync item, safely below Chrome's 8192 limit
  const LS_KEY = 'aurora-tab-state-v1';

  const listeners = new Set();
  let state = A.emptyState();
  let chunkCount = 0;
  let lastWrittenUpdatedAt = 0;
  let saveTimer = null;
  let saving = null;
  let dirty = false;
  let externalBound = false;

  function hasChromeStorage() {
    try {
      return !!(typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync &&
        chrome.runtime && chrome.runtime.id);
    } catch (e) { return false; }
  }

  function notify(type, detail) {
    listeners.forEach(function (fn) {
      try { fn(type, detail); } catch (e) { console.warn('[Aurora] listener error', e); }
    });
  }

  function readAll() {
    if (hasChromeStorage()) {
      return Promise.resolve(chrome.storage.sync.get(null));
    }
    try {
      const raw = localStorage.getItem(LS_KEY);
      return Promise.resolve(raw ? JSON.parse(raw) : {});
    } catch (e) {
      return Promise.resolve({});
    }
  }

  function decodeChunks(meta, store) {
    if (!meta || meta.v !== 1 || typeof meta.chunks !== 'number' || meta.chunks < 1) return null;
    let json = '';
    for (let i = 0; i < meta.chunks; i++) {
      const piece = store[CHUNK_PREFIX + i];
      if (typeof piece !== 'string') return null;
      json += piece;
    }
    try {
      const parsed = JSON.parse(json);
      return { state: A.normalizeState(parsed), chunks: meta.chunks };
    } catch (e) {
      console.warn('[Aurora] corrupt state in storage', e);
      return null;
    }
  }

  function loadFromStore() {
    return readAll().then(function (all) {
      const meta = all && all[META_KEY];
      if (!meta) return null;
      const decoded = decodeChunks(meta, all);
      if (!decoded) return null;
      chunkCount = decoded.chunks;
      lastWrittenUpdatedAt = Number(meta.updatedAt) || decoded.state.updatedAt;
      return decoded.state;
    }).catch(function (e) {
      console.warn('[Aurora] load failed', e);
      return null;
    });
  }

  function writeState(snapshot) {
    const payload = JSON.stringify({
      version: 1,
      updatedAt: snapshot.updatedAt,
      settings: snapshot.settings,
      groups: snapshot.groups
    });
    const chunks = A.chunkString(payload, CHUNK_LIMIT);
    const meta = { v: 1, chunks: chunks.length, updatedAt: snapshot.updatedAt };
    if (hasChromeStorage()) {
      const items = {};
      items[META_KEY] = meta;
      chunks.forEach(function (c, i) { items[CHUNK_PREFIX + i] = c; });
      return chrome.storage.sync.set(items).then(function () {
        const prev = chunkCount;
        chunkCount = chunks.length;
        lastWrittenUpdatedAt = meta.updatedAt;
        if (prev > chunks.length) {
          const rm = [];
          for (let i = chunks.length; i < prev; i++) rm.push(CHUNK_PREFIX + i);
          return chrome.storage.sync.remove(rm);
        }
      });
    }
    // local preview fallback
    const bundle = { meta: meta };
    chunks.forEach(function (c, i) { bundle[CHUNK_PREFIX + i] = c; });
    localStorage.setItem(LS_KEY, JSON.stringify(bundle));
    chunkCount = chunks.length;
    lastWrittenUpdatedAt = meta.updatedAt;
    return Promise.resolve();
  }

  function flush() {
    if (saving) return saving;
    dirty = false;
    const snapshot = state;
    saving = writeState(snapshot).catch(function (err) {
      notify('save-error', err && err.message ? err.message : String(err));
    }).then(function () {
      saving = null;
      if (dirty) return flush();
    });
    return saving;
  }

  function scheduleSave() {
    dirty = true;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      saveTimer = null;
      flush();
    }, 60);
  }

  function flushIfDirty() {
    if (dirty || saving) {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
      return flush();
    }
    return Promise.resolve();
  }

  function bindExternalChanges() {
    if (externalBound || !hasChromeStorage() || !chrome.storage.onChanged) return;
    externalBound = true;
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== 'sync' || !changes[META_KEY]) return;
      const meta = changes[META_KEY].newValue;
      if (!meta) return;
      const ts = Number(meta.updatedAt) || 0;
      if (ts === lastWrittenUpdatedAt || ts === state.updatedAt) return;
      if (dirty || saving) return; // our own save is in flight; it will win
      loadFromStore().then(function (loaded) {
        if (!loaded) return;
        if (loaded.updatedAt > state.updatedAt) {
          state = loaded;
          notify('external');
        }
      });
    });
  }

  function init() {
    A.Icons.init();
    bindExternalChanges();
    return loadFromStore().then(function (loaded) {
      state = loaded || A.emptyState();
      return state;
    });
  }

  function getState() { return state; }

  function subscribe(fn) { listeners.add(fn); return function () { listeners.delete(fn); }; }

  function update(mutator) {
    mutator(state);
    state.updatedAt = Date.now();
    notify('change');
    scheduleSave();
  }

  function replace(nextState) {
    state = A.normalizeState(nextState);
    state.updatedAt = Date.now();
    notify('change');
    dirty = true;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    return flush();
  }

  function exportJSON() {
    return JSON.stringify({
      app: 'Aurora Tab',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: state.settings,
      groups: state.groups
    }, null, 2);
  }

  function decodeEntities(html) {
    const ta = document.createElement('textarea');
    ta.innerHTML = html;
    return ta.value;
  }

  function parseBookmarksHtml(html) {
    const groups = [];
    const map = new Map();
    const stack = [];
    let pendingTitle = null;
    function currentFolder() {
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i]) return stack[i];
      }
      return 'Закладки';
    }
    function groupFor(title) {
      const name = String(title || 'Закладки').slice(0, 120);
      let g = map.get(name);
      if (!g) {
        g = { id: A.uid('g'), title: name, accent: A.ACCENTS[groups.length % A.ACCENTS.length], col: null, items: [] };
        map.set(name, g);
        groups.push(g);
      }
      return g;
    }
    const re = /<h3\b[^>]*>([\s\S]*?)<\/h3>|<a\b([^>]*)>([\s\S]*?)<\/a>|<\/dl\s*>|<dl\b[^>]*>/gi;
    let m;
    while ((m = re.exec(html))) {
      const token = m[0].toLowerCase();
      if (m[1] !== undefined) {
        let title = m[1].replace(/<[^>]+>/g, ' ');
        title = decodeEntities(title).replace(/\s+/g, ' ').trim();
        pendingTitle = title || 'Группа';
      } else if (token.indexOf('</dl') === 0) {
        stack.pop();
      } else if (token.indexOf('<dl') === 0) {
        if (pendingTitle !== null) {
          stack.push(pendingTitle);
          pendingTitle = null;
        } else {
          stack.push(null);
        }
      } else if (m[2] !== undefined) {
        const hm = /href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[2]);
        const href = hm ? decodeEntities(hm[1] || hm[2] || hm[3] || '') : '';
        const url = A.normalizeUrl(href);
        if (!url) continue;
        let title = decodeEntities((m[3] || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (!title) title = A.titleFromUrl(url);
        const g = groupFor(currentFolder());
        g.items.push({ id: A.uid('b'), title: title.slice(0, 500), url: url });
      }
    }
    const nonEmpty = groups.filter(function (g) { return g.items.length > 0; });
    if (!nonEmpty.length) throw new Error('В HTML-файле не найдено закладок');
    return { version: 1, updatedAt: Date.now(), settings: Object.assign({}, A.DEFAULT_SETTINGS), groups: nonEmpty };
  }

  function parseImportedFile(text, filename) {
    const raw = String(text || '').replace(/^\uFEFF/, '');
    const name = String(filename || '').toLowerCase();
    const trimmed = raw.trim();
    const looksJson = trimmed.charAt(0) === '{' || trimmed.charAt(0) === '[';
    const looksHtml = /<dl\b|<a\b[\s\S]*href\s*=/i.test(raw) || /\.html?$/i.test(name) || name === '';
    if (looksJson) {
      let data;
      try { data = JSON.parse(trimmed); }
      catch (e) { throw new Error('Не удалось прочитать JSON-файл'); }
      if (Array.isArray(data)) data = { groups: data };
      if (!data || typeof data !== 'object' || !Array.isArray(data.groups)) {
        throw new Error('Неизвестный формат файла: ожидаются группы с закладками');
      }
      return { state: A.normalizeState(data), kind: 'json' };
    }
    if (looksHtml) {
      return { state: parseBookmarksHtml(raw), kind: 'html' };
    }
    throw new Error('Неизвестный формат файла. Поддерживаются JSON и HTML закладок.');
  }

  A.Store = {
    init: init,
    getState: getState,
    subscribe: subscribe,
    update: update,
    replace: replace,
    exportJSON: exportJSON,
    importFile: parseImportedFile,
    flush: flushIfDirty,
    _hasChromeStorage: hasChromeStorage
  };

  // make sure pending changes survive tab close / navigation
  try {
    window.addEventListener('pagehide', function () { flushIfDirty(); });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushIfDirty();
    });
  } catch (e) { /* ignore */ }
})();
