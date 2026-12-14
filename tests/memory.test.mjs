/*
 * Память о резерве: объявление увидели зарезервированным на его странице —
 * его карточки (по ID) скрываются и потом, когда Авито убирает бейдж
 * «Забронировано» после просмотра.
 */
import { JSDOM } from 'jsdom';
import { CONTENT_JS, check, summary, wait } from './helpers.mjs';

const results = [];
const ITEM_ID = '8465870137';

function chromeStub(store) {
  const listeners = [];
  return {
    listeners,
    store,
    chrome: {
      runtime: {
        id: 'test',
        getManifest: () => ({ version: '2.2.0' }),
        lastError: undefined,
        sendMessage: () => {},
        onMessage: { addListener: () => {} },
      },
      storage: {
        local: {
          get: (defaults, done) => done({ ...defaults, ...store }),
          set: (patch, done) => {
            Object.assign(store, patch);
            if (done) done();
          },
        },
        onChanged: { addListener: (fn) => listeners.push(fn) },
      },
    },
  };
}

async function openItemAndList(initialStore) {
  const dom = new JSDOM(`<!doctype html><html><body>
    <div data-marker="item-view">
      <h1 data-marker="item-title">Капсульная кофемашина Nespresso</h1>
      <div class="styles-status"><span>Товар зарезервирован</span></div>
      <div data-marker="item-price">2 300 ₽</div>
    </div>
  </body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: `https://www.avito.ru/moskva/bytovaya_tehnika/kofemashina_${ITEM_ID}`,
  });
  const { chrome, store } = chromeStub(initialStore);
  dom.window.chrome = chrome;
  dom.window.eval(CONTENT_JS);
  await wait(600);
  return { dom, store };
}

console.log('Память о резерве');

{
  const { dom, store } = await openItemAndList({});
  const saved = store.rememberedReserved || {};
  check(results, 'ID из страницы объявления запомнен', Boolean(saved[ITEM_ID]), JSON.stringify(saved));

  // Переходим на список: карточка без бейджа «Забронировано», только «Просмотрено».
  const doc = dom.window.document;
  dom.window.history.pushState({}, '', '/moskva');
  doc.body.innerHTML = `
    <div data-marker="item" data-item-id="${ITEM_ID}">
      <a href="/moskva/x/item_${ITEM_ID}" data-marker="item-title">Кофемашина</a>
      <div class="styles-galleryBadge-x"><span>Просмотрено</span></div>
    </div>
    <div data-marker="item" data-item-id="1111111111">
      <a href="/moskva/x/other_1111111111" data-marker="item-title">Принтер</a>
    </div>`;
  await wait(600);
  const cards = [...doc.querySelectorAll('[data-marker="item"]')];
  check(results, 'просмотренная кофемашина скрывается по памяти',
    cards[0].getAttribute('data-avr-reserved') === '1');
  check(results, 'обычная карточка остаётся', !cards[1].hasAttribute('data-avr-reserved'));

  // На странице объявления без резерва память снимается.
  dom.window.history.pushState({}, '', `/moskva/bytovaya_tehnika/kofemashina_${ITEM_ID}`);
  doc.body.innerHTML = `<div data-marker="item-view"><h1 data-marker="item-title">Кофемашина</h1></div>`;
  await wait(400);
  for (let i = 0; i < 5; i += 1) await wait(3100);
  const after = store.rememberedReserved || {};
  check(results, 'резерв снят — ID забыт', !after[ITEM_ID], JSON.stringify(after));
  dom.window.close();
}

{
  // Память приходит из хранилища при загрузке списка.
  const dom = new JSDOM(`<!doctype html><html><body>
    <div data-marker="item" data-item-id="${ITEM_ID}">
      <a href="/moskva/x/item_${ITEM_ID}" data-marker="item-title">Кофемашина</a>
      <div class="styles-galleryBadge-x"><span>Просмотрено</span></div>
    </div>
  </body></html>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://www.avito.ru/moskva',
  });
  const { chrome } = chromeStub({ rememberedReserved: { [ITEM_ID]: Date.now() } });
  dom.window.chrome = chrome;
  dom.window.eval(CONTENT_JS);
  await wait(700);
  const card = dom.window.document.querySelector('[data-marker="item"]');
  check(results, 'память из хранилища скрывает карточку',
    card.getAttribute('data-avr-reserved') === '1');
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
