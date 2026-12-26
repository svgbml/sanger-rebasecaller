'use strict';
const DYE = { A: '#137a35', C: '#1f5fae', G: '#13262c', T: '#cc2b1d', N: '#4d626a' };
const UNSURE = 20;
const $ = (id) => document.getElementById(id);
const samples = []; // {name, size, well, file?, call?, cmp?, error?, partner?}
let lang = navigator.language.startsWith('nl') ? 'nl' : 'en';
try { lang = localStorage.getItem('lang') || lang; } catch { /* storage can be blocked for local files */ }
let current = null, tab = 0, view = { x0: 0, spp: 1 };
let picked = null; // {i, scan}: base index in the new calls, or null when only the old calls have a base there
let status = () => '', batchStatus = status;

const t = (key, vars = {}) => TEXT[lang][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const sure = (call) => call.qual.filter((q) => q >= UNSURE).length;
const good = () => samples.filter((s) => s.call);
const setStatus = (f) => { status = f; $('status').textContent = f(); };

// ---------- files ----------

async function add(files) {
  files = [...files];
  let skipped = 0, first = null;
  for (const [i, f] of files.entries()) {
    setStatus(() => t('busy', { i: i + 1, n: files.length }));
    await new Promise((r) => setTimeout(r)); // let the page repaint between files
    if (samples.some((s) => s.name === f.name && s.size === f.size)) { skipped++; continue; }
    const s = { name: f.name, size: f.size };
    try {
      s.file = Sanger.open(new Uint8Array(await f.arrayBuffer()));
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
const newFasta = (s) => new TextEncoder().encode(Sanger.fasta(stem(s) + '_recalled', s.call));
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
      el('small', {}, s.call ? t('ok', { n: s.call.seq.length, hi: sure(s.call) }) : t(s.error)), ...(s.call ? [strip] : []));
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
  s.call.pos.forEach((p, i) => { if (s.call.qual[i] >= UNSURE) { ctx.fillStyle = '#4fb39c'; ctx.fillRect(p * k - 0.3, 0, 1, cv.height); } });
  s.call.pos.forEach((p, i) => { if (s.call.qual[i] < UNSURE) { ctx.fillStyle = '#f2a93b'; ctx.fillRect(p * k - 0.3, 0, 1.5, cv.height); } });
}

// ---------- page ----------

function render() {
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = t(e.dataset.t); });
  document.querySelectorAll('[data-ta]').forEach((e) => { e.ariaLabel = t(e.dataset.ta); if (e.tagName === 'BUTTON') e.title = e.ariaLabel; });
  $('lang').textContent = t('other');
  $('lang').lang = lang === 'nl' ? 'en' : 'nl';
  $('status').textContent = status();
  $('limits').replaceChildren(...TEXT[lang].limits.map((x) => el('li', {}, x)));
  $('keys').replaceChildren(...TEXT[lang].keys.map(([k, x]) => el('li', {}, el('kbd', {}, k), ' ' + x)));
  renderSide();
  $('start').hidden = Boolean(current);
  $('work').hidden = !current;
  if (!current) return demo();
  const { file, call } = current;
  $('name').textContent = current.name;
  $('summary').className = call ? 'dim' : 'bad';
  $('summary').textContent = call ? t('summary', { n: call.seq.length, hi: sure(call) }) : t(current.error);
  $('saves').hidden = $('check').hidden = $('panel').hidden = !call;
  $('stage').hidden = !file;
  $('left').parentElement.hidden = !file;
  if (call) {
    $('prev').disabled = $('next').disabled = sure(call) === call.qual.length;
    renderTabs();
  }
  showPicked();
}

function renderTabs() {
  const words = [t('tabSeq'), t('tabOld') + (current.file.old.seq.length < 20 ? '' : ` (${current.cmp.rows.length})`), t('tabPair')];
  words.forEach((w, i) => {
    $('t' + i).textContent = w;
    $('t' + i).setAttribute('aria-selected', i === tab);
    $('t' + i).tabIndex = i === tab ? 0 : -1;
    $('b' + i).hidden = i !== tab;
  });
  [renderSequence, renderDiffs, renderPair][tab]();
}

