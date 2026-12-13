/*
 * Генератор бейджей для README: цвета берутся из логотипа Авито.
 * Запуск: npm run badges (перегенерирует docs/badges/*.svg).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'docs/badges');
const version = JSON.parse(readFileSync(resolve(ROOT, 'manifest.json'), 'utf8')).version;

// Палитра логотипа: зелёный, синий, фиолетовый, красный.
const PALETTE = {
  green: { bg: '#04e061', fg: '#08240f' },
  blue: { bg: '#00aaff', fg: '#041e30' },
  violet: { bg: '#965eeb', fg: '#16072e' },
  red: { bg: '#ff4053', fg: '#2b0509' },
  neutral: { bg: '#e9eff7', fg: '#121722' },
  dark: { bg: '#121722', fg: '#ffffff' },
};

const CHAR = 7.7;
const PAD = 13;

function badge({ text, tone, aria }) {
  const { bg, fg } = PALETTE[tone];
  const width = Math.max(46, Math.round(text.length * CHAR + PAD * 2));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="28" viewBox="0 0 ${width} 28" ` +
    `role="img" aria-label="${aria || text}">\n` +
    `  <rect width="${width}" height="28" rx="7" fill="${bg}"/>\n` +
    `  <text x="${width / 2}" y="19" text-anchor="middle" font-family="'Segoe UI','Helvetica Neue',Arial,sans-serif" ` +
    `font-size="12.5" font-weight="600" fill="${fg}">${text}</text>\n` +
    `</svg>\n`;
  return { width, svg };
}

const badges = [
  ['manifest-v3', { text: 'Manifest V3', tone: 'violet' }],
  ['chrome', { text: 'Chrome', tone: 'green' }],
  ['edge', { text: 'Edge', tone: 'blue' }],
  ['yandex', { text: 'Яндекс Браузер', tone: 'red' }],
  ['version', { text: 'v' + version, tone: 'neutral' }],
  ['license', { text: 'MIT', tone: 'neutral' }],
];

mkdirSync(OUT, { recursive: true });
for (const [name, options] of badges) {
  const { svg } = badge(options);
  writeFileSync(resolve(OUT, `${name}.svg`), svg);
}

// Кнопка скачивания: зелёная плашка с мини-логотипом.
{
  const label = 'Скачать avito-hide-reserved.zip';
  const width = Math.round(label.length * 7.9 + 76);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="44" viewBox="0 0 ${width} 44" role="img" ` +
    `aria-label="Скачать avito-hide-reserved.zip">\n` +
    `  <rect width="${width}" height="44" rx="11" fill="#04e061"/>\n` +
    `  <g transform="translate(15 12)">\n` +
    `    <circle cx="4.5" cy="12.5" r="4.5" fill="#04e061" stroke="#08240f" stroke-width="1.4"/>\n` +
    `    <circle cx="13" cy="14" r="2.7" fill="#04e061" stroke="#08240f" stroke-width="1.3"/>\n` +
    `    <circle cx="6" cy="4.5" r="1.8" fill="#04e061" stroke="#08240f" stroke-width="1.2"/>\n` +
    `    <circle cx="12.5" cy="5.6" r="3.7" fill="#04e061" stroke="#08240f" stroke-width="1.3"/>\n` +
    `  </g>\n` +
    `  <text x="${(width + 34) / 2}" y="27" text-anchor="middle" font-family="'Segoe UI','Helvetica Neue',Arial,sans-serif" ` +
    `font-size="14.5" font-weight="700" fill="#08240f">${label}</text>\n` +
    `</svg>\n`;
  writeFileSync(resolve(OUT, 'download.svg'), svg);
}

console.log(`бейджи обновлены (версия ${version})`);
