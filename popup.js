'use strict';

const ui = {
  close: document.getElementById('closePopup'),
  summaryLine: document.getElementById('summaryLine'),
  hiddenCount: document.getElementById('hiddenCount'),
  countButton: document.getElementById('detailsToggle'),
  details: document.getElementById('details'),
  itemsCount: document.getElementById('itemsCount'),
  hiddenDetail: document.getElementById('hiddenDetail'),
  homeState: document.getElementById('homeState'),
  copyReport: document.getElementById('copyReport'),
  detailsHint: document.getElementById('detailsHint'),
  reveal: document.getElementById('reveal'),
  revealSub: document.getElementById('revealSub'),
  enabled: document.getElementById('enabled'),
  showPill: document.getElementById('showPill'),
  hideHome: document.getElementById('hideHome'),
  noteText: document.getElementById('noteText'),
  openAvito: document.getElementById('openAvito'),
  version: document.getElementById('version'),
};

const AVITO_URL_RE = /^https?:\/\/(?:[^/]+\.)?avito\.ru\//i;
const COPY_LABEL = 'Скопировать отчёт для разработки';

const tab = { id: null, onAvito: false };
let lastStats = null;

/* ------------------------------- вспомогательное ------------------------------- */

function plural(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function hidingApplied(stats) {
  if (!stats.enabled || stats.reveal) return false;
  return stats.home ? stats.hideHome : true;
}

function setHomeState() {
  ui.homeState.textContent = ui.hideHome.checked ? 'включено' : 'выключено';
}

function paintNote() {
  if (!ui.enabled.checked) {
    ui.noteText.textContent = 'Скрытие выключено — карточки остаются на месте';
    return;
  }
  ui.noteText.textContent = ui.showPill.checked
    ? 'Число скрытых дублируется на плашке в углу страницы'
    : 'Число скрытых показывается на иконке расширения';
}

/* --------------------------------- состояние --------------------------------- */

function paintIdle(message) {
  lastStats = null;
  tab.onAvito = false;
  tab.id = null;

  ui.summaryLine.textContent = message;
  ui.summaryLine.classList.add('warn');
  ui.hiddenCount.textContent = '—';
  ui.countButton.disabled = true;
  ui.countButton.setAttribute('aria-expanded', 'false');
  ui.details.hidden = true;

  ui.reveal.checked = false;
  ui.reveal.disabled = true;
  ui.revealSub.textContent = 'Доступно на странице Авито';
  ui.itemsCount.textContent = '0';
  ui.hiddenDetail.textContent = '0';
}

function paintStats(stats) {
  lastStats = stats;
  tab.onAvito = true;

  const count = Number(stats.hidden) || 0;
  const items = Number(stats.items) || 0;
  const applied = hidingApplied(stats);

  ui.hiddenCount.textContent = String(count);
  ui.countButton.disabled = false;
  ui.summaryLine.classList.remove('warn');

  if (!stats.enabled) {
    ui.summaryLine.textContent = 'Расширение выключено — скрытие не работает';
    ui.summaryLine.classList.add('warn');
  } else if (!count) {
    ui.summaryLine.textContent = stats.home
      ? 'На главной зарезервированных не нашлось'
      : 'Зарезервированных на странице нет';
  } else {
    const noun = plural(count, 'объявление', 'объявления', 'объявлений');
    ui.summaryLine.textContent = applied
      ? `На этой странице: ${count} ${noun} скрыто`
      : `Найдено ${count} ${noun} — скрытие выключено`;
  }

  ui.itemsCount.textContent = String(items);
  ui.hiddenDetail.textContent = String(count);
  setHomeState();

  ui.reveal.disabled = !stats.enabled;
  ui.reveal.checked = Boolean(stats.reveal);
  ui.revealSub.textContent = stats.reveal
    ? 'Скрытые объявления показаны'
    : 'Показывать забронированные объявления на странице';
}

function requestStats(callback) {
  if (!tab.onAvito || tab.id === null) {
    callback(null);
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: 'avr:getDiagnostics' }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok || !response.stats) {
      callback(null);
      return;
    }
    callback(response.stats);
  });
}

