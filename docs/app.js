(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const LS = {
  get: (k, d) => { try { const v = localStorage.getItem('rolodex.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set: (k, v) => { try { localStorage.setItem('rolodex.' + k, JSON.stringify(v)); } catch (e) { /* full or blocked */ } }
};
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const AWAY = 5 * 60 * 1000;                       // away this long, then a fresh random card on return
const EXAMPLE = 'Example';

// ---- storage: IndexedDB, with localStorage as the fallback ------------------
const DB = (() => {
  let dbp = null;
  const open = () => dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('rolodex', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const tx = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('kv', mode), s = t.objectStore('kv'), q = fn(s);
    t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error);
  }));
  return {
    async load() {
      try { const v = await tx('readonly', s => s.get('cards')); if (v) return v; } catch (e) { /* fall back */ }
      return LS.get('cards', null);
    },
    async save(cards) {
      try { await tx('readwrite', s => s.put(cards, 'cards')); LS.set('cards', null); localStorage.removeItem('rolodex.cards'); }
      catch (e) { LS.set('cards', cards); }
    }
  };
})();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---- state --------------------------------------------------------------------
let cards = [], query = '', sort = LS.get('sort', 'az');
let cur = LS.get('wheel', EXAMPLE), sels = LS.get('sels', {});
let pendingRandom = true, hiddenAt = 0;
const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const nowISO = () => new Date().toISOString();
const persist = () => { LS.set('changedAt', Date.now()); const p = DB.save(cards); Promise.resolve(p).then(() => nudges()); return p; };
function norm(c) {
  const tags = Array.isArray(c.tags) ? c.tags : String(c.tags || '').split(',');
  const pos = c.pos === '' || c.pos == null || !isFinite(+c.pos) ? null : +c.pos;
  return {
    id: c.id || uid(), kind: c.kind === 'idea' ? 'idea' : 'quote', text: String(c.text || '').trim(),
    author: String(c.author || '').trim(), source: String(c.source || '').trim(), details: String(c.details || '').trim(),
    citation: String(c.citation || '').trim(), inferred: String(c.inferred || '').trim(),
    tags: [...new Set(tags.map(t => String(t).trim().toLowerCase()).filter(Boolean))],
    tab: String(c.tab || '').trim(), wheel: String(c.wheel || '').trim() || 'Cards', part: String(c.part || '').trim(), pos,
    claude: !!c.claude, checked: !!c.checked, example: !!c.example,
    added: c.added || nowISO(), updated: c.updated || c.added || nowISO()
  };
}
const exampleCards = () => (window.ROLODEX_EXAMPLES || []).map((c, i) => norm(Object.assign({}, c, {id: 'ex' + (i + 1), wheel: EXAMPLE, example: true,
  added: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()})));

// ---- labels, colours, wheels, tabs ------------------------------------------------
function label(c) {                    // what the index tab says
  if (c.tab) return c.tab;
  if (c.kind === 'quote' && c.author) return c.author;
  return c.text.split(/\s+/).slice(0, 3).join(' ').replace(/[,.;:!?"]+$/, '');
}
const unverified = c => c.claude && !c.checked && !c.citation;
// candy palette for the index tabs: [background, text]
const PALETTE = [['#ff6b5b', '#fff'], ['#ff9f43', '#fff'], ['#ffc93c', '#4a3000'], ['#2ecc9a', '#fff'], ['#3aa8ff', '#fff'], ['#8b6cff', '#fff'], ['#ff6fb5', '#fff'], ['#16b8c4', '#fff']];
function colour(c) {
  const k = keyOf(c);
  let h = 7; for (const ch of k) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
function bookOf(c) {                    // tabs are the book names; no source means the first tag, else "Loose"
  const s = c.source.replace(/,\s*(by|trans\.?|translated)\s.*$/i, '').replace(/\s*\([^)]*\)\s*$/, '').split(':')[0].trim();
  if (s) return s;
  return c.tags[0] ? c.tags[0][0].toUpperCase() + c.tags[0].slice(1) : 'Loose';
}
let boFor = null, boSet = new Set();
function bookOrder(w) {                 // a wheel is in book order when any card on it has a position
  if (boFor !== cards) { boFor = cards; boSet = new Set(cards.filter(c => c.pos != null).map(c => c.wheel)); }
  return boSet.has(w);
}
const posOf = c => c.pos == null ? Infinity : c.pos;
const byPos = (a, b) => (posOf(a) === posOf(b) ? 0 : posOf(a) < posOf(b) ? -1 : 1) || a.added.localeCompare(b.added);
const keyOf = c => bookOrder(c.wheel) ? (c.part || 'Other') : bookOf(c);
function wheelNames() {
  const n = [...new Set(cards.map(c => c.wheel))];
  return n.sort((a, b) => (a === EXAMPLE) - (b === EXAMPLE) || a.localeCompare(b));
}
const sel = () => sels[cur] || 'all';
function tabList() {
  const n = {};
  cards.filter(c => c.wheel === cur).forEach(c => { const k = keyOf(c); n[k] = (n[k] || 0) + 1; });
  if (bookOrder(cur)) {
    const first = {};
    cards.filter(c => c.wheel === cur).forEach(c => { const k = keyOf(c); first[k] = Math.min(first[k] ?? Infinity, posOf(c)); });
    return Object.entries(n).sort((a, b) => first[a[0]] - first[b[0]] || a[0].localeCompare(b[0]));
  }
  return Object.entries(n).sort((a, b) => a[0].localeCompare(b[0], undefined, {sensitivity: 'base'}));
}
function matches(c, words) {
  const hay = [c.text, c.author, c.source, c.details, c.citation, c.tab, c.wheel, c.part, c.tags.join(' ')].join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}
function visible() {
  const q = query.trim().toLowerCase();
  let v;
  if (q) v = cards.filter(c => matches(c, q.split(/\s+/)));
  else v = cards.filter(c => c.wheel === cur && (sel() === 'all' || keyOf(c) === sel()));
  if (!q && bookOrder(cur)) return v.sort(byPos);
  if (sort === 'new') return v.sort((a, b) => b.added.localeCompare(a.added));
  return v.sort((a, b) => label(a).localeCompare(label(b), undefined, {sensitivity: 'base'}) || a.added.localeCompare(b.added));
}

// ---- feedback: click and haptics ------------------------------------------------
let actx = null;
let touched = false;                              // no sound or buzz until the visitor has interacted
['pointerdown', 'keydown'].forEach(t => addEventListener(t, () => { touched = true; }, {capture: true, passive: true}));
function click(strong) {
  if (!touched) return;
  if (LS.get('sound', true)) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      const t = actx.currentTime, len = strong ? 0.05 : 0.025;
      const buf = actx.createBuffer(1, Math.ceil(actx.sampleRate * len), actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, strong ? 5 : 8);
      const src = actx.createBufferSource(); src.buffer = buf;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = strong ? 1900 : 3200; bp.Q.value = 1.4;
      const g = actx.createGain(); g.gain.setValueAtTime(strong ? 0.35 : 0.12, t);
      src.connect(bp).connect(g).connect(actx.destination); src.start(t);
    } catch (e) { /* no audio */ }
  }
  if (LS.get('haptic', true)) {
    if (navigator.vibrate) navigator.vibrate(strong ? 12 : 4);
    else if (strong) { try { $('#hapticLbl').click(); } catch (e) { /* iOS switch trick only */ } }
  }
}

// ---- the wheel ---------------------------------------------------------------------
function cardHTML(c) {
  const [bg, fg] = colour(c), searching = !!query.trim();
  const badges = (unverified(c) ? '<span class="bdg ai" title="From Claude, unverified"><svg class="ic"><use href="#i-spark"/></svg></span>' : '') +
    (c.citation ? '<span class="bdg cited" title="Cited"><svg class="ic"><use href="#i-check"/></svg></span>' : '');
  return `<div class="tab" style="--c:${bg};--ct:${fg}"><span>${esc(label(c))}</span></div>
    <div class="face"><div class="hd"><span class="kind">${c.kind === 'quote' ? 'Quote' : 'Idea'}</span>${searching ? `<span class="wh">${esc(c.wheel)}</span>` : ''}<span class="sp"></span>${badges}</div>
    <div class="txt">${esc(c.text)}</div>
    ${c.author || c.source ? `<div class="by">${c.author ? (c.kind === 'quote' ? '— ' : '') + esc(c.author) : ''}${c.author && c.source ? ' · ' : ''}${c.source ? `<i>${esc(c.source)}</i>` : ''}</div>` : ''}</div>
    <div class="slots" aria-hidden="true"></div>`;
}
const W = new RolodexWheel($('#stage'), $('#wheel'), $('#rig'), {
  render: cardHTML,
  cardClass: c => c.kind + (unverified(c) ? ' ai' : ''),
  onOpen: c => openView(c),
  onTick: () => click(false),
  onSnap: () => click(true),
  onMove: (i, n) => { $('#pos').textContent = n ? `${i} / ${n}` : ''; }
});

function render(keepId) {
  const names = wheelNames(), searching = !!query.trim();
  if (names.length && !names.includes(cur)) cur = names[0];
  const tl = tabList();
  if (sel() !== 'all' && !tl.some(t => t[0] === sel())) sels[cur] = 'all';
  const hits = searching ? visible() : null;
  $('#wheels').innerHTML = names.map(w => {
    const k = searching ? hits.filter(c => c.wheel === w).length : cards.filter(c => c.wheel === w).length;
    return `<button role="tab" aria-selected="${w === cur && !searching}" data-w="${esc(w)}" class="${w === cur && !searching ? 'on' : ''}${searching && !k ? ' dim' : ''}"><span class="dot"></span><span class="wn">${esc(w)}</span><small>${k}</small></button>`;
  }).join('');
  $('#tabs').hidden = searching || !names.length;
  $('#tabs').innerHTML = `<button data-t="all" class="${sel() === 'all' ? 'on' : ''}">All<small>${tl.reduce((s, t) => s + t[1], 0)}</small></button>` +
    tl.map(([t, k]) => { const [bg] = colour(cards.find(c => c.wheel === cur && keyOf(c) === t)); return `<button data-t="${esc(t)}" class="${t === sel() ? 'on' : ''}" style="--c:${bg}"><i></i>${esc(t)}<small>${k}</small></button>`; }).join('');
  $('#sortL').innerHTML = bookOrder(cur) && !searching ? 'Book' : sort === 'az' ? 'A&ndash;Z' : 'Newest';
  $('#exampleNote').hidden = searching || cur !== EXAMPLE || !cards.some(c => c.example);
  const list = visible();
  $('#empty').hidden = list.length > 0;
  $('#empty .empty-t').textContent = searching ? 'Nothing matches' : 'Keep what you read';
  $('#empty .empty-s').textContent = searching ? 'Try another word, or add it as a new card.' : 'Books fade fast. Put the colourful bits on cards and spin back to them any time.';
  $('#stage').classList.toggle('isempty', !list.length);
  W.setList(list, keepId);
  const on = $('#wheels .on'); if (on) on.scrollIntoView({block: 'nearest', inline: 'nearest'});
}
const saveSel = () => { LS.set('sels', sels); LS.set('wheel', cur); };
function pop(b) { if (reduce() || !b) return; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
$('#tabs').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  sels[cur] = b.dataset.t; saveSel(); render(null);
  pop($(`#tabs button[data-t="${CSS.escape(b.dataset.t)}"]`));
};
$('#wheels').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.w === cur && !query.trim()) return;
  cur = b.dataset.w; query = ''; $('#q').value = ''; saveSel(); render(null);
  pop($(`#wheels button[data-w="${CSS.escape(cur)}"]`));
};
$('#q').oninput = e => { query = e.target.value; render(null); };
$('#sort').onclick = () => {
  if (bookOrder(cur) && !query.trim()) return toast('This wheel keeps book order');
  sort = sort === 'az' ? 'new' : 'az'; LS.set('sort', sort); render(); pop($('#sort'));
};
$('#shuffle').onclick = () => showRandom(true);
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select') || document.querySelector('dialog[open]')) return;
  if (e.key === '/') { e.preventDefault(); $('#q').focus(); return; }
  if (W.key(e)) hideHint();
});

