/*
 * Service worker: держит на иконке расширения число скрытых объявлений
 * для каждой вкладки. Никакой плашки на странице для этого не нужно.
 */
'use strict';

const BADGE_COLOR = '#04e061';
const BADGE_TEXT_COLOR = '#08240f';

function setBadge(tabId, count) {
  const text = count > 0 ? String(Math.min(count, 999)) : '';
  try {
    chrome.action.setBadgeText({ tabId, text });
    chrome.action.setTitle({
      tabId,
      title: count > 0
        ? `Авито: скрыто зарезервированных — ${count}`
        : 'Авито: скрыть зарезервированные',
    });
    if (!text) return;
    chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    if (chrome.action.setBadgeTextColor) {
      chrome.action.setBadgeTextColor({ tabId, color: BADGE_TEXT_COLOR });
    }
  } catch (_) {
    /* вкладки уже нет — нечего показывать */
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'avr:count') return false;
  const tabId = sender && sender.tab ? sender.tab.id : null;
  if (typeof tabId === 'number') {
    setBadge(tabId, Number(message.count) || 0);
  }
  sendResponse({ ok: true });
  return false;
});

// Новая загрузка страницы — старый счётчик больше не про эту страницу.
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info && info.status === 'loading') setBadge(tabId, 0);
});
