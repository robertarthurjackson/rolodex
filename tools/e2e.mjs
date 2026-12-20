// End-to-end check in headless Chromium. Dev-only; the app itself needs no tooling.
//   python3 -m http.server 8111 --directory docs     (in another terminal)
//   node tools/e2e.mjs [http://127.0.0.1:8111/] [/tmp/rolodex-public-shots]
// Needs playwright-core (PW=path) and a Chromium (CHROME=path). The Claude API is mocked: no real calls.
import {createRequire} from 'module';
import {mkdirSync, readFileSync, writeFileSync} from 'fs';
const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PW || '/tmp/pw/node_modules/playwright-core');
const URL = process.argv[2] || 'http://127.0.0.1:8111/';
const SHOTS = process.argv[3] || '/tmp/rolodex-public-shots2';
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
const S = 'Sapiens, by Yuval Noah Harari', YNH = 'Yuval Noah Harari';
const HL = {wheel: 'Sapiens', cards: [
  {kind: 'idea', text: 'Gossip may have been the glue of early human groups: language let us track who could be trusted, so bands could grow to about 150.', author: YNH, source: S, tab: 'Gossip', tags: ['language'], part: 'Part 1: The Cognitive Revolution', pos: 1},
  {kind: 'idea', text: 'Our big advantage is believing shared fictions (gods, nations, money, companies), which lets millions of strangers cooperate.', author: YNH, source: S, tab: 'Shared fictions', tags: ['myth'], part: 'Part 1: The Cognitive Revolution', pos: 2},
  {kind: 'idea', text: 'Wheat domesticated us as much as we domesticated it: farmers worked harder, ate worse and lived shorter lives than foragers.', author: YNH, source: S, tab: 'Wheat trap', tags: ['farming'], part: 'Part 2: The Agricultural Revolution', pos: 3},
  {kind: 'idea', text: 'Money is the most universal trust system ever devised; even people who share no god or king will accept the same coin.', author: YNH, source: S, tab: 'Money', tags: ['money'], part: 'Part 3: The Unification of Humankind', pos: 4},
  {kind: 'idea', text: 'Modern science began with admitting ignorance: old maps left nothing blank, while new ones showed empty spaces to be explored.', author: YNH, source: S, tab: 'Blank maps', tags: ['science'], part: 'Part 4: The Scientific Revolution', pos: 5}
]};
const HL_SHUFFLED = Object.assign({}, HL, {cards: [HL.cards[3], HL.cards[0], HL.cards[4], HL.cards[1], HL.cards[2]]});
// what someone copies out of claude.ai: prose, a fenced block, more prose
const REPLY = 'Here are five highlights from *Sapiens*, in book order:\n\n```json\n' + JSON.stringify(HL_SHUFFLED, null, 2) + '\n```\n\nWant more from Part 4? Just ask.';
const GUESS = {wheel: 'Sapiens', cards: [
  {kind: 'idea', text: 'Harari argues the Agricultural Revolution was history’s biggest fraud: more food, but more toil and a worse diet for most.', author: YNH, source: S, tab: 'Biggest fraud', part: 'Part 2', pos: 1, guess: true, notes: 'Fairly sure: this is the "history’s biggest fraud" chapter in Part 2.'},
  {kind: 'idea', text: 'The luxury trap: each small comfort created new obligations, until there was no way back to foraging.', author: YNH, source: S, tab: 'Luxury trap', part: 'Part 2', pos: 2, guess: true, notes: 'Less sure: you may mean this passage instead.'}
]};

