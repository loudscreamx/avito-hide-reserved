import { JSDOM } from 'jsdom';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const CONTENT_JS = readFileSync(resolve(ROOT, 'content.js'), 'utf8');

/** Страница из файла репозитория с настоящими скриптами и стилями. */
export async function loadFilePage(file, hooks = {}) {
  const dom = await JSDOM.fromFile(resolve(ROOT, file), {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    url: 'file:///' + resolve(ROOT, file).replace(/\\/g, '/'),
    beforeParse(window) {
      if (hooks.beforeParse) hooks.beforeParse(window);
    },
  });
  await new Promise((done) => dom.window.addEventListener('load', done, { once: true }));
  await wait(600);
  return dom;
}

/** Произвольная разметка + content.js, как будто это страница Авито. */
export async function loadContentPage(html, url = 'https://www.avito.ru/moskva/telefony') {
  const dom = new JSDOM(html, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url,
  });
  dom.window.eval(CONTENT_JS);
  await wait(400);
  return dom;
}

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

export function pillState(dom) {
  const host = dom.window.document.getElementById('avr-pill-host');
  if (!host) return { exists: false };
  const root = host.shadowRoot;
  const pick = (selector) => (root ? root.querySelector(selector) : null);
  const all = (selector) => (root ? [...root.querySelectorAll(selector)] : []);
  const text = pick('.text');
  const expand = pick('.expand');
  const body = pick('.body');
  const eye = pick('.eye');
  const close = root ? root.querySelector('.close') : null;
  const style = root ? root.querySelector('style') : null;
  const switches = all('.switch').map((node) => ({
    name: node.getAttribute('data-switch'),
    checked: node.getAttribute('aria-checked') === 'true',
    hidden: Boolean(
      node.hidden ||
        (node.closest('.row') && node.closest('.row').hidden) ||
        (body && body.hidden)
    ),
    title: node.title,
  }));
  return {
    exists: true,
    visible: host.style.display !== 'none',
    text: text ? text.textContent.trim() : '',
    expanded: expand ? expand.getAttribute('aria-expanded') === 'true' : null,
    bodyHidden: body ? Boolean(body.hidden) : null,
    eyeHidden: eye ? Boolean(eye.hidden) : null,
    toggleTitle: expand ? expand.title : '',
    switches,
    visibleSwitches: switches.filter((item) => !item.hidden).length,
    switch: (name) => switches.find((item) => item.name === name) || null,
    labels: all('.label').map((node) => node.textContent.trim()),
    closeSize: close ? [close.offsetWidth, close.offsetHeight] : null,
    styleText: style ? style.textContent : '',
  };
}

/** Нажать элемент внутри плашки: .switch[data-switch="reveal"], .close и т.п. */
export function clickPill(dom, selector) {
  const host = dom.window.document.getElementById('avr-pill-host');
  const button = host && host.shadowRoot ? host.shadowRoot.querySelector(selector) : null;
  if (!button) throw new Error(`в плашке нет элемента ${selector}`);
  button.dispatchEvent(new dom.window.Event('click'));
  return button;
}

/** Мини-раннер: печатает строку на каждый кейс и возвращает число провалов. */
export function check(results, name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  → ' + detail : ''}`);
}

export function summary(results) {
  const failed = results.filter((r) => !r.ok);
  console.log(`\n  ${results.length - failed.length}/${results.length} прошло, провалов: ${failed.length}`);
  if (failed.length) {
    console.log('  Провалено:');
    for (const f of failed) console.log(`   - ${f.name}${f.detail ? ': ' + f.detail : ''}`);
  }
  return failed.length;
}
