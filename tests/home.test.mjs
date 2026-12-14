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
  check(results, 'плашка по умолчанию слева снизу',
    /\.card\s*\{[^}]*left:\s*12px/.test(style) && /\.card\s*\{[^}]*bottom:\s*12px/.test(style),
    'в .card нет left/bottom: 12px');
  check(results, 'в свёрнутом виде это пилюля, а не карточка',
    /border-radius:\s*999px/.test(style) && /\.card\.expanded\s*\{[^}]*width:\s*240px/.test(style));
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
  check(results, 'плашка показывает счётчик', pill.visible && pill.text === 'Скрыто: 1', pill.text);
  check(results, 'по умолчанию свёрнута', pill.expanded === false && pill.bodyHidden === true);
  check(results, 'тумблеры подписаны',
    pill.labels.includes('Показать скрытые') && pill.labels.includes('Скрывать на главной'),
    pill.labels.join(' | '));
  check(results, 'показ выключен', pill.switch('reveal').checked === false);
  check(results, 'скрытие на главной включено', pill.switch('home').checked === true);

  // Клик по полоске раскрывает настройки.
  clickPill(dom, '.expand');
  await wait(50);
  const opened = pillState(dom);
  check(results, 'клик разворачивает настройки',
    opened.expanded === true && opened.bodyHidden === false);

  // Выключаем скрытие на главной прямо из плашки.
  clickPill(dom, '.switch[data-switch="home"]');
  await wait(50);
  const after = pillState(dom);
  check(results, 'после выключения карточки снова видны',
    doc.documentElement.getAttribute('data-avr-hide') === '0');
  check(results, 'плашка говорит «Найдено»', after.text === 'Найдено: 1', after.text);
  check(results, 'тумблер главной выключен', after.switch('home').checked === false);
  check(results, 'карточка осталась размеченной', cards[0].getAttribute('data-avr-reserved') === '1');

  // Повторное нажатие возвращает скрытие.
  clickPill(dom, '.switch[data-switch="home"]');
  await wait(50);
  const back = pillState(dom);
  check(results, 'тумблер возвращает скрытие',
    doc.documentElement.getAttribute('data-avr-hide') === '1');
  check(results, 'счётчик снова «Скрыто»', back.text === 'Скрыто: 1', back.text);

  // «Показать скрытые» — отдельный тумблер, он не трогает настройку главной.
  clickPill(dom, '.switch[data-switch="reveal"]');
  await wait(50);
  const revealed = pillState(dom);
  check(results, 'показ возвращает карточки', doc.documentElement.getAttribute('data-avr-hide') === '0');
  check(results, 'подпись про показанные', revealed.text === 'Показано: 1', revealed.text);
  check(results, 'настройка главной не изменилась', revealed.switch('home').checked === true);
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

console.log('\nГлавная: прячется ячейка сетки, а не внутренний блок');

{
  // Разметка как в реальной сетке: ячейка → внутренний блок → две ссылки.
  const cell = (id, title, badge) => `
    <div class="cell">
      <div class="inner">
        <a class="pic" href="/${id}"><img alt=""></a>
        <a class="title" href="/${id}">${title}</a>
        ${badge ? `<div class="badge-x"><span>${badge}</span></div>` : ''}
        <div class="price">1 400 ₽</div>
      </div>
    </div>`;
  const html = `<!doctype html><html><body>
    <div class="row">
      ${cell(1, 'Комплект подсвечников (3шт)', 'Забронировано')}
      ${cell(2, 'Принтер Samsung ML 1510', '')}
      ${cell(3, 'Кашпо для растений', '')}
    </div>
  </body></html>`;

  const dom = await loadContentPage(html, 'https://www.avito.ru/');
  const doc = dom.window.document;
  const marked = [...doc.querySelectorAll('[data-avr-reserved="1"]')];

  check(results, 'размечена ровно одна ячейка', marked.length === 1, `размечено ${marked.length}`);
  check(results, 'это ячейка сетки, а не внутренний блок',
    marked.length === 1 && marked[0].classList.contains('cell'),
    marked.length === 1 ? marked[0].className : '—');
  check(results, 'внутри скрываемого есть и фото, и заголовок',
    marked.length === 1 && !!marked[0].querySelector('img') && !!marked[0].querySelector('.title'));
  check(results, 'внутренний блок и ссылка на фото не размечены',
    !doc.querySelector('.inner').hasAttribute('data-avr-reserved') &&
    !doc.querySelector('.pic').hasAttribute('data-avr-reserved'));
  check(results, 'соседние ячейки не тронуты',
    doc.querySelectorAll('.cell[data-avr-reserved="1"]').length === 1);
  dom.window.close();
}

