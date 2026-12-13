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
  check(results, 'заголовок плашки верный', pill.title === 'Объявление зарезервировано', pill.title);
  check(results, 'пояснение верное', pill.text.includes('зарезервированное'), pill.text);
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
    pill.visible === true && pill.title === 'Скрытые объявления' && pill.text.includes('скрыто'), pill.text);
  listPage.window.close();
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
    pill.visible === true && pill.title === 'Объявление зарезервировано', pill.title);
  late.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