// ---- random card on open -----------------------------------------------------------
function showRandom(fromButton) {
  pendingRandom = false;
  if (!cards.length || document.querySelector('dialog[open]')) return;
  const pool = cards.length > 1 && fromButton ? cards.filter(c => c !== W.front()) : cards;
  const c = pool[Math.floor(Math.random() * pool.length)];
  cur = c.wheel; sels[cur] = 'all'; query = ''; $('#q').value = ''; saveSel();
  render(null);
  const i = W.list.findIndex(x => x.id === c.id);
  if (i >= 0) W.spinOnto(i);
}

// ---- dialogs (sheets) with a springy entrance and exit ---------------------------
function openSheet(d) { d.classList.remove('closing'); if (!d.open) d.showModal(); }
function closeSheet(d) {
  stopMic();
  if (!d.open) return;
  if (reduce()) { d.close(); return; }
  d.classList.add('closing');
  setTimeout(() => { d.classList.remove('closing'); d.close(); }, 190);
}
document.querySelectorAll('dialog').forEach(d => {
  d.addEventListener('click', e => { if (e.target === d) closeSheet(d); });
  d.addEventListener('cancel', e => { e.preventDefault(); closeSheet(d); });
});
let toastT = 0;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  t.classList.remove('show'); void t.offsetWidth; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---- talk instead of type: a mic on the main text fields (Web Speech API) -----------------
// Hidden where the browser has no speech recognition; the keyboard's own dictation key works everywhere.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recEl = null;
document.querySelectorAll('[data-mic]').forEach(el => {
  const wrap = document.createElement('span');
  wrap.className = 'micwrap' + (el.tagName === 'TEXTAREA' ? ' ta' : '');
  el.parentNode.insertBefore(wrap, el); wrap.appendChild(el);
  if (!SR) return;
  wrap.classList.add('hasmic');
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'mic'; b.setAttribute('aria-label', 'Talk instead of typing'); b.setAttribute('aria-pressed', 'false');
  b.innerHTML = '<svg class="ic"><use href="#i-mic"/></svg><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
  b.onclick = e => { e.preventDefault(); toggleMic(el); };
  wrap.appendChild(b);
});
if (SR) $('#micNote').textContent = 'Tap the mic to talk instead of type (tap again to stop). Your keyboard’s mic key works too.';
function micUI(el, on) {
  const wrap = el.closest('.micwrap'), b = wrap && wrap.querySelector('.mic'); if (!b) return;
  wrap.classList.toggle('recording', on); b.classList.toggle('rec', on);
  b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', on ? 'Stop listening' : 'Talk instead of typing');
  if (on) { el.dataset.ph = el.placeholder; el.placeholder = 'Listening…'; } else if (el.dataset.ph != null) { el.placeholder = el.dataset.ph; delete el.dataset.ph; }
  if (el === f.text) {
    $('#micNote').classList.toggle('live', on);
    $('#micNote').textContent = on ? 'Listening. Tap the mic again when you are done.' : 'Tap the mic to talk instead of type (tap again to stop). Your keyboard’s mic key works too.';
  }
}
function stopMic() {
  if (!rec) return;
  const r = rec, el = recEl; rec = recEl = null;
  try { r.stop(); } catch (e) { /* already stopped */ }
  micUI(el, false);
}
function toggleMic(el) {
  if (rec) { const same = recEl === el; stopMic(); if (same) return; }
  const r = new SR();
  r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = el.tagName === 'TEXTAREA'; r.maxAlternatives = 1;
  const v = el.value, base = v && !/\s$/.test(v) ? v + ' ' : v;
  r.onresult = e => {
    let said = '';
    for (let i = 0; i < e.results.length; i++) said += e.results[i][0].transcript;
    said = said.replace(/\s+/g, ' ').trim();
    if (!base.trim() && said) said = said[0].toUpperCase() + said.slice(1);
    el.value = base + said;
    el.dispatchEvent(new Event('input', {bubbles: true}));
    if (el.tagName === 'TEXTAREA') el.scrollTop = el.scrollHeight;
  };
  r.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Microphone is off for this site. Use your keyboard’s mic key instead.');
    else if (e.error === 'network') toast('Dictation needs a connection. Your keyboard’s mic key may work offline.');
    else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Dictation stopped');
  };
  r.onend = () => { if (rec === r) { rec = recEl = null; micUI(el, false); } };
  try { r.start(); } catch (e) { toast('Could not start the microphone'); return; }
  rec = r; recEl = el; micUI(el, true); click(false);
}

