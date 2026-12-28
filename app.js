'use strict';
const VERSION = '1.1.0'; // same as the release tag, without the v
const DYE = { A: '#137a35', C: '#1f5fae', G: '#13262c', T: '#cc2b1d', N: '#4d626a' };
const UNSURE = 20;
const $ = (id) => document.getElementById(id);
const samples = []; // {name, size, date, well, file?, call?, cmp?, error?, partner?, past?, dirty?}
// Storage can be blocked for local files; the program then works without remembering anything.
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* not remembered */ } };
let lang = recall('lang') || (navigator.language.startsWith('nl') ? 'nl' : 'en');
let current = null, tab = 0, view = { x0: 0, spp: 1 };
let picked = null; // {i, scan}: base index in the new calls, or null when only the old calls have a base there
let status = () => '', batchStatus = status;

const t = (key, vars = {}) => TEXT[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const isLow = (call, i) => Sanger.unsure(call, i);
const sure = (call) => call.qual.filter((_, i) => !isLow(call, i)).length;
const mixedIn = (call) => call.second.filter(Boolean).length;
let ref = null, refError = ''; // {name, seq} that every sample is compared with
let duo = null; // {mate, there, back, o, conflicts}: the second trace, while that tab is open
const output = (s) => ($('codes').checked ? Sanger.withCodes(s.call) : s.call);
const good = () => samples.filter((s) => s.call);
const setStatus = (f) => { status = f; $('status').textContent = f(); };

// ---------- files ----------

let queue = Promise.resolve(), round = 0; // one batch at a time; clearing the list starts a new round
function add(files) {
  const list = [...files], mine = round;
  return (queue = queue.then(() => load(list, mine)).catch(console.error));
}
async function load(files, mine) {
  let skipped = 0, first = null;
  for (const [i, f] of files.entries()) {
    setStatus(() => t('busy', { i: i + 1, n: files.length }));
    await new Promise((r) => setTimeout(r)); // let the page repaint between files
    if (mine !== round) return;
    if (samples.some((s) => s.name === f.name && s.size === f.size && s.date === f.lastModified)) { skipped++; continue; }
    const s = { name: f.name, size: f.size, date: f.lastModified };
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (mine !== round) return;
      s.file = Sanger.open(bytes);
      s.call = Sanger.basecall(s.file.traces, s.file.order);
      s.cmp = Sanger.compareOld(s.file.old, s.call);
    } catch (e) {
      if (!e.code) console.error(e);
      s.error = e.code in TEXT.en ? e.code : 'unknown';
    }
    const m = /^([A-H])0?(1[0-2]|[1-9])$/i.exec(s.file?.well || '') || (s.file && /^([A-H])0?(1[0-2]|[1-9])(?!\d)/i.exec(s.name));
    s.well = m ? m[1].toUpperCase() + m[2] : '';
    samples.push(s);
    if (!first?.call && (s.call || !first)) first = s;
  }
  const order = (s) => (s.well ? s.well[0] + s.well.slice(1).padStart(2, '0') : 'Z');
  samples.sort((a, b) => order(a).localeCompare(order(b)) || a.name.localeCompare(b.name));
  if (!current && first) select(first);
  setStatus(batchStatus = () => t('done', { ok: good().length, n: samples.length }) + (skipped ? ' ' + t('dup', { n: skipped }) : ''));
  render();
}

