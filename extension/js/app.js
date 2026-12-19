/* Aurora Tab — new tab app */
(function () {
  'use strict';
  const A = window.Aurora;
  const Store = A.Store;
  const Icons = A.Icons;
  const SUPPORT_URL = 'https://github.com/artur0vi4/AuroraTab/blob/main/docs/RU/Funding.md'; // donation page (shown in Settings)
  const VERSION = '1.4.0';

  const boardEl = document.getElementById('board');
  const modalBackdrop = document.getElementById('modalBackdrop');
  const modalEl = document.getElementById('modal');
  const importFileInput = document.getElementById('importFile');

  let state = null;
  let lastGroupId = null;
  let modalReturnFocus = null;
  let dragInfo = null;
  let activeCols = 4;

  const esc = A.escapeHtml;

  const AUTO_HELP_ON = 'Группы автоматически распределяются по колонкам. Чтобы поменять порядок, перетаскивайте группы за заголовок.';
  const AUTO_HELP_OFF = 'Группы можно свободно перетаскивать по колонкам: потяните группу за заголовок и отпустите в нужном столбце или месте.';

  /* ---------------- clock / header ---------------- */

  function capitalize(s) {
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  }

  function formatDateRu(d) {
    try {
      return new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
    } catch (e) { return ''; }
  }

  function greeting(d) {
    const h = d.getHours();
    if (h < 5) return 'Доброй ночи';
    if (h < 12) return 'Доброе утро';
    if (h < 18) return 'Добрый день';
    return 'Добрый вечер';
  }

  function updateClock() {
    const d = new Date();
    const theme = document.body.dataset.theme || 'a';
    const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const dateRu = capitalize(formatDateRu(d));
    let title, sub;
    if (theme === 'a') {
      title = time;
      sub = dateRu.toLowerCase();
    } else if (theme === 'b') {
      title = greeting(d);
      sub = dateRu + ' · ' + time;
    } else if (theme === 'c') {
      const wd = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][d.getDay()];
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      title = 'afterglow';
      sub = wd + ' // ' + dd + '.' + mm + ' // ' + time;
    } else {
      title = 'Мой круг';
      sub = dateRu + ' · ' + time;
    }
    const titleEl = document.getElementById('clockTitle');
    const subEl = document.getElementById('clockSub');
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.textContent = sub;
  }

  function applyWidthSettings(fullWidth, pageWidth) {
    const w = A.clamp(Math.round(Number(pageWidth) || 1440), 1000, 2600);
    const full = fullWidth !== false;
    document.body.classList.toggle('full-width', full);
    document.body.style.setProperty('--page-max-width', full ? 'none' : (w + 'px'));
  }

  function applyTheme() {
    const settings = (state && state.settings) || A.DEFAULT_SETTINGS;
    const theme = A.THEMES.some(function (t) { return t.key === settings.theme; }) ? settings.theme : 'a';
    document.body.dataset.theme = theme;
    document.body.classList.toggle('hide-titles', settings.showTitles === false);
    const icoSize = A.clamp(Number(settings.iconSize) || 46, 32, 128);
    document.body.style.setProperty('--ico-size', icoSize + 'px');
    applyWidthSettings(settings.fullWidth, settings.pageWidth);
  }

  /* ---------------- layout: auto & manual columns ---------------- */

  function pageContentWidth(settings) {
    const s = settings || (state && state.settings) || A.DEFAULT_SETTINGS;
    const vw = window.innerWidth || 1440;
    if (s.fullWidth === false) {
      const maxW = A.clamp(Math.round(Number(s.pageWidth) || 1440), 1000, 2600);
      return Math.min(vw, maxW);
    }
    return vw;
  }

  function effectiveColumnsFor(settingValue) {
    const requested = A.clamp(Math.round(Number(settingValue) || 4), 2, 6);
    const width = pageContentWidth(state && state.settings);
    const maxFit = Math.max(1, Math.floor(width / 230));
    return Math.max(1, Math.min(requested, maxFit));
  }

  function estimateHeight(g, theme, n) {
    const settings = state.settings || A.DEFAULT_SETTINGS;
    const icoSize = A.clamp(Number(settings.iconSize) || 46, 32, 128);
    const hide = settings.showTitles === false;
    const count = Math.max(1, g.items.length);
    if (theme === 'd') {
      const rowH = Math.max(26, icoSize * 0.48 + 8);
      return 52 + count * rowH;
    }
    const winW = window.innerWidth || 1440;
    const boardPad = winW <= 400 ? 20 : winW <= 680 ? 28 : winW <= 1100 ? 48 : 80;
    const colGap = winW <= 680 ? 12 : 18;
    const contentW = pageContentWidth(settings) - boardPad;
    const colW = Math.max(160, (contentW - (n - 1) * colGap) / n);
    const padInner = theme === 'a' ? 34 : theme === 'b' ? 38 : 32;
    const innerW = Math.max(120, colW - padInner);
    const cellMin = icoSize + 8;
    const perRow = Math.max(2, Math.floor((innerW + 4) / (cellMin + 4)));
    const rows = Math.max(1, Math.ceil(count / perRow));
    const rowH = icoSize + (hide ? 9 : 27);
    return 56 + rows * rowH;
  }

  function layoutAuto(groups, n, theme) {
    const cols = [];
    for (let i = 0; i < n; i++) cols.push({ h: 0, groups: [] });
    groups.forEach(function (g) {
      let best = cols[0];
      for (let i = 1; i < cols.length; i++) if (cols[i].h < best.h) best = cols[i];
      best.groups.push(g);
      best.h += estimateHeight(g, theme, n) + (theme === 'd' ? 23 : 18);
    });
    return cols;
  }

  function layoutManual(groups, n, theme) {
    const cols = [];
    for (let i = 0; i < n; i++) cols.push({ h: 0, groups: [] });
    const unplaced = [];
    groups.forEach(function (g) {
      const c = Number(g.col);
      if (Number.isInteger(c) && c >= 0 && c < n) cols[c].groups.push(g);
      else unplaced.push(g);
    });
    cols.forEach(function (c) {
      c.h = c.groups.reduce(function (sum, g) { return sum + estimateHeight(g, theme, n) + (theme === 'd' ? 23 : 18); }, 0);
    });
    unplaced.forEach(function (g) {
      let bestIndex = 0;
      for (let i = 1; i < cols.length; i++) if (cols[i].h < cols[bestIndex].h) bestIndex = i;
      cols[bestIndex].groups.push(g);
      cols[bestIndex].h += estimateHeight(g, theme, n) + (theme === 'd' ? 23 : 18);
      g.col = bestIndex;
    });
    return cols;
  }

  /* ---------------- board rendering ---------------- */

  function bookmarkHtml(b, g, accent) {
    const letter = A.letterOf(b.title || '', b.url || '');
    const target = state.settings.openInNewTab ? ' target="_blank" rel="noopener noreferrer"' : '';
    return '<div class="bm" data-bid="' + esc(b.id) + '" data-gid="' + esc(g.id) + '">' +
      '<a class="bm-link" href="' + esc(b.url) + '" draggable="true" title="' + esc((b.title || '') + ' — ' + (b.url || '')) + '"' + target + '>' +
        '<span class="ico" data-letter="' + esc(letter) + '"><img alt="" draggable="false" referrerpolicy="no-referrer" data-icon data-url="' + esc(b.url) + '" data-title="' + esc(b.title || '') + '" data-accent="' + esc(accent) + '" data-custom-icon="' + esc(b.icon && /^https?:\/\//i.test(b.icon) ? b.icon : '') + '"></span>' +
        '<span class="t">' + esc(b.title || '') + '</span>' +
      '</a>' +
      '<button type="button" class="bm-edit" data-action="edit-bookmark" data-bid="' + esc(b.id) + '" data-gid="' + esc(g.id) + '" title="Изменить закладку" aria-label="Изменить закладку">' +
        '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L5 17v3z"/></svg>' +
      '</button>' +
    '</div>';
  }

  function groupHtml(g, idx) {
    const accent = A.safeAccent(g.accent);
    const ar = A.hexToRgb(accent);
    const idxStr = String((idx + 1)).padStart(2, '0');
    const tiles = g.items.length
      ? g.items.map(function (b) { return bookmarkHtml(b, g, accent); }).join('')
      : '<button type="button" class="add-tile" data-action="add-bookmark-to" data-gid="' + esc(g.id) + '">+ Добавить закладку</button>';
    return '<article class="group" data-gid="' + esc(g.id) + '" style="--accent:' + accent + ';--ar:' + ar + '">' +
      '<header class="gh" data-i="' + idxStr + '" draggable="true" title="Перетащите, чтобы изменить порядок">' +
        '<h2>' + esc(g.title) + '</h2>' +
        '<span class="gc">' + g.items.length + '</span>' +
        '<button type="button" class="gm" data-action="edit-group" data-gid="' + esc(g.id) + '" title="Настроить группу" aria-label="Настроить группу">⋯</button>' +
      '</header>' +
      '<div class="tiles" data-gid="' + esc(g.id) + '">' + tiles + '</div>' +
    '</article>';
  }

  function emptyHtml() {
    return '<div class="empty-state">' +
      '<div class="empty-emoji">✨</div>' +
      '<h2>Пока пусто</h2>' +
      '<p>Создайте первую группу или перенесите закладки из start.me / Chrome — подойдёт файл JSON или HTML.</p>' +
      '<div class="empty-actions">' +
        '<button type="button" class="es-btn es-primary" data-action="new-group">Создать группу</button>' +
        '<button type="button" class="es-btn" data-action="empty-import">Импортировать файл</button>' +
      '</div>' +
    '</div>';
  }

  function applyIcons() {
    boardEl.querySelectorAll('img[data-icon]').forEach(function (img) {
      img.addEventListener('error', function () { img.classList.add('is-loaded'); }, { once: true });
      Icons.applyTo(img, { url: img.dataset.url, title: img.dataset.title, icon: img.dataset.customIcon || '' }, img.dataset.accent);
    });
  }

  function renderBoard() {
    if (!state) return;
    const theme = document.body.dataset.theme || 'a';
    if (!state.groups.length) {
      boardEl.classList.add('is-empty');
      boardEl.classList.remove('is-manual');
      boardEl.style.gridTemplateColumns = '';
      boardEl.innerHTML = emptyHtml();
      return;
    }
    boardEl.classList.remove('is-empty');
    const auto = state.settings.autoSort !== false;
    boardEl.classList.toggle('is-manual', !auto);
    const n = effectiveColumnsFor(state.settings.columns);
    activeCols = n;
    const cols = auto ? layoutAuto(state.groups, n, theme) : layoutManual(state.groups, n, theme);
    const indexById = new Map();
    state.groups.forEach(function (g, i) { indexById.set(g.id, i); });
    boardEl.style.gridTemplateColumns = 'repeat(' + n + ', minmax(0, 1fr))';
    boardEl.innerHTML = cols.map(function (c, ci) {
      return '<div class="col" data-col="' + ci + '">' + c.groups.map(function (g) {
        return groupHtml(g, indexById.get(g.id));
      }).join('') + '</div>';
    }).join('');
    applyIcons();
  }

  /* ---------------- store events ---------------- */

  function onStoreEvent(type, detail) {
    if (type === 'save-error') {
      console.error('[Aurora] save error', detail);
      reportError('Не удалось сохранить в Chrome Sync: ' + (detail || 'ошибка'));
      return;
    }
    state = Store.getState();
    applyTheme();
    renderBoard();
    updateClock();
  }

  /* ---------------- inline messages ---------------- */

  function setInlineStatus(message, isError) {
    const el = document.getElementById('importStatus');
    if (!el) return false;
    el.textContent = message || '';
    el.hidden = !message;
    el.classList.toggle('error', !!isError);
    return true;
  }

  function reportError(message) {
    if (setInlineStatus(message, true)) return;
    try { window.alert(message); } catch (e) { /* ignore */ }
  }

  /* ---------------- modal helpers ---------------- */

  function openModal(html, opts) {
    opts = opts || {};
    modalReturnFocus = document.activeElement;
    modalEl.innerHTML = html;
    modalBackdrop.hidden = false;
    modalEl.scrollTop = 0;
    if (opts.beforeShow) opts.beforeShow(modalEl);
    requestAnimationFrame(function () { modalBackdrop.classList.add('open'); });
    if (opts.onMount) opts.onMount(modalEl);
    const focusSelector = opts.autofocus || 'input:not([type=hidden]), select, textarea, button';
    const focusEl = modalEl.querySelector(focusSelector);
    if (focusEl) {
      setTimeout(function () {
        try {
          focusEl.focus();
          if (opts.selectText && focusEl.select) focusEl.select();
        } catch (e) { /* ignore */ }
      }, 30);
    }
  }

  function closeModal() {
    if (modalBackdrop.hidden) return;
    modalBackdrop.classList.remove('open');
    modalBackdrop.hidden = true;
    modalEl.innerHTML = '';
    if (modalReturnFocus && modalReturnFocus.focus && document.contains(modalReturnFocus)) {
      try { modalReturnFocus.focus(); } catch (e) { /* ignore */ }
    }
    modalReturnFocus = null;
  }

  function isModalOpen() {
    return !modalBackdrop.hidden;
  }

  function showFormError(message) {
    const el = modalEl.querySelector('.form-error');
    if (!el) { reportError(message); return; }
    el.textContent = message;
    el.hidden = false;
  }

  function clearFormError() {
    const el = modalEl.querySelector('.form-error');
    if (el) { el.textContent = ''; el.hidden = true; }
  }

  /* ---------------- bookmark modal ---------------- */

  function findBookmark(bookmarkId) {
    for (const g of state.groups) {
      const b = g.items.find(function (x) { return x.id === bookmarkId; });
      if (b) return { group: g, bookmark: b };
    }
    return null;
  }

  function openBookmarkModal(opts) {
    opts = opts || {};
    if (!state.groups.length) {
      openGroupModal({ thenAddBookmark: true });
      return;
    }
    const found = opts.bookmarkId ? findBookmark(opts.bookmarkId) : null;
    if (opts.bookmarkId && !found) return;
    const bookmark = found ? found.bookmark : null;
    const isEdit = !!bookmark;
    const sourceGroup = found ? found.group : null;
    let selectedGid = opts.groupId || (sourceGroup && sourceGroup.id) || lastGroupId || state.groups[0].id;
    if (!state.groups.some(function (g) { return g.id === selectedGid; })) selectedGid = state.groups[0].id;
    const options = state.groups.map(function (g) {
      return '<option value="' + esc(g.id) + '"' + (g.id === selectedGid ? ' selected' : '') + '>' + esc(g.title) + '</option>';
    }).join('');
    const html = '<form id="bookmarkForm" novalidate>' +
      '<h2>' + (isEdit ? 'Изменить закладку' : 'Новая закладка') + '</h2>' +
      '<div class="field"><label for="bmUrl">Ссылка</label><input id="bmUrl" name="url" type="text" inputmode="url" placeholder="https://example.com" value="' + esc(isEdit ? bookmark.url : '') + '" autocomplete="off" spellcheck="false" required></div>' +
      '<div class="field"><label for="bmTitle">Название <span class="label-hint">необязательно</span></label><input id="bmTitle" name="title" type="text" placeholder="Например, YouTube" value="' + esc(isEdit ? bookmark.title : '') + '" maxlength="500" autocomplete="off"></div>' +
      '<div class="field"><label for="bmIcon">Своя иконка <span class="label-hint">необязательно · ссылка на изображение</span></label><input id="bmIcon" name="icon" type="text" inputmode="url" placeholder="https://example.com/icon.png" value="' + esc(isEdit && bookmark.icon ? bookmark.icon : '') + '" maxlength="2000" autocomplete="off" spellcheck="false"></div>' +
      '<div class="field"><label for="bmGroup">Группа</label><select id="bmGroup" name="groupId">' + options + '</select></div>' +
      '<div class="form-error" hidden></div>' +
      '<div class="modal-actions">' +
        (isEdit ? '<button type="button" class="btn btn-danger-ghost" id="deleteBookmarkBtn">Удалить</button>' : '') +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn" data-modal-close>Отмена</button>' +
        '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Сохранить' : 'Добавить') + '</button>' +
      '</div>' +
    '</form>';

    openModal(html, {
      autofocus: '#bmUrl',
      selectText: !isEdit,
      onMount: function (modal) {
        modal.querySelectorAll('[data-modal-close]').forEach(function (b) { b.addEventListener('click', closeModal); });
        modal.querySelector('#bookmarkForm').addEventListener('submit', function (e) {
          e.preventDefault();
          clearFormError();
          const urlRaw = modal.querySelector('#bmUrl').value;
          const url = A.normalizeUrl(urlRaw);
          if (!url) {
            showFormError('Введите корректную ссылку, например https://example.com');
            modal.querySelector('#bmUrl').focus();
            return;
          }
          const titleRaw = modal.querySelector('#bmTitle').value.trim();
          const title = (titleRaw || A.titleFromUrl(url)).slice(0, 500);
          const iconRaw = modal.querySelector('#bmIcon').value.trim();
          let iconUrl = null;
          if (iconRaw) {
            const normIcon = A.normalizeUrl(iconRaw);
            if (!normIcon || !/^https?:\/\//i.test(normIcon)) {
              showFormError('Введите корректную ссылку на иконку (http:// или https://) или оставьте поле пустым');
              modal.querySelector('#bmIcon').focus();
              return;
            }
            iconUrl = normIcon.slice(0, 2000);
          }
          const targetGid = modal.querySelector('#bmGroup').value;
          lastGroupId = targetGid;
          if (isEdit) {
            Store.update(function (st) {
              let srcG = null, bm = null, idx = -1;
              for (const g of st.groups) {
                const i = g.items.findIndex(function (x) { return x.id === bookmark.id; });
                if (i >= 0) { srcG = g; bm = g.items[i]; idx = i; break; }
              }
              if (!bm) return;
              bm.title = title;
              bm.url = url;
              if (iconUrl) bm.icon = iconUrl; else delete bm.icon;
              if (srcG.id !== targetGid) {
                srcG.items.splice(idx, 1);
                const dst = st.groups.find(function (g) { return g.id === targetGid; });
                if (dst) dst.items.push(bm); else srcG.items.splice(idx, 0, bm);
              }
            });
            closeModal();
          } else {
            Store.update(function (st) {
              const dst = st.groups.find(function (g) { return g.id === targetGid; }) || st.groups[0];
              if (dst) {
                const nb = { id: A.uid('b'), title: title, url: url };
                if (iconUrl) nb.icon = iconUrl;
                dst.items.push(nb);
              }
            });
            closeModal();
          }
        });
        const delBtn = modal.querySelector('#deleteBookmarkBtn');
        if (delBtn) {
          delBtn.addEventListener('click', function () {
            if (!window.confirm('Удалить закладку «' + bookmark.title + '»?')) return;
            Store.update(function (st) {
              for (const g of st.groups) {
                const i = g.items.findIndex(function (x) { return x.id === bookmark.id; });
                if (i >= 0) { g.items.splice(i, 1); break; }
              }
            });
            closeModal();
          });
        }
      }
    });
  }

  /* ---------------- group modal ---------------- */

  function openGroupModal(opts) {
    opts = opts || {};
    const group = opts.groupId ? state.groups.find(function (g) { return g.id === opts.groupId; }) : null;
    if (opts.groupId && !group) return;
    const isEdit = !!group;
    let accent = group ? A.safeAccent(group.accent) : (A.ACCENTS.find(function (c) {
      return !state.groups.some(function (g) { return g.accent === c; });
    }) || A.ACCENTS[state.groups.length % A.ACCENTS.length]);
    const swatches = A.ACCENTS.map(function (c) {
      return '<button type="button" class="swatch' + (c === accent ? ' active' : '') + '" data-color="' + c + '" style="background:' + c + '" title="' + c + '" aria-label="Цвет ' + c + '"></button>';
    }).join('');
    const html = '<form id="groupForm" novalidate>' +
      '<h2>' + (isEdit ? 'Настроить группу' : 'Новая группа') + '</h2>' +
      '<div class="field"><label for="grTitle">Название</label><input id="grTitle" type="text" placeholder="Например, Работа" value="' + esc(isEdit ? group.title : '') + '" maxlength="120" autocomplete="off" required></div>' +
      '<div class="field"><label>Цвет группы</label><div class="swatch-row" id="grSwatches">' + swatches + '</div></div>' +
      '<div class="form-error" hidden></div>' +
      '<div class="modal-actions">' +
        (isEdit ? '<button type="button" class="btn btn-danger-ghost" id="deleteGroupBtn">Удалить</button>' : '') +
        '<span class="spacer"></span>' +
        '<button type="button" class="btn" data-modal-close>Отмена</button>' +
        '<button type="submit" class="btn btn-primary">' + (isEdit ? 'Сохранить' : 'Создать') + '</button>' +
      '</div>' +
    '</form>';

    openModal(html, {
      autofocus: '#grTitle',
      selectText: !isEdit,
      onMount: function (modal) {
        modal.querySelectorAll('.swatch').forEach(function (b) {
          b.addEventListener('click', function () {
            accent = b.dataset.color;
            modal.querySelectorAll('.swatch').forEach(function (s) { s.classList.toggle('active', s === b); });
          });
        });
        modal.querySelectorAll('[data-modal-close]').forEach(function (b) { b.addEventListener('click', closeModal); });
        modal.querySelector('#groupForm').addEventListener('submit', function (e) {
          e.preventDefault();
          clearFormError();
          const titleRaw = modal.querySelector('#grTitle').value.trim();
          if (!titleRaw) {
            showFormError('Введите название группы');
            modal.querySelector('#grTitle').focus();
            return;
          }
          const title = titleRaw.slice(0, 120);
          if (isEdit) {
            Store.update(function (st) {
              const g = st.groups.find(function (x) { return x.id === group.id; });
              if (!g) return;
              g.title = title;
              g.accent = accent;
            });
            closeModal();
          } else {
            const newId = A.uid('g');
            let initialCol = null;
            if (state.settings.autoSort === false) {
              const n = effectiveColumnsFor(state.settings.columns);
              const counts = new Array(n).fill(0);
              state.groups.forEach(function (g) {
                const c = Number(g.col);
                if (Number.isInteger(c) && c >= 0 && c < n) counts[c]++;
              });
              let min = counts[0];
              for (let i = 1; i < counts.length; i++) if (counts[i] < min) { min = counts[i]; initialCol = i; }
              if (initialCol === null) initialCol = 0;
            }
            Store.update(function (st) {
              st.groups.push({ id: newId, title: title, accent: accent, col: initialCol, items: [] });
            });
            lastGroupId = newId;
            closeModal();
            if (opts.thenAddBookmark) openBookmarkModal({ groupId: newId });
          }
        });
        const delBtn = modal.querySelector('#deleteGroupBtn');
        if (delBtn) {
          delBtn.addEventListener('click', function () {
            const n = group.items.length;
            const msg = n ? ('Удалить группу «' + group.title + '» и все её закладки (' + n + ')?') : ('Удалить группу «' + group.title + '»?');
            if (!window.confirm(msg)) return;
            Store.update(function (st) {
              const i = st.groups.findIndex(function (g) { return g.id === group.id; });
              if (i >= 0) st.groups.splice(i, 1);
            });
            closeModal();
          });
        }
      }
    });
  }

  /* ---------------- settings modal ---------------- */

  function exportData() {
    const blob = new Blob([Store.exportJSON()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aurora-tab-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    setInlineStatus('Файл экспортирован', false);
  }

  function openSettingsModal() {
    const settings = state.settings;
    const icoSize = A.clamp(Number(settings.iconSize) || 46, 32, 128);
    const columnsVal = A.clamp(Math.round(Number(settings.columns) || 4), 2, 6);
    const auto = settings.autoSort !== false;
    const fullWidth = settings.fullWidth !== false;
    const pageWidth = A.clamp(Math.round(Number(settings.pageWidth) || 1440), 1000, 2600);
    const themeCards = A.THEMES.map(function (t) {
      return '<button type="button" class="theme-card' + (settings.theme === t.key ? ' active' : '') + '" data-theme-key="' + t.key + '">' +
        '<span class="theme-thumb thumb-' + t.key + '"><i></i><i></i><i></i></span>' +
        '<span class="theme-name">' + esc(t.name) + '</span>' +
        '<span class="theme-desc">' + esc(t.desc) + '</span>' +
      '</button>';
    }).join('');
    const columnsButtons = [2, 3, 4, 5, 6].map(function (n) {
      return '<button type="button" class="seg-btn' + (n === columnsVal ? ' active' : '') + '" data-columns="' + n + '" aria-pressed="' + (n === columnsVal ? 'true' : 'false') + '">' + n + '</button>';
    }).join('');
    const supportHtml = SUPPORT_URL
      ? '<a class="btn btn-support" href="' + esc(SUPPORT_URL) + '" target="_blank" rel="noopener noreferrer">♥ Поддержать проект</a>'
      : '';
    const html = '<div class="settings">' +
      '<div class="modal-head"><h2>Настройки</h2><button type="button" class="modal-x" data-modal-close aria-label="Закрыть">×</button></div>' +
      '<section class="set-section"><h3>Оформление</h3>' +
        '<div class="theme-grid">' + themeCards + '</div>' +
        '<label class="toggle-row"><input type="checkbox" id="setShowTitles"' + (settings.showTitles !== false ? ' checked' : '') + '><span>Подписи к закладкам</span></label>' +
        '<div class="range-field"><label for="setIconSize">Масштаб иконок <span class="range-val" id="iconSizeVal">' + icoSize + ' px</span></label>' +
          '<input type="range" id="setIconSize" min="32" max="128" step="2" value="' + icoSize + '" aria-label="Размер иконок"></div>' +
        '<label class="toggle-row"><input type="checkbox" id="setNewTab"' + (settings.openInNewTab ? ' checked' : '') + '><span>Открывать закладки в новой вкладке</span></label>' +
      '</section>' +
      '<section class="set-section"><h3>Сетка и группы</h3>' +
        '<label class="toggle-row"><input type="checkbox" id="setFullWidth"' + (fullWidth ? ' checked' : '') + '><span>Во всю ширину окна</span></label>' +
        '<p class="setting-help" id="fullWidthHelp">' + (fullWidth ? 'Контент занимает всю ширину окна с небольшими отступами по краям.' : 'Контент ограничен максимальной шириной — настройте её ползунком ниже.') + '</p>' +
        '<div class="range-field" id="pageWidthField"' + (fullWidth ? ' hidden' : '') + '>' +
          '<label for="setPageWidth">Ширина страницы <span class="range-val" id="pageWidthVal">' + pageWidth + ' px</span></label>' +
          '<input type="range" id="setPageWidth" min="1000" max="2600" step="20" value="' + pageWidth + '" aria-label="Ширина страницы"></div>' +
        '<label class="toggle-row"><input type="checkbox" id="setAutoSort"' + (auto ? ' checked' : '') + '><span>Автосортировка групп</span></label>' +
        '<p class="setting-help" id="autoSortHelp">' + (auto ? AUTO_HELP_ON : AUTO_HELP_OFF) + '</p>' +
        '<div class="setting-row"><span class="setting-label">Количество столбцов</span>' +
          '<div class="seg-row" id="columnsRow" role="group" aria-label="Количество столбцов">' + columnsButtons + '</div></div>' +
      '</section>' +
      '<section class="set-section"><h3>Синхронизация</h3>' +
        '<p class="muted small">Группы, закладки и настройки хранятся в <b>chrome.storage.sync</b> и автоматически подтягиваются на другом компьютере, где вы вошли в свой профиль Chrome с включённой синхронизацией.</p>' +
      '</section>' +
      '<section class="set-section"><h3>Данные</h3>' +
        '<div class="btn-row"><button type="button" class="btn" id="exportBtn">Экспорт JSON</button><button type="button" class="btn" id="importBtn">Импорт файла</button></div>' +
        '<p class="muted small">Импорт заменяет текущие группы и закладки. Поддерживаются JSON Aurora Tab и HTML-файл закладок Chrome / start.me.</p>' +
        '<p class="import-status" id="importStatus" hidden></p>' +
      '</section>' +
      '<div class="modal-foot"><span class="muted small">Aurora Tab · v' + VERSION + '</span><span class="spacer"></span>' + supportHtml +
        '<button type="button" class="btn btn-primary" data-modal-close>Готово</button></div>' +
    '</div>';

    openModal(html, {
      autofocus: '.theme-card.active',
      onMount: function (modal) {
        modal.querySelectorAll('[data-modal-close]').forEach(function (b) { b.addEventListener('click', closeModal); });
        modal.querySelectorAll('.theme-card').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const key = btn.dataset.themeKey;
            modal.querySelectorAll('.theme-card').forEach(function (c) { c.classList.toggle('active', c === btn); });
            if (state.settings.theme === key) return;
            Store.update(function (st) { st.settings.theme = key; });
          });
        });
        const titlesToggle = modal.querySelector('#setShowTitles');
        titlesToggle.addEventListener('change', function () {
          Store.update(function (st) { st.settings.showTitles = titlesToggle.checked; });
        });
        const range = modal.querySelector('#setIconSize');
        const rangeVal = modal.querySelector('#iconSizeVal');
        range.addEventListener('input', function () {
          const v = Number(range.value);
          rangeVal.textContent = v + ' px';
          document.body.style.setProperty('--ico-size', v + 'px');
        });
        range.addEventListener('change', function () {
          const v = Number(range.value);
          Store.update(function (st) { st.settings.iconSize = v; });
        });
        const newTabToggle = modal.querySelector('#setNewTab');
        newTabToggle.addEventListener('change', function () {
          Store.update(function (st) { st.settings.openInNewTab = newTabToggle.checked; });
        });
        const fullToggle = modal.querySelector('#setFullWidth');
        const pageWidthField = modal.querySelector('#pageWidthField');
        const fullWidthHelp = modal.querySelector('#fullWidthHelp');
        const pageRange = modal.querySelector('#setPageWidth');
        const pageVal = modal.querySelector('#pageWidthVal');
        fullToggle.addEventListener('change', function () {
          const on = fullToggle.checked;
          pageWidthField.hidden = on;
          fullWidthHelp.textContent = on
            ? 'Контент занимает всю ширину окна с небольшими отступами по краям.'
            : 'Контент ограничен максимальной шириной — настройте её ползунком ниже.';
          applyWidthSettings(on, Number(pageRange.value));
          Store.update(function (st) { st.settings.fullWidth = on; });
        });
        pageRange.addEventListener('input', function () {
          const v = Number(pageRange.value);
          pageVal.textContent = v + ' px';
          applyWidthSettings(false, v);
        });
        pageRange.addEventListener('change', function () {
          Store.update(function (st) { st.settings.pageWidth = Number(pageRange.value); });
        });
        const autoToggle = modal.querySelector('#setAutoSort');
        const autoHelp = modal.querySelector('#autoSortHelp');
        autoToggle.addEventListener('change', function () {
          const checked = autoToggle.checked;
          if (checked) {
            Store.update(function (st) {
              st.settings.autoSort = true;
              st.groups.forEach(function (g) { g.col = null; });
            });
          } else {
            const n = effectiveColumnsFor(state.settings.columns);
            const theme = document.body.dataset.theme || 'a';
            Store.update(function (st) {
              const cols = layoutAuto(st.groups, n, theme);
              const map = new Map();
              cols.forEach(function (c, ci) { c.groups.forEach(function (g) { map.set(g.id, ci); }); });
              st.groups.forEach(function (g) { g.col = map.has(g.id) ? map.get(g.id) : 0; });
              st.settings.autoSort = false;
            });
          }
          autoHelp.textContent = checked ? AUTO_HELP_ON : AUTO_HELP_OFF;
        });
        modal.querySelectorAll('.seg-btn[data-columns]').forEach(function (btn) {
          btn.addEventListener('click', function () {
            const val = Number(btn.dataset.columns);
            if (state.settings.columns === val) return;
            const nEff = effectiveColumnsFor(val);
            Store.update(function (st) {
              st.settings.columns = val;
              if (st.settings.autoSort === false) {
                st.groups.forEach(function (g) {
                  if (!Number.isInteger(g.col) || g.col < 0) g.col = 0;
                  else if (g.col >= nEff) g.col = nEff - 1;
                });
              }
            });
            modal.querySelectorAll('.seg-btn[data-columns]').forEach(function (b) {
              const active = b === btn;
              b.classList.toggle('active', active);
              b.setAttribute('aria-pressed', active ? 'true' : 'false');
            });
          });
        });
        modal.querySelector('#exportBtn').addEventListener('click', exportData);
        modal.querySelector('#importBtn').addEventListener('click', function () { importFileInput.click(); });
      }
    });
  }

  /* ---------------- import ---------------- */

  function handleImportFile(e) {
    const input = e.target;
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      input.value = '';
      let imported;
      try {
        imported = Store.importFile(String(reader.result || ''), file.name);
      } catch (err) {
        reportError(err && err.message ? err.message : 'Ошибка импорта');
        return;
      }
      const importedState = imported.state;
      const counts = importedState.groups.length + ' групп, ' + A.countAll(importedState) + ' закладок';
      if (state.groups.length > 0) {
        if (!window.confirm('Импорт заменит текущие группы и закладки данными из файла (' + counts + '). Продолжить?')) return;
      }
      if (imported.kind === 'html') {
        importedState.settings = Object.assign({}, state.settings);
      }
      Store.replace(importedState).then(function () {
        closeModal();
      });
    };
    reader.onerror = function () {
      input.value = '';
      reportError('Не удалось прочитать файл');
    };
    reader.readAsText(file);
  }

  /* ---------------- drag & drop ---------------- */

  function clearDropIndicators() {
    boardEl.querySelectorAll('.drop-before, .drop-after, .drop-end, .group-drop-before, .group-drop-after, .col-drop-end').forEach(function (el) {
      el.classList.remove('drop-before', 'drop-after', 'drop-end', 'group-drop-before', 'group-drop-after', 'col-drop-end');
    });
  }

  function cleanupDrag() {
    dragInfo = null;
    clearDropIndicators();
    document.querySelectorAll('.dragging').forEach(function (el) { el.classList.remove('dragging'); });
  }

  function handleDragStart(e) {
    if (!e.target.closest) return;
    const bm = e.target.closest('.bm');
    if (bm && e.target.closest('.bm-link')) {
      dragInfo = { type: 'bookmark', gid: bm.dataset.gid, bid: bm.dataset.bid };
      bm.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* ignore */ }
      return;
    }
    const gh = e.target.closest('.gh');
    if (gh && !e.target.closest('button')) {
      const grp = gh.closest('.group');
      dragInfo = { type: 'group', gid: grp.dataset.gid };
      grp.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      try { e.dataTransfer.setData('text/plain', ''); } catch (err) { /* ignore */ }
      return;
    }
    e.preventDefault();
  }

  /* In manual mode the drop position is computed from pointer coordinates, so a group can be dropped
     anywhere inside a column: above/between groups, into an empty column, or into the free space below
     the last group (even below the visible column boxes). */
  function manualDropTargetAt(x, y, draggedGid) {
    const colEls = Array.prototype.slice.call(boardEl.querySelectorAll('.col'));
    if (!colEls.length) return null;
    let colEl = null;
    for (let i = 0; i < colEls.length; i++) {
      const r = colEls[i].getBoundingClientRect();
      if (x >= r.left && x <= r.right) { colEl = colEls[i]; break; }
    }
    if (!colEl) {
      let bestDist = Infinity;
      colEls.forEach(function (c) {
        const r = c.getBoundingClientRect();
        const dist = Math.abs(x - (r.left + r.width / 2));
        if (dist < bestDist) { bestDist = dist; colEl = c; }
      });
    }
    if (!colEl) return null;
    const targetCol = Number(colEl.dataset.col);
    const groups = Array.prototype.slice.call(colEl.querySelectorAll('.group')).filter(function (g) {
      return g.dataset.gid !== draggedGid;
    });
    let beforeGid = null;
    for (let i = 0; i < groups.length; i++) {
      const r = groups[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) { beforeGid = groups[i].dataset.gid; break; }
    }
    const lastGid = groups.length ? groups[groups.length - 1].dataset.gid : null;
    return { colEl: colEl, targetCol: targetCol, beforeGid: beforeGid, lastGid: lastGid };
  }

  function handleDragOver(e) {
    if (!dragInfo) return;
    const themeD = document.body.dataset.theme === 'd';
    if (dragInfo.type === 'bookmark') {
      const overBm = e.target.closest('.bm');
      if (overBm) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearDropIndicators();
        if (overBm.dataset.bid === dragInfo.bid) return;
        const r = overBm.getBoundingClientRect();
        const after = themeD ? (e.clientY > r.top + r.height / 2) : (e.clientX > r.left + r.width / 2);
        overBm.classList.add(after ? 'drop-after' : 'drop-before');
        return;
      }
      const tiles = e.target.closest('.tiles');
      if (tiles) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearDropIndicators();
        tiles.classList.add('drop-end');
        return;
      }
      const grp = e.target.closest('.group');
      if (grp) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearDropIndicators();
        const t = grp.querySelector('.tiles');
        if (t) t.classList.add('drop-end');
      }
      return;
    }
    if (dragInfo.type === 'group') {
      const manual = state.settings.autoSort === false;
      if (manual) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        clearDropIndicators();
        const target = manualDropTargetAt(e.clientX, e.clientY, dragInfo.gid);
        if (!target) return;
        if (target.beforeGid) {
          const el = boardEl.querySelector('.group[data-gid="' + target.beforeGid + '"]');
          if (el) el.classList.add('group-drop-before');
        } else if (target.lastGid) {
          const el = boardEl.querySelector('.group[data-gid="' + target.lastGid + '"]');
          if (el) el.classList.add('group-drop-after');
        } else if (target.colEl) {
          target.colEl.classList.add('col-drop-end');
        }
        return;
      }
      const grp = e.target.closest('.group');
      if (!grp) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      clearDropIndicators();
      if (grp.dataset.gid === dragInfo.gid) return;
      const r = grp.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      grp.classList.add(after ? 'group-drop-after' : 'group-drop-before');
    }
  }

  function handleDrop(e) {
    if (!dragInfo) return;
    e.preventDefault();
    const info = dragInfo;
    const themeD = document.body.dataset.theme === 'd';
    if (info.type === 'bookmark') {
      const overBm = e.target.closest('.bm');
      if (overBm && overBm.dataset.bid === info.bid) { cleanupDrag(); return; }
      let targetGid = null, beforeBid = null;
      if (overBm) {
        targetGid = overBm.dataset.gid;
        const r = overBm.getBoundingClientRect();
        const after = themeD ? (e.clientY > r.top + r.height / 2) : (e.clientX > r.left + r.width / 2);
        if (!after) beforeBid = overBm.dataset.bid;
        else {
          const next = overBm.nextElementSibling;
          if (next && next.classList && next.classList.contains('bm')) beforeBid = next.dataset.bid;
        }
      } else {
        const tiles = e.target.closest('.tiles');
        const grp = e.target.closest('.group');
        if (tiles && tiles.dataset.gid) targetGid = tiles.dataset.gid;
        else if (grp) targetGid = grp.dataset.gid;
      }
      if (!targetGid) { cleanupDrag(); return; }
      Store.update(function (st) {
        let srcG = null, moved = null, oldIdx = -1;
        for (const g of st.groups) {
          const i = g.items.findIndex(function (x) { return x.id === info.bid; });
          if (i >= 0) { srcG = g; moved = g.items[i]; oldIdx = i; break; }
        }
        if (!moved) return;
        const dst = st.groups.find(function (g) { return g.id === targetGid; }) || srcG;
        if (!dst) return;
        srcG.items.splice(oldIdx, 1);
        let insertIdx = dst.items.length;
        if (beforeBid) {
          const bi = dst.items.findIndex(function (x) { return x.id === beforeBid; });
          if (bi >= 0) insertIdx = bi;
        }
        dst.items.splice(insertIdx, 0, moved);
      });
    } else if (info.type === 'group') {
      const manual = state.settings.autoSort === false;
      if (manual) {
        const target = manualDropTargetAt(e.clientX, e.clientY, info.gid);
        if (!target) { cleanupDrag(); return; }
        const n = effectiveColumnsFor(state.settings.columns);
        const targetCol = Math.max(0, Math.min(n - 1, target.targetCol));
        Store.update(function (st) {
          const from = st.groups.findIndex(function (g) { return g.id === info.gid; });
          if (from < 0) return;
          const moved = st.groups.splice(from, 1)[0];
          moved.col = targetCol;
          if (target.beforeGid) {
            const ti = st.groups.findIndex(function (g) { return g.id === target.beforeGid; });
            if (ti >= 0) st.groups.splice(ti, 0, moved); else st.groups.push(moved);
          } else {
            let lastIdx = -1;
            st.groups.forEach(function (g, i) { if (g.col === moved.col) lastIdx = i; });
            if (lastIdx >= 0) st.groups.splice(lastIdx + 1, 0, moved); else st.groups.push(moved);
          }
        });
        cleanupDrag();
        return;
      }
      const grp = e.target.closest('.group');
      if (!grp) { cleanupDrag(); return; }
      const overGid = grp.dataset.gid;
      if (overGid !== info.gid) {
        const r = grp.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        Store.update(function (st) {
          const from = st.groups.findIndex(function (g) { return g.id === info.gid; });
          if (from < 0) return;
          const moved = st.groups.splice(from, 1)[0];
          let to = st.groups.findIndex(function (g) { return g.id === overGid; });
          if (to < 0) { st.groups.splice(from, 0, moved); return; }
          if (after) to += 1;
          st.groups.splice(to, 0, moved);
        });
      }
    }
    cleanupDrag();
  }

  /* ---------------- events ---------------- */

  function handleBoardClick(e) {
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'edit-group') {
      e.preventDefault();
      openGroupModal({ groupId: actionEl.dataset.gid });
    } else if (action === 'edit-bookmark') {
      e.preventDefault();
      e.stopPropagation();
      openBookmarkModal({ groupId: actionEl.dataset.gid, bookmarkId: actionEl.dataset.bid });
    } else if (action === 'add-bookmark-to') {
      e.preventDefault();
      openBookmarkModal({ groupId: actionEl.dataset.gid });
    } else if (action === 'new-group') {
      e.preventDefault();
      openGroupModal({});
    } else if (action === 'empty-import') {
      e.preventDefault();
      importFileInput.click();
    }
  }

  function bindStaticEvents() {
    document.getElementById('addBookmarkBtn').addEventListener('click', function () { openBookmarkModal({}); });
    document.getElementById('addGroupBtn').addEventListener('click', function () { openGroupModal({}); });
    document.getElementById('settingsBtn').addEventListener('click', openSettingsModal);
    modalBackdrop.addEventListener('mousedown', function (e) {
      if (e.target === modalBackdrop) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isModalOpen()) { e.preventDefault(); closeModal(); }
    });
    boardEl.addEventListener('click', handleBoardClick);
    boardEl.addEventListener('dragstart', handleDragStart);
    boardEl.addEventListener('dragover', handleDragOver);
    boardEl.addEventListener('drop', handleDrop);
    boardEl.addEventListener('dragend', cleanupDrag);
    boardEl.addEventListener('dragleave', function (e) {
      if (!dragInfo) return;
      if (e.relatedTarget && boardEl.contains(e.relatedTarget)) return;
      clearDropIndicators();
    });
    importFileInput.addEventListener('change', handleImportFile);
    window.addEventListener('resize', A.debounce(function () {
      if (!state) return;
      activeCols = effectiveColumnsFor(state.settings.columns);
      renderBoard();
    }, 140));
  }

  /* ---------------- init ---------------- */

  function init() {
    bindStaticEvents();
    Store.subscribe(onStoreEvent);
    Store.init().then(function (loaded) {
      state = loaded;
      applyTheme();
      renderBoard();
      updateClock();
      setInterval(updateClock, 15000);
    }).catch(function (err) {
      console.error('[Aurora] init failed', err);
      state = A.emptyState();
      applyTheme();
      renderBoard();
      updateClock();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
