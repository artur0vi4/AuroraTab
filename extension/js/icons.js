/* Aurora Tab — favicon pipeline (quality-first)
 * Order:
 *   1. In-memory / IndexedDB cache.
 *   2. External candidates are probed one by one, keeping the highest-resolution real icon:
 *        - Google s2 favicons at 128px (128×128 for most sites; 16×16 placeholders are rejected)
 *        - Bitwarden Icons (PNG, often 64–180px)
 *        - Direct site apple-touch-icon.png (often 180px, when available)
 *        - Direct site favicon.ico (can be 32–256px)
 *        - Yandex favicon service (32×32, blank 1×1 placeholders are rejected)
 *      Once an icon with at least 96px side is found we stop probing — it is crisp even at max zoom.
 *      If nothing reaches 96px, the largest real icon among the candidates is used.
 *   3. Chrome's local favicon cache via _favicon (used when all network candidates fail / offline;
 *      the generic globe is skipped by hashing).
 *   4. Generated monogram (always available).
 * The final provider URL is remembered in IndexedDB (chosen by max resolution, not just by order
 * of arrival), so one low-res provider never hides a sharper icon from another service.
 */
(function () {
  'use strict';
  const A = (window.Aurora = window.Aurora || {});
  const DB_NAME = 'aurora-tab-icons-v6';
  const STORE = 'icons';
  const TTL = 1000 * 60 * 60 * 24 * 30; // 30 days
  const RETRY_AFTER = 1000 * 60 * 10;    // don't hammer providers after a miss
  const PROBE_TIMEOUT = 3800;
  const GOOD_ENOUGH = 96;                // stop probing when we have an icon at least this big
  const MIN_ICON_SIDE = 8;               // rejects 1x1 transparent placeholders

  const mem = new Map();        // key -> src (dataURL or external URL)
  const pending = new Map();    // key -> Promise<src>
  const retryAfter = new Map(); // key -> timestamp
  const imgSrc = new WeakMap(); // img -> last src
  const imgFallback = new WeakMap();
  const imgTriedFallback = new WeakSet();
  let dbPromise = null;
  let genericHashPromise = null;

  function isMonogram(data) {
    return typeof data === 'string' && data.indexOf('data:image/svg+xml') === 0;
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve) {
      try {
        if (!('indexedDB' in window)) return resolve(null);
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { resolve(null); };
        req.onblocked = function () { resolve(null); };
      } catch (e) { resolve(null); }
    });
    return dbPromise;
  }

  function dbGet(key) {
    return openDb().then(function (db) {
      if (!db) return null;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    });
  }

  function dbPut(key, data) {
    return openDb().then(function (db) {
      if (!db) return;
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put({ key: key, data: data, ts: Date.now() });
      } catch (e) { /* ignore */ }
    });
  }

  function preload() {
    return openDb().then(function (db) {
      if (!db) return;
      return new Promise(function (resolve) {
        try {
          const tx = db.transaction(STORE, 'readonly');
          const req = tx.objectStore(STORE).getAll();
          req.onsuccess = function () {
            (req.result || []).forEach(function (r) {
              if (r && r.key && r.data && !isMonogram(r.data)) mem.set(r.key, r.data);
            });
            resolve();
          };
          req.onerror = function () { resolve(); };
        } catch (e) { resolve(); }
      });
    }).catch(function () {});
  }

  function hasExtensionRuntime() {
    try {
      return !!(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL && chrome.runtime.id);
    } catch (e) { return false; }
  }

  function chromeFaviconUrl(pageUrl, size) {
    if (!hasExtensionRuntime()) return null;
    try {
      return chrome.runtime.getURL('/_favicon/?page_url=' + encodeURIComponent(pageUrl) + '&size=' + (size || 64));
    } catch (e) { return null; }
  }

  function bufferToHex(buffer) {
    const bytes = new Uint8Array(buffer);
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function hashBlob(blob) {
    try {
      if (!(window.crypto && crypto.subtle)) return Promise.resolve(null);
      return blob.arrayBuffer().then(function (buf) { return crypto.subtle.digest('SHA-256', buf); })
        .then(bufferToHex).catch(function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }

  /* Chrome returns a generic globe icon for pages it has no favicon for.
     Hash the globe once (using a definitely-missing URL) so we can skip it. */
  function getGenericHash() {
    if (genericHashPromise) return genericHashPromise;
    genericHashPromise = (function () {
      const url = chromeFaviconUrl('https://aurora-tab-missing-favicon.invalid/', 64);
      if (!url) return Promise.resolve(null);
      return fetch(url, { credentials: 'omit' }).then(function (res) {
        if (!res.ok) return null;
        return res.blob();
      }).then(function (blob) {
        if (!blob || !blob.size) return null;
        return hashBlob(blob);
      }).catch(function () { return null; });
    })();
    return genericHashPromise;
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      try {
        const fr = new FileReader();
        fr.onload = function () { resolve(typeof fr.result === 'string' ? fr.result : null); };
        fr.onerror = function () { resolve(null); };
        fr.readAsDataURL(blob);
      } catch (e) { resolve(null); }
    });
  }

  function looksLikeImage(blob) {
    if (!blob || blob.size < 40) return false;
    if (blob.type && !/^image\//i.test(blob.type) && !/octet-stream/i.test(blob.type)) return false;
    return true;
  }

  /* Try Chrome's local favicon cache. Works in normal Chrome pages; returns null when unavailable
     (headless, or Chrome only knows the generic globe). Used as a fallback when network candidates fail. */
  function fetchChromeFavicon(pageUrl) {
    const url = chromeFaviconUrl(pageUrl, 64);
    if (!url) return Promise.resolve(null);
    return Promise.all([
      fetch(url, { credentials: 'omit' }).then(function (res) {
        if (!res.ok) return null;
        return res.blob();
      }).catch(function () { return null; }),
      getGenericHash()
    ]).then(function (pair) {
      const blob = pair[0], generic = pair[1];
      if (!looksLikeImage(blob)) return null;
      if (!generic) return blobToDataUrl(blob);
      return hashBlob(blob).then(function (h) {
        if (h && h === generic) return null; // Chrome only has the generic globe
        return blobToDataUrl(blob);
      });
    }).catch(function () { return null; });
  }

  function originOf(pageUrl) {
    try {
      const u = new URL(pageUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
    } catch (e) { /* ignore */ }
    return null;
  }

  /* Load an image via <img> and return its natural size, or null on error/timeout. */
  function probeDims(url, timeoutMs) {
    return new Promise(function (resolve) {
      let done = false;
      const im = new Image();
      im.decoding = 'async';
      im.referrerPolicy = 'no-referrer';
      const finish = function (value) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        im.onload = null;
        im.onerror = null;
        resolve(value);
      };
      const timer = setTimeout(function () { finish(null); }, timeoutMs || PROBE_TIMEOUT);
      im.onload = function () {
        if (im.naturalWidth >= MIN_ICON_SIDE && im.naturalHeight >= MIN_ICON_SIDE) {
          finish({ w: im.naturalWidth, h: im.naturalHeight });
        } else {
          finish(null);
        }
      };
      im.onerror = function () { finish(null); };
      im.src = url;
    });
  }

  async function probeBestExternal(bookmark, domain) {
    const origin = originOf(bookmark && bookmark.url);
    const candidates = [
      // Google returns 128×128 for most sites; unknown sites get a tiny 16×16 placeholder globe → rejected.
      { url: 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(domain) + '&sz=128', minSide: 24, timeout: 3500 },
      // Bitwarden keeps large PNGs (64–180px) and 404s for unknown domains.
      { url: 'https://icons.bitwarden.net/' + encodeURIComponent(domain) + '/icon.png', minSide: 16, timeout: 3500 }
    ];
    if (origin) candidates.push({ url: origin + '/apple-touch-icon.png', minSide: 32, timeout: 3500 });
    if (origin) candidates.push({ url: origin + '/favicon.ico', minSide: 16, timeout: 3500 });
    // Yandex only offers 16/32px, so it is the last network candidate (still ideal for sites other services miss).
    candidates.push({ url: 'https://favicon.yandex.net/favicon/v2/' + encodeURIComponent(domain) + '?size=32', minSide: 16, timeout: 3000 });

    let best = null;
    for (const cand of candidates) {
      const dims = await probeDims(cand.url, cand.timeout);
      if (!dims) continue;
      const side = Math.min(dims.w, dims.h);
      if (side < cand.minSide) continue;
      if (!best || side > best.side) best = { url: cand.url, side: side };
      if (best.side >= GOOD_ENOUGH) break;
    }
    return best ? best.url : null;
  }

  function escapeXml(text) {
    return String(text).replace(/[<>&"']/g, function (ch) {
      return ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[ch];
    });
  }

  function monogram(letter, accent) {
    const ch = escapeXml(Array.from(String(letter || '?'))[0] || '?');
    const col = A.safeAccent(accent);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="' + col + '" stop-opacity=".96"/>' +
      '<stop offset="1" stop-color="' + col + '" stop-opacity=".5"/>' +
      '</linearGradient></defs>' +
      '<rect width="64" height="64" rx="15" fill="url(#g)"/>' +
      '<text x="32" y="43" text-anchor="middle" font-family="Segoe UI,Arial,sans-serif" font-size="31" font-weight="700" fill="#ffffff">' + ch + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  function resolveDomain(key, bookmark, domain, mono) {
    return dbGet(key).then(function (cached) {
      const now = Date.now();
      const cachedSrc = cached && cached.data && !isMonogram(cached.data) ? cached.data : null;
      if (cachedSrc && now - cached.ts < TTL) {
        mem.set(key, cachedSrc);
        return cachedSrc;
      }
      const retryAt = retryAfter.get(key) || 0;
      if (now < retryAt) {
        if (cachedSrc) mem.set(key, cachedSrc);
        return cachedSrc || mono;
      }
      return probeBestExternal(bookmark, domain).then(function (fresh) {
        if (fresh) return fresh;
        // All network candidates failed (offline/unknown): try Chrome's local favicon cache.
        return fetchChromeFavicon(bookmark.url);
      }).then(function (fresh) {
        if (fresh) {
          mem.set(key, fresh);
          dbPut(key, fresh);
          retryAfter.delete(key);
          return fresh;
        }
        retryAfter.set(key, Date.now() + RETRY_AFTER);
        if (cachedSrc) { mem.set(key, cachedSrc); return cachedSrc; }
        return mono;
      }).catch(function () {
        retryAfter.set(key, Date.now() + RETRY_AFTER);
        return cachedSrc || mono;
      });
    });
  }

  function resolve(bookmark, accent) {
    const mono = monogram(A.letterOf(bookmark.title, bookmark.url), accent);
    if (bookmark.icon && /^https?:\/\//i.test(bookmark.icon)) {
      return Promise.resolve(bookmark.icon);
    }
    const domain = A.domainOf(bookmark.url || '');
    if (!domain) return Promise.resolve(mono);
    const key = 'd:' + domain;
    if (mem.has(key)) return Promise.resolve(mem.get(key));
    if (pending.has(key)) return pending.get(key);
    const p = resolveDomain(key, bookmark, domain, mono)
      .then(function (src) { pending.delete(key); return src; })
      .catch(function () { pending.delete(key); return mono; });
    pending.set(key, p);
    return p;
  }

  function setSource(img, src) {
    if (!src || imgSrc.get(img) === src) return;
    imgSrc.set(img, src);
    img.onload = function () {
      img.classList.add('is-loaded');
    };
    img.onerror = function () {
      const mono = imgFallback.get(img);
      if (mono && imgSrc.get(img) !== mono && !imgTriedFallback.has(img)) {
        imgTriedFallback.add(img);
        imgSrc.set(img, mono);
        img.src = mono;
        return;
      }
      img.classList.add('is-loaded');
    };
    img.src = src;
  }

  function applyTo(img, bookmark, accent) {
    if (!img) return;
    const mono = monogram(A.letterOf(bookmark.title, bookmark.url), accent);
    imgFallback.set(img, mono);
    const custom = bookmark.icon && /^https?:\/\//i.test(bookmark.icon) ? bookmark.icon : null;
    const domain = A.domainOf(bookmark.url || '');
    const key = domain ? 'd:' + domain : '';
    let initial;
    if (custom) initial = custom;
    else if (key && mem.has(key)) initial = mem.get(key);
    else initial = mono;
    setSource(img, initial);
    resolve(bookmark, accent).then(function (src) {
      if (!img.isConnected) return;
      setSource(img, src);
    });
  }

  A.Icons = {
    init: preload,
    applyTo: applyTo,
    resolve: resolve,
    _clearMemory: function () { mem.clear(); retryAfter.clear(); }
  };
})();