async function newPage(opts = {}) {
  const sr = opts.noSR ? false : true; delete opts.noSR;
  const ctx = await browser.newContext(Object.assign({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true}, opts));
  await ctx.addInitScript(sr => {
    window.__opened = [];
    window.open = (u) => { window.__opened.push(u); return {}; };       // no real trip to claude.ai in tests
    window.__clip = ''; window.__clipDenied = false;
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async t => { window.__clip = t; },
      readText: async () => { if (window.__clipDenied) throw new DOMException('denied', 'NotAllowedError'); return window.__clip; }
    }});
    delete window.SpeechRecognition; delete window.webkitSpeechRecognition;
    if (!sr) return;
    window.__sr = {starts: 0, stops: 0};
    const res = list => { const r = list.map(([t, fin]) => Object.assign([{transcript: t, confidence: .9}], {isFinal: fin})); return {results: r, resultIndex: 0}; };
    window.webkitSpeechRecognition = class {
      start() {
        window.__sr.starts++;
        const steps = [[150, [['the best way', false]]], [450, [['the best way to remember a book', true], [' is to', false]]],
          [800, [['the best way to remember a book', true], [' is to write down three things', true]]]];
        this.t = steps.map(([ms, l]) => setTimeout(() => this.onresult && this.onresult(res(l)), ms));
      }
      stop() { window.__sr.stops++; this.t.forEach(clearTimeout); setTimeout(() => this.onend && this.onend(), 20); }
      abort() { this.stop(); }
    };
  }, sr);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('dialog', d => d.accept());
  await ctx.route('https://api.anthropic.com/**', async route => {
    const req = route.request(), body = JSON.parse(req.postData() || '{}');
    apiCalls.push({headers: req.headers(), body});
    const msg = JSON.stringify(body.messages), fill = /Half-remembered/.test(msg), hl = /wants highlights/.test(body.system || '');
    const out = fill ? FILL : hl && /Sapiens/.test(msg) ? HL : DRAFTS;
    await route.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'},
      body: JSON.stringify({content: [{type: 'text', text: JSON.stringify(out)}]})});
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

console.log('mic (stubbed SpeechRecognition)');
await page.click('#add'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(600);
await page.fill('[name=text]', '');
ok(await page.locator('#l-text .mic').count() === 1, 'mic button on the main text field');
ok(/keyboard/.test(await page.locator('#micNote').innerText()), 'note mentions the keyboard mic key');
await page.click('#l-text .mic'); await page.waitForTimeout(250);
ok(await page.locator('#l-text .mic.rec').count() === 1 && await page.locator('#l-text .micwrap.recording').count() === 1, 'tap: recording state');
ok(await page.inputValue('[name=text]') === 'The best way', `live interim transcript (${await page.inputValue('[name=text]')})`);
await page.waitForTimeout(900);
await page.screenshot({path: `${SHOTS}/05-mic-recording-light.png`});
ok(await page.inputValue('[name=text]') === 'The best way to remember a book is to write down three things', 'final transcript in the field');
await page.click('#l-text .mic'); await page.waitForTimeout(200);
ok(await page.locator('#l-text .mic.rec').count() === 0 && await page.evaluate(() => window.__sr.stops) === 1, 'tap again: stops');
await page.fill('[name=text]', 'Already typed.');
await page.click('#l-text .mic'); await page.waitForTimeout(900);
ok(await page.inputValue('[name=text]') === 'Already typed. the best way to remember a book is to write down three things', 'dictation appends to what is typed');
await page.click('#cancel'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__sr.stops) === 2, 'closing the form stops the mic');

