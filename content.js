/*
 * Авито — скрыть зарезервированные.
 * Content script: ищет карточки объявлений с бейджем «Зарезервировано» /
 * «Забронировано» (включая бейджи с иконками и бронь, помеченную только
 * иконкой часов) и прячет их.
 * На странице объявления показывает плашку «Объявление зарезервировано».
 */
(() => {
  'use strict';

  // item — карточки выдачи, избранного и продавца; bx-recommendations-block-item —
  // карточки в блоке «Рекомендации» на странице объявления.
  const ITEM_SELECTOR =
    '[data-marker="item"], [data-marker="bx-recommendations-block-item"]';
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

  // Версия формата позиции плашки: после смены дизайна старую позицию
  // не тащим, плашка встаёт на новое место по умолчанию (слева снизу).
  const PILL_POS_VERSION = 3;

  // Версия настроек интерфейса: 2 — плашка на странице по умолчанию выключена,
  // счётчик живёт на иконке расширения.
  const UI_VERSION = 2;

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
    showPill: false,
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

  // Запомненные ID объявлений, у которых на странице был блок
  // «Товар зарезервирован». Авито после просмотра убирает бейдж
  // «Забронировано» с карточки, но ID остаётся — по нему и прячем.
  const REMEMBERED_MAX = 400;
  const rememberedReserved = new Map(); // id -> timestamp

  let pillHost = null;
  let pillEl = null;
  let pillExpandBtn = null;
  let pillTextEl = null;
  let pillEyeBtn = null;
  let pillBody = null;
  let pillRevealRow = null;
  let pillRevealSwitch = null;
  let pillHomeRow = null;
  let pillHomeSwitch = null;
  let pillExpanded = false;
  let lastDragAt = 0;
  let lastReportedCount = -1;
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
      return '2.2.0';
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

  // Сосед-карточка, а не просто соседний span в обвязке бейджа.
  function hasCardSibling(el) {
    const parent = el.parentElement;
    if (!parent) return false;
    for (const sibling of parent.children) {
      if (sibling === el || sibling.tagName !== el.tagName) continue;
      if (looksLikeCard(sibling)) return true;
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
      if (hasCardSibling(el)) return el;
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
  function itemIdFromUrl(href) {
    const match = String(href || '').match(/[-_](\d{5,})(?:[/?#]|$)/);
    return match ? match[1] : '';
  }

  // ID карточки: у выдачи есть data-item-id, у рекомендаций и главной — ссылка.
  function cardId(item) {
    const attr = item.getAttribute('data-item-id');
    if (attr) return attr;
    const link = item.querySelector('a[href]');
    return link ? itemIdFromUrl(link.getAttribute('href')) : '';
  }

  function pruneRemembered() {
    if (rememberedReserved.size <= REMEMBERED_MAX) return;
    const oldest = [...rememberedReserved.entries()]
      .sort((a, b) => a[1] - b[1])
      .slice(0, rememberedReserved.size - REMEMBERED_MAX);
    for (const [id] of oldest) rememberedReserved.delete(id);
  }

  function saveRemembered() {
    if (!hasChromeApi()) return;
    try {
      chrome.storage.local.set({ rememberedReserved: Object.fromEntries(rememberedReserved) });
    } catch (_) {
      /* запомним только до перезагрузки */
    }
  }

  function rememberReservedItem(id) {
    if (!id || rememberedReserved.has(id)) return;
    rememberedReserved.set(id, Date.now());
    pruneRemembered();
    saveRemembered();
  }

  function forgetReservedItem(id) {
    if (!id || !rememberedReserved.has(id)) return;
    rememberedReserved.delete(id);
    saveRemembered();
  }

  function loadRemembered(value) {
    rememberedReserved.clear();
    if (value && typeof value === 'object') {
      for (const [id, ts] of Object.entries(value)) {
        if (/^\d{5,}$/.test(id)) rememberedReserved.set(id, Number(ts) || 0);
      }
    }
  }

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

    // 0. Объявление уже видели зарезервированным на его странице.
    const rememberedId = cardId(item);
    if (rememberedId && rememberedReserved.has(rememberedId)) return true;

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

    // 3. Описание целиком про резерв — тоже повод скрыть карточку.
    if (isDescriptionReserved(descriptionEl)) return true;

    // 4. Неизвестные бейджи: короткий текст или подсказка элемента.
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

    // 5. Запасной вариант: текст карточки без заголовка и описания.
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

    const target = hidingTarget(item);
    if (isReserved(item)) {
      target.setAttribute(RESERVED_ATTR, '1');
    } else if (target.hasAttribute(RESERVED_ATTR)) {
      target.removeAttribute(RESERVED_ATTR);
    }
  }

  // Карточка рекомендаций лежит внутри ячейки сетки: сама она —
  // bx-recommendations-block-item, а её прямой предок — элемент grid-контейнера.
  // Скрываем именно ячейку, иначе в ленте остаётся дыра.
  function hidingTarget(item) {
    if (!item.matches('[data-marker="bx-recommendations-block-item"]')) return item;
    let el = item;
    for (let depth = 0; depth < 8; depth += 1) {
      const parent = el.parentElement;
      if (!parent || parent === document.body) break;
      let display = '';
      try {
        display = getComputedStyle(parent).display;
      } catch (_) {
        display = '';
      }
      if (display === 'grid' || display === 'inline-grid') return el;
      el = parent;
    }
    return item;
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

    // Страница объявления: запоминаем ID, если товар в резерве, и снимаем
    // пометку, если резерв снят (проверяем только после полной проверки).
    if (isItemPage()) {
      const itemId = itemIdFromUrl(location.pathname);
      if (itemId) {
        if (state.pageReserved) {
          rememberReservedItem(itemId);
        } else if (pageStatusTries >= 5) {
          forgetReservedItem(itemId);
        }
      }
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
    .card {
      position: fixed;
      left: 12px;
      bottom: 12px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      max-width: calc(100vw - 24px);
      padding: 4px 4px 4px 10px;
      border-radius: 999px;
      background: #ffffff;
      color: #121722;
      border: 1px solid #e9eff7;
      box-shadow: 0 10px 24px -14px rgba(19, 32, 54, 0.45), 0 1px 3px rgba(19, 32, 54, 0.08);
      font: 12px/1.35 "Avito Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      cursor: grab;
      user-select: none;
      animation: avr-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) both;
      transition: border-radius 0.16s ease, padding 0.16s ease;
    }
    .card.dragging {
      cursor: grabbing;
    }
    .card.expanded {
      width: 240px;
      padding: 6px 8px 4px 10px;
      border-radius: 14px;
    }
    .card.static {
      cursor: default;
    }
    @keyframes avr-in {
      from { opacity: 0; transform: translateY(6px); }
    }
    .strip {
      display: flex;
      align-items: center;
      gap: 2px;
    }
    .expand {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      margin: 0;
      padding: 4px 4px 4px 0;
      border: 0;
      border-radius: 999px;
      background: none;
      color: inherit;
      font: inherit;
      cursor: inherit;
    }
    .dot {
      flex: 0 0 auto;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #0a7cff;
      box-shadow: 0 0 0 3px #e5f2ff;
    }
    .text {
      font-weight: 600;
      white-space: nowrap;
    }
    .icon-btn {
      display: grid;
      place-items: center;
      width: 24px;
      height: 24px;
      padding: 0;
      border: 0;
      border-radius: 50%;
      background: transparent;
      color: #64707e;
      cursor: pointer;
      transition: background 0.15s ease, color 0.15s ease;
    }
    .icon-btn:hover {
      background: #f1f4f9;
      color: #3b4657;
    }
    .icon-btn[hidden] {
      display: none;
    }
    .expand:focus-visible,
    .icon-btn:focus-visible,
    .switch:focus-visible {
      outline: 2px solid #0a7cff;
      outline-offset: 2px;
    }
    .body {
      margin-top: 6px;
      padding: 6px 4px 2px 0;
      border-top: 1px solid #e9eff7;
    }
    .body[hidden] {
      display: none;
    }
    .row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 3px 0;
    }
    .row[hidden] {
      display: none;
    }
    .label {
      font-size: 12px;
      font-weight: 600;
    }
    .switch {
      position: relative;
      flex: 0 0 auto;
      width: 34px;
      height: 18px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: #8794a7;
      cursor: pointer;
      transition: background 0.18s ease;
    }
    .switch[aria-checked="true"] {
      background: #0a7cff;
    }
    .thumb {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(19, 32, 54, 0.3);
      transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .switch[aria-checked="true"] .thumb {
      transform: translateX(16px);
    }
    @media (prefers-reduced-motion: reduce) {
      .card {
        animation: none;
      }
      .thumb {
        transition: none;
      }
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
      chrome.storage.local.set({ pillPos, pillPosVersion: PILL_POS_VERSION });
    } catch (_) {
      /* позиция не критична */
    }
  }

  const EYE_SVG =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M2.5 11.4C3.8 8.2 7.4 5 12 5s8.2 3.2 9.5 6.4C20.2 14.6 16.6 17.8 12 17.8S3.8 14.6 2.5 11.4z"/>' +
    '<circle cx="12" cy="11.4" r="2.8"/></svg>';

  const EYE_OFF_SVG =
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 3l18 18"/>' +
    '<path d="M10.6 5.2A9.7 9.7 0 0112 5c4.6 0 8.2 3.2 9.5 6.4a12 12 0 01-2.2 3.3"/>' +
    '<path d="M6.3 7.4A12.4 12.4 0 002.5 11.4C3.8 14.6 7.4 17.8 12 17.8a10 10 0 004.2-.9"/>' +
    '<path d="M9.9 9.9a3 3 0 004.2 4.2"/></svg>';

  const CROSS_SVG =
    '<svg viewBox="0 0 20 20" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">' +
    '<path d="M5 5l10 10M15 5L5 15"/></svg>';

  function createSwitch(name) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'switch';
    button.setAttribute('data-switch', name);
    button.setAttribute('role', 'switch');
    button.setAttribute('aria-checked', 'false');
    const thumb = document.createElement('span');
    thumb.className = 'thumb';
    button.appendChild(thumb);
    return button;
  }

  function createIconButton(className, html, label) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.innerHTML = html;
    button.title = label;
    button.setAttribute('aria-label', label);
    return button;
  }

  function setExpanded(next) {
    pillExpanded = Boolean(next) && !pillEl.classList.contains('static');
    pillEl.classList.toggle('expanded', pillExpanded);
    pillBody.hidden = !pillExpanded;
    pillExpandBtn.setAttribute('aria-expanded', pillExpanded ? 'true' : 'false');
    applyPillPosition();
  }

  function createPill() {
    if (pillHost || !document.documentElement) return;

    pillHost = document.createElement('div');
    pillHost.id = 'avr-pill-host';
    pillHost.style.cssText =
      'position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;';
    pillHost.style.display = 'none';

    const shadow = pillHost.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = PILL_STYLE;

    pillEl = document.createElement('div');
    pillEl.className = 'card';
    pillEl.setAttribute('role', 'group');
    pillEl.setAttribute('aria-label', 'Скрытие зарезервированных объявлений');
    pillEl.title = 'Плашку можно перетащить';

    const strip = document.createElement('div');
    strip.className = 'strip';

    pillExpandBtn = document.createElement('button');
    pillExpandBtn.type = 'button';
    pillExpandBtn.className = 'expand';
    pillExpandBtn.setAttribute('aria-expanded', 'false');
    pillExpandBtn.setAttribute('aria-controls', 'avr-pill-body');
    pillExpandBtn.title = 'Настройки плашки';

    const dot = document.createElement('span');
    dot.className = 'dot';

    pillTextEl = document.createElement('span');
    pillTextEl.className = 'text';
    // Скринридеру сообщаем только счётчик, а не всю карточку с кнопками.
    pillTextEl.setAttribute('role', 'status');
    pillTextEl.setAttribute('aria-live', 'polite');

    pillExpandBtn.append(dot, pillTextEl);

    pillEyeBtn = createIconButton('icon-btn eye', EYE_SVG, 'Показать скрытые объявления');
    pillEyeBtn.setAttribute('aria-pressed', 'false');
    pillEyeBtn.addEventListener('click', () => {
      state.reveal = !state.reveal;
      applyRootState();
      renderPill();
    });

    const closeButton = createIconButton('icon-btn close', CROSS_SVG, 'Скрыть плашку до перезагрузки');
    closeButton.addEventListener('click', () => {
      state.pillDismissed = true;
      renderPill();
    });

    strip.append(pillExpandBtn, pillEyeBtn, closeButton);

    pillBody = document.createElement('div');
    pillBody.className = 'body';
    pillBody.id = 'avr-pill-body';
    pillBody.hidden = true;

    pillRevealRow = document.createElement('div');
    pillRevealRow.className = 'row';
    const revealLabel = document.createElement('span');
    revealLabel.className = 'label';
    revealLabel.textContent = 'Показать скрытые';
    pillRevealSwitch = createSwitch('reveal');
    pillRevealSwitch.addEventListener('click', () => {
      state.reveal = !state.reveal;
      applyRootState();
      renderPill();
    });
    pillRevealRow.append(revealLabel, pillRevealSwitch);

    pillHomeRow = document.createElement('div');
    pillHomeRow.className = 'row';
    pillHomeRow.hidden = true;
    const homeLabel = document.createElement('span');
    homeLabel.className = 'label';
    homeLabel.textContent = 'Скрывать на главной';
    pillHomeSwitch = createSwitch('home');
    pillHomeSwitch.addEventListener('click', () => {
      state.hideHome = !state.hideHome;
      saveHideHome();
      applyRootState();
      renderPill();
    });
    pillHomeRow.append(homeLabel, pillHomeSwitch);

    pillBody.append(pillRevealRow, pillHomeRow);
    pillEl.append(strip, pillBody);

    // Клик по полоске разворачивает настройки, но не мешает перетаскиванию.
    pillExpandBtn.addEventListener('click', () => {
      if (Date.now() - lastDragAt < 200) return;
      setExpanded(!pillExpanded);
    });

    pillEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      if (event.target.closest('.icon-btn, .switch')) return;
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
      if (moved) {
        lastDragAt = Date.now();
        savePillPosition();
      }
    };
    pillEl.addEventListener('pointerup', finishDrag);
    pillEl.addEventListener('pointercancel', finishDrag);

    shadow.append(style, pillEl);
    document.documentElement.appendChild(pillHost);

    window.addEventListener('resize', () => {
      if (pillHost && pillHost.style.display !== 'none') applyPillPosition();
    });
  }

  function pillLabel(count, onHome) {
    if (state.reveal) return `Показано: ${count}`;
    if (onHome && !state.hideHome) return `Найдено: ${count}`;
    return `Скрыто: ${count}`;
  }

  // Число на иконке расширения: единственный индикатор, если плашка выключена.
  function reportBadge(count) {
    if (!hasChromeApi()) return;
    if (count === lastReportedCount) return;
    lastReportedCount = count;
    try {
      chrome.runtime.sendMessage({ type: 'avr:count', count }, () => {
        void chrome.runtime.lastError;
      });
    } catch (_) {
      /* фон недоступен — не критично */
    }
  }

  function renderPill() {
    if (!pillHost) return;

    const count = state.enabled ? countReserved() : 0;
    reportBadge(count);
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
      pillEl.classList.add('static');
      pillEl.title = 'Авито пометил это объявление как зарезервированное';
      pillTextEl.textContent = 'Объявление зарезервировано';
      pillEyeBtn.hidden = true;
      setExpanded(false);
      applyPillPosition();
      return;
    }

    pillEl.classList.remove('static');
    pillEl.title = 'Плашку можно перетащить';

    const onHome = isHomePage();
    pillTextEl.textContent = pillLabel(count, onHome);

    pillEyeBtn.hidden = false;
    pillEyeBtn.setAttribute('aria-pressed', state.reveal ? 'true' : 'false');
    pillEyeBtn.innerHTML = state.reveal ? EYE_OFF_SVG : EYE_SVG;
    pillEyeBtn.title = state.reveal
      ? 'Скрыть зарезервированные обратно'
      : 'Показать скрытые объявления';
    pillEyeBtn.setAttribute('aria-label', pillEyeBtn.title);

    pillRevealSwitch.setAttribute('aria-checked', state.reveal ? 'true' : 'false');
    pillHomeRow.hidden = !onHome;
    pillHomeSwitch.setAttribute('aria-checked', state.hideHome ? 'true' : 'false');
    pillHomeSwitch.title = state.hideHome
      ? 'Скрывать зарезервированные на главной: включено'
      : 'Скрывать зарезервированные на главной: выключено';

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
      // Тестовая страница вне расширения: настройки по умолчанию, плашка видна.
      state.showPill = true;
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
      if (changes.rememberedReserved) {
        loadRemembered(changes.rememberedReserved.newValue);
        for (const item of document.querySelectorAll(ITEM_SELECTOR)) {
          checkedSignatures.delete(item);
        }
        if (state.enabled) scanAll();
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
      {
        enabled: true,
        showPill: false,
        hideHome: true,
        pillPos: null,
        pillPosVersion: 0,
        uiVersion: 0,
        rememberedReserved: {},
      },
      (result) => {
        if (!chrome.runtime.lastError && result) {
          loadRemembered(result.rememberedReserved);
          if (result.uiVersion >= UI_VERSION) {
            state.showPill = result.showPill === true;
          } else {
            // Один раз переводим на новый интерфейс: плашка выключена,
            // счётчик показывается на иконке расширения.
            state.showPill = false;
            try {
              chrome.storage.local.set({ showPill: false, uiVersion: UI_VERSION });
            } catch (_) {
              /* применится при следующем запуске */
            }
          }
          state.hideHome = result.hideHome !== false;
          if (
            result.pillPosVersion === PILL_POS_VERSION &&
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
    // Возврат на вкладку или восстановление из bfcache: переотправляем
    // счётчик, даже если он не изменился — бейдж мог потеряться.
    lastReportedCount = -1;
    if (state.enabled) scanAll();
  });
})();