function refresh() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const current = tabs && tabs[0];
    if (!current || current.id == null || !AVITO_URL_RE.test(current.url || '')) {
      paintIdle('Откройте страницу авито.ру, чтобы увидеть статистику');
      return;
    }
    tab.id = current.id;
    tab.onAvito = true;
    requestStats((stats) => {
      if (!stats) {
        paintIdle('Обновите страницу Авито (F5), чтобы расширение заработало');
        return;
      }
      paintStats(stats);
    });
  });
}

/* --------------------------------- настройки --------------------------------- */

function saveSetting(key, value) {
  chrome.storage.local.set({ [key]: value }, () => {
    void chrome.runtime.lastError;
  });
}

ui.enabled.addEventListener('change', () => {
  saveSetting('enabled', ui.enabled.checked);
  paintNote();
  setTimeout(refresh, 150);
});

ui.showPill.addEventListener('change', () => {
  saveSetting('showPill', ui.showPill.checked);
  paintNote();
});

ui.hideHome.addEventListener('change', () => {
  saveSetting('hideHome', ui.hideHome.checked);
  setHomeState();
  setTimeout(refresh, 150);
});

ui.reveal.addEventListener('change', () => {
  if (tab.id === null) return;
  const reveal = ui.reveal.checked;
  ui.revealSub.textContent = reveal
    ? 'Скрытые объявления показаны'
    : 'Показывать забронированные объявления на странице';
  chrome.tabs.sendMessage(tab.id, { type: 'avr:setReveal', reveal }, (response) => {
    if (chrome.runtime.lastError || !response || !response.ok) {
      refresh();
      return;
    }
    paintStats(response.stats);
  });
});

/* --------------------------------- интерфейс -------------------------------- */

ui.countButton.addEventListener('click', () => {
  const open = ui.countButton.getAttribute('aria-expanded') === 'true';
  ui.countButton.setAttribute('aria-expanded', open ? 'false' : 'true');
  ui.details.hidden = open;
});

ui.copyReport.addEventListener('click', async () => {
  if (!lastStats) {
    ui.copyReport.textContent = 'Нет данных';
    setTimeout(() => {
      ui.copyReport.textContent = COPY_LABEL;
    }, 1500);
    return;
  }
  const report = Object.assign({}, lastStats, {
    settings: {
      enabled: ui.enabled.checked,
      showPill: ui.showPill.checked,
      hideHome: ui.hideHome.checked,
    },
    copiedAt: new Date().toISOString(),
  });
  try {
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
    ui.copyReport.textContent = 'Отчёт скопирован';
    ui.detailsHint.textContent = 'Вставьте отчёт в переписку с разработчиком.';
  } catch (_) {
    ui.copyReport.textContent = 'Не удалось скопировать';
  }
  setTimeout(() => {
    ui.copyReport.textContent = COPY_LABEL;
  }, 1800);
});

ui.close.addEventListener('click', () => window.close());

ui.openAvito.addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://www.avito.ru/' });
  window.close();
});

try {
  ui.version.textContent = 'v' + chrome.runtime.getManifest().version;
} catch (_) {
  ui.version.textContent = '';
}

setHomeState();
paintIdle('Проверяем страницу…');

const UI_VERSION = 2;

chrome.storage.local.get(
  { enabled: true, showPill: false, hideHome: true, uiVersion: 0 },
  (result) => {
    const ok = !chrome.runtime.lastError && result;
    ui.enabled.checked = ok ? result.enabled !== false : true;
    ui.hideHome.checked = ok ? result.hideHome !== false : true;

    if (ok && result.uiVersion >= UI_VERSION) {
      ui.showPill.checked = result.showPill === true;
    } else {
      // Один раз переходим на счётчик на иконке: плашку выключаем.
      ui.showPill.checked = false;
      chrome.storage.local.set({ showPill: false, uiVersion: UI_VERSION }, () => {
        void chrome.runtime.lastError;
      });
    }

    setHomeState();
    paintNote();
    refresh();
  }
);
