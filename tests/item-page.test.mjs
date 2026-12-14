/*
 * Страница объявления: плашка «Объявление зарезервировано»
 * и поведение плашки на обычной выдаче.
 */
import { loadContentPage, pillState, check, summary, wait } from './helpers.mjs';

const results = [];

const itemPage = (statusBlock) => `<!doctype html><html><body>
  <div data-marker="item-view">
    <h1 data-marker="item-title">Принтер лазерный Samsung</h1>
    <div data-marker="item-price">2 000 ₽</div>
    <div class="styles-actionBlock">
      ${statusBlock}
      <button>Написать</button>
    </div>
  </div>
</body></html>`;

console.log('Страница объявления');

const reserved = await loadContentPage(
  itemPage('<div class="styles-status-reserved"><span>Товар зарезервирован</span></div>'),
  'https://www.avito.ru/moskva/telefony/printer_lazernyy_1234567890'
);
{
  const pill = pillState(reserved);
  check(results, 'плашка «Объявление зарезервировано» показана', pill.visible === true, JSON.stringify(pill));
  check(results, 'заголовок плашки верный', pill.text === 'Объявление зарезервировано', pill.text);
  check(results, 'кнопки показа нет', pill.eyeHidden === true);
  check(results, 'тумблеры на странице объявления скрыты', pill.visibleSwitches === 0, `видно ${pill.visibleSwitches}`);
  reserved.window.close();
}

const plain = await loadContentPage(
  itemPage('<button>Купить сейчас</button>'),
  'https://www.avito.ru/moskva/telefony/printer_lazernyy_1234567890'
);
{
  const pill = pillState(plain);
  check(results, 'на обычном объявлении плашки нет', pill.visible === false);
  plain.window.close();
}

const listPage = await loadContentPage(`<!doctype html><html><body>
  <div data-marker="item"><a href="#1" data-marker="item-title">iPhone</a>
    <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
  <div data-marker="item"><a href="#2" data-marker="item-title">PlayStation</a></div>
</body></html>`);
{
  const pill = pillState(listPage);
  check(results, 'на выдаче плашка про счётчик, не про объявление',
    pill.visible === true && pill.text === 'Скрыто: 1', pill.text);
  listPage.window.close();
}

// Рекомендации на странице объявления собраны маркером
// bx-recommendations-block-item, а не item, — их нужно скрывать так же.
{
  const recPage = await loadContentPage(`<!doctype html><html><body>
    <div data-marker="item-view">
      <h1 data-marker="item-title">Кофемашина Nespresso</h1>
      <div data-marker="item-price">2 300 ₽</div>
    </div>
    <div data-marker="i2i-carousel">
      <div data-marker="bx-recommendations-block-item">
        <a href="/r1" data-marker="item-title">Принтер лазерный</a>
        <div class="styles-galleryBadge-x"><span>Забронировано</span></div>
      </div>
      <div data-marker="bx-recommendations-block-item">
        <a href="/r2" data-marker="item-title">Планшет Samsung</a>
        <div data-marker="item-description">Новый</div>
      </div>
    </div>
  </body></html>`, 'https://www.avito.ru/moskva/bytovaya_tehnika/kofemashina_nespresso_krups_8498015177');
  const doc = recPage.window.document;
  const cards = [...doc.querySelectorAll('[data-marker="bx-recommendations-block-item"]')];

  check(results, 'забронированная рекомендация скрывается',
    cards[0].getAttribute('data-avr-reserved') === '1');
  check(results, 'обычная рекомендация остаётся', !cards[1].hasAttribute('data-avr-reserved'));
  recPage.window.close();
}

// В реальной ленте карточка рекомендаций лежит в ячейке display:grid —
// скрывать нужно ячейку, иначе в сетке остаётся пустое место.
{
  const gridPage = await loadContentPage(`<!doctype html><html><body>
    <div class="list" style="display: grid; grid-template-columns: 250px 250px">
      <div class="cell">
        <div data-marker="bx-recommendations-block-item">
          <a href="/r1" data-marker="item-title">Забронированная кофемашина</a>
          <div class="styles-galleryBadge-x"><span>Забронировано</span></div>
        </div>
      </div>
      <div class="cell">
        <div data-marker="bx-recommendations-block-item">
          <a href="/r2" data-marker="item-title">Обычный принтер</a>
        </div>
      </div>
    </div>
  </body></html>`, 'https://www.avito.ru/moskva');
  const doc = gridPage.window.document;
  const cells = [...doc.querySelectorAll('.cell')];
  const cards = [...doc.querySelectorAll('[data-marker="bx-recommendations-block-item"]')];

  check(results, 'в сетке скрывается ячейка, а не карточка',
    cells[0].getAttribute('data-avr-reserved') === '1' &&
    !cards[0].hasAttribute('data-avr-reserved'));
  check(results, 'соседняя ячейка не тронута', !cells[1].hasAttribute('data-avr-reserved'));
  gridPage.window.close();
}

// Авито рисует блок статуса после гидратации: плашка должна догнать.
{
  const late = await loadContentPage(
    itemPage('<button>Купить сейчас</button>'),
    'https://www.avito.ru/moskva/telefony/printer_lazernyy_777'
  );
  check(results, 'до появления блока плашки нет', pillState(late).visible === false);

  const block = late.window.document.querySelector('.styles-actionBlock');
  const status = late.window.document.createElement('div');
  status.className = 'styles-status';
  status.innerHTML = '<span>Товар зарезервирован</span>';
  block.prepend(status);

  await wait(3600); // периодическая проверка раз в 3 с
  const pill = pillState(late);
  check(results, 'поздно отрисованный статус подхватывается',
    pill.visible === true && pill.text === 'Объявление зарезервировано', pill.text);
  late.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
