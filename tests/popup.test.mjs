/*
 * Попап: разметка, переключатели и подсказки при заглушке chrome.* API.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, loadFilePage, check, summary } from './helpers.mjs';

const manifest = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8'));
const results = [];

const storage = { enabled: true, showPill: true };
let tabsQueryResult = [{ id: 5, url: 'https://www.avito.ru/moskva/telefony' }];
let statsResponse = {
  version: manifest.version,
  enabled: true,
  reveal: false,
  url: 'https://www.avito.ru/moskva/telefony',
  items: 50,
  hidden: 7,
  clockIcons: 2,
  badgeSamples: ['Зарезервировано'],
};

const dom = await loadFilePage('popup.html', {
  beforeParse(window) {
    window.chrome = {
      runtime: { lastError: undefined, getManifest: () => ({ version: manifest.version }) },
      storage: {
        local: {
          get: (defaults, done) => done({ ...defaults, ...storage }),
          set: (patch, done) => {
            Object.assign(storage, patch);
            if (done) done();
          },
        },
        onChanged: { addListener: () => {} },
      },
      tabs: {
        query: (_query, done) => done(tabsQueryResult),
        sendMessage: (_id, _message, done) => done({ ok: true, stats: statsResponse }),
        create: () => {},
      },
    };
  },
});

const doc = dom.window.document;
const $ = (id) => doc.getElementById(id);

console.log('Попап');
check(results, 'версия из манифеста', $('version').textContent === 'v' + manifest.version, $('version').textContent);
check(results, 'статистика показана', $('stats').hidden === false);
check(results, 'карточек 50', $('itemsCount').textContent === '50');
check(results, 'скрыто 7', $('hiddenCount').textContent === '7');
check(results, 'подсказка про плашку', $('hint').textContent.includes('перетащить'), $('hint').textContent);
check(results, 'переключатель главной есть', $('hideHome') !== null && $('hideHome').checked === true);
check(results, 'подпись переключателя главной',
  $('hideHomeSub').textContent.includes('главная'), $('hideHomeSub').textContent);

// Переключатель главной сохраняется отдельно.
{
  const homeToggle = $('hideHome');
  homeToggle.checked = false;
  homeToggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 100));
  check(results, 'главная выключается и сохраняется', storage.hideHome === false);
  check(results, 'подпись обновилась',
    $('hideHomeSub').textContent.includes('остаются'), $('hideHomeSub').textContent);
  homeToggle.checked = true;
  homeToggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 100));
}

// Выключение: подсказка должна объяснить состояние.
{
  const toggle = $('enabled');
  toggle.checked = false;
  toggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 150));
  check(results, 'выключение меняет подпись', $('switchSub').textContent === 'Выключено', $('switchSub').textContent);
  check(results, 'выключение прячет статистику', $('stats').hidden === true);
  check(results, 'подсказка при выключении', $('hint').textContent.includes('выключено'), $('hint').textContent);
  check(results, 'настройка сохранена', storage.enabled === false);
}

// Не Авито: подсказка про вкладку.
{
  tabsQueryResult = [{ id: 6, url: 'https://www.youtube.com/' }];
  const toggle = $('enabled');
  toggle.checked = true;
  toggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 150));
  check(results, 'на другой вкладке просит открыть Авито', $('hint').textContent.includes('авито.ру'), $('hint').textContent);
}

// Авито без content script: просит F5.
{
  tabsQueryResult = [{ id: 7, url: 'https://www.avito.ru/moskva' }];
  statsResponse = null;
  const toggle = $('enabled');
  toggle.checked = false;
  toggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 50));
  toggle.checked = true;
  toggle.dispatchEvent(new dom.window.Event('change'));
  await new Promise((done) => setTimeout(done, 150));
  check(results, 'без content script просит обновить страницу', $('hint').textContent.includes('F5'), $('hint').textContent);
}

dom.window.close();
process.exit(summary(results) === 0 ? 0 : 1);
