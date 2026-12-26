// node --test    (uses a made-up trace, so no patient or student data is needed)
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
require('./basecall.js');
require('./example.js');
const { basecall, open, save, compareOld, overlap, consensus, edit, readReference, variants, search, shown, withCodes, revcomp, zip } = globalThis.Sanger;
const { random, dna, traces, ab1, run, reference } = globalThis.Example;


test('recovers a known sequence next to a dye blob', () => {
  const seq = dna(400), call = basecall(traces(seq), 'GATC');
  assert.ok(call.seq.length > 370, `only ${call.seq.length} bases`);
  assert.ok(seq.includes(call.seq));
});

test('rejects noise', () => {
  assert.throws(() => basecall([1, 2, 3, 4].map(() => Array.from({ length: 5000 }, () => random() * 50)), 'GATC'), (e) => Boolean(e.code));
});

test('saved file holds the new calls and the same trace', () => {
  const file = open(ab1(traces(dna(200)), 'A5')), call = basecall(file.traces, file.order), again = open(save(file, call));
  assert.equal(file.old.seq, 'NNNNN');
  assert.equal(file.well, 'A5');
  assert.deepEqual(again.old, { seq: call.seq, qual: call.qual, pos: call.pos });
  assert.deepEqual(again.traces, file.traces);
});

test('broken files give a readable reason', () => {
  const bytes = ab1(traces(dna(60)), 'A5');
  assert.throws(() => open(new Uint8Array(200)), { code: 'notabif' });
  assert.throws(() => open(bytes.subarray(0, bytes.length - 40)), { code: 'truncated' });
});

test('old and new calls are compared by position', () => {
  const call = { seq: 'ACGT', qual: [40, 40, 40, 40], pos: [100, 113, 126, 139], spacing: 13 };
  const { same, rows } = compareOld({ seq: 'ATTG', qual: [30, 9, 30, 30], pos: [100, 114, 139, 170] }, call);
  assert.equal(same, 2);
  assert.deepEqual(rows.map((r) => [r.pos, r.now, r.was]), [[113, 'C', 'T'], [126, 'G', '-']]);
});

test('forward and reverse reads overlap, with positions as sequenced', () => {
  const seq = dna(300), read = (s) => ({ seq: s, qual: [...s].map((_, i) => i % 40) });
  const a = seq.slice(0, 200), b = revcomp(seq.slice(100));
  const wrong = b.slice(0, 150) + (b[150] === 'A' ? 'C' : 'A') + b.slice(151);
  const o = overlap(read(a), read(wrong)), diff = o.rows.filter((r) => r.a !== r.b);
  assert.ok(o.reverse);
  assert.equal(o.rows.length, 100);
  assert.deepEqual(diff.map((r) => [r.i, r.j]), [[149, 150]]);
  assert.equal(overlap(read(dna(300)), read(dna(300))), null);
});

test('zip has correct checksums and sizes', () => {
  const data = new TextEncoder().encode('ACGT'), out = Buffer.concat(zip([{ name: 'a.txt', data }]));
  assert.equal(out.readUInt32LE(14), zlib.crc32(data));
  assert.equal(out.readUInt32LE(22), 4);
});

test('the example run has a pair with one difference and a failed sample', () => {
  const [fw, rv, bad] = run().map((f) => open(f.bytes));
  const a = basecall(fw.traces, fw.order), b = basecall(rv.traces, rv.order), o = overlap(a, b);
  assert.ok(o.reverse);
  assert.equal(consensus(a, b, o).conflicts, 1); // the position that is mixed in both reads is no conflict
  assert.throws(() => basecall(bad.traces, bad.order), (e) => Boolean(e.code));
});

const plain = (seq, q = 40) => ({ seq, qual: Array(seq.length).fill(q), pos: [...seq].map((_, i) => 100 + 13 * i), spacing: 13, second: Array(seq.length).fill(null), checked: Array(seq.length).fill(false) });

test('mixed peaks are found and never confident', () => {
  const seq = dna(200), at = 120, two = seq[at] === 'A' ? 'C' : 'A', call = basecall(traces(seq, 100, { [at]: two }), 'GATC');
  const found = call.second.flatMap((s, i) => (s ? [i] : []));
  assert.equal(found.length, 1);
  const i = found[0];
  assert.deepEqual([call.seq[i], call.second[i].base].sort(), [seq[at], two].sort());
  assert.ok(call.qual[i] < 20);
  assert.match(withCodes(call).seq[i], /[RYSWKM]/);
});

