// End-to-end check in headless Chromium. Dev-only; the app itself needs no tooling.
//   python3 -m http.server 8111 --directory docs     (in another terminal)
//   node tools/e2e.mjs [http://127.0.0.1:8111/] [/tmp/rolodex-public-shots]
// Needs playwright-core (PW=path) and a Chromium (CHROME=path). The Claude API is mocked: no real calls.
import {createRequire} from 'module';
import {mkdirSync, readFileSync, writeFileSync} from 'fs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PW || '/tmp/pw/node_modules/playwright-core');
const URL = process.argv[2] || 'http://127.0.0.1:8111/';
const SHOTS = process.argv[3] || '/tmp/rolodex-public-shots';
mkdirSync(SHOTS, {recursive: true});
const browser = await chromium.launch({executablePath: process.env.CHROME || process.env.HOME + '/chrome-libs/chrome', args: ['--no-sandbox']});
let fails = 0, passes = 0;
const ok = (cond, msg) => { if (cond) { passes++; console.log('  ok   ' + msg); } else { fails++; console.log('  FAIL ' + msg); } };
const errors = [];
const apiCalls = [];

const DRAFTS = {wheel: 'Walden', cards: [
  {kind: 'idea', text: 'Thoreau counted the cost of living simply and found he needed to work only about six weeks a year.', author: 'Henry David Thoreau', source: 'Walden, by Henry David Thoreau', tab: 'Six weeks', tags: ['simplicity'], part: 'Economy', pos: 1, notes: 'From the chapter Economy.'},
  {kind: 'quote', text: 'Simplify, simplify.', author: 'Henry David Thoreau', source: 'Walden, by Henry David Thoreau', tab: 'Simplify', tags: ['simplicity'], part: 'Where I Lived', pos: 2},
  {kind: 'idea', text: 'He watched a war between red and black ants on his woodpile and described it like a Homeric battle.', source: 'Walden, by Henry David Thoreau', tab: 'Ant war', tags: ['nature'], part: 'Brute Neighbors', pos: 3}
]};
const FILL = {found: true, kind: 'idea', text: 'Dividing work into small steps multiplies output.', author: 'Adam Smith', source: 'The Wealth of Nations, by Adam Smith', tab: 'Division of labour', tags: ['economics'], notes: 'This is the pin factory example from Book 1.'};

async function newPage(opts = {}) {
  const ctx = await browser.newContext(Object.assign({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true}, opts));
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('dialog', d => d.accept());
  await ctx.route('https://api.anthropic.com/**', async route => {
    const req = route.request(), body = JSON.parse(req.postData() || '{}');
    apiCalls.push({headers: req.headers(), body});
    const fill = /Half-remembered/.test(JSON.stringify(body.messages));
    await route.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'},
      body: JSON.stringify({content: [{type: 'text', text: JSON.stringify(fill ? FILL : DRAFTS)}]})});
  });
  return {ctx, page};
}
const cards = page => page.evaluate(() => window.__rolodex.cards.map(c => ({id: c.id, wheel: c.wheel, text: c.text, example: c.example, claude: c.claude, citation: c.citation, checked: c.checked})));
const front = page => page.evaluate(() => { const c = window.__rolodex.wheel.front(); return c && {id: c.id, text: c.text, wheel: c.wheel}; });
const settle = page => page.waitForTimeout(700);
async function tapFront(page) {
  const box = await page.locator('.card.front').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForSelector('#view[open]'); await page.waitForTimeout(700);
}

// ---------------------------------------------------------------- light run: the whole flow
console.log('first run');
let {ctx, page} = await newPage({colorScheme: 'light'});
await page.goto(URL); await page.waitForTimeout(2500);
let cs = await cards(page);
ok(cs.length >= 15 && cs.every(c => c.example && c.wheel === 'Example'), `example wheel seeded (${cs.length} cards)`);
ok(await page.locator('#exampleNote').isVisible(), 'example note with Clear button shows');
ok(await page.locator('#hint').isVisible(), 'onboarding hint shows on first run');
ok(await page.locator('.card').count() <= 14, `DOM card count limited (${await page.locator('.card').count()})`);
await page.screenshot({path: `${SHOTS}/01-home-light.png`});

console.log('spin');
const before = await page.evaluate(() => window.__rolodex.wheel.pos);
await page.mouse.move(195, 420); await page.mouse.down(); await page.mouse.move(195, 360, {steps: 6}); await page.mouse.move(195, 300, {steps: 6}); await page.mouse.up();
await page.waitForTimeout(1400);
const after = await page.evaluate(() => window.__rolodex.wheel.pos);
ok(after !== before && Number.isInteger(after), `drag spins and snaps to a card (${before} -> ${after})`);
await page.waitForTimeout(500);
ok(await page.locator('#hint').isHidden(), 'hint goes away after first spin');

console.log('read');
await tapFront(page);
ok(await page.locator('#view[open] .paper .body').isVisible(), 'tap front card opens the reader');
await page.screenshot({path: `${SHOTS}/02-reader-light.png`});
await page.click('#vclose'); await page.waitForTimeout(400);

