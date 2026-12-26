// node --test    (uses a made-up trace, so no patient or student data is needed)
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
require('./basecall.js');
require('./example.js');
const { basecall, open, save, compareOld, overlap, revcomp, zip } = globalThis.Sanger;
const { random, dna, traces, ab1, run } = globalThis.Example;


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
  assert.equal(o.rows.length - o.same, 1);
  assert.throws(() => basecall(bad.traces, bad.order), (e) => Boolean(e.code));
});