const stem = (s) => s.name.replace(/\.(ab1|abi)$/i, '');
const newAb1 = (s) => Sanger.save(s.file, s.call);
const newFasta = (s) => new TextEncoder().encode(Sanger.fasta(stem(s) + '_recalled', output(s)));
function download(name, parts) {
  const a = el('a', { href: URL.createObjectURL(new Blob(parts)), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function saveAll() {
  const names = new Set(), files = [];
  for (const s of good()) {
    let base = stem(s) + '_recalled';
    for (let k = 2; names.has(base); k++) base = `${stem(s)}_recalled_${k}`;
    names.add(base);
    files.push({ name: base + '.ab1', data: newAb1(s) }, { name: base + '.fasta', data: newFasta(s) });
  }
  download('sanger_recalled.zip', Sanger.zip(files));
  samples.forEach((s) => { s.dirty = false; });
}
function saveCsv() {
  const cell = (v) => `"${String(v).replace(/"/g, '""').replace(/^[=+\-@\t]/, "'$&")}"`; // a leading = would run as a formula in Excel
  const row = (s) => {
    if (!s.call) return [s.well, s.name, t(s.error), ...Array(9).fill('')];
    const { seq, qual, checked } = s.call, found = ref && Sanger.variants(ref.seq, s.call);
    return [s.well, s.name, t('csvOk'), seq.length, sure(s.call), seq.length - sure(s.call), checked.filter(Boolean).length, mixedIn(s.call), t(s.past?.length ? 'yes' : 'no'),
      Math.round(qual.reduce((a, b) => a + b) / qual.length), ref ? (found ? found.list.map((v) => v.text).join(', ') : t('refNoHit')) : '', Sanger.shown(output(s))];
  };
  // Excel expects semicolons where the comma is the decimal sign, and the mark in front to read accents.
  download('sanger_samples.csv', ['\ufeff' + [TEXT[lang].csvHead, ...samples.map(row)].map((r) => r.map(cell).join(lang === 'nl' ? ';' : ',')).join('\r\n') + '\r\n']);
}

// ---------- side: plate and list ----------

function select(s) {
  current = s;
  picked = null;
  view = { x0: s.call ? s.call.pos[0] - 60 : 0, spp: 0.9 };
}
const open = (s) => { select(s); status = batchStatus; render(); };

function renderSide() {
  const plate = [el('span')];
  for (let c = 1; c <= 12; c++) plate.push(el('span', {}, String(c)));
  for (const r of 'ABCDEFGH') {
    plate.push(el('span', {}, r));
    for (let c = 1; c <= 12; c++) {
      const here = samples.filter((s) => s.well === r + c);
      if (!here.length) { plate.push(el('i')); continue; }
      const at = here.indexOf(current), names = here.map((s) => s.name).join(', ');
      const b = el('button', { type: 'button', title: names, ariaLabel: `${r + c}: ${names}`, className: here.some((s) => s.call) ? '' : 'bad',
        onclick: () => { open(here[(at + 1) % here.length]); $('plate').querySelector('[aria-pressed=true]').focus(); } }); // several samples in one well take turns
      b.setAttribute('aria-pressed', at >= 0);
      plate.push(b);
    }
  }
  $('plate').replaceChildren(...plate);
  $('list').replaceChildren(...samples.map((s) => {
    const strip = el('canvas', { width: 220, height: 6 });
    strip.setAttribute('aria-hidden', 'true');
    if (s.call) ribbon(strip, s);
    const b = el('button', { type: 'button', title: s.name, onclick: () => { open(s); $('list').querySelector('[aria-current=true]').focus(); } }, el('b', {}, s.well), el('span', {}, s.name),
      el('small', {}, s.call ? t('ok', { n: s.call.seq.length, hi: sure(s.call) }) + (s.past?.length ? ', ' + t('edited') : '') : t(s.error)), ...(s.call ? [strip] : []));
    b.setAttribute('aria-current', s === current);
    return el('li', { className: s.call ? '' : 'bad' }, b);
  }));
  const on = $('list').querySelector('[aria-current=true]'), box = $('list'); // scroll the list only, never the page
  if (on && (on.offsetTop < box.offsetTop + box.scrollTop || on.offsetTop + on.offsetHeight > box.offsetTop + box.scrollTop + box.clientHeight)) box.scrollTop = on.offsetTop - box.offsetTop - 20;
  $('batch').hidden = !samples.length;
  $('zip').disabled = !good().length;
}

/** The whole read as a thin strip: where it has bases and where they are uncertain. */
function ribbon(cv, s) {
  const ctx = cv.getContext('2d'), k = cv.width / s.file.traces[0].length;
  s.call.pos.forEach((p, i) => { if (!isLow(s.call, i)) { ctx.fillStyle = '#4fb39c'; ctx.fillRect(p * k - 0.3, 0, 1, cv.height); } });
  s.call.pos.forEach((p, i) => { if (isLow(s.call, i)) { ctx.fillStyle = '#f2a93b'; ctx.fillRect(p * k - 0.3, 0, 1.5, cv.height); } });
}

// ---------- page ----------

function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll('[data-ta]').forEach((e) => { e.ariaLabel = t(e.dataset.ta); if (e.tagName === 'BUTTON') e.title = e.ariaLabel; });
  $('bases').childNodes.forEach((b) => { b.title = b.ariaLabel = t('setTo', { b: b.textContent }); });
  for (const k of ['prev', 'next']) $(k).title = $(k).ariaLabel = t(k + 'Long');
  $('lang').textContent = t('other');
  feedback($('feedback'), { id: 'sanger-rebasecaller', version: VERSION, lang });
  $('lang').lang = lang === 'nl' ? 'en' : 'nl';
  $('status').textContent = status();
  $('limits').replaceChildren(...TEXT[lang].limits.map((x) => el('li', {}, x)));
  $('keys').replaceChildren(...TEXT[lang].keys.map(([k, x]) => el('li', {}, el('kbd', {}, k), ' ' + x)));
  renderUpdate();
  renderSide();
  $('start').hidden = Boolean(current);
  $('work').hidden = !current;
  if (!current) return demo();
  const { file, call } = current;
  $('name').textContent = current.name;
  $('summary').className = call ? 'dim' : 'bad';
  const two = call && mixedIn(call);
  $('summary').textContent = call ? t('summary', { n: call.seq.length, hi: sure(call) }) + (two ? t(two === 1 ? 'mixed1' : 'mixedN', { n: two }) : '') : t(current.error);
  $('saves').hidden = $('edit').hidden = $('split').hidden = $('panel').hidden = !call;
  duo = null;
  $('stage').hidden = !file;
  $('left').parentElement.hidden = !file;
  if (call) {
    $('prev').disabled = $('next').disabled = sure(call) === call.qual.length;
    renderTabs();
  } else $('second').hidden = true;
  showPicked();
}

function renderTabs() {
  const words = [t('tabSeq'), t('tabOld') + (current.file.old.seq.length < 20 ? '' : ` (${current.cmp.rows.length})`), t('tabPair'), t('tabRef')];
  words.forEach((w, i) => {
    $('t' + i).textContent = w;
    $('t' + i).setAttribute('aria-selected', i === tab);
    $('t' + i).tabIndex = i === tab ? 0 : -1;
    $('b' + i).hidden = i !== tab;
  });
  duo = null;
  [renderSequence, renderDiffs, renderPair, renderReference][tab]();
  $('second').hidden = !duo;
}

let hits = [], at = -1; // matches of the search box, and the one shown
function goHit(d) {
  if (!hits.length) return;
  at = at < 0 ? (d > 0 ? 0 : hits.length - 1) : (at + d + hits.length) % hits.length;
  renderSequence();
  pick(hits[at].start, undefined, true);
}
function renderSequence() {
  const { call } = current, out = [], hit = new Set();
  hits = Sanger.search(call.seq, $('find').value);
  if (at >= hits.length) at = -1;
  hits.forEach((h) => { for (let k = 0; k < h.length; k++) hit.add(h.start + k); });
  $('hitPrev').disabled = $('hitNext').disabled = !hits.length;
  const h = hits[at];
  $('hits').textContent = !$('find').value.trim() ? '' : !hits.length ? t('hitNone') : !h ? t('hitN', { n: hits.length })
    : t('hitAt', { k: at + 1, n: hits.length, a: h.start + 1, b: h.start + h.length, r: h.reverse ? t('hitRev') : '' });
  [...Sanger.shown(output(current))].forEach((b, i) => {
    if (i % 60 === 0) out.push((i ? '\n' : '') + String(i + 1).padStart(4) + '  ');
    else if (i % 10 === 0) out.push(' ');
    const s = el('span', { className: [isLow(call, i) && 'low', call.second[i] && 'mixed', hit.has(i) && 'hit'].filter(Boolean).join(' ') }, b);
    s.dataset.i = i;
    out.push(s);
  });
  $('seq').replaceChildren(...out);
}

const withQ = (b, q) => (q === null || q === undefined ? b : `${b} (${q})`);
function table(head, rows) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))),
    el('tbody', {}, ...rows.map((r) => el('tr', {}, ...r.map((c) => el('td', {}, c))))));
}
function showButton(s, i, scan) {
  return el('button', { type: 'button', ariaLabel: t('showAt', { p: scan, s: s.name }), onclick: () => {
    if (s !== current) open(s);
    view.spp = 0.6;
    pick(i, scan, true);
    $('trace').focus({ preventScroll: true });
  } }, t('show'));
}

