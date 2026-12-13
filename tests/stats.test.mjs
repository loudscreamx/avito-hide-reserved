/*
 * Статистика для попапа: скрытые и определение главной страницы.
 * «Карточек на странице» в интерфейсе больше нет: на главной их нельзя
 * посчитать честно, там другая разметка.
 */
import { JSDOM } from 'jsdom';
import { CONTENT_JS, check, summary, wait } from './helpers.mjs';

const results = [];

function stub() {
  const listeners = [];
  return {
    listeners,
    chrome: {
      runtime: {
        id: 'test',
        getManifest: () => ({ version: '2.0.1' }),
        lastError: undefined,
        sendMessage: () => {},
        onMessage: { addListener: (fn) => listeners.push(fn) },
      },
      storage: {
        local: {
          get: (defaults, done) => done({ ...defaults, showPill: false, uiVersion: 2 }),
          set: () => {},
        },
        onChanged: { addListener: () => {} },
      },
    },
  };
}

async function stats(html, url) {
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url,
  });
  const { chrome, listeners } = stub();
  dom.window.chrome = chrome;
  dom.window.eval(CONTENT_JS);
  await wait(400);

  let answer = null;
  for (const listener of listeners) {
    listener({ type: 'avr:getStats' }, {}, (response) => {
      answer = response;
    });
  }
  dom.window.close();
  return answer && answer.stats;
}

const card = (id, title, badge) => `
  <div class="cell">
    <a href="/${id}"><img alt=""></a>
    <a class="title" href="/${id}">${title}</a>
    ${badge ? `<div class="badge-x"><span>${badge}</span></div>` : ''}
    <div class="price">1 000 ₽</div>
  </div>`;

console.log('Статистика попапа');

{
  const html = `<!doctype html><html><body><div class="row">
    ${card(1, 'Комплект подсвечников', 'Забронировано')}
    ${card(2, 'Принтер Samsung', '')}
    ${card(3, 'Кашпо для растений', '')}
  </div></body></html>`;
  const data = await stats(html, 'https://www.avito.ru/');
  check(results, 'на главной найдено одно скрытое', data && data.hidden === 1, `hidden=${data && data.hidden}`);
  check(results, 'страница определена как главная', data && data.home === true);
}

{
  const html = `<!doctype html><html><body>
    <div data-marker="item"><a href="#1" data-marker="item-title">Телефон</a>
      <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
    <div data-marker="item"><a href="#2" data-marker="item-title">Планшет</a></div>
  </body></html>`;
  const data = await stats(html, 'https://www.avito.ru/moskva/telefony');
  check(results, 'на выдаче скрытое найдено', data && data.hidden === 1, `hidden=${data && data.hidden}`);
  check(results, 'обычные карточки считаются для отчёта', data && data.items === 2, `items=${data && data.items}`);
  check(results, 'страница не главная', data && data.home === false);
}

process.exit(summary(results) === 0 ? 0 : 1);
