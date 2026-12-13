/*
 * Попап: счётчик, раскрывающиеся подробности, переключатели и связь со страницей.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, loadFilePage, check, summary, wait } from './helpers.mjs';

const manifest = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8'));
const results = [];

const state = {
  tabUrl: 'https://www.avito.ru/moskva/telefony',
  settings: { enabled: true, showPill: false, hideHome: true, uiVersion: 2 },
  sent: [],
  failMessage: false,
  created: [],
  clipboard: '',
  stats: {
    version: manifest.version,
    enabled: true,
    reveal: false,
    home: false,
    hideHome: true,
    url: 'https://www.avito.ru/moskva/telefony',
    items: 50,
    hidden: 6,
    clockIcons: 1,
    badgeSamples: ['Забронировано'],
    badgeHtml: ['<div class="styles-galleryBadge-x">Забронировано</div>'],
  },
};

const dom = await loadFilePage('popup.html', {
  beforeParse(window) {
    window.navigator.clipboard = {
      writeText: async (text) => {
        state.clipboard = text;
      },
    };
    window.chrome = {
      runtime: { lastError: undefined, getManifest: () => ({ version: manifest.version }) },
      storage: {
        local: {
          get: (defaults, done) => done({ ...defaults, ...state.settings }),
          set: (patch, done) => {
            Object.assign(state.settings, patch);
            if (done) done();
          },
        },
        onChanged: { addListener: () => {} },
      },
      tabs: {
        query: (_query, done) => done([{ id: 5, url: state.tabUrl }]),
        create: (options) => state.created.push(options),
        sendMessage: (_id, message, done) => {
          state.sent.push(message);
          if (state.failMessage) {
            window.chrome.runtime.lastError = { message: 'Could not establish connection' };
            done(undefined);
            window.chrome.runtime.lastError = undefined;
            return;
          }
          if (message.type === 'avr:getDiagnostics') {
            done({ ok: true, stats: state.stats });
            return;
          }
          if (message.type === 'avr:setReveal') {
            state.stats = { ...state.stats, reveal: message.reveal === true };
            done({ ok: true, stats: state.stats });
            return;
          }
          done({ ok: true, stats: state.stats });
        },
      },
    };
  },
});

const doc = dom.window.document;
const $ = (id) => doc.getElementById(id);
const fire = (node, type) => node.dispatchEvent(new dom.window.Event(type));

console.log('Попап: сводка');

check(results, 'версия из манифеста', $('version').textContent === 'v' + manifest.version, $('version').textContent);
check(results, 'счётчик показывает шесть', $('hiddenCount').textContent === '6', $('hiddenCount').textContent);
check(results, 'строка объясняет состояние',
  $('summaryLine').textContent === 'На этой странице: 6 объявлений скрыто', $('summaryLine').textContent);
check(results, 'подробности спрятаны по умолчанию', $('details').hidden === true);
check(results, 'по умолчанию про счётчик на иконке',
  $('noteText').textContent.includes('иконке'), $('noteText').textContent);
check(results, 'плашка выключена по умолчанию', $('showPill').checked === false);

console.log('\nПопап: подробности');

$('detailsToggle').dispatchEvent(new dom.window.Event('click'));
await wait(30);
check(results, 'подробности раскрываются', $('details').hidden === false);
check(results, 'кнопка сообщает состояние', $('detailsToggle').getAttribute('aria-expanded') === 'true');
check(results, 'в подробностях больше нет строки про карточки', $('itemsCount') === null);
check(results, 'скрыто — 6', $('hiddenDetail').textContent === '6');
check(results, 'состояние главной', $('homeState').textContent === 'включено');

$('detailsToggle').dispatchEvent(new dom.window.Event('click'));
await wait(30);
check(results, 'подробности закрываются', $('details').hidden === true);

console.log('\nПопап: переключатели');

$('reveal').checked = true;
fire($('reveal'), 'change');
await wait(50);
check(results, 'показать скрытые отправляет сообщение вкладке',
  state.sent.some((m) => m.type === 'avr:setReveal' && m.reveal === true));
check(results, 'подпись меняется', $('revealSub').textContent === 'Скрытые объявления показаны',
  $('revealSub').textContent);
check(results, 'строка сводки обновляется',
  $('summaryLine').textContent.startsWith('Найдено 6'), $('summaryLine').textContent);

$('enabled').checked = false;
fire($('enabled'), 'change');
await wait(30);
check(results, 'выключение сохраняется', state.settings.enabled === false);
check(results, 'подсказка меняется',
  $('noteText').textContent.includes('Скрытие выключено'), $('noteText').textContent);

$('hideHome').checked = false;
fire($('hideHome'), 'change');
await wait(30);
check(results, 'главная выключается и сохраняется', state.settings.hideHome === false);
check(results, 'строка главной обновляется', $('homeState').textContent === 'выключено');

$('showPill').checked = true;
fire($('showPill'), 'change');
await wait(30);
check(results, 'плашка включается и сохраняется', state.settings.showPill === true);

console.log('\nПопап: отчёт');

await wait(200);
$('copyReport').dispatchEvent(new dom.window.Event('click'));
await wait(60);
check(results, 'отчёт копируется в буфер', state.clipboard.includes('"hidden": 6'), state.clipboard.slice(0, 40));
check(results, 'в отчёте есть настройки', state.clipboard.includes('"hideHome"'));
check(results, 'кнопка подтверждает копирование', $('copyReport').textContent === 'Отчёт скопирован',
  $('copyReport').textContent);

console.log('\nПопап: состояния без данных');

state.tabUrl = 'https://yandex.ru/';
$('enabled').checked = true;
fire($('enabled'), 'change');
await wait(260);
check(results, 'на чужой вкладке просит открыть Авито',
  $('summaryLine').textContent.includes('авито.ру'), $('summaryLine').textContent);
check(results, 'счётчик выключен', $('hiddenCount').textContent === '—' && $('detailsToggle').disabled === true);
check(results, 'переключатель показа недоступен', $('reveal').disabled === true);

state.tabUrl = 'https://www.avito.ru/moskva';
state.failMessage = true;
fire($('enabled'), 'change');
await wait(260);
check(results, 'без content script просит F5',
  $('summaryLine').textContent.includes('F5'), $('summaryLine').textContent);

dom.window.close();
process.exit(summary(results) === 0 ? 0 : 1);