function renderDiffs() {
  const { file: { old }, call, cmp } = current;
  const usable = old.seq.length >= 20;
  $('diffText').textContent = usable ? t('diff', { same: cmp.same, n: call.seq.length, d: cmp.rows.length })
    : t('noOld', { n: old.seq.length, N: old.seq.split('N').length - 1 });
  $('diffs').replaceChildren(...(usable && cmp.rows.length ? [table([t('pos'), t('now'), t('was'), t('trace')],
    cmp.rows.map((r) => [r.i === null ? '-' : r.i + 1, withQ(r.now, r.nowQ), withQ(r.was, r.wasQ), showButton(current, r.i, r.pos)]))] : []));
}

const overlaps = new WeakMap(); // call -> WeakMap(call -> overlap); an edit makes a new call, so nothing goes stale
function overlapOf({ call: a }, { call: b }) {
  if (!overlaps.has(a)) overlaps.set(a, new WeakMap());
  const known = overlaps.get(a);
  if (!known.has(b)) known.set(b, Sanger.overlap(a, b));
  return known.get(b);
}
const consensusOf = () => Sanger.consensus(current.call, current.partner.call, overlapOf(current, current.partner));

function renderPair() {
  const others = good().filter((s) => s !== current);
  $('with').hidden = !others.length;
  $('pairRows').replaceChildren(); $('align').replaceChildren();
  $('consensus').hidden = true;
  if (!others.length) return void ($('pairText').textContent = t('noPair'));
  // shortcut: compares with every open sample to suggest the best one, about 10 ms each; fine up to a full plate
  const reach = (s) => { const o = overlapOf(current, s); return o ? o.same + (o.reverse ? 1e4 : 0) : 0; };
  if (!others.includes(current.partner)) current.partner = others.reduce((a, b) => (reach(b) > reach(a) ? b : a));
  $('partner').replaceChildren(...others.map((s) => el('option', { value: samples.indexOf(s) }, s.name)));
  $('partner').value = samples.indexOf(current.partner);

  const mate = current.partner, me = current, o = overlapOf(me, mate);
  if (!o) return void ($('pairText').textContent = t('noOverlap'));
  const cons = consensusOf(), diff = o.rows.filter((_, k) => cons.middle[k].conflict), same = o.rows.length - diff.length;
  $('consensus').hidden = false;
  lineUp(mate, o, diff);
  // Rounded down, so 100% only appears when every position matches.
  const pct = (Math.floor((1000 * same) / o.rows.length) / 10).toLocaleString(lang);
  $('pairText').textContent = t('overlap', { n: o.rows.length, same, pct, dir: t(o.reverse ? 'rev' : 'fwd') }) + (diff.length ? ' ' : ' ' + t('allSame') + ' ') + t('consText', { n: cons.seq.length });
  // At a gap there is no base to point at, so point at the neighbour.
  const near = (r, k) => { let i = o.rows.indexOf(r); while (o.rows[i][k] === null) i--; return o.rows[i][k]; };
  const jump = (s, i) => showButton(s, i, s.call.pos[i]);
  if (diff.length) {
    $('pairRows').append(table([t('posHere'), t('here'), t('trace'), t('posThere'), t('there'), t('trace'), t('cons')], diff.map((r) => [
      r.i === null ? '-' : r.i + 1, withQ(r.a, r.qa), jump(me, near(r, 'i')), r.j === null ? '-' : r.j + 1, withQ(r.b, r.qb), jump(mate, near(r, 'j')), cons.middle[o.rows.indexOf(r)].b])));
    $('pairRows').querySelectorAll('button').forEach((b, k) => { if (k % 2) b.addEventListener('click', () => { mate.partner = me; renderTabs(); }); });
  }
  const out = [], letter = (b, k) => (cons.middle[k].conflict ? el('mark', {}, b) : b);
  for (let i = 0; i < o.rows.length; i += 60) {
    const part = o.rows.slice(i, i + 60), at = (k) => String((part.find((r) => r[k] !== null)?.[k] ?? 0) + 1).padStart(4) + '  ';
    out.push(at('i'), ...part.map((r, k) => letter(r.a, i + k)), '\n', at('j'), ...part.map((r, k) => letter(r.b, i + k)), '\n   =  ', ...part.map((_, k) => letter(cons.middle[i + k].b, i + k)), '\n\n');
  }
  $('align').append(...out);
}

