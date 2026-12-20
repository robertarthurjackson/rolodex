// Renders docs/icons/icon.svg to the PNG icons with headless Chromium (dev-only helper).
// Usage: PW=/path/to/node_modules/playwright-core CHROME=/path/to/chrome node tools/make-icons.mjs
import {createRequire} from 'module';
import {readFileSync} from 'fs';
import {dirname, join} from 'path';
import {fileURLToPath} from 'url';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PW || '/tmp/pw/node_modules/playwright-core');
process.env.CHROME = process.env.CHROME || process.env.HOME + '/chrome-libs/chrome';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'icons');
const svg = readFileSync(join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch({executablePath: process.env.CHROME, args: ['--no-sandbox']});
const page = await browser.newPage();
for (const [name, n, pad, bg] of [['icon-192.png', 192, 0, ''], ['icon-512.png', 512, 0, ''], ['apple-touch-icon.png', 180, 0, '#fff4ec'], ['maskable-512.png', 512, 0.12, '#fff4ec']]) {
  await page.setViewportSize({width: n, height: n});
  // apple and maskable icons get a full-bleed background (the platform rounds the corners itself)
  const inner = bg ? svg.replace(/rx="112"/g, 'rx="0"') : svg;
  await page.setContent(`<html><body style="margin:0;background:${bg || 'transparent'}"><div style="width:${n}px;height:${n}px;padding:${n * pad}px;box-sizing:border-box">${inner.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
  await page.screenshot({path: join(dir, name), omitBackground: !bg});
}
await browser.close();
console.log('icons written to', dir);
