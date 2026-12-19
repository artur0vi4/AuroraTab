/* Aurora Tab — shared helpers */
(function () {
  'use strict';
  const A = (window.Aurora = window.Aurora || {});

  A.THEMES = [
    { key: 'a', name: 'A · Aurora Glass', short: 'Aurora Glass', desc: 'Тёмное стекло и цветные акценты' },
    { key: 'b', name: 'B · Bento Light', short: 'Bento Light', desc: 'Светлые карточки и пастель' },
    { key: 'c', name: 'C · Afterglow', short: 'Afterglow', desc: 'Тёмный неон, сетка и моно-подписи' },
    { key: 'd', name: 'D · Editorial Paper', short: 'Editorial Paper', desc: 'Тёплая бумага, серифы, каталог' }
  ];

  A.DEFAULT_SETTINGS = {
    theme: 'a',
    showTitles: true,
    iconSize: 46,
    openInNewTab: false,
    autoSort: true,
    columns: 4,
    fullWidth: true,
    pageWidth: 1440
  };

  A.ACCENTS = ['#ff7a59', '#5b8cff', '#a78bfa', '#34d399', '#38bdf8', '#9aa7bd', '#f472b6', '#fb7185', '#fbbf24', '#2dd4bf', '#c084fc', '#f59e0b'];

  A.clamp = function (value, min, max) {
    return Math.min(max, Math.max(min, value));
  };

  A.uid = function (prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  };

  A.escapeHtml = function (value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  };

  A.hexToRgb = function (hex) {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || '').trim());
    if (!m) return '91,140,255';
    return parseInt(m[1], 16) + ',' + parseInt(m[2], 16) + ',' + parseInt(m[3], 16);
  };

  A.safeAccent = function (value) {
    const v = String(value || '').trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : '#5b8cff';
  };

  A.normalizeUrl = function (raw) {
    if (raw == null) return null;
    const s = String(raw).trim();
    if (!s) return null;
    if (/^(javascript|data|vbscript|blob|chrome|chrome-extension|file|about):/i.test(s)) return null;
    if (/^(https?|ftp):\/\//i.test(s)) {
      try {
        const u = new URL(s);
        if (!u.hostname) return null;
        return s;
      } catch (e) { return null; }
    }
    if (/^mailto:/i.test(s)) return s;
    if (/^[\w.-]+\.[a-zA-Zа-яА-ЯЁё]{2,}(?:[\/:?#].*)?$/i.test(s) || /^localhost(:\d+)?(?:\/.*)?$/i.test(s)) {
      try {
        const u = new URL('https://' + s);
        if (!u.hostname) return null;
        return 'https://' + s;
      } catch (e) { return null; }
    }
    return null;
  };

  A.domainOf = function (url) {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'ftp:') {
        return u.hostname.replace(/^www\./i, '');
      }
      if (u.protocol === 'mailto:') return (u.pathname.split('@')[1] || 'mail').toLowerCase();
      return u.hostname || '';
    } catch (e) {
      return '';
    }
  };

  A.titleFromUrl = function (url) {
    const domain = A.domainOf(url);
    if (!domain) return url || 'Закладка';
    const base = domain.split('.')[0] || domain;
    return base.charAt(0).toUpperCase() + base.slice(1);
  };

  A.letterOf = function (title, url) {
    const m = String(title || '').match(/[A-Za-zА-Яа-яЁё0-9]/);
    if (m) return m[0].toUpperCase();
    const d = A.domainOf(url || '');
    const m2 = d.match(/[A-Za-z0-9]/);
    return (m2 ? m2[0] : '?').toUpperCase();
  };

  A.debounce = function (fn, ms) {
    let t = null;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(self, args); }, ms);
    };
  };

  A.utf8Len = function (codePoint) {
    if (codePoint <= 0x7f) return 1;
    if (codePoint <= 0x7ff) return 2;
    if (codePoint <= 0xffff) return 3;
    return 4;
  };

  /* Split a string into chunks whose UTF-8 size stays under `limit` bytes. */
  A.chunkString = function (str, limit) {
    const chunks = [];
    let current = '', bytes = 0;
    for (const ch of str) {
      const b = A.utf8Len(ch.codePointAt(0));
      if (bytes + b > limit && current) {
        chunks.push(current);
        current = '';
        bytes = 0;
      }
      current += ch;
      bytes += b;
    }
    if (current || !chunks.length) chunks.push(current);
    return chunks;
  };

  A.normalizeState = function (raw) {
    const out = {
      version: 1,
      updatedAt: Number(raw && raw.updatedAt) || Date.now(),
      settings: Object.assign({}, A.DEFAULT_SETTINGS),
      groups: []
    };
    if (raw && raw.settings && typeof raw.settings === 'object') {
      const rs = raw.settings;
      if (A.THEMES.some(function (t) { return t.key === rs.theme; })) out.settings.theme = rs.theme;
      if (typeof rs.showTitles === 'boolean') out.settings.showTitles = rs.showTitles;
      if (typeof rs.openInNewTab === 'boolean') out.settings.openInNewTab = rs.openInNewTab;
      if (typeof rs.autoSort === 'boolean') out.settings.autoSort = rs.autoSort;
      if (rs.iconSize != null) {
        const size = Number(rs.iconSize);
        if (Number.isFinite(size)) out.settings.iconSize = A.clamp(Math.round(size), 32, 128);
      }
      if (rs.columns != null) {
        const cols = Number(rs.columns);
        if (Number.isFinite(cols)) out.settings.columns = A.clamp(Math.round(cols), 2, 6);
      }
      if (typeof rs.fullWidth === 'boolean') out.settings.fullWidth = rs.fullWidth;
      if (rs.pageWidth != null) {
        const pw = Number(rs.pageWidth);
        if (Number.isFinite(pw)) out.settings.pageWidth = A.clamp(Math.round(pw / 10) * 10, 1000, 2600);
      }
    }
    const used = new Set();
    function unique(id) {
      let v = String(id || '');
      if (!v || used.has(v)) v = A.uid('x');
      while (used.has(v)) v = A.uid('x');
      used.add(v);
      return v;
    }
    const groups = Array.isArray(raw && raw.groups) ? raw.groups : [];
    groups.forEach(function (g) {
      if (!g || typeof g !== 'object') return;
      const srcItems = Array.isArray(g.items) ? g.items : (Array.isArray(g.bookmarks) ? g.bookmarks : []);
      const items = [];
      srcItems.forEach(function (it) {
        let title, url, id;
        if (Array.isArray(it)) {
          title = it[0]; url = it[1];
        } else if (it && typeof it === 'object') {
          title = it.title != null ? it.title : it.name;
          url = it.url != null ? it.url : it.href;
          id = it.id;
        }
        const normalized = A.normalizeUrl(url);
        if (!normalized) return;
        const finalTitle = String((title != null && String(title).trim()) || A.titleFromUrl(normalized)).slice(0, 500);
        const item = { id: unique(id || A.uid('b')), title: finalTitle, url: normalized };
        const rawIcon = it && typeof it === 'object' ? it.icon : null;
        if (typeof rawIcon === 'string' && /^https?:\/\//i.test(rawIcon.trim())) {
          item.icon = rawIcon.trim().slice(0, 2000);
        }
        items.push(item);
      });
      const title = String((g.title != null && String(g.title).trim()) || 'Группа').slice(0, 120);
      const colNum = Number(g.col);
      const col = Number.isInteger(colNum) && colNum >= 0 ? colNum : null;
      out.groups.push({
        id: unique(g.id || A.uid('g')),
        title: title,
        accent: A.safeAccent(g.accent),
        col: col,
        items: items
      });
    });
    return out;
  };

  A.emptyState = function () {
    return {
      version: 1,
      updatedAt: Date.now(),
      settings: Object.assign({}, A.DEFAULT_SETTINGS),
      groups: []
    };
  };

  A.countAll = function (state) {
    return (state.groups || []).reduce(function (sum, g) { return sum + (g.items ? g.items.length : 0); }, 0);
  };
})();