/** Points that place the scans of the other read on those of this one, base by base. */
function lineUp(mate, o, diff) {
  const both = o.rows.filter((r) => r.i !== null && r.j !== null).map((r) => [current.call.pos[r.i], mate.call.pos[r.j]]);
  const near = (r) => { let k = o.rows.indexOf(r); while (o.rows[k].i === null) k--; return current.call.pos[o.rows[k].i]; };
  duo = { mate, o, there: both, back: both.map(([a, b]) => [b, a]).sort((a, b) => a[0] - b[0]), conflicts: diff.map(near) };
  const from = both[0][0], to = both.at(-1)[0]; // start where there is something to compare
  if (view.x0 + width() * view.spp < from + 100 || view.x0 > to - 100) view.x0 = from - 60;
}
/** Straight lines between the points; beyond them one scan here is one scan there. */
function follow(points, v, dir) {
  const last = points.length - 1;
  if (v <= points[0][0]) return points[0][1] + dir * (v - points[0][0]);
  if (v >= points[last][0]) return points[last][1] + dir * (v - points[last][0]);
  let lo = 0, hi = last;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (points[m][0] <= v) lo = m; else hi = m; }
  const [a, b] = [points[lo], points[hi]];
  return a[1] + ((b[1] - a[1]) * (v - a[0])) / (b[0] - a[0]);
}

function renderReference() {
  const { call } = current, found = ref && Sanger.variants(ref.seq, call);
  $('refRows').replaceChildren();
  if (!found) return void ($('refText').textContent = t(refError || (ref ? 'refNoHit' : 'refNone')));
  const { list } = found, kind = (v) => (v.text.includes('/') ? 'kMixed' : v.q < UNSURE && !call.checked[v.j] ? 'kLow' : 'kSure');
  $('refText').textContent = t('refSum', { name: ref.name || t('refThis'), from: found.from, to: found.to, same: found.same, n: found.length, r: found.reverse ? t('refRev') : '' }) + (list.length ? '' : ' ' + t('refSame'));
  if (list.length) $('refRows').append(table([t('change'), t('kind'), t('posRead'), t('trace')], list.map((v) => [v.text, `${t(kind(v))} (Q${v.q})`, v.j + 1, showButton(current, v.j, call.pos[v.j])])));
}

// ---------- editing ----------

function replaceCall(call, i) {
  current.call = call;
  current.cmp = Sanger.compareOld(current.file.old, call);
  picked = { i, scan: call.pos[i] };
  render();
  pick(i);
}
function change(action, base) {
  const { call } = current, i = picked?.i;
  if (!call || (i ?? null) === null) return;
  if (action === 'delete' && call.seq.length <= 30) return setStatus(() => t('minimum'));
  (current.past ??= []).push({ call, i });
  current.dirty = true;
  const next = Sanger.edit(call, i, action, base);
  replaceCall(next, action === 'insert' ? i + 1 : Math.min(i, next.seq.length - 1));
}
function undo() {
  const last = current?.past?.pop();
  if (!last) return;
  current.dirty = current.past.length > 0;
  replaceCall(last.call, last.i);
}

// ---------- picking a base ----------

/** Select a base; centre moves the trace only when needed, unless forced. */
function pick(i, scan = current.call.pos[i], force = false) {
  picked = { i, scan };
  const w = width() * view.spp, x = scan - view.x0;
  if (force || x < w * 0.06 || x > w * 0.94) view.x0 = scan - w / 2;
  showPicked();
}
function oldAt(scan) {
  const { old } = current.file, gap = current.call.spacing / 2;
  const k = old.pos.findIndex((p) => Math.abs(p - scan) <= gap);
  return k < 0 ? t('none') : withQ(old.seq[k], old.qual[k]);
}
function showPicked() {
  const { file, call } = current;
  if (call) {
    const lows = call.qual.flatMap((q, i) => (q < UNSURE ? [i] : [])), c = lows.filter((i) => call.checked[i]).length, k = lows.indexOf(picked?.i) + 1;
    $('count').textContent = t(k ? 'count' : 'countAll', { k, n: lows.length }) + (c ? t('counted', { c }) : '');
    const none = (picked?.i ?? null) === null;
    document.querySelectorAll('#bases button, #insert, #remove, #seen').forEach((b) => { b.disabled = none; });
    $('seen').setAttribute('aria-pressed', !none && call.checked[picked.i]);
    $('undo').disabled = !current.past?.length;
  }
  document.querySelector('#seq .on')?.classList.remove('on');
  if (!file || !call) $('read').textContent = t(file ? 'onlyTrace' : 'noTrace');
  else if (!picked) $('read').textContent = t('tapBase');
  else if (picked.i === null) $('read').textContent = t('atScan', { p: picked.scan, old: oldAt(picked.scan) });
  else {
    const { i } = picked, q = call.qual[i], s = $('seq').querySelector(`[data-i="${i}"]`);
    $('read').textContent = t('base', { i: i + 1, b: call.seq[i], q, sure: t(call.checked[i] ? 'checked' : q >= UNSURE ? 'sure' : 'unsure'), old: oldAt(picked.scan) })
      + (call.second[i] ? t('mixedWith', { b: call.second[i].base, pct: Math.round(call.second[i].ratio * 100) }) : '');
    if (s && tab === 0) {
      s.classList.add('on');
      const box = $('b0'), top = s.offsetTop - box.offsetTop; // scroll the panel only, never the page
      if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 30) box.scrollTop = top - box.clientHeight / 2;
    }
  }
  draw();
}
function step(d) {
  const { call } = current;
  if (!call) return pan((d * width()) / 4);
  const mid = view.x0 + (width() * view.spp) / 2;
  const from = picked?.i ?? call.pos.findIndex((p) => p >= (picked?.scan ?? mid));
  pick(Math.min(call.pos.length - 1, Math.max(0, (from < 0 ? call.pos.length - 1 : from) + (picked ? d : 0))));
}
function stepUnsure(d) {
  const { call } = current, n = call.qual.length;
  if (sure(call) === n) return;
  let i = picked?.i ?? (d > 0 ? -1 : n);
  do i = (i + d + n) % n; while (!isLow(call, i));
  pick(i);
}

// ---------- trace ----------