test('consensus covers both reads and the better call wins', () => {
  const seq = dna(300), a = plain(seq.slice(0, 200)), wrong = seq[150] === 'A' ? 'C' : 'A';
  a.seq = a.seq.slice(0, 150) + wrong + a.seq.slice(151);
  a.qual[150] = 12;
  const b = plain(revcomp(seq.slice(100))), c = consensus(a, b, overlap(a, b));
  assert.equal(c.seq.toUpperCase(), seq);
  assert.equal(c.conflicts, 1);
  assert.equal(c.seq[150], seq[150].toLowerCase());
  assert.equal(consensus(b, a, overlap(b, a)).seq.toUpperCase(), revcomp(seq));
  a.checked[150] = true; // somebody looked and kept it
  assert.equal(consensus(a, b, overlap(a, b)).seq[150], wrong.toLowerCase());
});

test('a base missing from one read is kept or dropped by quality', () => {
  const seq = dna(160), a = plain(seq), b = plain(seq.slice(0, 80) + seq.slice(81), 30);
  assert.equal(consensus(a, b, overlap(a, b)).seq.toUpperCase(), seq);
  assert.equal(consensus(plain(seq, 25), b, overlap(a, b)).seq.length, 159);
});

test('edits leave the earlier call untouched', () => {
  const call = plain('ACGT', 10), swapped = edit(call, 1, 'set', 'T'), longer = edit(call, 1, 'insert', 'N'), shorter = edit(call, 3, 'delete');
  assert.equal(shown(call), 'acgt');
  assert.equal(shown(swapped), 'aTgt');
  assert.equal(longer.seq, 'ACNGT');
  assert.deepEqual(longer.pos, [100, 113, 120, 126, 139]);
  assert.equal(shorter.seq, 'ACG');
  for (const c of [swapped, longer, shorter]) assert.ok([c.qual, c.pos, c.second, c.checked].every((x) => x.length === c.seq.length));
  assert.equal(shown(edit(call, 0, 'check')), 'Acgt');
});

test('differences from a reference, on either strand', () => {
  const left = dna(60), right = dna(60), ref = left + 'GATTTTCAGGC' + right, at = (s) => ref.indexOf(s, 58);
  const list = (read) => variants(ref, plain(read)).list.map((v) => v.text);
  const changed = left + 'GATTTTCACGC' + right, p = left.length;
  assert.deepEqual(list(ref), []);
  assert.deepEqual(list(changed), [`${p + 9}G>C`]);
  assert.deepEqual(list(revcomp(changed)), [`${p + 9}G>C`]);
  assert.deepEqual(list(left + 'GATTTCAGGC' + right), [`${p + 6}delT`]); // last T of the row
  assert.deepEqual(list(revcomp(left + 'GATTTCAGGC' + right)), [`${p + 6}delT`]);
  assert.deepEqual(list(left + 'GATTTTTCAGGC' + right), [`${p + 6}dupT`]);
  assert.deepEqual(list(left + 'GATTTTCGTAGGC' + right), [`${p + 7}_${p + 8}insGT`]);
  assert.ok(at('GATTTTCAGGC') >= 0);
  assert.equal(variants(ref, plain(dna(150))), null);
});

test('reference text is checked', () => {
  const s = dna(40);
  assert.deepEqual(readReference(`>my gene\n${s.slice(0, 20)}\n${s.slice(20).toLowerCase()}\n>next\nACGT`), { name: 'my gene', seq: s });
  assert.throws(() => readReference('ACGT'), { code: 'shortref' });
  assert.throws(() => readReference('hello world '.repeat(9)), { code: 'badref' });
});

test('search finds primers on both strands', () => {
  assert.deepEqual(search('TTGACCATT', 'gacc'), [{ start: 2, length: 4, reverse: false }]);
  assert.deepEqual(search('TTGACCATT', 'GGTC'), [{ start: 2, length: 4, reverse: true }]);
  assert.deepEqual(search('TTGACCATT', 'GRC').map((h) => h.start), [2]);
  assert.equal(search('AAAA', 'AA').length, 3);
  assert.deepEqual(search('ACGT', 'A1!'), [{ start: 0, length: 1, reverse: false }, { start: 3, length: 1, reverse: true }]);
  assert.deepEqual(search('ACGT', 'xyz'), []);
});

test('the example shows every kind of difference', () => {
  const [fw, rv] = run().map((f) => open(f.bytes)).slice(0, 2).map((f) => basecall(f.traces, f.order)), ref = reference().seq;
  assert.equal(fw.second.filter(Boolean).length, 1);
  assert.equal(rv.second.filter(Boolean).length, 1);
  const clear = (call) => variants(ref, call).list.filter((v) => v.q >= 20 || v.text.includes('/')).map((v) => v.text.replace(/[ACGT]/g, ''));
  assert.deepEqual(clear(fw), ['151>', '201=/', '301del']);
  assert.deepEqual(clear(rv), ['151>', '201=/', '261>', '301del']);
});
