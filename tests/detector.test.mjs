/*
 * Детектор зарезервированных объявлений.
 * Первая часть — demo.html: там размечены и карточки, и ожидания.
 * Вторая — спорные случаи, на которых ловились ложные срабатывания.
 */
import { loadFilePage, loadContentPage, check, summary, wait } from './helpers.mjs';

const results = [];

console.log('demo.html — ожидание против факта');
const demo = await loadFilePage('demo.html');
{
  const doc = demo.window.document;
  let matched = 0;
  let total = 0;
  for (const box of doc.querySelectorAll('.case')) {
    const item = box.querySelector('[data-marker="item"]');
    const label = box.querySelector('.expect');
    if (!item || !label) continue;
    total += 1;
    const expectHide = label.classList.contains('hide');
    const actualHide = item.getAttribute('data-avr-reserved') === '1';
    if (expectHide === actualHide) matched += 1;
    else {
      check(results, (item.querySelector('[data-marker="item-title"]') || {}).textContent || label.textContent, false,
        `ожидали ${expectHide ? 'скрыть' : 'оставить'}, получили ${actualHide ? 'скрыть' : 'оставить'}`);
    }
  }
  check(results, `demo.html: все ${total} кейсов`, matched === total, `${matched}/${total}`);
  const hidden = doc.querySelectorAll('[data-avr-reserved="1"]').length;
  check(results, 'demo.html: скрыто 5 из 11', hidden === 5, `скрыто ${hidden}`);
}
demo.window.close();

console.log('\nСпорные описания');
{
  const html = `<!doctype html><html><head><link rel="stylesheet" href="content.css"></head><body>
    <div class="feed">
      <div data-marker="item"><a href="#t1" data-marker="item-title">Стол</a>
        <div data-marker="item-description">Резерв снят, продаю</div></div>
      <div data-marker="item"><a href="#t2" data-marker="item-title">Диван</a>
        <div data-marker="item-description">Бронь до пятницы</div></div>
      <div data-marker="item"><a href="#t3" data-marker="item-title">Кресло</a>
        <div data-marker="item-description">Товар не зарезервирован, продаю</div></div>
      <div data-marker="item"><a href="#t4" data-marker="item-title">Гитара</a>
        <div data-marker="item-description">Если товар зарезервирован, напишите мне — сниму резерв</div></div>
      <div data-marker="item"><a href="#t5" data-marker="item-title">Шины</a>
        <span>Резерв-Авто</span><div data-marker="item-description">Новые</div></div>
      <div data-marker="item"><a href="#t6" data-marker="item-title">Лампа</a>
        <div data-marker="item-description">Товар зарезервирован</div></div>
    </div></body></html>`;

  const dom = await loadContentPage(html);
  const doc = dom.window.document;
  const items = [...doc.querySelectorAll('[data-marker="item"]')];
  const hide = (i) => items[i].getAttribute('data-avr-reserved') === '1';

  check(results, '«Резерв снят, продаю» остаётся', !hide(0));
  check(results, '«Бронь до пятницы» скрывается', hide(1));
  check(results, '«Товар не зарезервирован» остаётся', !hide(2));
  check(results, 'длинное описание про резерв остаётся', !hide(3));
  check(results, 'продавец «Резерв-Авто» остаётся', !hide(4));
  check(results, '«Товар зарезервирован» скрывается', hide(5));
  dom.window.close();
}

console.log('\nБейджи из реальной разметки Авито');
{
  const html = `<!doctype html><html><body>
    <div data-marker="item"><a href="#a" data-marker="item-title">Принтер</a>
      <div class="styles-galleryBadge-sd2f"><svg aria-hidden="true"></svg><span>Забронировано</span></div>
      <div data-marker="item-price">2 000 ₽</div></div>
    <div data-marker="item"><a href="#b" data-marker="item-title">Пылесос</a>
      <div data-marker="item-badge">Забронировано</div></div>
    <div data-marker="item"><a href="#c" data-marker="item-title">Самокат</a>
      <div class="styles-textBadgeContent-ab12"><svg aria-hidden="true"></svg>Зарезервировано</div></div>
    <div data-marker="item"><a href="#d" data-marker="item-title">Тумба</a>
      <span data-marker="saleIcon/time16-icon" aria-hidden="true"></span></div>
    <div data-marker="item"><a href="#e" data-marker="item-title">Резервный диск</a>
      <div data-marker="item-description">Новый, в упаковке</div></div>
  </body></html>`;

  const dom = await loadContentPage(html);
  const doc = dom.window.document;
  const items = [...doc.querySelectorAll('[data-marker="item"]')];
  const hide = (i) => items[i].getAttribute('data-avr-reserved') === '1';

  check(results, 'galleryBadge с иконкой «Забронировано» скрывается', hide(0));
  check(results, 'data-marker-бейдж скрывается', hide(1));
  check(results, 'textBadgeContent с SVG скрывается', hide(2));
  check(results, 'иконка часов у цены карточку не скрывает', !hide(3));
  check(results, '«Резервный диск» остаётся', !hide(4));
  dom.window.close();
}

console.log('\nДинамика: React переиспользует узел карточки');
{
  const html = `<!doctype html><html><body>
    <div data-marker="item"><a href="#x" data-marker="item-title">Куртка</a>
      <div class="styles-galleryBadge-z"><span>Резерв</span></div>
      <div data-marker="item-description">Новая</div></div>
  </body></html>`;

  const dom = await loadContentPage(html);
  const doc = dom.window.document;
  const item = doc.querySelector('[data-marker="item"]');
  check(results, 'бейдж «Резерв» скрывает карточку', item.getAttribute('data-avr-reserved') === '1');

  // Тот же узел, другая подпись бейджа и та же длина текста.
  item.querySelector('[data-marker="item-description"]').textContent = 'Новая';
  const badge = item.querySelector('.styles-galleryBadge-z span');
  badge.textContent = 'Продано';
  await wait(500);
  check(results, 'бейдж переехал в «Продано» — карточка возвращается', !item.hasAttribute('data-avr-reserved'));

  badge.textContent = 'Бронь';
  await wait(500);
  check(results, 'бейдж стал «Бронь» — карточка снова скрыта', item.getAttribute('data-avr-reserved') === '1');
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