const width = () => $('trace').clientWidth;
const scans = () => current.file.traces[0].length;
const DIN = getComputedStyle(document.documentElement).getPropertyValue('--din');

/** One dye channel; zoomed out it draws the lowest and highest value per pixel. */
function line(ctx, y, x0, spp, w, top, h, max) {
  ctx.beginPath();
  const Y = (v) => top + h - Math.min(1.05, Math.max(0, v / max)) * h;
  if (spp <= 1) {
    for (let s = Math.max(0, Math.floor(x0)); s <= Math.min(y.length - 1, x0 + w * spp + 1); s++) ctx.lineTo((s - x0) / spp, Y(y[s]));
  } else {
    for (let px = 0; px < w; px++) {
      const a = Math.max(0, Math.floor(x0 + px * spp)), b = Math.min(y.length, Math.floor(x0 + (px + 1) * spp));
      let lo = Infinity, hi = -Infinity;
      for (let s = a; s < b; s++) { lo = Math.min(lo, y[s]); hi = Math.max(hi, y[s]); }
      if (hi >= lo) { ctx.lineTo(px, Y(lo)); ctx.lineTo(px, Y(hi)); }
    }
  }
  ctx.stroke();
}
function sharpCanvas(cv) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = devicePixelRatio || 1;
  cv.width = w * dpr; cv.height = h * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.lineJoin = 'round';
  return { ctx, w, h };
}
const channels = (ctx, file, ...box) => file.traces.forEach((y, c) => { ctx.strokeStyle = DYE[file.order[c]]; line(ctx, y, ...box); });

const STRIP = 46;
function draw() {
  if (!current?.file || !width()) return;
  const a = sharpCanvas($('trace'));
  paint(a.ctx, a.w, a.h, STRIP);
  if (!duo || !$('mate').clientWidth) return;
  const b = sharpCanvas($('mate'));
  paintMate(b.ctx, b.w, b.h);
}
/** What is on screen, sharp enough for print. File names stay out of the picture: they can hold names of people. */
function savePicture() {
  const w = width(), top = $('trace').clientHeight - STRIP, more = duo ? $('mate').clientHeight : 0, cv = el('canvas', { width: w * 3, height: (top + more) * 3 }), ctx = cv.getContext('2d');
  ctx.scale(3, 3);
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, top + more);
  paint(ctx, w, top, 0);
  ctx.translate(0, top);
  if (duo) paintMate(ctx, w, more);
  // Made at once: a later toBlob result can miss the click that a browser wants to see for a download.
  download(stem(current) + '_trace.png', [Uint8Array.from(atob(cv.toDataURL().split(',')[1]), (c) => c.charCodeAt(0))]);
}
/** Height of the tallest peaks in view, so a dye blob does not flatten everything else. */
function scaleOf(traces, pos) {
  const heights = pos.map((p) => Math.max(...traces.map((y) => y[p]))).sort((a, b) => a - b);
  return (heights[Math.floor(heights.length * 0.9)] || 0) * 1.3;
}
function tag(ctx, word, y) {
  ctx.textAlign = 'left'; ctx.font = `13px ${DIN}`;
  ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.fillRect(0, y - 13, ctx.measureText(word).width + 8, 18);
  ctx.fillStyle = '#4d626a'; ctx.fillText(word, 0, y);
}
const LETTER = (gap) => `600 ${Math.min(19, Math.max(14, gap))}px ${DIN}`;

/** The other read, stretched so that its bases sit under the same bases of this one. */
function paintMate(ctx, w, h) {
  const { mate: { file, call }, o, there, back, conflicts } = duo, { x0, spp } = view, dir = o.reverse ? -1 : 1, plot = h - 28, gap = current.call.spacing / spp;
  const flip = (b) => (o.reverse ? Sanger.pair[b] || 'N' : b), at = (px) => follow(there, x0 + px * spp, dir), spots = call.pos.map((p) => (follow(back, p, dir) - x0) / spp);
  const column = (x, fill) => { ctx.fillStyle = fill; ctx.fillRect(x - gap / 2, 0, gap, h); };
  call.pos.forEach((_, j) => { if (isLow(call, j) && spots[j] > -20 && spots[j] < w + 20) column(spots[j], '#fdf3df'); });
  conflicts.forEach((p) => column((p - x0) / spp, '#f8cf8c'));
  if (picked) column((picked.scan - x0) / spp, '#c5e2e6');
  const max = scaleOf(file.traces, call.pos.filter((_, j) => spots[j] >= 0 && spots[j] <= w)) || Infinity;
  ctx.lineWidth = 1.5;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, plot); ctx.clip();
  file.traces.forEach((y, c) => {
    const Y = (v) => plot - Math.min(1.05, Math.max(0, v / max)) * plot;
    ctx.strokeStyle = DYE[flip(file.order[c])];
    ctx.beginPath();
    for (let px = 0; px <= w; px++) {
      const a = at(px), b = at(px + 1), lo = Math.ceil(Math.min(a, b)), hi = Math.floor(Math.max(a, b)), k = Math.floor(a);
      if (k < 0 || k + 1 >= y.length) continue;
      let v = y[k] + (y[k + 1] - y[k]) * (a - k);
      for (let s = Math.max(0, lo); s <= Math.min(hi, y.length - 1); s++) v = Math.max(v, y[s]); // zoomed out: keep the top of every peak
      ctx.lineTo(px, Y(v));
    }
    ctx.stroke();
  });
  ctx.restore();
  ctx.fillStyle = '#cbd6d8'; ctx.fillRect(0, plot, w, 1);
  if (gap >= 7.5) {
    ctx.font = LETTER(gap); ctx.textAlign = 'center';
    spots.forEach((x, j) => {
      if (x < -5 || x > w + 5) return;
      const b = flip(call.seq[j]);
      ctx.fillStyle = DYE[b];
      ctx.fillText(isLow(call, j) ? b.toLowerCase() : b, x, plot + 20);
    });
  }
  tag(ctx, t(o.reverse ? 'rowMateRev' : 'rowMate'), 14);
}

