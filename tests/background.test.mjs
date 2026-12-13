/*
 * Service worker: считает скрытые объявления и выставляет число на иконке.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT, check, summary } from './helpers.mjs';

const SOURCE = readFileSync(resolve(ROOT, 'background.js'), 'utf8');
const results = [];

const calls = [];
let messageListener = null;
let updatedListener = null;

const chrome = {
  action: {
    setBadgeText: (options) => calls.push({ api: 'text', ...options }),
    setBadgeBackgroundColor: (options) => calls.push({ api: 'bg', ...options }),
    setBadgeTextColor: (options) => calls.push({ api: 'textColor', ...options }),
    setTitle: (options) => calls.push({ api: 'title', ...options }),
  },
  tabs: {
    onUpdated: { addListener: (fn) => (updatedListener = fn) },
  },
  runtime: {
    onMessage: { addListener: (fn) => (messageListener = fn) },
  },
};

new Function('chrome', SOURCE)(chrome);

console.log('Счётчик на иконке');

check(results, 'слушатели зарегистрированы', Boolean(messageListener) && Boolean(updatedListener));

messageListener({ type: 'avr:count', count: 14 }, { tab: { id: 7 } }, () => {});
const show = calls.filter((call) => call.api === 'text').pop();
check(results, 'число скрытых попадает на иконку', show && show.tabId === 7 && show.text === '14',
  JSON.stringify(show));
check(results, 'фон и цвет текста заданы',
  calls.some((call) => call.api === 'bg' && call.color === '#04e061') &&
  calls.some((call) => call.api === 'textColor' && call.color === '#08240f'));
check(results, 'подсказка при наведении показывает число',
  calls.some((call) => call.api === 'title' && call.title.includes('14')),
  JSON.stringify(calls.filter((call) => call.api === 'title').pop()));

messageListener({ type: 'avr:count', count: 0 }, { tab: { id: 7 } }, () => {});
const cleared = calls.filter((call) => call.api === 'text').pop();
check(results, 'при нуле значок очищается', cleared && cleared.text === '', JSON.stringify(cleared));

messageListener({ type: 'avr:count', count: 1200 }, { tab: { id: 8 } }, () => {});
const capped = calls.filter((call) => call.api === 'text').pop();
check(results, 'большое число не ломает значок', capped && capped.text === '999', JSON.stringify(capped));

messageListener({ type: 'avr:getStats' }, { tab: { id: 9 } }, () => {});
const before = calls.length;
check(results, 'чужие сообщения игнорируются', calls.length === before);

updatedListener(7, { status: 'loading' });
const reloaded = calls.filter((call) => call.api === 'text').pop();
check(results, 'перезагрузка страницы сбрасывает счётчик',
  reloaded && reloaded.tabId === 7 && reloaded.text === '', JSON.stringify(reloaded));

process.exit(summary(results) === 0 ? 0 : 1);
