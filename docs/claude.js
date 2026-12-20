/* Optional Claude helper. Calls the Anthropic Messages API straight from the browser with the
 * visitor's own key (kept in localStorage). Nothing goes anywhere else. */
(function () {
const URL_ = 'https://api.anthropic.com/v1/messages';
const MODELS = ['claude-sonnet-5-5', 'claude-haiku-4-5-20251001'];

const key = () => localStorage.getItem('rolodex.apiKey') || '';
const model = () => { const m = localStorage.getItem('rolodex.model'); return MODELS.includes(m) ? m : MODELS[0]; };

const RULES = `You help someone keep what they read on index cards so they can draw on it later.
Rules:
- Only state things you are confident are true. If unsure, leave a field empty and say so in "notes".
- Never invent quotations. Put ideas in your own words (kind "idea"). Use kind "quote" only for a famous, well-documented line, copied exactly, and name the translation if any.
- "tab" is a 1-3 word label someone could spot as cards flip past (the subject, or the author of a quote).
- "tags" are 1-3 short lowercase topics.
- Keep "text" under 60 words; vivid and specific beats vague.
- Reply with JSON only, no prose and no code fences.`;

async function call(system, user, maxTokens) {
  if (!key()) throw new Error('No API key yet. Add one in Settings.');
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
      body: JSON.stringify({model: model(), max_tokens: maxTokens || 4000, system, messages: [{role: 'user', content: user}]})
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
function parseJSON(t) {
  t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch (e) { /* try the outermost braces */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { /* fall through */ } }
  throw new Error('Claude did not return readable cards. Try again.');
}
const str = v => typeof v === 'string' ? v.trim() : v == null ? '' : String(v);
function clean(c) {
  return {
    kind: c.kind === 'quote' ? 'quote' : 'idea',
    text: str(c.text), author: str(c.author), source: str(c.source), details: str(c.details),
    tab: str(c.tab).slice(0, 28), part: str(c.part),
    pos: typeof c.pos === 'number' && isFinite(c.pos) ? c.pos : null,
    tags: (Array.isArray(c.tags) ? c.tags : str(c.tags).split(',')).map(t => str(t).toLowerCase()).filter(Boolean).slice(0, 4),
    notes: str(c.notes)
  };
}

// "Give me 10 key ideas from <book>" -> {wheel, cards:[...]}
async function drafts(request) {
  const sys = RULES + `
Return {"wheel": "<short name for a wheel to keep these on, e.g. the book title>", "cards": [ {"kind","text","author","source","details","tab","tags","part","pos","notes"} ]}.
For cards from one book: "source" is the book title with author ("Walden, by Henry David Thoreau"), "part" is the chapter or part name, "pos" is a number giving the order in the book. For loose topics leave part empty and pos null.
Give at most 15 cards.`;
  const out = await call(sys, request, 6000);
  const cards = (Array.isArray(out) ? out : out.cards || []).map(clean).filter(c => c.text);
  if (!cards.length) throw new Error('Claude returned no cards. Try rewording.');
  return {wheel: str(out.wheel), cards};
}

// Half-remembered idea -> the same card with the gaps filled
async function fill(card) {
  const sys = RULES + `
The user half-remembers something. Identify it if you can: the book or source, the author, and a clean restatement.
Return {"found": true|false, "kind", "text", "author", "source", "details", "tab", "tags", "notes"}.
"text": for an idea, a clear restatement; for a quote, return the user's wording unchanged unless you are sure of the exact original (then say so in notes).
"notes": one or two sentences on what you identified and how sure you are. If you cannot identify it, set found false and explain.`;
  const out = await call(sys, 'Half-remembered card:\n' + JSON.stringify({kind: card.kind, text: card.text, author: card.author, source: card.source, details: card.details}), 1500);
  return Object.assign(clean(out), {found: out.found !== false});
}

window.Claude = {drafts, fill, key, model, MODELS, parseJSON};
})();