function paint(ctx, w, h, strip) {
  const { file, call } = current, n = scans(), QUAL = duo ? 20 : 40, ROWS = duo ? 28 : 50;
  view.spp = Math.min(Math.max(view.spp, 0.15), Math.max(0.15, n / w));
  view.x0 = Math.min(Math.max(view.x0, 0), Math.max(0, n - w * view.spp));
  const { x0, spp } = view, x = (p) => (p - x0) / spp, end = x0 + w * spp, gap = (call?.spacing || 13) / spp;
  const top = call ? QUAL : 4, plot = h - strip - ROWS - top, base = top + plot;

  let max = scaleOf(file.traces, (call ? call.pos : file.old.pos).filter((p) => p >= x0 && p <= end && p < n));
  if (!max) for (const y of file.traces) for (let s = Math.floor(x0); s < Math.min(n, end); s++) max = Math.max(max, y[s]);

  const colour = (p, fill, y0, y1) => { ctx.fillStyle = fill; ctx.fillRect(x(p) - gap / 2, y0, gap, y1 - y0); };
  if (call) call.pos.forEach((p, i) => { if (isLow(call, i) && p >= x0 - 20 && p <= end + 20) colour(p, '#fdf3df', top, base + ROWS); });
  duo?.conflicts.forEach((p) => colour(p, '#f8cf8c', top, base + ROWS));
  if (picked) colour(picked.scan, '#c5e2e6', 0, base + ROWS);
  ctx.lineWidth = 1.5;
  ctx.save(); ctx.beginPath(); ctx.rect(0, top, w, plot); ctx.clip();
  channels(ctx, file, x0, spp, w, top, plot, max || 1);
  ctx.restore();
  ctx.fillStyle = '#cbd6d8'; ctx.fillRect(0, base, w, 1);

  if (call) {
    call.pos.forEach((p, i) => {
      if (p < x0 || p > end) return;
      const q = call.qual[i], bar = (q / 40) * (QUAL - 8);
      ctx.fillStyle = isLow(call, i) ? '#f2a93b' : '#8cc3bb';
      if (!duo) ctx.fillRect(x(p) - gap * 0.36, QUAL - 5 - bar, Math.max(1, gap * 0.72), bar);
      if (call.second[i] && gap >= 7.5) { // the other base of a mixed peak, above its column
        ctx.fillStyle = DYE[call.second[i].base]; ctx.font = `600 15px ${DIN}`; ctx.textAlign = 'center';
        ctx.fillText(call.second[i].base, x(p), 15);
      }
    });
  }
  if (gap >= 7.5) {
    const letters = (c, y, font) => {
      ctx.font = font; ctx.textAlign = 'center';
      c.pos.forEach((p, i) => {
        if (p < x0 - 5 || p > end + 5) return;
        ctx.fillStyle = DYE[c.seq[i]] || DYE.N;
        ctx.fillText(isLow(c, i) ? c.seq[i].toLowerCase() : c.seq[i], x(p), y);
      });
    };
    if (call) letters(call, base + 20, LETTER(gap));
    if (!duo) letters(file.old, base + 41, `14px ${DIN}`);
    if (call && !duo) tag(ctx, t('rowNew'), base + 20);
    if (!duo) tag(ctx, t('rowOld'), base + 41);
  }
  if (call) tag(ctx, t(duo ? 'rowHere' : 'quality'), 14);
  if (!strip) return;

  // The whole trace, with the part above outlined.
  const sy = h - STRIP, k = n / w;
  ctx.fillStyle = '#eef3f3'; ctx.fillRect(0, sy, w, STRIP);
  const some = file.traces.flatMap((y) => y.filter((_, i) => i % 7 === 0)).sort((a, b) => a - b);
  ctx.lineWidth = 0.8;
  ctx.save(); ctx.beginPath(); ctx.rect(0, sy, w, STRIP); ctx.clip();
  channels(ctx, file, 0, k, w, sy, STRIP, some[Math.floor(some.length * 0.985)] * 1.6 || 1);
  ctx.restore();
  if (call) {
    ctx.fillStyle = 'rgba(238,243,243,.8)';
    ctx.fillRect(0, sy, call.pos[0] / k, STRIP); ctx.fillRect(call.pos.at(-1) / k, sy, w, STRIP);
  }
  ctx.strokeStyle = '#0b6170'; ctx.lineWidth = 2;
  ctx.strokeRect(x0 / k + 1, sy + 1, Math.max(6, (w * spp) / k) - 2, STRIP - 2);
}

const pan = (px) => { view.x0 += px * view.spp; draw(); };
const zoom = (f, px = picked ? Math.min(width(), Math.max(0, (picked.scan - view.x0) / view.spp)) : width() / 2) => {
  const at = view.x0 + px * view.spp;
  view.spp = Math.min(Math.max(view.spp * f, 0.15), scans() / width());
  view.x0 = at - px * view.spp;
  draw();
};

