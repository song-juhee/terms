'use strict';
const $ = id => document.getElementById(id);
const DATA_CACHE = 'terms-data-1';   // 단어 데이터를 바꾸면 번호를 올린다.
const FIRST_DAY = Date.UTC(2022, 3, 1);
const DAY = 86400000;

let engine, game, rows = [], latest = null, byOrder = false;

// 원본과 같은 계산: 한국 시간 날짜 - 2022-04-01
const today = () => Math.max(0, Math.floor((Date.now() + 9 * 3600000 - FIRST_DAY) / DAY));
const score = r => (r.sim * 100).toFixed(2);
const rankText = r => r.rank === 0 ? '확정' : r.rank > 0 ? String(r.rank) : '-';
const finished = () => game.solved || game.gaveUp;
const say = text => { $('message').textContent = text; };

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
      say('데이터를 준비하고 있습니다. ' + Math.min(100, Math.floor(got / total * 100)) + '%');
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
  rows = game.guesses.map(w => engine.guess(w)).filter(Boolean).map((r, i) => ({ no: i + 1, r }));
  $('title').textContent = '문서 ' + puzzle + ' · ' + new Date(FIRST_DAY + puzzle * DAY).toISOString().slice(0, 10);
  const n = engine.nearest;
  $('hint').textContent = '기준값 ' + [n[1], n[10], n[1000]].map(score).join(' / ');
  $('prev').disabled = puzzle === 0;
  $('next').disabled = puzzle >= today();
  $('input').value = '';
  if (finished()) sayFinished();
  else say(rows.length ? '등록된 용어 ' + rows.length + '건' : '용어를 입력하세요.');
  fill();
}

function sayFinished() {
  const hit = rows.find(x => x.r.rank === 0);
  say(game.solved ? '확정: ' + engine.secret + ' (' + (hit ? hit.no : rows.length) + '건)' : '마감: ' + engine.secret);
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
    if (x === latest) { tr.className = 'latest'; mark = tr; }
    cell(tr, 'n', x.no);
    cell(tr, 'w', x.r.word);
    cell(tr, 's', score(x.r));
    const td = cell(tr, 'r', rankText(x.r));
    if (x.r.rank >= 0) {
      const p = Math.max(2, (1001 - Math.max(1, x.r.rank)) / 10);
      td.style.background = 'linear-gradient(var(--bar), var(--bar)) no-repeat 0 50% / ' + p + '% 70%';
    }
  }
  $('list').replaceWith(body);
  if (mark) mark.scrollIntoView({ block: 'center' }); else $('scroll').scrollTop = 0;
  $('giveup').disabled = finished();
  $('nearest').disabled = $('copy').disabled = !finished();
}

function submit() {
  const text = $('input').value.trim().normalize('NFC');
  if (!text) return;
  const r = engine.guess(text);
  if (!r) { say("'" + text + "' 사전에 없는 용어입니다."); $('input').select(); return; }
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
  else say((repeated ? '이미 등록됨: ' : '') + r.word + '  ' + score(r) + '  ' + rankText(r));
  if (!saved) say('저장 공간이 없어 기록을 저장하지 못했습니다.');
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
    cell(tr, 'n', i === 0 ? '확정' : i);
    cell(tr, 'w', n.word);
    cell(tr, 's', score(n));
  });
  show(t);
}

function askNumber() {
  const input = document.createElement('input');
  input.inputMode = 'numeric';
  input.setAttribute('aria-label', '문서 번호');
  input.value = engine.puzzle;
  const ok = () => {
    const n = Number(input.value);
    if (Number.isInteger(n) && n >= 0 && n <= today()) open(n);
    else say('0부터 ' + today() + '까지 입력하세요.');
  };
  input.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('dialogOk').click(); } };
  show(input, ok);
  input.select();
}

function openRandom() {
  const played = allGames(), left = [];
  for (let i = 0; i < today(); i++) if (!played.has(i) && i !== engine.puzzle) left.push(i);
  if (left.length) open(left[Math.floor(Math.random() * left.length)]);
  else say('남은 문서가 없습니다.');
}

function showStats() {
  const all = [...allGames().values()];
  const solved = all.filter(g => g.solved).length, gave = all.filter(g => g.gaveUp).length;
  show('확정: ' + solved + '\n마감: ' + gave + '\n진행 중: ' + (all.length - solved - gave)
    + '\n등록 용어: ' + all.reduce((a, g) => a + g.guesses.length, 0));
}

async function copyResult() {
  const hit = rows.find(x => x.r.rank === 0);
  const best = rows.filter(x => x.r.rank !== 0).sort((a, b) => b.r.sim - a.r.sim)[0];
  let s = engine.puzzle + '번째 문제를 ' + (game.solved && hit ? '풀었습니다!\n추측 횟수: ' + hit.no : '포기했습니다.\n추측 횟수: ' + rows.length);
  if (best) s += '\n최대 유사도: ' + score(best.r);
  try { await navigator.clipboard.writeText(s); say('복사했습니다.'); }
  catch (e) { say('복사하지 못했습니다.'); }
}

const HELP = () => `단어를 입력하면 정답과 뜻이 얼마나 가까운지 알려줍니다.
'값'은 유사도, '비고'는 순위입니다. 1000위 밖이면 '-'로 표시됩니다.
'기준값'은 정답과 1번째 / 10번째 / 1000번째로 가까운 단어의 유사도입니다.
'마감'은 포기하기, '확정'은 정답, '문서'는 문제 번호입니다.
'No' 제목을 누르면 입력한 순서로, 다른 제목을 누르면 유사도 순으로 정렬합니다.

입력할 수 있는 단어: ${engine.words.length.toLocaleString('ko-KR')}개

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
  $('form').onsubmit = e => { e.preventDefault(); submit(); };
  $('byNo').onclick = () => { byOrder = true; fill(); };
  for (const id of ['bySim', 'bySim2', 'bySim3']) $(id).onclick = () => { byOrder = false; fill(); };
  $('giveup').onclick = () => show('마감하고 결과를 확인할까요?', () => {
    game.gaveUp = true;
    saveGame();
    sayFinished();
    fill();
  });
  $('nearest').onclick = showNearest;
  $('copy').onclick = copyResult;
  $('previous').onclick = () => {
    if (engine.puzzle === 0) say('이전 문서가 없습니다.');
    else show('문서 ' + (engine.puzzle - 1) + ': ' + engine.secretOf(engine.puzzle - 1));
  };
  $('help').onclick = () => show(HELP());
  $('dialogCancel').onclick = () => $('dialog').close();
  $('dialogOk').onclick = () => { const f = onOk; $('dialog').close(); if (f) f(); };
}

async function start() {
  const buttons = [...document.querySelectorAll('#app button')];
  buttons.forEach(b => { b.disabled = true; });
  const shell = 'serviceWorker' in navigator
    ? navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => true, () => false)
    : Promise.resolve(false);
  let stored;
  try { stored = await loadData(); }
  catch (e) {
    say('데이터를 받지 못했습니다. 인터넷에 연결한 뒤 다시 열어 주세요.');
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
