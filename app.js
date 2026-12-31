'use strict';
const $ = id => document.getElementById(id);
const DATA_CACHE = 'terms-data-1';   // 단어 데이터를 바꾸면 번호를 올린다.
const FIRST_DAY = Date.UTC(2022, 3, 1);
const DAY = 86400000;

let engine, game, rows = [], latest = null, byOrder = false;

// 원본과 같은 계산: 한국 시간 날짜 - 2022-04-01
const today = () => Math.max(0, Math.floor((Date.now() + 9 * 3600000 - FIRST_DAY) / DAY));
const score = r => (r.sim * 100).toFixed(2);
const rankText = r => r.rank === 0 ? '정답 ♥' : r.rank > 0 ? r.rank + '위' : '1000위 밖';
const finished = () => game.solved || game.gaveUp;
const say = text => { $('message').textContent = text; $('message').className = ''; };
const bestRank = () => Math.min(1001, ...rows.filter(x => x.r.rank > 0).map(x => x.r.rank));

// ---- 순위에 따라 표정이 바뀌는 토끼. PC판 Cute.cs의 Mascot.Draw와 같은 그림이다. ----
function rabbit(mood) {
  const sad = mood === 'sad', smiling = mood === 'excited' || mood === 'solved';
  const ear = side => `<g transform="translate(${50 + side * (sad ? 16 : 20)} 44) rotate(${side * (sad ? 48 : 13)})">
    <ellipse cy="-14" rx="11" ry="22" fill="#fff" stroke="#e292aa" stroke-width="2.4"/><ellipse cy="-15" rx="5.5" ry="14" fill="#ffcddc"/></g>`;
  const eye = x => smiling
    ? `<path d="M${x} 65q6-9 12 0" fill="none" stroke="#4e3842" stroke-width="2.8" stroke-linecap="round"/>`
    : `<ellipse cx="${x + 6}" cy="63.2" rx="6" ry="7.2" fill="#4e3842"/><ellipse cx="${x + 4.5}" cy="60.7" rx="2.5" ry="2.7" fill="#fff"/><circle cx="${x + 8.3}" cy="66.3" r="1.3" fill="#fff"/>`;
  const heart = (x, y, r, c) => `<path fill="${c}" d="M${x} ${y + r}C${x - r * 2} ${y - r * .3} ${x - r * .8} ${y - r * 1.4} ${x} ${y - r * .4}C${x + r * .8} ${y - r * 1.4} ${x + r * 2} ${y - r * .3} ${x} ${y + r}"/>`;
  const w = smiling ? 7.5 : 5;
  const mouth = sad
    ? '<path d="M45 81q5-6 10 0" fill="none" stroke="#4e3842" stroke-width="2.8" stroke-linecap="round"/><ellipse cx="30" cy="75" rx="3" ry="4" fill="#96cdf5"/>'
    : mood === 'curious'
      ? '<path d="M43 74q3.5 6 7 0q3.5 6 7 0" fill="none" stroke="#4e3842" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>'
      : `<path d="M${50 - w} 74h${w * 2}a${w} ${w * 1.2} 0 0 1-${w * 2} 0" fill="#4e3842"/><ellipse cx="50" cy="${74 + w * .82}" rx="${w * .54}" ry="${w * .3}" fill="#ffaac2"/>`;
  return `<svg viewBox="0 0 100 100">${ear(-1)}${ear(1)}
    <path d="M50 33C74 33 90 46 92 66C94 87 74 95 50 95C26 95 6 87 8 66C10 46 26 33 50 33Z" fill="#fff" stroke="#e292aa" stroke-width="2.4"/>
    <ellipse cx="21" cy="77" rx="8" ry="5" fill="#ffaac2"/><ellipse cx="79" cy="77" rx="8" ry="5" fill="#ffaac2"/>
    ${eye(26)}${eye(62)}<ellipse cx="50" cy="69.8" rx="2.5" ry="1.8" fill="#ffaac2"/>${mouth}
    ${sad ? '' : '<g transform="translate(71 40) rotate(18)"><path d="M0 0L-11-7V7ZM0 0L11-7V7Z" fill="#d64672"/><circle r="3.5" fill="#ffaac2"/></g>'}
    ${mood === 'solved' ? heart(50, 14, 6, '#d64672') + heart(8, 34, 4.5, '#ffaac2') + heart(93, 34, 4.5, '#ffaac2') : ''}</svg>`;
}
let shownMood = '';
function setMood(mood) {
  if (mood !== shownMood) $('rabbit').innerHTML = rabbit(shownMood = mood);
}