let drag = null;
const inStrip = (e) => e.currentTarget.id === 'trace' && e.offsetY > $('trace').clientHeight - STRIP;
const jumpTo = (e) => { view.x0 = (e.offsetX / width()) * scans() - (width() * view.spp) / 2; draw(); };
for (const cv of [$('trace'), $('mate')]) {
cv.addEventListener('pointerdown', (e) => {
  cv.setPointerCapture(e.pointerId);
  drag = { x: e.offsetX, from: e.offsetX, strip: inStrip(e) };
  if (drag.strip) jumpTo(e);
});
cv.addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.strip) jumpTo(e); else if (drag.moved || Math.abs(e.offsetX - drag.from) > 4) { drag.moved = true; pan(drag.x - e.offsetX); drag.x = e.offsetX; }
});
cv.addEventListener('pointerup', (e) => {
  if (drag && !drag.strip && !drag.moved && current.call) {
    const scan = view.x0 + e.offsetX * view.spp, { pos } = current.call;
    pick(pos.reduce((best, p, i) => (Math.abs(p - scan) < Math.abs(pos[best] - scan) ? i : best), 0));
  }
  drag = null;
});
cv.addEventListener('pointercancel', () => { drag = null; });
cv.addEventListener('wheel', (e) => {
  if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.25 : 0.8, e.offsetX); } else if (e.shiftKey || e.deltaX) { e.preventDefault(); pan(e.deltaX || e.deltaY); }
}, { passive: false });
}
$('trace').addEventListener('keydown', (e) => {
  const act = { ArrowLeft: () => (e.shiftKey ? pan(-width() / 2) : step(-1)), ArrowRight: () => (e.shiftKey ? pan(width() / 2) : step(1)),
    '+': () => zoom(0.67), '=': () => zoom(0.67), '-': () => zoom(1.5), Home: () => pan(-1e9), End: () => pan(1e9),
    Enter: () => change('check'), Insert: () => change('insert', 'N'), Delete: () => change('delete'), Backspace: () => change('delete') }[e.key]
    || (/^[acgtn]$/i.test(e.key) && (() => change('set', e.key.toUpperCase())));
  if (act && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); act(); }
});
new ResizeObserver(draw).observe($('stage'));
new ResizeObserver(draw).observe($('second'));

// ---------- start screen: the same peaks, first as the sequencer saw them, then called ----------

let demoData = null, demoTimer = 0;
function demo() {
  cancelAnimationFrame(demoTimer);
  demoData ??= (() => { const f = Sanger.open(Example.run()[0].bytes); return { f, c: Sanger.basecall(f.traces, f.order) }; })();
  const { f, c } = demoData, begin = performance.now(), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frame = (now) => {
    if (current || !$('demo').clientWidth) return;
    const { ctx, w, h } = sharpCanvas($('demo')), spp = w < 600 ? 0.75 : 0.62, from = c.pos[24] - 12, x = (p) => (p - from) / spp;
    const shown = still ? w : Math.min(w, Math.max(0, (now - begin - 700) / 1800) * w), plot = h - 62;
    ctx.lineWidth = 1.8;
    channels(ctx, f, from, spp, w, 0, plot, 1500);
    ctx.fillStyle = '#cbd6d8'; ctx.fillRect(0, plot, w, 1);
    ctx.textAlign = 'center';
    ctx.font = `15px ${DIN}`; ctx.fillStyle = '#4d626a';
    const tag = 78;
    'NNNNN'.split('').forEach((b, i) => ctx.fillText(b, tag + 12 + i * 21, plot + 24));
    ctx.font = `600 20px ${DIN}`;
    c.pos.forEach((p, i) => { if (x(p) > tag + 6 && x(p) < Math.min(shown, w - 6)) { ctx.fillStyle = DYE[c.seq[i]]; ctx.fillText(c.seq[i], x(p), plot + 52); } });
    ctx.textAlign = 'left'; ctx.font = `14px ${DIN}`; ctx.fillStyle = '#4d626a';
    ctx.fillText(t('demoOld'), 0, plot + 24); ctx.fillText(t('demoNew'), 0, plot + 51);
    if (shown < w) demoTimer = requestAnimationFrame(frame);
  };
  demoTimer = requestAnimationFrame(frame);
}
let demoWidth = 0;
new ResizeObserver(() => { if (!current && $('demo').clientWidth !== demoWidth) { demoWidth = $('demo').clientWidth; demo(); } }).observe($('demo'));

// ---------- updates ----------
// A page cannot overwrite its own file, so this looks up the newest release and offers the download.

let updateState = null, later = false;
const isNewer = (v) => { // compares number by number, so 1.10.0 is newer than 1.9.0
  const a = v.split('.').map(Number), b = VERSION.split('.').map(Number), i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
};
function renderUpdate() {
  const v = recall('latest') || '';
  $('update').hidden = later || !/^\d+\.\d+\.\d+$/.test(v) || !isNewer(v);
  $('updateText').textContent = t('updateNew', { v, now: VERSION });
  $('version').textContent = t('version', { now: VERSION });
  $('updateState').textContent = updateState ? t(updateState, { v, now: VERSION }) : '';
  $('auto').checked = recall('auto') !== 'no';
}
async function checkUpdate() {
  updateState = 'updateBusy';
  renderUpdate();
  try {
    const r = await fetch('https://api.github.com/repos/svgbml/sanger-rebasecaller/releases/latest', { signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' });
    const v = /^v(\d+\.\d+\.\d+)$/.exec((await r.json()).tag_name)[1];
    remember('latest', v);
    remember('checked', Date.now());
    later = false;
    updateState = isNewer(v) ? 'updateNew' : 'updateNone';
  } catch { updateState = 'updateFail'; } // offline, or GitHub's hourly limit for a shared network
  renderUpdate();
}
$('updateCheck').onclick = checkUpdate;
$('updateLater').onclick = () => { later = true; renderUpdate(); };
$('auto').onchange = (e) => remember('auto', e.target.checked ? 'yes' : 'no');
if (recall('auto') !== 'no' && !(Date.now() - recall('checked') < 864e5)) checkUpdate();

// ---------- buttons ----------

$('left').onclick = () => pan(-width() * 0.8);
$('right').onclick = () => pan(width() * 0.8);
$('in').onclick = () => zoom(0.67);
$('out').onclick = () => zoom(1.5);
$('all').onclick = () => zoom(1e9);
$('prev').onclick = () => stepUnsure(-1);
$('next').onclick = () => stepUnsure(1);
$('seq').onclick = (e) => { if (e.target.dataset.i && getSelection().isCollapsed) pick(Number(e.target.dataset.i)); };
const setTab = (i) => { tab = i; renderTabs(); showPicked(); };
[0, 1, 2, 3].forEach((i) => {
  $('t' + i).onclick = () => setTab(i);
  $('t' + i).onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: 3 }[e.key]; if (d) { setTab((i + d) % 4); $('t' + tab).focus(); } };
});
$('partner').onchange = (e) => { current.partner = samples[e.target.value]; renderTabs(); showPicked(); };
$('ab1').onclick = () => { download(stem(current) + '_recalled.ab1', [newAb1(current)]); current.dirty = false; };
$('fasta').onclick = () => { download(stem(current) + '_recalled.fasta', [newFasta(current)]); current.dirty = false; };
$('png').onclick = savePicture;
$('csv').onclick = saveCsv;
$('bases').append(...'ACGTN'.split('').map((b) => { const x = el('button', { type: 'button', onclick: () => change('set', b) }, b); x.style.color = DYE[b]; return x; }));
$('seen').onclick = () => change('check');
$('insert').onclick = () => change('insert', 'N');
$('remove').onclick = () => change('delete');
$('undo').onclick = undo;
addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.target.closest('input, textarea') && current?.past?.length) { e.preventDefault(); undo(); }
});
$('find').oninput = () => { at = -1; renderSequence(); showPicked(); };
$('find').onkeydown = (e) => { if (e.key === 'Enter') goHit(e.shiftKey ? -1 : 1); };
$('hitPrev').onclick = () => goHit(-1);
$('hitNext').onclick = () => goHit(1);
$('codes').onchange = () => { renderSequence(); showPicked(); };
$('refForm').onsubmit = (e) => {
  e.preventDefault();
  ref = null; refError = '';
  try { if ($('ref').value.trim()) ref = Sanger.readReference($('ref').value); } catch (x) { refError = x.code; }
  renderReference();
};
$('consFasta').onclick = () => {
  const name = `${stem(current)}_${stem(current.partner)}_consensus`;
  download(name + '.fasta', [`>${name}\n${Sanger.wrap(consensusOf().seq)}\n`]);
};
$('consCopy').onclick = () => copy(consensusOf().seq.toUpperCase());