// ---- reading a card -----------------------------------------------------------------
let viewing = null;
function openView(c) {
  viewing = c; hideHint();
  const [bg, fg] = colour(c);
  $('#vcard').innerHTML = `<div class="tab" style="--c:${bg};--ct:${fg}"><span>${esc(label(c))}</span></div><article class="paper ${c.kind}">
    <div class="hd"><span class="kind">${c.kind === 'quote' ? 'Quote' : 'Idea'}</span><span class="wh">${esc(c.wheel)}</span>${c.part ? `<span class="wh soft">${esc(c.part)}</span>` : ''}</div>
    ${unverified(c) ? '<div class="aibadge"><svg class="ic"><use href="#i-spark"/></svg>From Claude &mdash; unverified</div>' : ''}
    <div class="body">${esc(c.text)}</div>
    ${c.author ? `<div class="aut">${c.kind === 'quote' ? '&mdash; ' : ''}${esc(c.author)}</div>` : ''}
    ${c.source ? `<div class="src">${esc(c.source)}</div>` : ''}
    ${c.details ? `<div class="det">${esc(c.details)}</div>` : ''}
    ${c.citation ? `<div class="cite"><span class="citebadge"><svg class="ic"><use href="#i-check"/></svg>Cited</span>${/^https?:\/\//.test(c.citation) ? `<a href="${esc(c.citation)}" target="_blank" rel="noopener">${esc(c.citation)}</a>` : esc(c.citation)}</div>` : ''}
    ${c.inferred ? `<div class="inf">${esc(c.inferred)}</div>` : ''}
    ${c.tags.length ? `<div class="tags">${c.tags.map(t => `<button type="button" class="tag" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
    <div class="added">Added ${esc(new Date(c.added).toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric'}))}${c.example ? ' &middot; example card' : ''}</div></article>`;
  $('#vshare').hidden = !navigator.share;
  openSheet($('#view'));
}
$('#vcard').onclick = e => {           // tap a tag: search for it
  const t = e.target.closest('[data-tag]'); if (!t) return;
  closeSheet($('#view')); query = t.dataset.tag; $('#q').value = query; render(null);
};
$('#vclose').onclick = () => closeSheet($('#view'));
$('#vedit').onclick = () => { closeSheet($('#view')); setTimeout(() => openForm(viewing), reduce() ? 0 : 200); };
$('#vshare').onclick = () => {
  const c = viewing; if (!c) return;
  const by = [c.author, c.source].filter(Boolean).join(', ');
  navigator.share({text: (c.kind === 'quote' ? `"${c.text}"` : c.text) + (by ? '\n— ' + by : '')}).catch(() => {});
};

// ---- add / edit (fast capture: remembers the last book and wheel) ----------------------
const dlg = $('#dlg'), f = $('#f'); let editing = null, filled = false;
function tagList() {
  const n = {};
  cards.forEach(c => c.tags.forEach(t => n[t] = (n[t] || 0) + 1));
  return Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
function kindUI() {
  const idea = f.kind.value === 'idea';
  $('#l-text b').textContent = idea ? 'The idea, in your words' : 'Quote';
  $('#l-author').hidden = idea;
  f.tab.placeholder = label({kind: f.kind.value, author: f.author.value.trim(), text: f.text.value.trim() || 'Short label', tab: ''});
}
f.addEventListener('change', e => { if (e.target.name === 'kind') kindUI(); });
f.addEventListener('input', e => { if (['author', 'text'].includes(e.target.name)) kindUI(); if (e.target.name === 'tags') chips(); });
function chips() {
  const have = f.tags.value.toLowerCase().split(',').map(s => s.trim());
  const tl = tagList();
  $('#taglist').innerHTML = tl.map(t => `<option value="${esc(t[0])}">`).join('');
  $('#chips').innerHTML = tl.filter(t => !have.includes(t[0])).slice(0, 12).map(t => `<button type="button" data-c="${esc(t[0])}">+ ${esc(t[0])}</button>`).join('');
}
$('#chips').onclick = e => {
  const b = e.target.closest('[data-c]'); if (!b) return;
  const v = f.tags.value.trim().replace(/,$/, ''); f.tags.value = (v ? v + ', ' : '') + b.dataset.c; chips();
};
function openForm(c, preset) {
  editing = c || null; filled = false; f.reset();
  $('#ft').textContent = c ? 'Edit card' : 'New card';
  $('#del').hidden = !c;
  $('#fillMsg').hidden = true;
  const last = LS.get('last', {});
  const recent = last.at && Date.now() - last.at < 3 * 3600 * 1000;      // within a reading session: same book, same wheel
  const src = c || Object.assign({kind: recent && last.kind || 'quote', wheel: query.trim() ? (last.wheel || cur) : cur,
    source: recent && last.wheel === cur ? last.source || '' : ''}, preset || {});
  f.kind.value = src.kind || 'quote';
  for (const k of ['text', 'author', 'source', 'details', 'citation', 'inferred', 'tab', 'part', 'wheel']) f[k].value = src[k] || '';
  if (!c && sel() !== 'all' && !query.trim() && !bookOrder(cur)) {       // adding on a book's tab: that book
    const x = cards.find(y => y.wheel === cur && keyOf(y) === sel()); if (x) f.source.value = x.source;
  }
  if (!c && bookOrder(cur)) {                                             // book-order wheel: next position, same part
    const on = cards.filter(y => y.wheel === cur && y.pos != null).sort(byPos);
    const front = W.front();
    f.part.value = (front && front.wheel === cur && front.part) || (on.length ? on[on.length - 1].part : '');
    f.pos.value = on.length ? Math.floor(posOf(on[on.length - 1])) + 1 : 1;
  }
  if (c) f.pos.value = c.pos != null ? c.pos : '';
  f.tags.value = c ? c.tags.join(', ') : '';
  f.checked.checked = !!(c && c.checked);
  $('#l-checked').hidden = !(c && c.claude);
  f.querySelector('.more').open = !!(c && (c.part || c.pos != null || c.inferred));
  $('#wheellist').innerHTML = wheelNames().map(w => `<option value="${esc(w)}">`).join('');
  kindUI(); chips(); openSheet(dlg);
  if (!c && matchMedia('(pointer: fine)').matches) f.text.focus();
}
$('#add').onclick = () => { pop($('#add')); openForm(); };
$('#cancel').onclick = () => closeSheet(dlg);
$('#del').onclick = async () => {
  if (!confirm('Delete this card?')) return;
  cards = cards.filter(c => c.id !== editing.id); await persist();
  closeSheet(dlg); render(); toast('Card deleted');
};
f.onsubmit = async e => {
  e.preventDefault();
  const d = {kind: f.kind.value};
  for (const k of ['text', 'author', 'source', 'details', 'citation', 'inferred', 'tags', 'tab', 'wheel', 'part', 'pos']) d[k] = f[k].value;
  if (d.kind === 'idea') d.author = d.author || '';
  if (!d.text.trim()) return;
  d.wheel = d.wheel.trim() || cur || 'Cards';
  const old = editing;
  const saved = norm(Object.assign({}, old || {}, d, {
    id: old ? old.id : uid(), added: old ? old.added : nowISO(), updated: nowISO(),
    claude: (old && old.claude) || filled, checked: f.checked.checked, example: old ? old.example : false
  }));
  // match an existing wheel name case-insensitively
  const same = wheelNames().find(w => w.toLowerCase() === saved.wheel.toLowerCase()); if (same) saved.wheel = same;
  cards = cards.filter(c => c.id !== saved.id).concat(saved);
  await persist();
  if (!old) LS.set('last', {at: Date.now(), wheel: saved.wheel, source: saved.source, kind: saved.kind});
  closeSheet(dlg);
  cur = saved.wheel; query = ''; $('#q').value = '';
  if (sel() !== 'all' && keyOf(saved) !== sel()) sels[cur] = 'all';
  saveSel(); render(saved.id);
  toast(old ? 'Saved' : 'Card added');
};

// Fill in a half-remembered card with Claude
$('#fillBtn').onclick = async () => {
  const msg = $('#fillMsg');
  const card = {kind: f.kind.value, text: f.text.value.trim(), author: f.author.value.trim(), source: f.source.value.trim(), details: f.details.value.trim()};
  if (!card.text && !card.source) { msg.hidden = false; msg.className = 'fillmsg'; msg.textContent = 'Type what you remember first, even a few words.'; return; }
  if (!Claude.key()) {                  // no key: the same "find the part I remember" path as Highlights, via the Claude app
    const m = card.source.match(/^(.*?)(?:,\s*by\s+(.+))?$/i) || [];
    closeSheet(dlg);
    setTimeout(() => openAsk({title: (m[1] || '').trim(), author: card.author || (m[2] || '').trim(), want: card.text || card.details, n: 5}), reduce() ? 0 : 200);
    return;
  }
  const b = $('#fillBtn'); b.disabled = true; b.classList.add('working');
  msg.hidden = false; msg.className = 'fillmsg'; msg.textContent = 'Asking Claude...';
  try {
    const r = await Claude.fill(card);
    if (!r.found) { msg.textContent = r.notes || 'Claude could not identify it.'; return; }
    if (card.kind === 'idea' && r.text) f.text.value = r.text;      // quotes keep the user's wording
    for (const k of ['author', 'source', 'details', 'tab']) if (!f[k].value.trim() && r[k]) f[k].value = r[k];
    if (!f.tags.value.trim() && r.tags.length) f.tags.value = r.tags.join(', ');
    if (r.notes) f.inferred.value = (f.inferred.value ? f.inferred.value + '\n' : '') + 'Claude: ' + r.notes;
    filled = true; $('#l-checked').hidden = false; kindUI(); chips();
    msg.className = 'fillmsg ai'; msg.innerHTML = '<svg class="ic"><use href="#i-spark"/></svg><span>Filled in by Claude. Unverified until you add a citation or tick that you checked it.</span>';
  } catch (err) { msg.className = 'fillmsg err'; msg.textContent = err.message; }
  finally { b.disabled = false; b.classList.remove('working'); }
};
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go="settings"]'); if (!g) return;
  document.querySelectorAll('dialog[open]').forEach(d => d.close()); openSettings();
});

// ---- Ask Claude for draft cards -------------------------------------------------------
// Two ways in: with an API key it is one tap (Automatic mode); without one, the request opens in the person's own
// Claude (claude.ai or the app) and they paste the answer back. Both land on the same keep/discard review.
const ask = $('#ask'); let draftList = [];
const HANDOFF_TTL = 3 * 3600 * 1000;
const pendingHandoff = () => { const h = LS.get('handoff', null); return h && Date.now() - h.at < HANDOFF_TTL ? h : null; };
function askState(s) {
  $('#askForm').hidden = s !== 'form';
  $('#askBusy').hidden = s !== 'busy';
  $('#handoff').hidden = s !== 'handoff';
  $('#drafts').hidden = s !== 'drafts';
  $('#askErr').hidden = true;
  if (s === 'form') askModeUI();
  if (s !== 'handoff') { $('#pasteBox').hidden = true; $('#pasteTA').value = ''; }
}
function askErr(msg) { const el = $('#askErr'); el.hidden = false; el.textContent = msg; }
function askModeUI() {
  const book = ask.querySelector('[name=askMode]:checked').value === 'book', key = !!Claude.key();
  $('#bookForm').hidden = !book; $('#anyForm').hidden = book;
  $('#askGoL').textContent = key ? (book ? 'Find highlights' : 'Make cards') : 'Open Claude';
  $('#askHow').innerHTML = key
    ? 'Automatic mode: Claude writes draft cards right here. You choose what to keep.'
    : 'Uses your own claude.ai account, free or paid. Claude opens with the request ready; send it, copy the answer, then paste it back here. Drafts only: you choose what to keep.';
  $('#askAlt').hidden = !key;
}
ask.querySelector('#askMode').onchange = e => { LS.set('askMode', e.target.value); askModeUI(); };
function openAsk(preset) {
  ask.querySelectorAll('[name=askMode]').forEach(r => r.checked = r.value === (preset ? 'book' : LS.get('askMode', 'book')));
  if (preset) {
    $('#hlTitle').value = preset.title || ''; $('#hlAuthor').value = preset.author || ''; $('#hlWant').value = preset.want || '';
    if (preset.n) ask.querySelectorAll('[name=hlN]').forEach(r => r.checked = +r.value === preset.n);
  }
  const h = pendingHandoff();
  if (h && !preset) { hoShow(h); askState('handoff'); } else askState('form');
  $('#wheellist').innerHTML = wheelNames().map(w => `<option value="${esc(w)}">`).join('');
  openSheet(ask);
}
$('#askBtn').onclick = () => openAsk();
$('#askClose').onclick = () => closeSheet(ask);
$('#presets').onclick = e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const q = $('#askQ'); q.value = b.dataset.p; q.focus(); q.setSelectionRange(q.value.length, q.value.length);
};
$('#hlTitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('#askGo').click(); } });
// What the form is asking for: {kind:'hl', title, author, want, n} or {kind:'ask', q}
function askRequest() {
  if (ask.querySelector('[name=askMode]:checked').value === 'book') {
    const title = $('#hlTitle').value.trim(), want = $('#hlWant').value.trim();
    if (!title && !want) { $('#hlTitle').focus(); askErr('Type a book title (or describe the part you remember).'); return null; }
    return {kind: 'hl', title, author: $('#hlAuthor').value.trim(), want, n: +(ask.querySelector('[name=hlN]:checked') || {}).value || 15};
  }
  const q = $('#askQ').value.trim();
  if (!q) { $('#askQ').focus(); return null; }
  const h = Claude.parseHighlightsAsk(q);                   // "pull the highlights from Sapiens" -> the highlights request
  return h ? {kind: 'hl', title: h.title, author: h.author, want: '', n: h.n || 15} : {kind: 'ask', q};
}
const reqTitle = r => r.kind === 'hl' ? (r.title ? (r.want ? `${r.title}: “${r.want}”` : `Highlights from ${r.title}`) : `Finding “${r.want}”`) : r.q;
$('#askGo').onclick = () => {
  const req = askRequest(); if (!req) return;
  if (Claude.key()) runAuto(req); else handoff(req);
};
$('#askAlt').onclick = () => { const req = askRequest(); if (req) handoff(req); };
$('#askPasteLink').onclick = () => { hoShow({req: null}); askState('handoff'); $('#pasteBtn').focus(); };
async function runAuto(req) {
  askState('busy');
  try { showDrafts(req.kind === 'hl' ? await Claude.highlights(req) : await Claude.drafts(req.q), req); }
  catch (err) { askState('form'); askErr(err.message); }
}

// ---- no key: hand the request to the person's own Claude, then read the answer back ----
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) { /* fall back */ }
  try {
    const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;opacity:0;top:0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch (e) { return false; }
}
function openClaude(req) {
  const text = Claude.handoffText(req), url = Claude.handoffURL(text);
  copyText(text);                                       // in case the prefill does not take
  const w = window.open(url, '_blank');
  if (w) { try { w.opener = null; } catch (e) { /* cross-origin already */ } }
  else location.href = url;                             // pop-up blocked: go there in this tab (the request waits for us)
  return url;
}
function hoShow(h) {
  $('#hoTitle').textContent = h.req ? reqTitle(h.req) : 'Paste Claude’s answer';
  $('#hoStep1').textContent = h.req ? 'Claude opened with your request filled in. It is on your clipboard too, in case the box is empty.'
    : 'Ask Claude for cards in JSON (or reopen the request from here).';
  ask.querySelectorAll('.steps li')[0].hidden = !h.req;
  $('#hoReopen').hidden = $('#hoCopy').hidden = !h.req;
}
function handoff(req) {
  LS.set('handoff', {req, at: Date.now()});
  openClaude(req);
  hoShow({req}); askState('handoff');
}
$('#hoReopen').onclick = () => { const h = pendingHandoff(); if (h && h.req) openClaude(h.req); };
$('#hoCopy').onclick = async () => { const h = pendingHandoff(); if (h && h.req) toast(await copyText(Claude.handoffText(h.req)) ? 'Request copied. Paste it into Claude.' : 'Could not copy'); };
$('#hoBack').onclick = () => { LS.set('handoff', null); askState('form'); };
$('#hoHand').onclick = () => showPasteBox();
function showPasteBox(why) {
  $('#pasteBox').hidden = false;
  $('#pasteLbl').textContent = why || 'Paste Claude’s answer here';
  setTimeout(() => $('#pasteTA').focus(), 50);
}
function usePasted(t) {
  const h = pendingHandoff();
  try {
    const r = Claude.fromReply(t);
    LS.set('handoff', null);
    showDrafts(r, h && h.req || {kind: 'ask'});
  } catch (err) { askErr(err.message); if ($('#pasteBox').hidden) showPasteBox('Or paste it here by hand'); }
}
$('#pasteBtn').onclick = async () => {
  $('#askErr').hidden = true;
  let t = null;
  try { if (navigator.clipboard && navigator.clipboard.readText) t = await navigator.clipboard.readText(); } catch (e) { t = null; }
  if (t == null) { showPasteBox('Your browser kept the clipboard private. Paste Claude’s answer here:'); return; }
  usePasted(t);
};
$('#pasteUse').onclick = () => usePasted($('#pasteTA').value);
$('#pasteTA').addEventListener('paste', () => setTimeout(() => { if ($('#pasteTA').value.trim()) usePasted($('#pasteTA').value); }, 0));

// ---- review drafts ----
function showDrafts(r, req) {
  draftList = r.cards.map((c, i) => Object.assign(c, {keep: !c.guess || r.cards.length === 1, i}));
  if (draftList.some(d => d.pos != null)) draftList.sort((a, b) => posOf(a) - posOf(b) || a.i - b.i);   // book order
  const named = req && req.kind === 'hl' ? r.wheel || req.title : r.wheel;
  const w = named || 'From Claude';
  $('#dWheel').value = wheelNames().find(x => x.toLowerCase() === w.toLowerCase()) || w;
  drawDrafts(); askState('drafts');
  ask.scrollTop = 0;
}
function drawDrafts() {
  const k = draftList.filter(d => d.keep).length;
  $('#dcount').textContent = `${draftList.length} draft${draftList.length === 1 ? '' : 's'}`;
  $('#dsave').textContent = k ? `Save ${k} card${k === 1 ? '' : 's'}` : 'Save';
  $('#dsave').disabled = !k;
  $('#dlist').innerHTML = draftList.map((d, i) => `<div class="draft${d.keep ? ' keep' : ''}" data-i="${i}">
    <button type="button" class="dk" aria-pressed="${d.keep}" aria-label="${d.keep ? 'Keep' : 'Discard'}"><svg class="ic"><use href="#i-${d.keep ? 'check' : 'x'}"/></svg></button>
    <div class="dbody"><div class="dmeta">${d.guess ? '<span class="dguess">Guess</span>' : ''}<span class="dtab">${esc(d.tab || label(d))}</span>${d.part ? `<span>${esc(d.part)}</span>` : ''}</div>
    <div class="dtext">${esc(d.text)}</div>${d.source || d.author ? `<div class="dsrc">${esc([d.source && d.author && d.source.includes(d.author) ? '' : d.author, d.source].filter(Boolean).join(' · '))}</div>` : ''}
    ${d.notes ? `<div class="dnote">${esc(d.notes)}</div>` : ''}</div></div>`).join('');
}
$('#dlist').onclick = e => {
  const row = e.target.closest('.draft'); if (!row) return;
  const d = draftList[+row.dataset.i]; d.keep = !d.keep; drawDrafts();
};
$('#dall').onclick = () => { draftList.forEach(d => d.keep = true); drawDrafts(); };
$('#dnone').onclick = () => { draftList.forEach(d => d.keep = false); drawDrafts(); };
$('#dback').onclick = () => askState('form');
$('#dsave').onclick = async () => {
  const wheel = $('#dWheel').value.trim() || 'From Claude';
  const same = wheelNames().find(w => w.toLowerCase() === wheel.toLowerCase()) || wheel;
  const t0 = Date.now();
  const add = draftList.filter(d => d.keep).map((d, i) => norm({
    kind: 'idea',                       // never a verbatim quote unless the user marks it so
    text: d.text, author: d.kind === 'quote' ? '' : d.author, source: d.source, details: [d.kind === 'quote' && d.author ? 'Attributed to ' + d.author + '.' : '', d.details].filter(Boolean).join(' '),
    tab: d.tab, tags: d.tags, part: d.part, pos: d.pos,
    inferred: [d.guess ? 'Claude’s guess at the passage you described.' : '', d.notes ? 'Claude: ' + d.notes : ''].filter(Boolean).join('\n'),
    wheel: same, claude: true, added: new Date(t0 + i).toISOString()
  }));
  if (!add.length) return;
  cards = cards.concat(add); await persist();
  closeSheet(ask); cur = same; sels[cur] = 'all'; query = ''; $('#q').value = ''; saveSel();
  render(add[0].id); toast(`${add.length} card${add.length === 1 ? '' : 's'} added from Claude`);
  for (const id of ['#askQ', '#hlTitle', '#hlAuthor', '#hlWant']) $(id).value = '';
};

// ---- settings -----------------------------------------------------------------------------
const setDlg = $('#settings');
function applyTheme() {
  const t = LS.get('theme', 'auto');
  if (t === 'auto') document.documentElement.removeAttribute('data-theme'); else document.documentElement.dataset.theme = t;
}
function openSettings() {
  const t = LS.get('theme', 'auto');
  setDlg.querySelectorAll('[name=theme]').forEach(r => r.checked = r.value === t);
  $('#optSound').checked = LS.get('sound', true); $('#optHaptic').checked = LS.get('haptic', true);
  $('#apiKey').value = Claude.key(); $('#apiKey').type = 'password'; $('#keyShow').textContent = 'Show';
  $('#model').value = Claude.model();
  $('#ioMsg').hidden = true; $('#keyMsg').hidden = true; keyStateUI(); $('#lastBackup').textContent = lastBackupText();
  $('#clearEx').hidden = !cards.some(c => c.example); $('#restoreEx').hidden = cards.some(c => c.example);
  openSheet(setDlg);
}
$('#settingsBtn').onclick = openSettings;
$('#setClose').onclick = () => closeSheet(setDlg);
$('#themeSeg').onchange = e => { LS.set('theme', e.target.value); applyTheme(); };
$('#optSound').onchange = e => { LS.set('sound', e.target.checked); if (e.target.checked) click(true); };
$('#optHaptic').onchange = e => LS.set('haptic', e.target.checked);
$('#keyShow').onclick = () => { const k = $('#apiKey'); k.type = k.type === 'password' ? 'text' : 'password'; $('#keyShow').textContent = k.type === 'password' ? 'Show' : 'Hide'; };
$('#keySave').onclick = () => {
  const k = $('#apiKey').value.trim();
  if (k && !/^sk-ant-/.test(k) && !confirm('That does not look like an Anthropic key (they start with sk-ant-). Save anyway?')) return;
  if (k) localStorage.setItem('rolodex.apiKey', k); else localStorage.removeItem('rolodex.apiKey');
  localStorage.setItem('rolodex.model', $('#model').value);
  info(k ? 'Key saved. Ask is now one tap.' : 'Key removed.', '#keyMsg'); keyStateUI();
};
$('#model').onchange = e => localStorage.setItem('rolodex.model', e.target.value);
$('#keyForget').onclick = () => { localStorage.removeItem('rolodex.apiKey'); $('#apiKey').value = ''; info('Key removed from this browser.', '#keyMsg'); keyStateUI(); };
function keyStateUI() {
  const on = !!Claude.key();
  $('#keyState').textContent = on ? 'On' : 'Off'; $('#keyState').classList.toggle('on', on);
  if (on) $('#advKey').open = true;
}
function info(m, where) { const el = $(where || '#ioMsg'); el.textContent = m; el.hidden = false; toast(m); }

async function clearExamples() {
  const n = cards.filter(c => c.example).length;
  cards = cards.filter(c => !c.example); LS.set('examplesCleared', true); await persist();
  render(); $('#clearEx').hidden = true; $('#restoreEx').hidden = false;
  toast(`Removed ${n} example card${n === 1 ? '' : 's'}`);
}
$('#clearEx').onclick = clearExamples;
$('#clearEx2').onclick = clearExamples;
$('#restoreEx').onclick = async () => {
  const have = new Set(cards.map(c => c.id));
  cards = cards.concat(exampleCards().filter(c => !have.has(c.id))); await persist();
  $('#clearEx').hidden = false; $('#restoreEx').hidden = true; render(); toast('Examples are back');
};
$('#exportBtn').onclick = () => {
  const data = JSON.stringify({app: 'rolodex', version: 1, exported: nowISO(), cards}, null, 1);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], {type: 'application/json'}));
  a.download = `rolodex-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  LS.set('lastExport', Date.now()); LS.set('backupSnooze', 0); nudges();
  info(`Exported ${cards.length} cards.`);
};

// ---- gentle nudges: add to Home Screen, and back up ----------------------------------
const DAY = 864e5, INSTALL_AFTER = 3, BACKUP_FIRST = 10, BACKUP_EVERY = 30 * DAY;
let installEvt = null, nudgeKind = '';
const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; nudges(); });
window.addEventListener('appinstalled', () => { LS.set('installDone', true); installEvt = null; nudges(); });
function lastBackupText() {
  const t = LS.get('lastExport', 0);
  if (!t) return 'Last backup: never';
  const d = Math.floor((Date.now() - t) / DAY);
  return 'Last backup: ' + (d < 1 ? 'today' : d === 1 ? 'yesterday' : d + ' days ago');
}
function nudges() {
  const box = $('#nudge'); if (!box || !cards) return;
  $('#lastBackup').textContent = lastBackupText();
  const own = cards.filter(c => !c.example).length, now = Date.now();
  const last = LS.get('lastExport', 0), changed = LS.get('changedAt', 0);
  const backupDue = own > 0 && now > LS.get('backupSnooze', 0) &&
    (last ? now - last > BACKUP_EVERY && changed > last : own >= BACKUP_FIRST);
  const ios = isIOS();
  const installDue = own >= INSTALL_AFTER && !isInstalled() && !LS.get('installDone', false) && now > LS.get('installSnooze', 0) &&
    (ios || installEvt);
  const text = $('#nudgeText'), go = $('#nudgeGo'), later = $('#nudgeLater');
  if (backupDue) {
    nudgeKind = 'backup';
    text.innerHTML = `<b>Back up your ${own} card${own === 1 ? '' : 's'}</b>`; go.textContent = 'Export'; go.hidden = false; later.textContent = 'Later';
  } else if (installDue) {
    nudgeKind = 'install';
    if (installEvt) { text.innerHTML = '<b>Keep your cards safe.</b> Install Rolodex on your phone so they stay put.'; go.textContent = 'Install'; go.hidden = false; later.textContent = 'Not now'; }
    else { text.innerHTML = '<b>Add to Home Screen.</b> Tap Share, then Add to Home Screen. Safari can clear saved cards from sites you don&rsquo;t visit for a while; on your Home Screen they&rsquo;re kept.'; go.textContent = 'Done'; go.hidden = false; later.textContent = 'Not now'; }
  } else nudgeKind = '';
  box.hidden = !nudgeKind;
}
$('#nudgeLater').onclick = () => {
  if (nudgeKind === 'backup') LS.set('backupSnooze', Date.now() + 7 * DAY);
  else if (nudgeKind === 'install') LS.set('installSnooze', Date.now() + 14 * DAY);
  nudges();
};
$('#nudgeGo').onclick = async () => {
  if (nudgeKind === 'backup') { $('#exportBtn').click(); return; }
  if (nudgeKind !== 'install') return;
  if (installEvt) {
    const ev = installEvt; installEvt = null;
    try { await ev.prompt(); const r = await ev.userChoice; if (r && r.outcome === 'accepted') LS.set('installDone', true); else LS.set('installSnooze', Date.now() + 14 * DAY); } catch (e) { /* ignore */ }
  } else LS.set('installDone', true);
  nudges();
};
$('#importFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data.cards;
    if (!Array.isArray(list)) throw new Error('No cards in that file');
    const seen = new Set(cards.map(c => c.wheel.toLowerCase() + '\n' + c.text));
    const ids = new Set(cards.map(c => c.id));
    let added = 0, skipped = 0;
    for (const raw of list) {
      if (!raw || !String(raw.text || '').trim()) { skipped++; continue; }
      const c = norm(Object.assign({}, raw, {id: raw.id != null && !ids.has(String(raw.id)) ? String(raw.id) : uid()}));
      const k = c.wheel.toLowerCase() + '\n' + c.text;
      if (seen.has(k)) { skipped++; continue; }
      seen.add(k); ids.add(c.id); cards.push(c); added++;
    }
    await persist(); render();
    info(`Imported ${added} card${added === 1 ? '' : 's'}${skipped ? `, skipped ${skipped} already here` : ''}.`);
  } catch (err) { info('Could not import: ' + err.message); }
};

// ---- onboarding hint: once, then out of the way --------------------------------------
function hideHint() {
  const h = $('#hint'); if (h.hidden) return;
  h.classList.add('bye'); LS.set('hinted', true); setTimeout(() => { h.hidden = true; }, 300);
}
$('#stage').addEventListener('pointerdown', () => setTimeout(hideHint, 400));
$('[data-act="add"]').onclick = () => openForm();
$('[data-act="ask"]').onclick = () => openAsk();
// back from Claude with an answer to paste: reopen right where we left off
function resumeHandoff() {
  if (pendingHandoff() && !document.querySelector('dialog[open]')) { openAsk(); return true; }
  return false;
}

// ---- start ----------------------------------------------------------------------------------
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); stopMic(); return; }
  if (resumeHandoff()) return;
  if (hiddenAt && Date.now() - hiddenAt > AWAY) showRandom();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => W.redraw());
applyTheme();
(async () => {
  const stored = await DB.load();
  if (Array.isArray(stored)) cards = stored.map(norm);
  else { cards = LS.get('examplesCleared', false) ? [] : exampleCards(); await persist(); }
  if (!LS.get('hinted', false) && cards.length) {
    $('#hint').hidden = false;
    setTimeout(hideHint, 9000);
  }
  if (pendingRandom && cards.length) showRandom(); else render();
  document.body.classList.add('ready');
  nudges();
  resumeHandoff();
})();
window.__rolodex = {get cards() { return cards; }, wheel: W, render};   // handy for tests and the console
})();