// ---- 기록: 문제마다 localStorage 항목 하나 ----
const KEY = 'puzzle-';
function loadGame(puzzle) {
  try {
    const g = JSON.parse(localStorage.getItem(KEY + puzzle));
    if (g && Array.isArray(g.guesses)) return g;
  } catch (e) { /* 손상된 기록은 새로 시작한다. */ }
  return { guesses: [], solved: false, gaveUp: false };
}
function saveGame() {
  try { localStorage.setItem(KEY + engine.puzzle, JSON.stringify(game)); return true; }
  catch (e) { return false; }
}
function allGames() {
  const all = new Map();
  for (let i = 0; i < localStorage.length; i++) {
    const m = /^puzzle-(\d+)$/.exec(localStorage.key(i));
    if (m) all.set(+m[1], loadGame(+m[1]));
  }
  return all;
}

// 힌트 설정 네 칸: 사용, 10위 이내, 11~100위, 101위부터
function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem('settings'));
    if (Array.isArray(s) && s.length === 4) return s.map(Boolean);
  } catch (e) { /* 손상된 설정은 기본값으로 */ }
  return [false, true, true, true];
}
let hintSettings = loadSettings(), lastHint = null;

// ---- 단어 데이터: 한 번 받으면 기기에 저장해 두고 쓴다 ----
async function getFile(url, expected, onBytes) {
  const cache = 'caches' in window ? await caches.open(DATA_CACHE) : null;
  const hit = cache && await cache.match(url);
  if (hit) {
    const b = await hit.arrayBuffer();
    if (!expected || b.byteLength === expected) { onBytes(b.byteLength); return { buf: b, stored: true }; }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(url + ' ' + res.status);
  const chunks = [];
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    onBytes(value.length);
  }
  const buf = await new Blob(chunks).arrayBuffer();
  if (expected && buf.byteLength !== expected) throw new Error(url + ' 크기가 다릅니다.');
  let stored = false;
  if (cache) try { await cache.put(url, new Response(buf)); stored = true; } catch (e) { /* 저장 공간 부족 */ }
  return { buf, stored };
}

async function loadData() {
  const first = await getFile('data/words.json', 0, () => {});
  const meta = JSON.parse(new TextDecoder().decode(first.buf));
  const total = meta.parts.reduce((a, b) => a + b, 0);
  const bytes = new Uint8Array(total);
  let got = 0, at = 0, stored = first.stored;
  for (let i = 0; i < meta.parts.length; i++) {
    const f = await getFile('data/v' + i + '.bin', meta.parts[i], n => {
      got += n;
      say('단어를 챙기고 있어요. ' + Math.min(100, Math.floor(got / total * 100)) + '%');
    });
    bytes.set(new Uint8Array(f.buf), at);
    at += meta.parts[i];
    stored = stored && f.stored;
  }
  engine = new Engine(meta, new Int16Array(bytes.buffer));
  return stored;
}

