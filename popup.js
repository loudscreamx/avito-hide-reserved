'use strict';

const enabledInput = document.getElementById('enabled');
const switchSub = document.getElementById('switchSub');
const showPillInput = document.getElementById('showPill');
const showPillSub = document.getElementById('showPillSub');
const hideHomeInput = document.getElementById('hideHome');
const hideHomeSub = document.getElementById('hideHomeSub');
const statsEl = document.getElementById('stats');
const itemsCountEl = document.getElementById('itemsCount');
const countEl = document.getElementById('hiddenCount');
const hintEl = document.getElementById('hint');
const copyReportBtn = document.getElementById('copyReport');
const openAvitoBtn = document.getElementById('openAvito');
const versionEl = document.getElementById('version');

const AVITO_URL_RE = /^https?:\/\/(?:[^/]+\.)?avito\.ru\//i;

let currentStats = null;

function setSwitchLabel() {
  switchSub.textContent = enabledInput.checked ? 'Включено' : 'Выключено';
}

function setPillLabel() {
  showPillSub.textContent = showPillInput.checked
    ? 'Плашку можно перетащить или закрыть'
    : 'Счётчик скрыт';
}

function setHomeLabel() {
  hideHomeSub.textContent = hideHomeInput.checked
    ? 'Поиск, избранное и главная'
    : 'На главной карточки остаются';
}

function showHint(text) {
  statsEl.hidden = true;
  hintEl.hidden = false;
  hintEl.textContent = text;
}

function showStats(stats) {
  currentStats = stats;
  statsEl.hidden = false;
  itemsCountEl.textContent = String(stats.items ?? 0);
  countEl.textContent = String(stats.hidden ?? 0);
  hintEl.hidden = false;

  if (!stats.items) {
    hintEl.textContent =
      'Карточки не найдены. Обновите вкладку Авито или проверьте, что открыта выдача поиска.';
  } else if (!stats.hidden) {
    hintEl.textContent =
      'Зарезервированные не найдены. Если они видны на странице — нажмите «Скопировать отчёт» и пришлите его.';
  } else {
    hintEl.textContent =
      'Счётчик на странице можно перетащить, закрыть крестиком или отключить выше.';
  }
}

function requestDiagnostics(tabId, callback) {
  chrome.tabs.sendMessage(tabId, { type: 'avr:getDiagnostics' }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok || !response.stats) {
      callback(null);
      return;
    }
    callback(response.stats);
  });
}

function refreshStats() {
  currentStats = null;

  if (!enabledInput.checked) {
    showHint('Расширение выключено. Включите переключатель, чтобы скрывать объявления.');
    return;
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.url || !AVITO_URL_RE.test(tab.url)) {
      showHint('Откройте страницу поиска на авито.ру, чтобы увидеть статистику.');
      return;
    }

    requestDiagnostics(tab.id, (stats) => {
      // Сообщение упадёт, если content script ещё не загружен (например, после установки).
      if (!stats) {
        showHint('Обновите страницу Авито (F5), чтобы расширение заработало.');
        return;
      }
      showStats(stats);
    });
  });
}

function loadSettings() {
  chrome.storage.local.get({ enabled: true, showPill: true, hideHome: true }, (result) => {
    const ok = !chrome.runtime.lastError && result;
    enabledInput.checked = ok ? result.enabled !== false : true;
    showPillInput.checked = ok ? result.showPill !== false : true;
    hideHomeInput.checked = ok ? result.hideHome !== false : true;
    setSwitchLabel();
    setPillLabel();
    setHomeLabel();
    refreshStats();
  });
}

function saveSetting(key, value) {
  chrome.storage.local.set({ [key]: value }, () => {
    // Ошибку сохранения не показываем: настройка применится после перезапуска браузера.
    void chrome.runtime.lastError;
  });
}

enabledInput.addEventListener('change', () => {
  setSwitchLabel();
  saveSetting('enabled', enabledInput.checked);
  refreshStats();
});

showPillInput.addEventListener('change', () => {
  setPillLabel();
  saveSetting('showPill', showPillInput.checked);
});

hideHomeInput.addEventListener('change', () => {
  setHomeLabel();
  saveSetting('hideHome', hideHomeInput.checked);
});

copyReportBtn.addEventListener('click', async () => {
  if (!currentStats) {
    copyReportBtn.textContent = 'Нет данных';
    setTimeout(() => {
      copyReportBtn.textContent = 'Скопировать отчёт';
    }, 1500);
    return;
  }

  const report = Object.assign({}, currentStats, { copiedAt: new Date().toISOString() });
  try {
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    copyReportBtn.textContent = 'Скопировано';
  } catch (_) {
    copyReportBtn.textContent = 'Не удалось';
  }
  setTimeout(() => {
    copyReportBtn.textContent = 'Скопировать отчёт';
  }, 1500);
});

openAvitoBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.avito.ru/' });
  window.close();
});

try {
  versionEl.textContent = 'v' + chrome.runtime.getManifest().version;
} catch (_) {
  versionEl.textContent = '';
}

loadSettings();
