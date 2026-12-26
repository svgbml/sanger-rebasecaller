/* A made-up run, for the example button and the tests. No real sample is in here. */
globalThis.Example = (() => {
  'use strict';
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const dna = (n) => Array.from({ length: n }, () => 'ACGT'[Math.floor(random() * 4)]).join('');

  /** Evenly spaced peaks with uneven heights, a little noise and one dye blob. */
  function traces(seq, blobAt = 100, mixed = {}) { // mixed: index -> second base
    const out = [...'GATC'].map(() => new Float64Array(400 + seq.length * 13).map(() => random() * 15));
    const peak = (y, at, h, w) => { for (let x = Math.max(0, Math.floor(at - 5 * w)); x < Math.min(y.length, at + 5 * w); x++) y[x] += h * Math.exp(-0.5 * ((x - at) / w) ** 2); };
    [...seq].forEach((b, i) => {
      const at = 200 + i * 13 + random() * 2, h = 500 + random() * 900;
      peak(out['GATC'.indexOf(b)], at, h, 3.4);
      if (mixed[i]) peak(out['GATC'.indexOf(mixed[i])], at, h * 0.7, 3.4);
    });
    peak(out[3], blobAt, 20000, 20);
    return out.map((y) => Int16Array.from(y));
  }

  function ab1(channels, well) {
    const text = (s) => new TextEncoder().encode(s);
    const tags = new Map(), set = (name, num, type, esize, n, data) => tags.set(name + num, { name, num, type, esize, n, data });
    channels.forEach((y, i) => {
      const dv = new DataView(new ArrayBuffer(2 * y.length));
      y.forEach((v, k) => dv.setInt16(2 * k, v));
      set('DATA', 9 + i, 4, 2, y.length, new Uint8Array(dv.buffer));
    });
    set('FWO_', 1, 2, 1, 4, text('GATC'));
    set('PBAS', 2, 2, 1, 5, text('NNNNN'));
    set('PLOC', 2, 4, 2, 5, new Uint8Array([0, 10, 0, 22, 0, 34, 0, 46, 0, 58]));
    set('TUBE', 1, 18, 1, well.length + 1, new Uint8Array([well.length, ...text(well)]));
    const head = new Uint8Array(128);
    head.set(text('ABIF\0etdir'));
    return Sanger.writeAbif(head, tags);
  }

  const swap = { A: 'G', G: 'A', C: 'T', T: 'C' };
  /** What the example reads are compared with: one other base and one extra base. */
  function reference() {
    seed = 7;
    const seq = dna(420);
    return { name: 'voorbeeld', seq: seq.slice(0, 150) + swap[seq[150]] + seq.slice(151, 300) + swap[seq[300]] + seq.slice(300) };
  }

  /** Forward and reverse of one fragment with a mixed position, that differ at one base, and a failed reaction. */
  function run() {
    seed = 7;
    const seq = dna(420), at = 260, other = seq.slice(0, at) + (seq[at] === 'A' ? 'G' : 'A') + seq.slice(at + 1);
    const noise = [1, 2, 3, 4].map(() => Int16Array.from({ length: 5000 }, () => random() * 60));
    return [
      { name: 'A1_voorbeeld_fw.ab1', bytes: ab1(traces(seq.slice(0, 340), 330, { 200: swap[seq[200]] }), 'A1') },
      { name: 'B1_voorbeeld_rv.ab1', bytes: ab1(traces(Sanger.revcomp(other.slice(90)), 280, { 219: Sanger.pair[swap[seq[200]]] }), 'B1') },
      { name: 'C1_voorbeeld_mislukt.ab1', bytes: ab1(noise, 'C1') },
    ];
  }
  return { random, dna, traces, ab1, run, reference };
})();