// ---- 화면 ----
function open(puzzle) {
  if (!(puzzle >= 0 && puzzle <= today())) return;
  engine.load(puzzle);
  game = loadGame(puzzle);
  latest = null;
  lastHint = null;
  $('tip').hidden = true;
  rows = game.guesses.map(w => engine.guess(w)).filter(Boolean).map((r, i) => ({ no: i + 1, r }));
  $('title').textContent = puzzle + '번째 문제';
  $('date').textContent = new Date(FIRST_DAY + puzzle * DAY).toISOString().slice(0, 10) + (puzzle === today() ? ' · 오늘' : '');
  const n = engine.nearest;
  $('hint').textContent = '1위 ' + score(n[1]) + ' · 10위 ' + score(n[10]) + ' · 1000위 ' + score(n[1000]);
  $('prev').disabled = puzzle === 0;
  $('next').disabled = puzzle >= today();
  $('input').value = '';
  if (finished()) sayFinished();
  else say(rows.length ? '다시 왔네요! 지금까지 ' + rows.length + '번 추측했어요.' : '어떤 단어일까요? 뜻이 가까울수록 유사도가 높아요!');
  fill();
}

function sayFinished() {
  const hit = rows.find(x => x.r.rank === 0);
  if (game.solved) {
    say("딩동댕! 정답은 '" + engine.secret + "' ♥ " + (hit ? hit.no : rows.length) + '번 만에 맞혔어요.' + (game.hints ? ' (힌트 ' + game.hints + '번)' : ''));
    $('message').className = 'win';
  } else say("아쉬워요... 정답은 '" + engine.secret + "'였어요.");
}

function cell(tr, cls, text) {
  const td = tr.insertCell();
  td.className = cls;
  td.textContent = text;
  return td;
}

// 유사도(또는 입력 순서) 순. 최근 입력은 배경색으로만 표시한다.
function fill() {
  const sorted = [...rows].sort(byOrder ? (a, b) => b.no - a.no : (a, b) => b.r.sim - a.r.sim);
  const body = document.createElement('tbody');
  body.id = 'list';
  let mark = null;
  for (const x of sorted) {
    const tr = body.insertRow();
    if (x.r.rank === 0) tr.classList.add('answer');
    if (x === latest) { tr.classList.add('latest'); mark = tr; }
    cell(tr, 'n', x.no);
    cell(tr, 'w', x.r.word);
    cell(tr, 's', score(x.r));
    // 1000위 밖은 막대를 그리지 않는다. 막대는 순위에 따라 30~100%
    const td = cell(tr, 'r', ''), box = document.createElement('span'), text = document.createElement('b');
    if (x.r.rank < 0) { box.className = 'far'; box.textContent = rankText(x.r); }
    else {
      const bar = document.createElement('i');
      bar.style.width = 30 + 70 * (1001 - Math.max(1, x.r.rank)) / 1000 + '%';
      text.textContent = rankText(x.r);
      box.className = 'track';
      box.append(bar, text);
    }
    td.append(box);
  }
  $('list').replaceWith(body);
  $('table').hidden = !rows.length;
  $('empty').hidden = !!rows.length;
  // scrollIntoView는 화면 전체를 움직일 수 있어서, 안 보일 때만 목록 안에서 스크롤한다.
  const area = $('scroll'), head = 40;
  if (!mark) area.scrollTop = 0;
  else {
    const a = area.getBoundingClientRect(), m = mark.getBoundingClientRect();
    if (m.top < a.top + head) area.scrollTop -= a.top + head - m.top;
    else if (m.bottom > a.bottom - 8) area.scrollTop += m.bottom - a.bottom + 8;
  }
  const best = bestRank();
  setMood(game.solved ? 'solved' : game.gaveUp ? 'sad' : best <= 100 ? 'excited' : best <= 1000 ? 'happy' : 'curious');
  $('tipButton').hidden = !hintSettings[0];
  $('giveup').disabled = $('tipButton').disabled = finished();
  $('nearest').disabled = $('copy').disabled = !finished();
}