function renderSequence() {
  const { call } = current, out = [];
  [...Sanger.shown(call)].forEach((b, i) => {
    if (i % 60 === 0) out.push((i ? '\n' : '') + String(i + 1).padStart(4) + '  ');
    else if (i % 10 === 0) out.push(' ');
    const s = el('span', { className: call.qual[i] < UNSURE ? 'low' : '' }, b);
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

const overlaps = new Map(); // sample -> Map(sample -> overlap)
function overlapOf(a, b) {
  if (!overlaps.has(a)) overlaps.set(a, new Map());
  const known = overlaps.get(a);
  if (!known.has(b)) known.set(b, Sanger.overlap(a.call, b.call));
  return known.get(b);
}

function renderPair() {
  const others = good().filter((s) => s !== current);
  $('with').hidden = !others.length;
  $('pairRows').replaceChildren(); $('align').replaceChildren();
  if (!others.length) return void ($('pairText').textContent = t('noPair'));
  // shortcut: compares with every open sample to suggest the best one, about 10 ms each; fine up to a full plate
  const reach = (s) => { const o = overlapOf(current, s); return o ? o.same + (o.reverse ? 1e4 : 0) : 0; };
  if (!others.includes(current.partner)) current.partner = others.reduce((a, b) => (reach(b) > reach(a) ? b : a));
  $('partner').replaceChildren(...others.map((s) => el('option', { value: samples.indexOf(s) }, s.name)));
  $('partner').value = samples.indexOf(current.partner);

  const mate = current.partner, me = current, o = overlapOf(me, mate);
  if (!o) return void ($('pairText').textContent = t('noOverlap'));
  const diff = o.rows.filter((r) => r.a !== r.b);
  // Rounded down, so 100% only appears when every position matches.
  const pct = (Math.floor((1000 * o.same) / o.rows.length) / 10).toLocaleString(lang);
  $('pairText').textContent = t('overlap', { n: o.rows.length, same: o.same, pct, dir: t(o.reverse ? 'rev' : 'fwd') }) + (diff.length ? '' : ' ' + t('allSame'));
  // At a gap there is no base to point at, so point at the neighbour.
  const near = (r, k) => { let i = o.rows.indexOf(r); while (o.rows[i][k] === null) i--; return o.rows[i][k]; };
  const jump = (s, i) => showButton(s, i, s.call.pos[i]);
  if (diff.length) {
    $('pairRows').append(table([t('posHere'), t('here'), t('trace'), t('posThere'), t('there'), t('trace')], diff.map((r) => [
      r.i === null ? '-' : r.i + 1, withQ(r.a, r.qa), jump(me, near(r, 'i')), r.j === null ? '-' : r.j + 1, withQ(r.b, r.qb), jump(mate, near(r, 'j'))])));
    $('pairRows').querySelectorAll('button').forEach((b, k) => { if (k % 2) b.addEventListener('click', () => { mate.partner = me; renderTabs(); }); });
  }
  const out = [], letter = (b, same) => (same ? b : el('mark', {}, b));
  for (let i = 0; i < o.rows.length; i += 60) {
    const part = o.rows.slice(i, i + 60), at = (k) => String((part.find((r) => r[k] !== null)?.[k] ?? 0) + 1).padStart(4) + '  ';
    out.push(at('i'), ...part.map((r) => letter(r.a, r.a === r.b)), '\n', at('j'), ...part.map((r) => letter(r.b, r.a === r.b)), '\n\n');
  }
  $('align').append(...out);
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
  document.querySelector('#seq .on')?.classList.remove('on');
  if (!file || !call) $('read').textContent = t(file ? 'onlyTrace' : 'noTrace');
  else if (!picked) $('read').textContent = t('tapBase');
  else if (picked.i === null) $('read').textContent = t('atScan', { p: picked.scan, old: oldAt(picked.scan) });
  else {
    const { i } = picked, q = call.qual[i], s = $('seq').querySelector(`[data-i="${i}"]`);
    $('read').textContent = t('base', { i: i + 1, b: call.seq[i], q, sure: t(q >= UNSURE ? 'sure' : 'unsure'), old: oldAt(picked.scan) });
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
  const { call: { qual } } = current, n = qual.length;
  let i = picked?.i ?? (d > 0 ? -1 : n);
  do i = (i + d + n) % n; while (qual[i] >= UNSURE);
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

const STRIP = 46, QUAL = 40, ROWS = 50;
function draw() {
  if (!current?.file || !width()) return;
  const { file, call } = current, n = scans(), { ctx, w, h } = sharpCanvas($('trace'));
  view.spp = Math.min(Math.max(view.spp, 0.15), Math.max(0.15, n / w));
  view.x0 = Math.min(Math.max(view.x0, 0), Math.max(0, n - w * view.spp));
  const { x0, spp } = view, x = (p) => (p - x0) / spp, end = x0 + w * spp, gap = (call?.spacing || 13) / spp;
  const top = call ? QUAL : 4, plot = h - STRIP - ROWS - top, base = top + plot;

  // Scale to the called peaks, so a dye blob does not flatten everything else.
  const heights = (call ? call.pos : file.old.pos).filter((p) => p >= x0 && p <= end && p < n).map((p) => Math.max(...file.traces.map((y) => y[p]))).sort((a, b) => a - b);
  let max = (heights[Math.floor(heights.length * 0.9)] || 0) * 1.3;
  if (!max) for (const y of file.traces) for (let s = Math.floor(x0); s < Math.min(n, end); s++) max = Math.max(max, y[s]);

  const colour = (p, fill, y0, y1) => { ctx.fillStyle = fill; ctx.fillRect(x(p) - gap / 2, y0, gap, y1 - y0); };
  if (call) call.pos.forEach((p, i) => { if (call.qual[i] < UNSURE && p >= x0 - 20 && p <= end + 20) colour(p, '#fdf3df', top, base + ROWS); });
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
      ctx.fillStyle = q >= UNSURE ? '#8cc3bb' : '#f2a93b';
      ctx.fillRect(x(p) - gap * 0.36, QUAL - 5 - bar, Math.max(1, gap * 0.72), bar);
    });
  }
  const label = (word, y) => {
    ctx.textAlign = 'left'; ctx.font = `13px ${DIN}`;
    ctx.fillStyle = 'rgba(255,255,255,.93)'; ctx.fillRect(0, y - 13, ctx.measureText(word).width + 8, 18);
    ctx.fillStyle = '#4d626a'; ctx.fillText(word, 0, y);
  };
  if (gap >= 7.5) {
    const letters = (c, y, font) => {
      ctx.font = font; ctx.textAlign = 'center';
      c.pos.forEach((p, i) => {
        if (p < x0 - 5 || p > end + 5) return;
        ctx.fillStyle = DYE[c.seq[i]] || DYE.N;
        ctx.fillText(c.qual[i] >= UNSURE ? c.seq[i] : c.seq[i].toLowerCase(), x(p), y);
      });
    };
    if (call) letters(call, base + 20, `600 ${Math.min(19, Math.max(14, gap))}px ${DIN}`);
    letters(file.old, base + 41, `14px ${DIN}`);
    if (call) label(t('rowNew'), base + 20);
    label(t('rowOld'), base + 41);
  }
  if (call) label(t('quality'), 14);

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
const inStrip = (e) => e.offsetY > $('trace').clientHeight - STRIP;
const jumpTo = (e) => { view.x0 = (e.offsetX / width()) * scans() - (width() * view.spp) / 2; draw(); };
$('trace').addEventListener('pointerdown', (e) => {
  $('trace').setPointerCapture(e.pointerId);
  drag = { x: e.offsetX, from: e.offsetX, strip: inStrip(e) };
  if (drag.strip) jumpTo(e);
});
$('trace').addEventListener('pointermove', (e) => {
  if (!drag) return;
  if (drag.strip) jumpTo(e); else if (drag.moved || Math.abs(e.offsetX - drag.from) > 4) { drag.moved = true; pan(drag.x - e.offsetX); drag.x = e.offsetX; }
});
$('trace').addEventListener('pointerup', (e) => {
  if (drag && !drag.strip && !drag.moved && current.call) {
    const scan = view.x0 + e.offsetX * view.spp, { pos } = current.call;
    pick(pos.reduce((best, p, i) => (Math.abs(p - scan) < Math.abs(pos[best] - scan) ? i : best), 0));
  }
  drag = null;
});
$('trace').addEventListener('pointercancel', () => { drag = null; });
$('trace').addEventListener('wheel', (e) => {
  if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.25 : 0.8, e.offsetX); } else if (e.shiftKey || e.deltaX) { e.preventDefault(); pan(e.deltaX || e.deltaY); }
}, { passive: false });
$('trace').addEventListener('keydown', (e) => {
  const act = { ArrowLeft: () => (e.shiftKey ? pan(-width() / 2) : step(-1)), ArrowRight: () => (e.shiftKey ? pan(width() / 2) : step(1)),
    '+': () => zoom(0.67), '=': () => zoom(0.67), '-': () => zoom(1.5), Home: () => pan(-1e9), End: () => pan(1e9) }[e.key];
  if (act && !e.ctrlKey && !e.metaKey) { e.preventDefault(); act(); }
});
new ResizeObserver(draw).observe($('stage'));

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
[0, 1, 2].forEach((i) => {
  $('t' + i).onclick = () => setTab(i);
  $('t' + i).onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: 2 }[e.key]; if (d) { setTab((i + d) % 3); $('t' + tab).focus(); } };
});
$('partner').onchange = (e) => { current.partner = samples[e.target.value]; renderPair(); };
$('ab1').onclick = () => download(stem(current) + '_recalled.ab1', [newAb1(current)]);
$('fasta').onclick = () => download(stem(current) + '_recalled.fasta', [newFasta(current)]);
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(current.call.seq); setStatus(() => t('copied')); } catch { setStatus(() => t('noCopy')); }
};
$('zip').onclick = saveAll;
$('clear').onclick = () => { samples.length = 0; overlaps.clear(); current = picked = null; tab = 0; setStatus(() => ''); render(); $('files').focus(); };
$('help').onclick = () => $('about').showModal();
$('example').onclick = () => add(Example.run().map((f) => new File([f.bytes], f.name)));
$('files').onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; await add(files); };
$('lang').onclick = () => {
  lang = lang === 'nl' ? 'en' : 'nl';
  try { localStorage.setItem('lang', lang); } catch { /* not remembered, still switched */ }
  render();
};
addEventListener('dragover', (e) => { e.preventDefault(); if (e.dataTransfer.types.includes('Files')) $('hint').hidden = false; });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('hint').hidden = true; });
addEventListener('drop', (e) => { e.preventDefault(); $('hint').hidden = true; if (e.dataTransfer.files.length) add(e.dataTransfer.files); });
render();
