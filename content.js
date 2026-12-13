/*
 * Авито — скрыть зарезервированные.
 * Content script: ищет карточки объявлений с бейджем «Зарезервировано» /
 * «Забронировано» (включая бейджи с иконками и бронь, помеченную только
 * иконкой часов) и прячет их.
 * На странице объявления показывает плашку «Объявление зарезервировано».
 */
(() => {
  'use strict';

  const ITEM_SELECTOR = '[data-marker="item"]';
  const ITEM_VIEW_SELECTOR = '[data-marker="item-view"]';
  const TITLE_SELECTOR = '[data-marker="item-title"]';
  const DESCRIPTION_SELECTOR = '[data-marker="item-description"]';
  const RESERVED_ATTR = 'data-avr-reserved';
  const LEAF_SELECTOR = 'a, span, div, p, b, strong, em, i, small, s, u, ins, mark, li';

  // Бейджи Авито: классы вида styles-textBadgeContent-xxxx / galleryBadge-xxxx,
  // а также любые badge/status-контейнеры про запас.
  const BADGE_SELECTOR = [
    '[class*="textBadge" i]',
    '[class*="galleryBadge" i]',
    '[class*="badge" i]',
    '[data-marker*="badge" i]',
    '[data-marker*="status" i]',
  ].join(',');

  // Бронь может быть помечена только иконкой часов, без текста.
  const RESERVED_ICON_SELECTOR = '[data-marker="saleIcon/time16-icon"]';

  // Широкий поиск по тексту бейджа (бейдж небольшой, поэтому безопасно).
  const RESERVED_BADGE_RE = /(зарезервир|забронир|бронь|резерв)/i;

  // Точные формы текста, чтобы не поймать «Резервный диск» и описания.
  const RESERVED_CORE_RE =
    /^(зарезервирован(?:о|а)?|забронирован(?:о|а)?|в брони|в резерве|резерв|бронь|холд)(?=\s|$|\.)/;

  // Описание — сигнал только когда оно целиком про резерв:
  // «Товар зарезервирован», «Бронь до пятницы». Длинные тексты и отрицания
  // («Резерв снят, продаю») не считаются.
  const DESCRIPTION_RESERVED_RE =
    /^(?:товар\s+|объявление\s+)?(?:зарезервирован(?:о|а)?|забронирован(?:о|а)?|в брони|в резерве|резерв|бронь)(?=\s|$|[.,!])/;
  const DESCRIPTION_MAX_LENGTH = 90;

  // Страница объявления: Авито пишет «Товар зарезервирован» отдельным блоком.
  const PAGE_RESERVED_RE = /^(?:товар|объявление)\s+(?:зарезервирован|забронирован)/;

  // На главной карточки собраны другой разметкой: от бейджа поднимаемся к
  // ячейке сетки. Важно дойти именно до ячейки: если скрыть внутренний блок
  // (например, только фото), в сетке останется пустая дырка.
  const MAX_CARD_TEXT = 600;
  const MAX_CARD_LINKS = 8;
  const MAX_CARD_WIDTH = 520;
  const MAX_CARD_HEIGHT = 700;
  const MIN_CARD_TEXT = 8;
  const MAX_CARD_LEVELS = 10;
  const HOME_CARD_TAG = 'data-avr-home-card';

  // Запасной вариант — текст всей карточки без заголовка и описания.
  const RESERVED_ANY_RE = /(забронирован|зарезервирован|в брони|в резерве)/i;
  const NEGATION_RES = [
    /не\s+(?:забронирован|зарезервирован)|не\s+(?:на|под)\s+(?:брон|резерв)/i,
    /(?:резерв|брон[ьия]?|бронирован\w*)\s*[^.!]{0,20}?(?:снят[аоы]?|отмен[её]н[аоы]?|аннулир\w+|нет)/i,
    /(?:снят[аоы]?|отмен[её]н[аоы]?)\s+(?:резерв|брон[ьия]?)/i,
    /без\s+(?:резерва|брони)/i,
  ];

  const state = {
    enabled: false,
    reveal: false,
    showPill: true,
    pillDismissed: false,
    pageReserved: false,
    hideHome: true,
  };

  const checkedSignatures = new WeakMap(); // элемент -> подпись содержимого
  const pendingItems = new Set();
  let flushTimer = 0;
  let observer = null;
  let rescanTimer = 0;
  let lastUrl = location.href;
  let pageStatusUrl = '';
  let pageStatusTries = 0;

  let pillHost = null;
  let pillEl = null;
  let pillTextEl = null;
  let pillSwitch = null;
  let pillPos = null;
  let dragState = null;

  /* ------------------------------- утилиты ------------------------------- */

  const normalize = (value) =>
    String(value || '')
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

  function hasChromeApi() {
    try {
      return (
        typeof chrome !== 'undefined' &&
        !!chrome.storage &&
        !!chrome.storage.local &&
        !!chrome.runtime &&
        !!chrome.runtime.id
      );
    } catch (_) {
      return false;
    }
  }

  function getVersion() {
    try {
      return chrome.runtime.getManifest().version;
    } catch (_) {
      return '1.7.0';
    }
  }

  // Текст только из прямых текстовых узлов элемента: так бейдж
  // «<svg/> Забронировано» распознаётся, а контейнер с кучей текста — нет.
  function directText(el) {
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) out += ' ' + node.nodeValue;
    }
    return normalize(out);
  }

  function isBadgeText(value) {
    const text = normalize(value).replace(/^[^0-9a-zа-я]+/iu, '');
    if (!text || text.length > 40) return false;
    return RESERVED_CORE_RE.test(text);
  }

  function isNegated(text) {
    return NEGATION_RES.some((re) => re.test(text));
  }

  /* ------------------------------ детектор ------------------------------ */

  function isDescriptionReserved(descriptionEl) {
    if (!descriptionEl) return false;
    const text = normalize(descriptionEl.textContent);
    if (!text || text.length > DESCRIPTION_MAX_LENGTH) return false;
    if (isNegated(text)) return false;
    return DESCRIPTION_RESERVED_RE.test(text);
  }

  function isItemPage() {
    return !!document.querySelector(ITEM_VIEW_SELECTOR);
  }

  function isHomePage() {
    return location.pathname === '/' || location.pathname === '';
  }

  // Похоже ли на карточку: есть картинка, видимый текст и это не целая лента.
  function looksLikeCard(el) {
    const text = el.textContent.length;
    if (text < MIN_CARD_TEXT || text > MAX_CARD_TEXT) return false;
    if (!el.querySelector('img')) return false;
    if (el.querySelectorAll('a[href]').length > MAX_CARD_LINKS) return false;
    // В jsdom размеров нет (0) — проверка включается только в браузере.
    const width = el.offsetWidth || 0;
    const height = el.offsetHeight || 0;
    if (width > MAX_CARD_WIDTH || height > MAX_CARD_HEIGHT) return false;
    return true;
  }

  function hasSiblingOfSameTag(el) {
    const parent = el.parentElement;
    if (!parent) return false;
    for (const sibling of parent.children) {
      if (sibling !== el && sibling.tagName === el.tagName) return true;
    }
    return false;
  }

  // Карточка = последний «карточный» предок бейджа. Как только у него
  // появляется сосед того же тега — это ячейка сетки, дальше подниматься
  // нельзя, иначе скроется целая строка.
  function findCardFromBadge(badge) {
    let el = badge;
    let card = null;
    for (let depth = 0; depth < MAX_CARD_LEVELS; depth += 1) {
      el = el.parentElement;
      if (!el || el === document.body || el === document.documentElement) break;
      if (el.matches(ITEM_SELECTOR)) return el;
      // Дошли до контейнера ленты: ссылок или текста стало слишком много.
      if (el.textContent.length > MAX_CARD_TEXT) break;
      if (el.querySelectorAll('a[href]').length > MAX_CARD_LINKS) break;
      if (!looksLikeCard(el)) continue;
      card = el;
      if (hasSiblingOfSameTag(el)) return el;
    }
    return card;
  }

  // На главной скрытие выключается своим флагом, поэтому карточки размечаем
  // всегда — иначе плашке нечего было бы показать и переключать.
  function markHomeCards() {
    const found = new Set();
    for (const badge of document.querySelectorAll(BADGE_SELECTOR)) {
      const text = normalize(badge.textContent);
      if (!text || text.length > 60) continue;
      if (!RESERVED_BADGE_RE.test(text)) continue;
      const card = findCardFromBadge(badge);
      if (card) found.add(card);
    }

    for (const el of document.querySelectorAll(
      `[${RESERVED_ATTR}="1"][${HOME_CARD_TAG}="1"]`
    )) {
      if (found.has(el)) continue;
      el.removeAttribute(RESERVED_ATTR);
      el.removeAttribute(HOME_CARD_TAG);
    }
    for (const card of found) {
      card.setAttribute(RESERVED_ATTR, '1');
      card.setAttribute(HOME_CARD_TAG, '1');
    }
  }

  // Блок «Товар зарезервирован» на странице объявления. Считаем один раз
  // на адрес: блок не появляется динамически, а обход дерева небесплатный.
  function detectPageReserved() {
    if (!isItemPage()) return false;
    const root = document.querySelector(ITEM_VIEW_SELECTOR);
    if (!root) return false;

    if (root.querySelector('[data-marker*="reserved" i], [data-marker*="booking" i]')) {
      return true;
    }

    let budget = 4000;
    for (const el of root.querySelectorAll('div, span, p, button')) {
      if (budget-- <= 0) break;
      if (el.children.length > 2) continue;
      const text = directText(el);
      if (text && text.length <= 60 && PAGE_RESERVED_RE.test(text)) return true;
    }
    return false;
  }

  function isReserved(item) {
    const titleEl = item.querySelector(TITLE_SELECTOR);
    const descriptionEl = item.querySelector(DESCRIPTION_SELECTOR);

    // 1. Бейджи: проверяем весь текст контейнера, даже если внутри SVG-иконка.
    for (const badge of item.querySelectorAll(BADGE_SELECTOR)) {
      if (titleEl && badge.contains(titleEl)) continue;
      if (descriptionEl && badge.contains(descriptionEl)) continue;
      const text = normalize(badge.textContent);
      if (!text || text.length > 100) continue;
      if (RESERVED_BADGE_RE.test(text)) return true;
    }

    // 2. Явные reserved-классы/маркеры.
    if (item.querySelector('[data-marker*="reserved" i], [class*="reserved" i]')) return true;

    // 3. Бронь без текста: иконка часов.
    if (item.querySelector(RESERVED_ICON_SELECTOR)) return true;

    // 4. Описание целиком про резерв — тоже повод скрыть карточку.
    if (isDescriptionReserved(descriptionEl)) return true;

    // 5. Неизвестные бейджи: короткий текст или подсказка элемента.
    for (const el of item.querySelectorAll(LEAF_SELECTOR)) {
      if (titleEl && titleEl.contains(el)) continue;
      if (descriptionEl && descriptionEl.contains(el)) continue;
      if (isBadgeText(el.getAttribute('title')) || isBadgeText(el.getAttribute('aria-label'))) {
        return true;
      }
      if (isBadgeText(directText(el))) return true;
    }

    for (const img of item.querySelectorAll('img[alt]')) {
      if (isBadgeText(img.getAttribute('alt'))) return true;
    }

    // 6. Запасной вариант: текст карточки без заголовка и описания.
    let text = normalize(item.textContent);
    for (const node of [titleEl, descriptionEl]) {
      if (!node) continue;
      const part = normalize(node.textContent);
      if (part) text = text.replace(part, ' ');
    }
    return RESERVED_ANY_RE.test(text) && !isNegated(text);
  }

  // Авито переиспользует DOM-узлы при скролле, поэтому храним «отпечаток»
  // карточки: если содержимое изменилось — проверяем заново. Текст бейджей
  // входит в подпись, иначе смена «Бронь» → «Резерв» той же длины не заметна.
  function signature(item) {
    const link = item.querySelector('a[href]');
    const href = link ? link.getAttribute('href') : '';
    let badges = '';
    for (const badge of item.querySelectorAll(BADGE_SELECTOR)) {
      badges += normalize(badge.textContent).slice(0, 24);
      if (badges.length > 72) break;
    }
    return href + '|' + (item.textContent || '').length + '|' + badges;
  }

  function processItem(item) {
    if (!(item instanceof Element)) return;
    const sig = signature(item);
    if (checkedSignatures.get(item) === sig) return;
    checkedSignatures.set(item, sig);

    if (isReserved(item)) {
      item.setAttribute(RESERVED_ATTR, '1');
    } else if (item.hasAttribute(RESERVED_ATTR)) {
      item.removeAttribute(RESERVED_ATTR);
    }
  }

  /* ------------------------------- очередь ------------------------------- */

  function enqueue(item) {
    if (!item) return;
    pendingItems.add(item);
    if (flushTimer) return;
    flushTimer = setTimeout(flushQueue, 200);
  }

  function flushQueue() {
    flushTimer = 0;
    if (!state.enabled) {
      pendingItems.clear();
      return;
    }
    for (const item of pendingItems) processItem(item);
    pendingItems.clear();
    syncUrl();
    renderPill();
  }

  // При переходе на другую страницу Авито сбрасываем режим «Показать»,
  // чтобы новая выдача снова была отфильтрована.
  function syncUrl() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    pageStatusUrl = ''; // статус страницы объявления считаем заново
    pageStatusTries = 0;
    state.pillDismissed = false; // закрытая плашка не тянется на новую страницу
    if (state.reveal) state.reveal = false;
    applyRootState();
  }

  function collectItemNear(node) {
    if (!node) return null;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el) return null;
    if (el.matches(ITEM_SELECTOR)) return el;
    return el.closest(ITEM_SELECTOR);
  }

  function onMutations(mutations) {
    if (!state.enabled) return;
    for (const mutation of mutations) {
      const item = collectItemNear(mutation.target);
      if (item) {
        // Атрибуты (класс бейджа, иконка) могли измениться без смены текста.
        checkedSignatures.delete(item);
        enqueue(item);
      }

      for (const added of mutation.addedNodes) {
        if (added.nodeType !== Node.ELEMENT_NODE) continue;
        const addedItem = added.matches(ITEM_SELECTOR) ? added : added.closest(ITEM_SELECTOR);
        if (addedItem) {
          checkedSignatures.delete(addedItem);
          enqueue(addedItem);
        }
        for (const nested of added.querySelectorAll(ITEM_SELECTOR)) {
          checkedSignatures.delete(nested);
          enqueue(nested);
        }
      }
    }
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'data-marker', 'data-icon-name', 'data-icon-set'],
    });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = 0;
    }
    pendingItems.clear();
  }

  function scanAll() {
    if (!state.enabled) return;
    syncUrl();
    if (location.href !== pageStatusUrl) {
      pageStatusUrl = location.href;
      pageStatusTries = 1;
      state.pageReserved = detectPageReserved();
    } else if (!state.pageReserved && pageStatusTries > 0 && pageStatusTries < 5) {
      // Блок «Товар зарезервирован» может отрисоваться после гидратации —
      // повторяем несколько раз, но не бесконечно.
      pageStatusTries += 1;
      state.pageReserved = detectPageReserved();
    }
    if (isHomePage()) markHomeCards();
    for (const item of document.querySelectorAll(ITEM_SELECTOR)) processItem(item);
    renderPill();
  }

  // Страховка на случай, если React перерисовал карточку без событий DOM,
  // которые мы отслеживаем.
  function startRescan() {
    if (rescanTimer) return;
    rescanTimer = setInterval(() => {
      if (!state.enabled || document.hidden) return;
      scanAll();
    }, 3000);
  }

  function stopRescan() {
    if (!rescanTimer) return;
    clearInterval(rescanTimer);
    rescanTimer = 0;
  }

  /* -------------------------------- счётчик ------------------------------- */

  function countReserved() {
    return document.querySelectorAll(`[${RESERVED_ATTR}="1"]`).length;
  }

  function collectStats() {
    const badges = [];
    for (const badge of document.querySelectorAll(BADGE_SELECTOR)) {
      const text = normalize(badge.textContent).slice(0, 60);
      if (!text || badges.includes(text)) continue;
      badges.push(text);
      if (badges.length >= 15) break;
    }

    return {
      version: getVersion(),
      enabled: state.enabled,
      reveal: state.reveal,
      home: isHomePage(),
      hideHome: state.hideHome,
      url: location.href,
      items: document.querySelectorAll(ITEM_SELECTOR).length,
      hidden: countReserved(),
      clockIcons: document.querySelectorAll(RESERVED_ICON_SELECTOR).length,
      badgeSamples: badges,
    };
  }

  function collectDiagnostics() {
    const stats = collectStats();
    const html = [];
    for (const badge of document.querySelectorAll(BADGE_SELECTOR)) {
      if (html.length >= 3) break;
      html.push(badge.outerHTML.slice(0, 700));
    }
    return Object.assign({}, stats, { badgeHtml: html });
  }

  /* ------------------------------ плашка UI ------------------------------- */

  const PILL_STYLE = `
    :host {
      all: initial;
    }
    .pill {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 2147483647;
      display: flex;
      align-items: center;
      gap: 10px;
      max-width: calc(100vw - 32px);
      padding: 6px 6px 6px 12px;
      border-radius: 12px;
      background: #ffffff;
      color: #1a1a1a;
      font: 13px/1.25 "Avito Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
      border: 1px solid #e5e5e5;
      cursor: grab;
      touch-action: none;
      user-select: none;
      animation: avr-in 0.18s ease-out;
    }
    .pill.dragging {
      cursor: grabbing;
      animation: none;
    }
    @keyframes avr-in {
      from { opacity: 0; transform: translateY(6px); }
      to   { opacity: 1; transform: translateY(0); }
    }
    .dot {
      flex: 0 0 auto;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #00aaff;
      box-shadow: 0 0 0 3px #e5f6ff;
    }
    .text {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .text b {
      display: inline-grid;
      place-items: center;
      min-width: 20px;
      height: 20px;
      padding: 0 6px;
      border-radius: 6px;
      background: #e5f6ff;
      color: #0076b3;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    /* Тумблер «Скрывать»: тот же язык, что у переключателей в попапе. */
    .switch {
      flex: 0 0 auto;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      appearance: none;
      border: 0;
      margin: 0 0 0 2px;
      padding: 2px;
      background: none;
      color: #1a1a1a;
      font: 600 12px/1 "Avito Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      cursor: pointer;
    }
    .switch[hidden] {
      display: none;
    }
    .switch .track {
      position: relative;
      display: block;
      width: 36px;
      height: 20px;
      border-radius: 999px;
      background: #cfd8e3;
      transition: background 0.18s ease;
    }
    .switch .thumb {
      position: absolute;
      top: 2px;
      left: 2px;
      width: 16px;
      height: 16px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
      transition: transform 0.18s ease;
    }
    .switch[aria-checked="true"] .track {
      background: #00aaff;
    }
    .switch[aria-checked="true"] .thumb {
      transform: translateX(16px);
    }
    .switch:hover .track {
      filter: brightness(0.96);
    }
    .switch:focus-visible {
      outline: 2px solid #00aaff;
      outline-offset: 2px;
      border-radius: 999px;
    }
    .close {
      flex: 0 0 auto;
      appearance: none;
      border: 0;
      margin: 0;
      padding: 0;
      width: 24px;
      height: 24px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: transparent;
      color: #999999;
      font: 400 16px/1 Arial, sans-serif;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .close:hover {
      background: #f2f2f2;
      color: #1a1a1a;
    }
    .close:focus-visible {
      outline: 2px solid #00aaff;
      outline-offset: 2px;
    }
  `;

  function isMessengerPage() {
    // Авито использует /messenger, /web/messenger, /profile/messenger и т.п.
    return /(?:^|\/)messenger(?:\/|$)/i.test(location.pathname);
  }

  function clampPillPosition(x, y) {
    if (!pillEl) return { x, y };
    const width = pillEl.offsetWidth;
    const height = pillEl.offsetHeight;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    return {
      x: Math.min(Math.max(8, x), maxX),
      y: Math.min(Math.max(8, y), maxY),
    };
  }

  function applyPillPosition() {
    if (!pillEl) return;
    if (!pillPos) {
      pillEl.style.left = '';
      pillEl.style.top = '';
      pillEl.style.right = '';
      pillEl.style.bottom = '';
      return;
    }
    const pos = clampPillPosition(pillPos.x, pillPos.y);
    pillPos = pos;
    pillEl.style.left = pos.x + 'px';
    pillEl.style.top = pos.y + 'px';
    pillEl.style.right = 'auto';
    pillEl.style.bottom = 'auto';
  }

  function savePillPosition() {
    if (!hasChromeApi() || !pillPos) return;
    try {
      chrome.storage.local.set({ pillPos });
    } catch (_) {
      /* позиция не критична */
    }
  }

  function createPill() {
    if (pillHost || !document.documentElement) return;

    pillHost = document.createElement('div');
    pillHost.id = 'avr-pill-host';
    pillHost.style.cssText =
      'position: fixed; left: 0; bottom: 0; width: 0; height: 0; z-index: 2147483647;';
    pillHost.style.display = 'none';

    const shadow = pillHost.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PILL_STYLE;

    pillEl = document.createElement('div');
    pillEl.className = 'pill';
    pillEl.setAttribute('role', 'group');
    pillEl.setAttribute('aria-label', 'Скрытие зарезервированных объявлений');
    pillEl.title = 'Плашку можно перетащить';

    const dot = document.createElement('span');
    dot.className = 'dot';

    pillTextEl = document.createElement('span');
    pillTextEl.className = 'text';
    // Скринридеру сообщаем только счётчик, а не всю плашку с кнопками.
    pillTextEl.setAttribute('role', 'status');
    pillTextEl.setAttribute('aria-live', 'polite');

    pillSwitch = document.createElement('button');
    pillSwitch.type = 'button';
    pillSwitch.className = 'switch';
    pillSwitch.setAttribute('role', 'switch');
    pillSwitch.setAttribute('aria-checked', 'true');
    pillSwitch.title = 'Скрывать зарезервированные';

    const switchLabel = document.createElement('span');
    switchLabel.className = 'label';
    switchLabel.textContent = 'Скрывать';

    const switchTrack = document.createElement('span');
    switchTrack.className = 'track';
    const switchThumb = document.createElement('span');
    switchThumb.className = 'thumb';
    switchTrack.appendChild(switchThumb);
    pillSwitch.append(switchLabel, switchTrack);

    pillSwitch.addEventListener('click', () => {
      if (hidingActive()) {
        if (isHomePage()) {
          // На главной тумблер — это и есть настройка «Скрывать на главной»,
          // поэтому состояние сохраняется, а не живёт до перезагрузки.
          state.hideHome = false;
          state.reveal = false;
          saveHideHome();
        } else {
          state.reveal = true;
        }
      } else {
        state.reveal = false;
        if (isHomePage()) {
          state.hideHome = true;
          saveHideHome();
        }
      }
      applyRootState();
      renderPill();
    });

    const closeButton = document.createElement('button');
    closeButton.type = 'button';
    closeButton.className = 'close';
    closeButton.textContent = '×';
    closeButton.title = 'Скрыть счётчик до перезагрузки страницы';
    closeButton.setAttribute('aria-label', 'Скрыть счётчик');
    closeButton.addEventListener('click', () => {
      state.pillDismissed = true;
      renderPill();
    });

    // Перетаскивание плашки, чтобы она не закрывала элементы Авито.
    pillEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      if (event.target.closest('.switch, .close')) return;
      const rect = pillEl.getBoundingClientRect();
      dragState = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        moved: false,
      };
      pillEl.classList.add('dragging');
      pillEl.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    pillEl.addEventListener('pointermove', (event) => {
      if (!dragState || event.pointerId !== dragState.pointerId) return;
      const dx = event.clientX - dragState.startX;
      const dy = event.clientY - dragState.startY;
      if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      dragState.moved = true;
      const pos = clampPillPosition(dragState.origLeft + dx, dragState.origTop + dy);
      pillPos = pos;
      pillEl.style.left = pos.x + 'px';
      pillEl.style.top = pos.y + 'px';
      pillEl.style.right = 'auto';
      pillEl.style.bottom = 'auto';
    });

    const finishDrag = (event) => {
      if (!dragState || event.pointerId !== dragState.pointerId) return;
      const moved = dragState.moved;
      dragState = null;
      pillEl.classList.remove('dragging');
      if (pillEl.hasPointerCapture(event.pointerId)) {
        pillEl.releasePointerCapture(event.pointerId);
      }
      if (moved) savePillPosition();
    };
    pillEl.addEventListener('pointerup', finishDrag);
    pillEl.addEventListener('pointercancel', finishDrag);

    pillEl.append(dot, pillTextEl, pillSwitch, closeButton);
    shadow.append(style, pillEl);
    document.documentElement.appendChild(pillHost);

    window.addEventListener('resize', () => {
      if (pillHost && pillHost.style.display !== 'none') applyPillPosition();
    });
  }

  function renderPill() {
    if (!pillHost) return;

    const count = state.enabled ? countReserved() : 0;
    const base =
      state.enabled &&
      state.showPill &&
      !state.pillDismissed &&
      !isMessengerPage();
    const showCount = base && count > 0;
    const showPageStatus = base && !showCount && state.pageReserved;
    const visible = showCount || showPageStatus;
    pillHost.style.display = visible ? '' : 'none';
    if (!visible) return;

    if (showPageStatus) {
      pillTextEl.textContent = 'Объявление зарезервировано';
      pillTextEl.title = 'Авито помечает это объявление как зарезервированное';
      pillSwitch.hidden = true;
      applyPillPosition();
      return;
    }

    const hidden = hidingActive();
    pillSwitch.hidden = false;
    pillSwitch.setAttribute('aria-checked', hidden ? 'true' : 'false');
    pillSwitch.title = hidden
      ? 'Зарезервированные скрыты — выключите тумблер, чтобы показать'
      : isHomePage()
        ? 'Скрытие на главной выключено — включите тумблер'
        : 'Зарезервированные показаны — включите тумблер, чтобы скрыть';

    if (hidden) {
      pillTextEl.innerHTML = `Скрыто: <b>${count}</b>`;
      pillTextEl.title = `Скрыто зарезервированных: ${count}`;
    } else {
      pillTextEl.innerHTML = `Показано: <b>${count}</b>`;
      pillTextEl.title = `Найдено зарезервированных: ${count} — скрытие выключено`;
    }
    applyPillPosition();
  }

  /* ------------------------------ состояние ------------------------------ */

  // Скрытие включено, если расширение активно, пользователь не нажал
  // «Показать» и на главной не выключен отдельный переключатель.
  function hidingActive() {
    return state.enabled && !state.reveal && (!isHomePage() || state.hideHome);
  }

  function saveHideHome() {
    if (!hasChromeApi()) return;
    try {
      chrome.storage.local.set({ hideHome: state.hideHome });
    } catch (_) {
      /* настройка применится после перезагрузки */
    }
  }

  function applyRootState() {
    const root = document.documentElement;
    if (!root) return;
    root.setAttribute('data-avr-enabled', state.enabled ? '1' : '0');
    root.setAttribute('data-avr-reveal', state.reveal ? '1' : '0');
    root.setAttribute('data-avr-hide', hidingActive() ? '1' : '0');
  }

  function setEnabled(next) {
    state.enabled = Boolean(next);
    if (!state.enabled) {
      state.reveal = false;
      state.pageReserved = false;
      stopObserver();
      stopRescan();
    } else {
      startObserver();
      startRescan();
      scanAll();
    }
    applyRootState();
    renderPill();
  }

  /* -------------------------------- запуск -------------------------------- */

  function init() {
    createPill();

    if (!hasChromeApi()) {
      // Тестовая страница вне расширения — работаем с настройками по умолчанию.
      setEnabled(true);
      return;
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes.enabled) setEnabled(changes.enabled.newValue !== false);
      if (changes.hideHome) {
        state.hideHome = changes.hideHome.newValue !== false;
        applyRootState();
        renderPill();
      }
      if (changes.showPill) {
        state.showPill = changes.showPill.newValue !== false;
        renderPill();
      }
    });

    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message) return false;
      if (message.type === 'avr:getStats') {
        sendResponse({ ok: true, stats: collectStats() });
      } else if (message.type === 'avr:getDiagnostics') {
        sendResponse({ ok: true, stats: collectDiagnostics() });
      } else if (message.type === 'avr:setEnabled') {
        setEnabled(message.enabled !== false);
        sendResponse({ ok: true, stats: collectStats() });
      } else if (message.type === 'avr:setReveal') {
        // «Показать скрытые» из попапа действует только на эту вкладку.
        state.reveal = message.reveal === true;
        applyRootState();
        renderPill();
        sendResponse({ ok: true, stats: collectStats() });
      }
      return false;
    });

    chrome.storage.local.get(
      { enabled: true, showPill: true, hideHome: true, pillPos: null },
      (result) => {
        if (!chrome.runtime.lastError && result) {
          state.showPill = result.showPill !== false;
          state.hideHome = result.hideHome !== false;
          if (
            result.pillPos &&
            Number.isFinite(result.pillPos.x) &&
            Number.isFinite(result.pillPos.y)
          ) {
            pillPos = { x: result.pillPos.x, y: result.pillPos.y };
          }
        }
        setEnabled(!chrome.runtime.lastError && result ? result.enabled !== false : true);
      }
    );
  }

  if (document.documentElement.getAttribute('data-avr-init') === '1') return;
  document.documentElement.setAttribute('data-avr-init', '1');

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }

  window.addEventListener('pageshow', () => {
    if (state.enabled) scanAll();
  });
})();
