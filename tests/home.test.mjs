/*
 * Главная страница Авито: карточки собраны другой разметкой,
 * поэтому работают запасной поиск карточки и отдельный переключатель.
 */
import { loadContentPage, pillState, clickPill, check, summary, wait } from './helpers.mjs';

const results = [];

const homeHtml = `<!doctype html><html><body>
  <div class="feed">
    <div class="card">
      <a href="/moskva/krasota/organayzer_1"><img alt="Фото"></a>
      <div class="styles-galleryBadge-a1"><svg aria-hidden="true"></svg><span>Забронировано</span></div>
      <div class="title">Органайзер для макияжа</div>
      <div class="price">439 ₽</div>
    </div>
    <div class="card">
      <a href="/moskva/telefony/printer_2"><img alt="Фото"></a>
      <div class="title">Принтер лазерный</div>
      <div class="price">1 500 ₽</div>
    </div>
  </div>
</body></html>`;

console.log('Плашка: позиция по умолчанию');

{
  const dom = await loadContentPage(homeHtml, 'https://www.avito.ru/');
  const pill = pillState(dom);
  const style = pill.styleText;
  check(results, 'плашка по умолчанию справа сверху',
    /\.pill\s*\{[^}]*top:\s*16px/.test(style) && /\.pill\s*\{[^}]*right:\s*16px/.test(style),
    'в .pill нет top/right: 16px');
  dom.window.close();
}

console.log('\nГлавная: карточки без data-marker="item"');

{
  const dom = await loadContentPage(homeHtml, 'https://www.avito.ru/');
  const doc = dom.window.document;
  const cards = [...doc.querySelectorAll('.card')];

  check(results, 'зарезервированная карточка размечена',
    cards[0].getAttribute('data-avr-reserved') === '1');
  check(results, 'обычная карточка не тронута', !cards[1].hasAttribute('data-avr-reserved'));
  check(results, 'скрытие на главной включено', doc.documentElement.getAttribute('data-avr-hide') === '1');

  const pill = pillState(dom);
  check(results, 'плашка показывает счётчик', pill.visible && pill.text.includes('Скрыто'), pill.text);
  check(results, 'тумблер виден', pill.switchHidden === false);
  check(results, 'это переключатель для скринридера', pill.switchRole === 'switch');
  check(results, 'тумблер включён', pill.switchChecked === 'true');
  check(results, 'тумблер подписан', pill.switchLabel === 'Скрывать', pill.switchLabel);

  // Выключаем скрытие на главной прямо из плашки.
  clickPill(dom, '.switch');
  await wait(50);
  const after = pillState(dom);
  check(results, 'после выключения карточки снова видны',
    doc.documentElement.getAttribute('data-avr-hide') === '0');
  check(results, 'плашка говорит «Показано»', after.text.startsWith('Показано'), after.text);
  check(results, 'тумблер выключен', after.switchChecked === 'false');
  check(results, 'карточка осталась размеченной', cards[0].getAttribute('data-avr-reserved') === '1');

  // Повторное нажатие возвращает скрытие.
  clickPill(dom, '.switch');
  await wait(50);
  const back = pillState(dom);
  check(results, 'тумблер возвращает скрытие',
    doc.documentElement.getAttribute('data-avr-hide') === '1');
  check(results, 'счётчик снова «Скрыто»', back.text.startsWith('Скрыто'), back.text);
  dom.window.close();
}

console.log('\nГлавная: лента не прячется целиком');

{
  const html = `<!doctype html><html><body>
    <div class="feed">
      <div class="column">
        <div class="card"><a href="/a"><img alt=""></a>
          <div class="badge-x"><span>Забронировано</span></div><div>Товар А 100 ₽</div></div>
        <div class="card"><a href="/b"><img alt=""></a><div>Товар Б 200 ₽</div></div>
        <div class="card"><a href="/c"><img alt=""></a><div>Товар В 300 ₽</div></div>
      </div>
    </div>
  </body></html>`;
  const dom = await loadContentPage(html, 'https://www.avito.ru/');
  const doc = dom.window.document;
  check(results, 'скрыта только карточка с бейджем',
    doc.querySelectorAll('[data-avr-reserved="1"]').length === 1,
    `размечено ${doc.querySelectorAll('[data-avr-reserved="1"]').length}`);
  check(results, 'контейнер ленты не тронут', !doc.querySelector('.feed').hasAttribute('data-avr-reserved'));
  dom.window.close();
}

console.log('\nНе главная: переключателя главной нет');

{
  const dom = await loadContentPage(`<!doctype html><html><body>
    <div data-marker="item"><a href="#1" data-marker="item-title">Телефон</a>
      <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
  </body></html>`, 'https://www.avito.ru/moskva/telefony');
  const pill = pillState(dom);
  check(results, 'на выдаче тоже есть тумблер', pill.switchHidden === false && pill.switchChecked === 'true');
  check(results, 'скрытие работает без флага главной',
    dom.window.document.documentElement.getAttribute('data-avr-hide') === '1');
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