function submit() {
  const text = $('input').value.trim().normalize('NFC');
  if (!text) return;
  const r = engine.guess(text);
  if (!r) { say("'" + text + "'은(는) 모르는 단어예요. 다른 말로 해 볼까요?"); $('input').select(); return; }
  let row = rows.find(x => x.r.word === r.word), saved = true;
  const repeated = !!row;
  if (!row) {
    row = { no: rows.length + 1, r };
    rows.push(row);
    game.guesses.push(r.word);
  }
  if (r.rank === 0 && !finished()) game.solved = true;
  saved = saveGame();
  latest = row;
  if (r.rank === 0) sayFinished();
  else say((repeated ? '이미 했어요! ' : '') + "'" + r.word + "' 유사도 " + score(r) + ', ' + rankText(r));
  if (!saved) say('저장 공간이 없어서 기록을 저장하지 못했어요.');
  fill();
  $('input').value = '';
}

let onOk = null;
function show(content, ok) {
  $('dialogBody').replaceChildren(content);
  onOk = ok || null;
  $('dialogCancel').hidden = !ok;
  $('dialog').showModal();
  $('dialogBody').scrollTop = 0;
}

function showNearest() {
  const t = document.createElement('table');
  engine.nearest.forEach((n, i) => {
    const tr = t.insertRow();
    cell(tr, 'n', i === 0 ? '♥' : i);
    cell(tr, 'w', n.word);
    cell(tr, 's', score(n));
  });
  show(t);
}

function askNumber() {
  const input = document.createElement('input');
  input.inputMode = 'numeric';
  input.setAttribute('aria-label', '문제 번호');
  input.value = engine.puzzle;
  const ok = () => {
    const n = Number(input.value);
    if (Number.isInteger(n) && n >= 0 && n <= today()) open(n);
    else say('0부터 ' + today() + '까지 적어 주세요.');
  };
  input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('dialogOk').click(); } };
  show(input, ok);
  input.select();
}

function openRandom() {
  const played = allGames(), left = [];
  for (let i = 0; i < today(); i++) if (!played.has(i) && i !== engine.puzzle) left.push(i);
  if (left.length) open(left[Math.floor(Math.random() * left.length)]);
  else say('아직 안 푼 지난 문제가 없어요.');
}

function showStats() {
  const all = [...allGames().values()];
  const solved = all.filter(g => g.solved).length, gave = all.filter(g => g.gaveUp).length;
  show('맞힌 문제: ' + solved + '\n포기한 문제: ' + gave + '\n진행 중: ' + (all.length - solved - gave)
    + '\n전체 추측 횟수: ' + all.reduce((a, g) => a + g.guesses.length, 0)
    + '\n힌트 사용: ' + all.reduce((a, g) => a + (g.hints || 0), 0));
}

function giveHint() {
  const best = bestRank();
  const h = engine.pickHint(best, hintSettings.slice(1), lastHint ? lastHint.rank : 0);
  if (!h) { say(best === 1 ? '이미 1위 단어를 찾았어요. 남은 건 정답뿐이에요!' : '지금 순위에 맞는 힌트 종류가 설정에서 꺼져 있어요.'); return; }
  lastHint = h;
  game.hints = (game.hints || 0) + 1;
  saveGame();
  $('tip').textContent = '힌트  ' + h.rank + "위 단어는 '" + h.text + "'";
  $('tip').hidden = false;
}

function showSettings() {
  const box = document.createDocumentFragment();
  const checks = ['힌트 사용', '10위 이내: 초성', '11~100위: 첫 글자 + 초성', '101위부터: 단어 전체'].map((name, i) => {
    const label = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox';
    c.checked = hintSettings[i];
    label.append(c, name);
    box.append(label);
    return c;
  });
  const sync = () => checks.slice(1).forEach(c => { c.disabled = !checks[0].checked; });
  checks[0].onchange = sync;
  sync();
  show(box, () => {
    hintSettings = checks.map(c => c.checked);
    try { localStorage.setItem('settings', JSON.stringify(hintSettings)); } catch (e) { say('설정을 저장하지 못했어요.'); }
    fill();
  });
}

