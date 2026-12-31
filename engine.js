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

  // best보다 순위가 높은 단어 하나를 고르되, best의 절반까지만 당겨 준다(900위면 450~899위).
  // 1000위 안에 든 단어가 없으면 best에 1001을 준다. 맞는 것이 없으면 null
  // kinds: [10위 이내 초성, 11~100위 첫 글자+초성, 101위부터 단어 전체]
  pickHint(best, kinds, lastRank) {
    let ranks = [];
    for (let r = Math.max(1, best >> 1); r < best && r < this.nearest.length; r++)
      if (kinds[r <= 10 ? 0 : r <= 100 ? 1 : 2]) ranks.push(r);
    if (ranks.length > 1) ranks = ranks.filter(r => r !== lastRank);   // 같은 힌트가 연달아 나오지 않게 한다.
    if (!ranks.length) return null;
    const rank = ranks[Math.floor(Math.random() * ranks.length)];
    return { rank, text: Engine.mask(this.nearest[rank].word, rank) };
  }

  static mask(word, rank) {
    if (rank > 100) return word;
    return [...word].map((c, i) => {
      // 한 글자 단어는 첫 글자가 곧 전체라서 초성만 보여준다.
      if (rank > 10 && i === 0 && word.length > 1) return c;
      const n = c.charCodeAt(0) - 0xAC00;
      return n >= 0 && n < 11172 ? 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'[Math.floor(n / 588)] : c;
    }).join('');
  }
}
if (typeof module !== 'undefined') module.exports = Engine;