console.log('\nГлавная: бронь только иконкой часов');

{
  const html = `<!doctype html><html><body><div class="row">
    <div class="cell">
      <a href="/clock"><img alt=""></a>
      <a class="title" href="/clock">Капсульная кофемашина</a>
      <span class="styles-galleryBadge-x"><span data-marker="saleIcon/time16-icon"></span></span>
      <div class="price">2 300 ₽</div>
    </div>
    <div class="cell">
      <a href="/plain"><img alt=""></a>
      <a class="title" href="/plain">Принтер лазерный</a>
      <div class="price">900 ₽</div>
    </div>
  </div></body></html>`;
  const dom = await loadContentPage(html, 'https://www.avito.ru/');
  const doc = dom.window.document;
  const cells = [...doc.querySelectorAll('.cell')];

  check(results, 'карточка с иконкой часов скрывается', cells[0].getAttribute('data-avr-reserved') === '1');
  check(results, 'обычная карточка остаётся', !cells[1].hasAttribute('data-avr-reserved'));
  check(results, 'иконка часов не отдельная цель', !doc.querySelector('[data-marker="saleIcon/time16-icon"]').hasAttribute('data-avr-reserved'));
  dom.window.close();
}

console.log('\nГлавная: обвязка бейджа не принимается за карточку');

{
  // Внутри ячейки у «медиа»-блока есть одноимённый сосед (цена) — старый
  // код останавливался на нём, и скрывалась только картинка.
  const html = `<!doctype html><html><body><div class="row">
    <div class="cell">
      <div class="media">
        <a href="/coffee"><img alt=""></a>
        <span class="title">Капсульная кофемашина</span>
        <span class="chip"><span data-marker="saleIcon/time16-icon"></span></span>
      </div>
      <div class="media"><span class="price">2 300 ₽</span></div>
    </div>
    <div class="cell">
      <div class="media">
        <a href="/printer"><img alt=""></a>
        <span class="title">Принтер лазерный</span>
      </div>
      <div class="media"><span class="price">900 ₽</span></div>
    </div>
  </div></body></html>`;
  const dom = await loadContentPage(html, 'https://www.avito.ru/');
  const doc = dom.window.document;
  const cells = [...doc.querySelectorAll('.cell')];

  check(results, 'скрывается вся ячейка, а не только медиа-блок',
    cells[0].getAttribute('data-avr-reserved') === '1' &&
    !doc.querySelector('.media').hasAttribute('data-avr-reserved'));
  check(results, 'соседняя карточка не тронута', !cells[1].hasAttribute('data-avr-reserved'));
  dom.window.close();
}

console.log('\nНе главная: переключателя главной нет');

{
  const dom = await loadContentPage(`<!doctype html><html><body>
    <div data-marker="item"><a href="#1" data-marker="item-title">Телефон</a>
      <div class="styles-galleryBadge-a"><span>Забронировано</span></div></div>
  </body></html>`, 'https://www.avito.ru/moskva/telefony');
  const pill = pillState(dom);
  check(results, 'на выдаче есть тумблер показа',
    pill.switch('reveal') !== null && pill.switch('reveal').checked === false);
  check(results, 'настройки главной на выдаче не видно', pill.switch('home').hidden === true);
  check(results, 'скрытие работает без флага главной',
    dom.window.document.documentElement.getAttribute('data-avr-hide') === '1');
  dom.window.close();
}

process.exit(summary(results) === 0 ? 0 : 1);
