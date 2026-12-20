/* Optional Claude helper. Two ways to use it, both with the same prompts:
 *  - No key (the default): build a prompt, open claude.ai with it, and read Claude's reply back from a paste.
 *    Works with anyone's claude.ai account, free or paid.
 *  - Automatic mode: call the Anthropic Messages API straight from the browser with the visitor's own key
 *    (kept in localStorage). Nothing goes anywhere else. */
(function () {
const URL_ = 'https://api.anthropic.com/v1/messages';
const CLAUDE_WEB = 'https://claude.ai/new';
const MODELS = ['claude-sonnet-5-5', 'claude-haiku-4-5-20251001'];
const MARK = '[Rolodex request]';             // lets the app notice when the request itself is pasted back

const key = () => localStorage.getItem('rolodex.apiKey') || '';
const model = () => { const m = localStorage.getItem('rolodex.model'); return MODELS.includes(m) ? m : MODELS[0]; };

const RULES = `You help someone keep what they read on index cards so they can draw on it later.
Rules:
- Only state things you are confident are true. If unsure, leave a field empty and say so in "notes".
- Never invent quotations. Put ideas in your own words (kind "idea"). Use kind "quote" only for a famous, well-documented line, copied exactly, and name the translation if any.
- "tab" is a 1-3 word label someone could spot as cards flip past (the subject, or the author of a quote).
- "tags" are 1-3 short lowercase topics.
- Keep "text" under 60 words; vivid and specific beats vague.`;
const API_OUT = '\nReply with JSON only, no prose and no code fences.';
const WEB_OUT = '\nReply with one ```json code block holding that JSON and nothing else. I will paste it into the app.';

const clampN = n => Math.max(3, Math.min(30, Math.round(+n) || 15));

// ---- the requests ---------------------------------------------------------------------
// Free-form "Give me 10 key ideas from <book>" -> {wheel, cards:[...]}
function askPrompt(request) {
  return {
    system: RULES + `
Return {"wheel": "<short name for a wheel to keep these on, e.g. the book title>", "cards": [ {"kind","text","author","source","details","tab","tags","part","pos","notes"} ]}.
For cards from one book: "source" is the book title with author ("Walden, by Henry David Thoreau"), "part" is the chapter or part name, "pos" is a number giving the order in the book. For loose topics leave part empty and pos null.
Give at most 15 cards.`,
    user: request, max: 6000
  };
}

// Highlights from one book, optionally steered by "what are you after?" (a theme, or a loose memory of a passage).
function highlightsPrompt({title, author, want, n}) {
  n = clampN(n);
  const book = title ? `"${title}"${author ? ' by ' + author : ''}` : '';
  const steer = want ? `
The reader added: "${want}".
- If that is a theme or a flavour (for example "the funny bits" or "anything about money"), give up to ${n} highlights that fit it, still in book order.
- If it is a loose memory of a particular part (a scene, an example, an argument), work out which passage(s) it most likely means. Give the best match as a card, and if you are not sure, up to 3 candidates. Mark each candidate with "guess": true.
- Either way, put one short sentence in "notes" saying how confident you are and why (for example "Fairly sure: this is the Pearl Harbor example in Part 2").` : `
Give the ${n} best: the most memorable, colourful ideas, stories, examples and surprising facts, the bits a reader would retell at dinner. Spread them across the whole book.`;
  return {
    system: RULES + `
The reader wants highlights from ${book || 'a book they describe (work out which book it is from their description)'}.${steer}
Return {"wheel": "<the book's short title>", "cards": [ {"kind": "idea", "text", "author", "source", "details", "tab", "tags", "part", "pos", "notes", "guess"} ]}.
- "text": the idea, story or fact in your own words. Never present it as a verbatim quotation.
- "author": the book's author. "source": "<Title>, by <Author>".
- "part": the chapter or part it comes from, as the book labels it (for example "Ch. 4: The Agricultural Revolution" or "Part 2"). Empty if unsure.
- "pos": 1, 2, 3... in the order these come up in the book.
- "details": optional, one sentence of context.
- Cards must be in book order.
If you do not know the book well enough to be accurate, return {"wheel": "", "cards": [], "notes": "<why>"}.`,
    user: (title ? `Book: ${title}${author ? '\nAuthor: ' + author : ''}` : 'Book: not given, identify it from what I remember.') +
      (want ? `\nWhat I am after: ${want}` : '') + `\nHow many: up to ${n}`,
    max: Math.min(16000, 1200 + n * 420)
  };
}

// "pull the highlights from Sapiens" typed into Ask -> {title, author, n} (null when it is some other request)
function parseHighlightsAsk(q) {
  const m = String(q || '').trim().match(/^(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:pull|get|give me|grab|find|show me|list|share|what are)?\s*(?:out\s+)?(?:me\s+)?(?:the\s+)?(?:(\d{1,2})\s+)?(?:best\s+|key\s+|main\s+|top\s+|big\s+)?(?:highlights?|best bits|takeaways|key ideas|big ideas|main ideas|ideas)\s+(?:from|of|in|out of)\s+(?:the\s+book\s+)?(.+?)[\s.?!]*$/i);
  if (!m) return null;
  let rest = m[2].replace(/\s*,?\s*please$/i, '').trim(), author = '';
  const by = rest.match(/^(.+?)\s*,?\s+by\s+(.+)$/i);
  if (by) { rest = by[1]; author = by[2]; }
  const title = rest.replace(/^["'“‘*_]+|["'”’*_]+$/g, '').trim();
  if (!title) return null;
  return {title, author: author.trim(), n: m[1] ? clampN(m[1]) : null};
}

// ---- Automatic mode: the API ---------------------------------------------------------------
async function call(p) {
  if (!key()) throw new Error('No API key yet. Add one in Settings, or use Ask in Claude.');
  let r;
  try {
    r = await fetch(URL_, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({model: model(), max_tokens: p.max || 4000, system: p.system + API_OUT, messages: [{role: 'user', content: p.user}]})
    });
  } catch (e) { throw new Error('Could not reach Claude. Are you online?'); }
  let body = null;
  try { body = await r.json(); } catch (e) { /* ignore */ }
  if (!r.ok) {
    const msg = body && body.error && body.error.message || ('HTTP ' + r.status);
    if (r.status === 401) throw new Error('The API key was rejected. Check it in Settings.');
    if (r.status === 429) throw new Error('Rate limited or out of credit: ' + msg);
    throw new Error(msg);
  }
  const text = (body.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  return parseJSON(text);
}

// ---- reading JSON out of whatever came back (code fences, prose around it, a cut-off end) ------
function parseJSON(t, failMsg) {
  t = String(t || '');
  const tries = [];
  for (const m of t.matchAll(/```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)```/g)) tries.push(m[1]);
  const open = t.match(/```[a-zA-Z]*[ \t]*\r?\n([\s\S]*)$/);          // an opening fence that never closed
  if (open) tries.push(open[1]);
  tries.push(t);
  const fixes = [s => s, s => s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'"), s => s.replace(/,\s*([}\]])/g, '$1')];
  for (const raw of tries) {
    const s = raw.trim();
    const spans = [s];
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a >= 0 && b > a) spans.push(s.slice(a, b + 1));
    const c = s.indexOf('['), d = s.lastIndexOf(']');
    if (c >= 0 && d > c) spans.push(s.slice(c, d + 1));
    for (const sp of spans) for (let k = 0; k < fixes.length; k++) {
      let x = sp; for (let j = 1; j <= k; j++) x = fixes[j](x);
      try { const v = JSON.parse(x); if (v && typeof v === 'object') return v; } catch (e) { /* next */ }
    }
  }
  throw new Error(failMsg || 'Claude did not return readable cards. Try again.');
}
const str = v => typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
function clean(c) {
  c = c || {};
  return {
    kind: c.kind === 'quote' ? 'quote' : 'idea',
    text: str(c.text), author: str(c.author), source: str(c.source), details: str(c.details),
    tab: str(c.tab).slice(0, 28), part: str(c.part),
    pos: typeof c.pos === 'number' && isFinite(c.pos) ? c.pos : typeof c.pos === 'string' && c.pos.trim() && isFinite(+c.pos) ? +c.pos : null,
    tags: (Array.isArray(c.tags) ? c.tags : str(c.tags).split(',')).map(t => str(t).toLowerCase()).filter(Boolean).slice(0, 4),
    notes: str(c.notes), guess: c.guess === true || c.guess === 'true'
  };
}
function toDrafts(out) {
  const cards = (Array.isArray(out) ? out : out.cards || []).map(clean).filter(c => c.text);
  if (!cards.length) throw new Error(out && out.notes ? 'Claude says: ' + str(out.notes) : 'Claude returned no cards. Try rewording.');
  return {wheel: str(out.wheel), cards};
}

const promptFor = req => req.kind === 'hl' ? highlightsPrompt(req) : askPrompt(req.q);

// Automatic mode: one call, straight to drafts
const run = async req => toDrafts(await call(promptFor(req)));
const drafts = request => run({kind: 'ask', q: request});
const highlights = o => run(Object.assign({kind: 'hl'}, o));

// No-key mode: the text to send in the Claude app, a link that opens Claude with it, and the reply parser
function handoffText(req) {
  const p = promptFor(req);
  return `${MARK} I am saving notes in an app called Rolodex.\n\n${p.system}${WEB_OUT}\n\n---\n${p.user}`;
}
const handoffURL = text => text.length < 7000 ? CLAUDE_WEB + '?q=' + encodeURIComponent(text) : CLAUDE_WEB;
function fromReply(text) {
  const t = String(text || '');
  if (!t.trim()) throw new Error('The clipboard is empty. Copy Claude’s answer first.');
  try { return toDrafts(parseJSON(t, 'Could not find any cards in that. Copy Claude’s whole answer (the copy button under the reply) and try again.')); }
  catch (e) {
    if (t.includes(MARK)) throw new Error('That is still the request, not Claude’s answer. Send it in Claude, then copy Claude’s reply.');
    throw e;
  }
}

// Half-remembered idea -> the same card with the gaps filled (Automatic mode)
async function fill(card) {
  const out = await call({system: RULES + `
The user half-remembers something. Identify it if you can: the book or source, the author, and a clean restatement.
Return {"found": true|false, "kind", "text", "author", "source", "details", "tab", "tags", "notes"}.
"text": for an idea, a clear restatement; for a quote, return the user's wording unchanged unless you are sure of the exact original (then say so in notes).
"notes": one or two sentences on what you identified and how sure you are. If you cannot identify it, set found false and explain.`,
  user: 'Half-remembered card:\n' + JSON.stringify({kind: card.kind, text: card.text, author: card.author, source: card.source, details: card.details}), max: 1500});
  return Object.assign(clean(out), {found: out.found !== false});
}

window.Claude = {drafts, highlights, fill, key, model, MODELS, parseJSON, parseHighlightsAsk, handoffText, handoffURL, fromReply, promptFor};
})();
