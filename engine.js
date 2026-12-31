// 유사도와 순위 계산. PC판 Engine.cs와 같은 방식이다.
'use strict';
class Engine {
  constructor(meta, vecs) {
    this.dim = meta.dim;
    this.words = meta.words;
    this.secrets = meta.secrets;
    this.vecs = vecs;
    this.row = new Map(meta.words.map((w, i) => [w, i]));
    this.norms = new Float64Array(meta.words.length);
    for (let r = 0; r < this.norms.length; r++) this.norms[r] = Math.sqrt(this.dot(r, r));
  }

  dot(a, b) {
    const v = this.vecs, d = this.dim;
    let s = 0;
    for (let i = 0, x = a * d, y = b * d; i < d; i++) s += v[x + i] * v[y + i];
    return s;
  }

  secretOf(puzzle) { return this.secrets[puzzle % this.secrets.length]; }

  load(puzzle) {
    this.puzzle = puzzle;
    this.secret = this.secretOf(puzzle);
    const sid = this.row.get(this.secret);
    const n = this.words.length;
    const sims = this.sims = new Float64Array(n);
    for (let r = 0; r < n; r++) {
      const d = this.norms[r] * this.norms[sid];
      sims[r] = d > 0 ? this.dot(r, sid) / d : 0;
    }
    sims[sid] = 1;
    const order = Uint32Array.from(sims, (_, i) => i).filter(i => i !== sid);
    order.sort((a, b) => sims[b] - sims[a]);
    this.nearest = [sid, ...order.subarray(0, 1000)].map(r => ({ word: this.words[r], sim: sims[r] }));
    this.ranks = new Map(this.nearest.map((x, i) => [x.word, i]));
  }

  // 모르는 단어면 null. rank: 0 = 정답, 1~1000 = 순위, -1 = 1000위 밖
  guess(text) {
    const word = text.trim().normalize('NFC');
    const r = this.row.get(word);
    if (r === undefined) return null;
    const rank = this.ranks.get(word);
    return { word, sim: this.sims[r], rank: rank === undefined ? -1 : rank };
  }
}
if (typeof module !== 'undefined') module.exports = Engine;
