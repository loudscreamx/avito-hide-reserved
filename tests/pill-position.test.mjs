/*
 * Позиция плашки: сохранённая старым дизайном позиция не переезжает
 * на новый, а новая — запоминается.
 */
import { JSDOM } from 'jsdom';
import { CONTENT_JS, check, summary, wait } from './helpers.mjs';

const results = [];

const PAGE = `<!doctype html><html><body>
  <div data-marker="item"><a href="#1" data-marker="item-title">Телефон</a>
    <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
</body></html>`;

function chromeStub(stored) {
  const sent = [];
  return {
    sent,
    runtime: {
      id: 'test',
      getManifest: () => ({ version: '1.8.1' }),
      lastError: undefined,
      onMessage: { addListener: () => {} },
      sendMessage: (message) => sent.push(message),
    },
    storage: {
      local: {
        // Плашку в этих тестах включаем явно, иначе она скрыта по умолчанию.
        get: (defaults, done) => done({ ...defaults, showPill: true, uiVersion: 2, ...stored }),
        set: () => {},
      },
      onChanged: { addListener: () => {} },
    },
  };
}

async function run(stored) {
  const dom = new JSDOM(PAGE, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://www.avito.ru/moskva/telefony',
  });
  dom.window.chrome = chromeStub(stored);
  dom.window.eval(CONTENT_JS);
  await wait(300);
  const host = dom.window.document.getElementById('avr-pill-host');
  const card = host && host.shadowRoot ? host.shadowRoot.querySelector('.card') : null;
  const root = card ? card.getRootNode() : null;
  return {
    dom,
    card,
    applied: card !== null && card.style.left !== '',
    style: root ? root.querySelector('style').textContent : '',
    sent: dom.window.chrome.sent,
  };
}

console.log('Позиция плашки');

{
  const { dom, card, applied, style } = await run({ pillPos: { x: 16, y: 640 }, pillPosVersion: 2 });
  check(results, 'позиция старого дизайна игнорируется', card !== null && !applied,
    `left="${card && card.style.left}"`);
  check(results, 'по умолчанию слева снизу',
    /\.card\s*\{[^}]*left:\s*12px/.test(style) && /\.card\s*\{[^}]*bottom:\s*12px/.test(style));
  dom.window.close();
}

{
  const { dom, card } = await run({ pillPos: { x: 10, y: 90 }, pillPosVersion: 2 });
  check(results, 'позиция старого формата не применяется', card !== null && card.style.left === '');
  dom.window.close();
}

{
  const { dom, card, sent } = await run({ pillPos: { x: 120, y: 90 }, pillPosVersion: 3 });
  check(results, 'позиция нового формата применяется',
    card !== null && card.style.left === '120px' && card.style.top === '90px',
    `left="${card && card.style.left}" top="${card && card.style.top}"`);
  check(results, 'счётчик уходит на иконку расширения',
    sent.some((message) => message.type === 'avr:count' && message.count === 1),
    JSON.stringify(sent));
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