console.log('Claude without a key: Ask in Claude, paste the answer back');
await page.click('#askBtn'); await page.waitForSelector('#ask[open]'); await page.waitForTimeout(600);
ok(await page.locator('#bookForm').isVisible(), 'Ask opens on "Highlights from a book"');
ok(await page.locator('#askGoL').innerText() === 'Open Claude', 'no key: the button is Open Claude');
ok(await page.locator('#hlTitle + .mic, #bookForm .micwrap .mic').count() === 2, 'mic on the book title and "what are you after"');
await page.fill('#hlTitle', 'Sapiens');
await page.screenshot({path: `${SHOTS}/06-highlights-form-light.png`});
await page.click('#askGo'); await page.waitForSelector('#handoff:not([hidden])'); await page.waitForTimeout(300);
let opened = await page.evaluate(() => window.__opened);
const q = opened.length && new globalThis.URL(opened[0]).searchParams.get('q');
ok(opened.length === 1 && opened[0].startsWith('https://claude.ai/new?q='), 'opens claude.ai/new?q=...');
ok(q && /Book: Sapiens/.test(q) && /```json/.test(q) && /in book order/i.test(q) && /up to 15/.test(q), 'prefilled prompt asks for 15 highlights in book order as a JSON block');
ok(await page.evaluate(() => window.__clip) === q, 'the same request is on the clipboard as a backup');
await page.screenshot({path: `${SHOTS}/07-handoff-light.png`});
await page.click('#pasteBtn'); await page.waitForTimeout(200);
ok(/still the request/.test(await page.locator('#askErr').innerText()), 'pasting the request itself explains what to copy');
await page.evaluate(t => { window.__clip = t; }, REPLY);
await page.click('#pasteBtn'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(300);
ok(await page.locator('.draft').count() === 5, 'Claude-style reply (prose + fence) becomes 5 drafts');
ok(await page.inputValue('#dWheel') === 'Sapiens', 'wheel is named after the book');
await page.screenshot({path: `${SHOTS}/08-drafts-from-paste-light.png`});
await page.click('#dsave'); await settle(page);
let sap = await page.evaluate(() => window.__rolodex.wheel.list.map(c => ({pos: c.pos, part: c.part, kind: c.kind, claude: c.claude, wheel: c.wheel})));
ok(sap.length === 5 && sap.every(c => c.wheel === 'Sapiens' && c.claude && c.kind === 'idea'), 'saved on the Sapiens wheel as unverified ideas');
ok(sap.map(c => c.pos).join() === '1,2,3,4,5', 'cards in book order');
ok((await page.evaluate(() => window.__rolodex.wheel.front().pos)) === 1, 'lands on the first highlight');
ok(await page.locator('#tabs button').count() === 5, 'a tab per part (4 parts + All)');
ok(await page.evaluate(() => localStorage.getItem('rolodex.handoff')) === 'null', 'pending request cleared');
await page.screenshot({path: `${SHOTS}/09-sapiens-wheel-light.png`});

console.log('paste fallback + free-form "pull the highlights from"');
await page.click('#askBtn'); await page.waitForSelector('#ask[open]'); await page.waitForTimeout(500);
await page.check('[name=askMode][value=ask]', {force: true});
await page.fill('#askQ', 'pull the highlights from Sapiens');
await page.click('#askGo'); await page.waitForSelector('#handoff:not([hidden])');
opened = await page.evaluate(() => window.__opened);
const q2 = new globalThis.URL(opened[opened.length - 1]).searchParams.get('q');
ok(/wants highlights from "Sapiens"/.test(q2) && /Book: Sapiens/.test(q2), 'free-form "pull the highlights from Sapiens" uses the highlights request');
ok(/Highlights from Sapiens/.test(await page.locator('#hoTitle').innerText()), 'handoff names the book');
await page.evaluate(() => { window.__clipDenied = true; });
await page.click('#pasteBtn'); await page.waitForTimeout(200);
ok(await page.locator('#pasteBox').isVisible(), 'clipboard blocked: textarea fallback appears');
await page.fill('#pasteTA', 'Sure!\n' + JSON.stringify(HL) + '\nEnjoy.');
await page.click('#pasteUse'); await page.waitForSelector('#drafts:not([hidden])');
ok(await page.locator('.draft').count() === 5, 'pasted-by-hand reply (no fence) parsed');
await page.click('#dback'); await page.waitForTimeout(200);
await page.evaluate(() => { window.__clipDenied = false; });

console.log('loose memory: "what are you after?"');
await page.check('[name=askMode][value=book]', {force: true});
await page.fill('#hlTitle', 'Sapiens');
await page.fill('#hlWant', 'the bit where farming was a bad deal, I think mid-book');
await page.click('#askGo'); await page.waitForSelector('#handoff:not([hidden])');
opened = await page.evaluate(() => window.__opened);
const q3 = new globalThis.URL(opened[opened.length - 1]).searchParams.get('q');
ok(/The reader added: "the bit where farming/.test(q3) && /"guess": true/.test(q3) && /how confident/.test(q3), 'steering text, guesses and confidence asked for in the prompt');
await page.evaluate(t => { window.__clip = t; }, '```json\n' + JSON.stringify(GUESS) + '\n```');
await page.click('#pasteBtn'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(300);
ok(await page.locator('.dguess').count() === 2 && await page.locator('.draft.keep').count() === 0, 'candidate guesses shown, flagged, none pre-ticked');
await page.screenshot({path: `${SHOTS}/10-guesses-light.png`});
await page.click('.draft >> nth=0'); await page.click('#dsave'); await settle(page);
const g = await page.evaluate(() => window.__rolodex.wheel.front());
ok(g && /guess/.test(g.inferred) && /Fairly sure/.test(g.inferred), 'confidence note kept in the unverified notes');

console.log('Claude with a key: Automatic mode (stubbed API)');
await page.click('#settingsBtn'); await page.waitForSelector('#settings[open]'); await page.waitForTimeout(500);
ok(await page.locator('#advKey').evaluate(d => !d.open), 'API key tucked under "Automatic mode (advanced)"');
await page.screenshot({path: `${SHOTS}/11-settings-light.png`});
await page.click('#advKey summary');
await page.fill('#apiKey', 'sk-ant-test-0000'); await page.click('#keySave');
ok(await page.evaluate(() => localStorage.getItem('rolodex.apiKey')) === 'sk-ant-test-0000', 'key stored in this browser only');
ok(await page.locator('#keyState').innerText() === 'ON' || await page.locator('#keyState').innerText() === 'On', 'Automatic mode shows On');
await page.click('#setClose'); await page.waitForTimeout(400);
await page.click('#askBtn'); await page.waitForSelector('#ask[open]'); await page.waitForTimeout(500);
ok(await page.locator('#askGoL').innerText() === 'Find highlights' && await page.locator('#askAlt').isVisible(), 'with a key: one-tap button, Claude app still offered');
await page.fill('#hlTitle', 'Sapiens'); await page.fill('#hlWant', '');
await page.click('#hlN label:has(input[value="5"])');
await page.click('#askGo'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(300);
let hcall = apiCalls[apiCalls.length - 1];
ok(hcall && /wants highlights/.test(hcall.body.system) && /How many: up to 5/.test(hcall.body.messages[0].content), 'API highlights request (5 chosen)');
ok(await page.locator('.draft').count() === 5, 'API highlights become drafts');
await page.click('#dback'); await page.waitForTimeout(200);
await page.check('[name=askMode][value=ask]', {force: true});
await page.click('#presets button >> nth=1');
await page.fill('#askQ', 'Give me 8 surprising tidbits about Walden Pond');
await page.click('#askGo'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(400);
ok(await page.locator('.draft').count() === 3, 'three draft cards to review');
const call = apiCalls[apiCalls.length - 1];
ok(call && call.headers['anthropic-dangerous-direct-browser-access'] === 'true' && call.headers['x-api-key'] === 'sk-ant-test-0000', 'direct browser call with the user key');
ok(call && call.body.model === 'claude-sonnet-5-5', 'default model claude-sonnet-5-5');
await page.click('.draft >> nth=2'); await page.waitForTimeout(200);
ok(await page.locator('.draft.keep').count() === 2, 'tapping a draft discards it');
await page.screenshot({path: `${SHOTS}/12-ask-drafts-light.png`});
await page.click('#dsave'); await settle(page);
cs = await page.evaluate(() => window.__rolodex.cards.filter(c => c.wheel === 'Walden'));
ok(cs.length === 2 && cs.every(c => c.claude && c.kind === 'idea'), 'kept drafts saved as unverified ideas (never as verbatim quotes)');
ok(cs.some(c => c.pos != null), 'book drafts keep book order (part/pos)');
ok(await page.locator('.card.front .bdg.ai').count() === 1, 'From Claude badge on the card');
await tapFront(page);
ok(/From Claude/.test(await page.locator('#vcard .aibadge').innerText()), 'reader says "From Claude - unverified"');
await page.screenshot({path: `${SHOTS}/13-claude-card-light.png`});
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
await page.screenshot({path: `${SHOTS}/14-fill-in-light.png`});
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
await page.screenshot({path: `${SHOTS}/20-home-dark.png`});
await tapFront(page);
await page.screenshot({path: `${SHOTS}/21-reader-dark.png`});
await page.click('#vclose'); await page.waitForTimeout(400);
await page.click('#askBtn'); await page.waitForTimeout(700);
await page.fill('#hlTitle', 'Sapiens');
await page.screenshot({path: `${SHOTS}/22-ask-dark.png`});
await page.click('#hlWant'); await page.click('#bookForm .ta .mic'); await page.waitForTimeout(900);
ok(await page.locator('#bookForm .micwrap.recording').count() === 1, 'mic works in "what are you after" too');
await page.screenshot({path: `${SHOTS}/23-ask-mic-dark.png`});
await page.click('#bookForm .ta .mic'); await page.fill('#hlWant', '');
await page.click('#askGo'); await page.waitForSelector('#handoff:not([hidden])'); await page.waitForTimeout(300);
await page.screenshot({path: `${SHOTS}/24-handoff-dark.png`});
await page.evaluate(t => { window.__clip = t; }, REPLY);
await page.click('#pasteBtn'); await page.waitForSelector('#drafts:not([hidden])'); await page.waitForTimeout(300);
await page.screenshot({path: `${SHOTS}/25-drafts-dark.png`});
await page.click('#dsave'); await page.waitForTimeout(1200);
await page.screenshot({path: `${SHOTS}/26-sapiens-wheel-dark.png`});
await page.click('#add'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(500);
await page.click('#l-text .mic'); await page.waitForTimeout(900);
await page.screenshot({path: `${SHOTS}/27-mic-recording-dark.png`});
await page.click('#cancel'); await page.waitForTimeout(400);
await page.click('#settingsBtn'); await page.waitForTimeout(600);
await page.screenshot({path: `${SHOTS}/28-settings-dark.png`});
await page.click('#setClose'); await page.waitForTimeout(400);
for (let k = 0; k < 5; k++) {                                // delete the Sapiens cards through the UI
  await tapFront(page); await page.click('#vedit'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(300);
  await page.click('#del'); await page.waitForTimeout(500);
}
await page.click('#wheels button[data-w="Example"]'); await page.waitForTimeout(600);
await page.click('#clearEx2'); await page.waitForTimeout(900);
ok(await page.locator('#empty').isVisible(), 'empty state after clearing examples');
await page.screenshot({path: `${SHOTS}/29-empty-dark.png`});
await ctx.close();

console.log('reduced motion');
({ctx, page} = await newPage({colorScheme: 'light', reducedMotion: 'reduce'}));
await page.goto(URL); await page.waitForTimeout(1200);
ok(await page.evaluate(() => getComputedStyle(document.querySelector('#rig')).transform === 'none'), 'no squash and stretch with reduced motion');
await ctx.close();

console.log('no speech recognition');
({ctx, page} = await newPage({colorScheme: 'light', noSR: true}));
await page.goto(URL); await page.waitForTimeout(1200);
await page.click('#add'); await page.waitForSelector('#dlg[open]'); await page.waitForTimeout(400);
ok(await page.locator('.mic').count() === 0, 'no mic button where the browser cannot listen');
ok(/keyboard/.test(await page.locator('#micNote').innerText()), 'still points to the keyboard mic key');
await page.screenshot({path: `${SHOTS}/15-add-no-mic-light.png`});
await ctx.close();

console.log('wide screen');
({ctx, page} = await newPage({colorScheme: 'light', viewport: {width: 1280, height: 860}, isMobile: false, hasTouch: false, deviceScaleFactor: 1}));
await page.goto(URL); await page.waitForTimeout(2500);
await page.screenshot({path: `${SHOTS}/30-desktop-light.png`});
await ctx.close();

await browser.close();
const real = errors.filter(e => !/Failed to load resource.*(favicon)/.test(e));
ok(real.length === 0, 'no console errors' + (real.length ? ': ' + real.join(' | ') : ''));
console.log(`\n${passes} passed, ${fails} failed. Screenshots in ${SHOTS}`);
process.exit(fails ? 1 : 0);