async function copyResult() {
  const hit = rows.find(x => x.r.rank === 0);
  const best = rows.filter(x => x.r.rank !== 0).sort((a, b) => b.r.sim - a.r.sim)[0];
  let s = engine.puzzle + '번째 문제를 ' + (game.solved && hit ? '풀었습니다!\n추측 횟수: ' + hit.no : '포기했습니다.\n추측 횟수: ' + rows.length);
  if (best) s += '\n최대 유사도: ' + score(best.r);
  if (game.hints) s += '\n힌트 사용: ' + game.hints;
  try { await navigator.clipboard.writeText(s); say('결과를 복사했어요. 정답은 들어 있지 않아요.'); }
  catch (e) { say('복사하지 못했어요.'); }
}

const HELP = () => `단어를 적으면 정답과 뜻이 얼마나 가까운지 유사도로 알려줍니다.
유사도 1000위 안에 들면 순위와 막대가 표시됩니다. 막대가 길수록 정답에 가까워요.
'설정'에서 힌트를 켜면 '힌트' 버튼이 생깁니다. 지금 최고 순위와 그 절반 사이의 단어를 하나씩 알려줍니다.
'#' 제목을 누르면 추측한 순서로, 다른 제목을 누르면 유사도 순으로 정렬합니다.

입력할 수 있는 단어: ${engine.words.length.toLocaleString('ko-KR')}개

비공식 오프라인 버전입니다.
원작: 뉴스젤리 꼬맨틀 (GPL v3) · Semantle, Semantlich 기반
단어 벡터: fastText (CC BY-SA 3.0)
한국어 사전: hunspell-dict-ko`;

function bind() {
  $('today').onclick = () => open(today());
  $('prev').onclick = () => open(engine.puzzle - 1);
  $('next').onclick = () => open(engine.puzzle + 1);
  $('go').onclick = askNumber;
  $('random').onclick = openRandom;
  $('stats').onclick = showStats;
  $('settings').onclick = showSettings;
  $('tipButton').onclick = giveHint;
  $('form').onsubmit = e => { e.preventDefault(); submit(); };
  // 엔터를 폼 전송으로 넘기지 않아야 키보드가 닫히지 않는다. 한글 조합 중이면 폼 전송에 맡긴다.
  $('input').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
  // 버튼을 눌러도 입력칸의 포커스를 뺏지 않아 키보드가 그대로 있다.
  for (const id of ['add', 'tipButton']) $(id).onmousedown = e => e.preventDefault();
  $('byNo').onclick = () => { byOrder = true; fill(); };
  for (const id of ['bySim', 'bySim2', 'bySim3']) $(id).onclick = () => { byOrder = false; fill(); };
  $('giveup').onclick = () => show('이 문제를 포기하고 정답을 볼까요?', () => {
    game.gaveUp = true;
    saveGame();
    sayFinished();
    fill();
  });
  $('nearest').onclick = showNearest;
  $('copy').onclick = copyResult;
  $('previous').onclick = () => {
    if (engine.puzzle === 0) say('첫 문제라서 이전 문제가 없어요.');
    else show((engine.puzzle - 1) + "번째 문제의 정답은 '" + engine.secretOf(engine.puzzle - 1) + "'입니다.");
  };
  $('help').onclick = () => show(HELP());
  $('dialogCancel').onclick = () => $('dialog').close();
  $('dialogOk').onclick = () => { const f = onOk; $('dialog').close(); if (f) f(); };
}

async function start() {
  setMood('curious');
  const buttons = [...document.querySelectorAll('#app button')];
  buttons.forEach(b => { b.disabled = true; });
  const shell = 'serviceWorker' in navigator
    ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => true, () => false)
    : Promise.resolve(false);
  let stored;
  try { stored = await loadData(); }
  catch (e) {
    say('단어를 받지 못했어요. 인터넷에 연결한 뒤 다시 열어 주세요.');
    return;
  }
  buttons.forEach(b => { b.disabled = false; });
  bind();
  open(today());
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  // 화면과 데이터가 모두 기기에 저장됐을 때만 표시한다.
  $('offline').textContent = stored && await shell ? '오프라인 가능' : '온라인 전용';
}
start();