/** Height of the lower panel, in percent of the window. */
function setPanel(pct) {
  const p = Math.min(70, Math.max(15, pct));
  document.documentElement.style.setProperty('--panel', p + '%');
  $('split').setAttribute('aria-valuenow', Math.round(p));
  remember('panel', p);
}
setPanel(Number(recall('panel')) || 34);
$('split').onpointerdown = (e) => { e.preventDefault(); $('split').focus(); $('split').setPointerCapture(e.pointerId); };
$('split').onpointermove = (e) => { if ($('split').hasPointerCapture(e.pointerId)) setPanel(100 * (1 - e.clientY / innerHeight)); };
$('split').onkeydown = (e) => { const d = { ArrowUp: 4, ArrowDown: -4 }[e.key]; if (d) { e.preventDefault(); setPanel(Number($('split').ariaValueNow) + d); } };
addEventListener('beforeunload', (e) => { if (samples.some((s) => s.dirty)) e.preventDefault(); });

$('copy').onclick = () => copy(output(current).seq);
async function copy(seq) {
  try { await navigator.clipboard.writeText(seq); setStatus(() => t('copied')); } catch { setStatus(() => t('noCopy')); }
}
$('zip').onclick = saveAll;
$('clear').onclick = () => { if (samples.some((s) => s.dirty) && !confirm(t('sureClear'))) return; round++; ref = null; refError = $('ref').value = $('find').value = ''; batchStatus = () => ''; samples.length = 0; current = picked = null; tab = 0; setStatus(() => ''); render(); $('files').focus(); };
$('help').onclick = () => { updateState = null; renderUpdate(); $('about').showModal(); };
$('example').onclick = () => {
  ref = Example.reference();
  $('ref').value = `>${ref.name}\n${ref.seq}`;
  add(Example.run().map((f) => new File([f.bytes], f.name, { lastModified: 0 })));
};
const ab1Only = (files) => files.filter((f) => /\.(ab1|abi)$/i.test(f.name)); // a folder also holds reports and such
const addFolder = (files) => { const list = ab1Only(files); if (list.length) add(list); else setStatus(() => t('noAb1')); };
$('folder').onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; addFolder(files); };
async function filesInEntry(entry) {
  if (entry.isFile) return [await new Promise((ok, no) => entry.file(ok, no))];
  const reader = entry.createReader(), inside = [];
  for (let part; (part = await new Promise((ok, no) => reader.readEntries(ok, no))).length;) inside.push(...part); // comes in portions of 100
  return (await Promise.all(inside.map(filesInEntry))).flat();
}
async function filesInHandle(handle) {
  if (handle.kind === 'file') return [await handle.getFile()];
  const files = [];
  for await (const h of handle.values()) files.push(...await filesInHandle(h));
  return files;
}
async function dropped(data) {
  // Read everything now: the drop is empty after the first await. Chrome and Edge refuse entries on a page
  // opened from disk, so handles go first; Firefox and Safari only have entries.
  const plain = [...data.files], items = [...data.items].filter((i) => i.kind === 'file'), entries = items.map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((e) => e.isDirectory)) return plain.length && add(plain);
  const handles = items[0].getAsFileSystemHandle ? items.map((i) => i.getAsFileSystemHandle()) : null;
  addFolder((await (handles ? Promise.all(handles).then((all) => Promise.all(all.map(filesInHandle))) : Promise.all(entries.map(filesInEntry)))).flat());
}
$('files').onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; await add(files); };
$('lang').onclick = () => {
  lang = lang === 'nl' ? 'en' : 'nl';
  remember('lang', lang);
  render();
};
addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) $('hint').hidden = false; });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('hint').hidden = true; });
addEventListener('drop', (e) => { e.preventDefault(); $('hint').hidden = true; dropped(e.dataTransfer).catch(() => setStatus(() => t('noFolder'))); });
render();
