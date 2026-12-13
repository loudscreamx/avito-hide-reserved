/*
 * Позиция плашки: старая сохранённая позиция не переезжает на новый дизайн,
 * а новая — запоминается.
 */
import { JSDOM } from 'jsdom';
import { CONTENT_JS, check, summary, wait } from './helpers.mjs';

const results = [];

const PAGE = `<!doctype html><html><body>
  <div data-marker="item"><a href="#1" data-marker="item-title">Телефон</a>
    <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
</body></html>`;

function chromeStub(stored) {
  const listeners = { changed: [], message: [] };
  return {
    runtime: { id: 'test', getManifest: () => ({ version: '1.8.0' }), lastError: undefined },
    storage: {
      local: {
        get: (defaults, done) => done({ ...defaults, ...stored }),
        set: () => {},
      },
      onChanged: { addListener: (fn) => listeners.changed.push(fn) },
    },
    onMessage: listeners,
  };
}

async function run(stored) {
  const dom = new JSDOM(PAGE, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://www.avito.ru/moskva/telefony',
  });
  const chrome = chromeStub(stored);
  chrome.runtime.onMessage = { addListener: (fn) => chrome.onMessage.message.push(fn) };
  dom.window.chrome = chrome;
  dom.window.eval(CONTENT_JS);
  await wait(300);
  const host = dom.window.document.getElementById('avr-pill-host');
  const card = host && host.shadowRoot ? host.shadowRoot.querySelector('.card') : null;
  return { dom, card };
}

console.log('Позиция плашки');

{
  // Позиция, сохранённая старым дизайном (снизу слева), не применяется.
  const { dom, card } = await run({ pillPos: { x: 16, y: 640 }, pillPosVersion: undefined });
  check(results, 'старая позиция игнорируется',
    card !== null && card.style.left === '' && card.style.top === '',
    `left="${card && card.style.left}" top="${card && card.style.top}"`);
  const root = card ? card.getRootNode() : null;
  const style = root ? root.querySelector('style').textContent : '';
  check(results, 'новая позиция по умолчанию — справа сверху',
    /\.card\s*\{[^}]*top:\s*16px/.test(style) && /\.card\s*\{[^}]*right:\s*16px/.test(style));
  dom.window.close();
}

{
  // Позиция нового формата применяется как раньше.
  const { dom, card } = await run({ pillPos: { x: 120, y: 90 }, pillPosVersion: 2 });
  check(results, 'сохранённая позиция применяется',
    card !== null && card.style.left === '120px' && card.style.top === '90px',
    `left="${card && card.style.left}" top="${card && card.style.top}"`);
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