console.log('add');
await page.click('#add'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(600);
await page.fill('[name=text]', 'The best way to remember a book is to write down three things from it the day you finish.');
await page.check('[name=kind][value=idea]', {force: true});
await page.fill('[name=source]', 'My reading notes');
await page.fill('[name=wheel]', 'Reading');
await page.fill('[name=tags]', 'memory, habits');
await page.screenshot({path: `${SHOTS}/03-add-light.png`});
await page.click('#f button[type=submit]'); await settle(page);
cs = await cards(page);
const mine = cs.find(c => c.wheel === 'Reading');
ok(cs.length === 17 && mine, 'card added on a new wheel "Reading"');
ok((await front(page))?.id === mine?.id, 'new card is at the front');
ok(await page.locator('#wheels button').count() === 2, 'switcher lists two wheels');

console.log('fast capture');
await page.click('#add'); await page.waitForSelector('#dlg[open]');
ok(await page.inputValue('[name=source]') === 'My reading notes' && await page.inputValue('[name=wheel]') === 'Reading', 'next card remembers the last book and wheel');
await page.click('#cancel'); await page.waitForTimeout(400);

console.log('edit');
await tapFront(page);
await page.click('#vedit'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(500);
await page.fill('[name=text]', 'Write down three things from a book the day you finish it.');
await page.fill('[name=citation]', 'https://example.org/notes p. 3');
await page.click('#f button[type=submit]'); await settle(page);
cs = await cards(page);
ok(cs.find(c => c.id === mine.id).text.startsWith('Write down three'), 'edit saved');
ok(await page.locator('.card.front .bdg.cited').count() === 1, 'citation shows a Cited badge on the card');

console.log('wheel switch + tabs');
await page.click('#wheels button[data-w="Example"]'); await settle(page);
ok((await front(page)).wheel === 'Example', 'switching wheel shows Example cards');
const tabCount = await page.locator('#tabs button').count();
ok(tabCount > 3, `filter tabs per book (${tabCount - 1})`);
await page.click('#tabs button[data-t="Walden"]'); await settle(page);
const vis = await page.evaluate(() => window.__rolodex.wheel.list.map(c => c.source));
ok(vis.length === 2 && vis.every(s => s.startsWith('Walden')), 'Walden tab filters to its 2 cards');
await page.click('#tabs button[data-t="all"]'); await settle(page);

console.log('search');
await page.fill('#q', 'three things'); await settle(page);
let hits = await page.evaluate(() => window.__rolodex.wheel.list.map(c => c.wheel));
ok(hits.length === 1 && hits[0] === 'Reading', 'search finds a card on another wheel');
await page.fill('#q', 'tortoise'); await settle(page);
hits = await page.evaluate(() => window.__rolodex.wheel.list.length);
ok(hits === 2, `search "tortoise" finds 2 example cards (${hits})`);
ok(await page.locator('#tabs').isHidden(), 'tabs hide while searching');
await page.screenshot({path: `${SHOTS}/04-search-light.png`});
await page.fill('#q', ''); await settle(page);

console.log('export / import');
await page.click('#settingsBtn'); await page.waitForSelector('#settings[open]');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#exportBtn')]);
const exportPath = '/tmp/rolodex-e2e-export.json'; await dl.saveAs(exportPath);
const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
ok(exported.app === 'rolodex' && exported.cards.length === 17, 'export has all 17 cards');
await page.setInputFiles('#importFile', exportPath); await page.waitForTimeout(500);
ok((await cards(page)).length === 17, 'importing the same backup skips duplicates');
writeFileSync('/tmp/rolodex-e2e-import.json', JSON.stringify([{kind: 'quote', text: 'Imported line', author: 'Someone', wheel: 'Imported'}]));
await page.setInputFiles('#importFile', '/tmp/rolodex-e2e-import.json'); await page.waitForTimeout(500);
ok((await cards(page)).some(c => c.wheel === 'Imported'), 'importing a plain JSON list adds its cards');
await page.click('#setClose'); await page.waitForTimeout(400);

console.log('delete');
await page.click('#wheels button[data-w="Imported"]'); await settle(page);
await tapFront(page); await page.click('#vedit'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(400);
await page.click('#del'); await settle(page);
ok(!(await cards(page)).some(c => c.wheel === 'Imported'), 'card deleted (and its empty wheel is gone)');

console.log('Claude (mocked)');
await page.click('#askBtn'); await page.waitForSelector('#ask[open]');
ok(await page.locator('#askNoKey').isVisible(), 'Ask Claude without a key points to Settings');
await page.click('#askToSettings'); await page.waitForSelector('#settings[open]');
await page.fill('#apiKey', 'sk-ant-test-0000'); await page.click('#keySave');
ok(await page.evaluate(() => localStorage.getItem('rolodex.apiKey')) === 'sk-ant-test-0000', 'key stored in this browser only');
await page.screenshot({path: `${SHOTS}/05-settings-light.png`});
await page.click('#setClose'); await page.waitForTimeout(400);
await page.click('#askBtn'); await page.waitForSelector('#ask[open]'); await page.waitForTimeout(500);
await page.click('#presets button >> nth=0');
await page.fill('#askQ', 'Give me 10 key ideas from the book Walden');
await page.click('#askGo'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(400);
ok(await page.locator('.draft').count() === 3, 'three draft cards to review');
const call = apiCalls[apiCalls.length - 1];
ok(call && call.headers['anthropic-dangerous-direct-browser-access'] === 'true' && call.headers['x-api-key'] === 'sk-ant-test-0000', 'direct browser call with the user key');
ok(call && call.body.model === 'claude-sonnet-5-5', 'default model claude-sonnet-5-5');
await page.click('.draft >> nth=2'); await page.waitForTimeout(200);
ok(await page.locator('.draft.keep').count() === 2, 'tapping a draft discards it');
await page.screenshot({path: `${SHOTS}/06-ask-claude-light.png`});
await page.click('#dsave'); await settle(page);
cs = await page.evaluate(() => window.__rolodex.cards.filter(c => c.wheel === 'Walden'));
ok(cs.length === 2 && cs.every(c => c.claude && c.kind === 'idea'), 'kept drafts saved as unverified ideas (never as verbatim quotes)');
ok(cs.some(c => c.pos != null), 'book drafts keep book order (part/pos)');
ok(await page.locator('.card.front .bdg.ai').count() === 1, 'From Claude badge on the card');
await tapFront(page);
ok(/From Claude/.test(await page.locator('#vcard .aibadge').innerText()), 'reader says "From Claude - unverified"');
await page.screenshot({path: `${SHOTS}/07-claude-card-light.png`});
await page.click('#vedit'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(400);
await page.check('[name=checked]'); await page.click('#f button[type=submit]'); await settle(page);
ok(await page.locator('.card.front .bdg.ai').count() === 0, 'ticking "I checked this" clears the badge');

console.log('fill in (mocked)');
await page.click('#add'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(400);
await page.check('[name=kind][value=idea]', {force: true});
await page.fill('[name=text]', 'something about pins and a factory');
await page.fill('[name=source]', '');
await page.click('#fillBtn'); await page.waitForSelector('#fillMsg.ai');
ok(await page.inputValue('[name=source]') === 'The Wealth of Nations, by Adam Smith', 'Fill in found the book');
ok(await page.locator('#l-checked').isVisible(), 'filled card offers the "I checked this" box');
await page.screenshot({path: `${SHOTS}/08-fill-in-light.png`});
await page.click('#f button[type=submit]'); await settle(page);
ok((await page.evaluate(() => window.__rolodex.wheel.front())).claude === true, 'filled card is marked From Claude');

console.log('clear examples');
await page.click('#wheels button[data-w="Example"]'); await settle(page);
await page.click('#clearEx2'); await settle(page);
cs = await cards(page);
ok(!cs.some(c => c.example) && cs.length > 0, 'Clear examples removes only the examples');

console.log('offline');
await page.reload(); await page.waitForTimeout(1500);
await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
await ctx.setOffline(true);
await page.reload(); await page.waitForTimeout(1500);
ok((await cards(page)).length === cs.length, 'reloads offline from the service worker with cards intact');
await ctx.setOffline(false);
await ctx.close();

// ---------------------------------------------------------------- dark run + empty state + reduced motion
console.log('dark');
({ctx, page} = await newPage({colorScheme: 'dark'}));
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({path: `${SHOTS}/09-home-dark.png`});
await tapFront(page);
await page.screenshot({path: `${SHOTS}/10-reader-dark.png`});
await page.click('#vclose'); await page.waitForTimeout(400);
await page.click('#askBtn'); await page.waitForTimeout(700);
await page.screenshot({path: `${SHOTS}/11-ask-dark.png`});
await page.click('#askClose'); await page.waitForTimeout(400);
await page.click('#clearEx2'); await page.waitForTimeout(900);
ok(await page.locator('#empty').isVisible(), 'empty state after clearing examples');
await page.screenshot({path: `${SHOTS}/12-empty-dark.png`});
await ctx.close();

console.log('reduced motion');
({ctx, page} = await newPage({colorScheme: 'light', reducedMotion: 'reduce'}));
await page.goto(URL); await page.waitForTimeout(1200);
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#rig')).transform === 'none'), 'no squash and stretch with reduced motion');
await ctx.close();

console.log('wide screen');
({ctx, page} = await newPage({colorScheme: 'light', viewport: {width: 1280, height: 860}, isMobile: false, hasTouch: false, deviceScaleFactor: 1}));
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({path: `${SHOTS}/13-desktop-light.png`});
await ctx.close();

await browser.close();
const real = errors.filter(e => !/Failed to load resource.*(favicon)/.test(e));
ok(real.length === 0, 'no console errors' + (real.length ? ': ' + real.join(' | ') : ''));
console.log(`\n${passes} passed, ${fails} failed. Screenshots in ${SHOTS}`);
process.exit(fails ? 1 : 0);
