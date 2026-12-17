/* Juiz de truco — app web
   Câmera em tela cheia, leitura das cartas tipo "scanner" (só lê quando a mesa para de mexer e recorta a área que mudou),
   vez de cada jogador, 3 rodadas por mão, truco/retruco/vale quatro, placar e voz natural em português. */
(() => {
'use strict';

/* ================= Cartas e força ================= */
const SUITS = [['E', 'Espadas'], ['P', 'Paus'], ['C', 'Copas'], ['O', 'Ouros']];
const NUMS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const NUMNAME = { 1: 'Ás', 10: 'Sota (10)', 11: 'Cavalo (11)', 12: 'Rei (12)' };
const SPOKEN = { 1: 'Ás', 2: 'Dois', 3: 'Três', 4: 'Quatro', 5: 'Cinco', 6: 'Seis', 7: 'Sete', 10: 'Dez', 11: 'Onze', 12: 'Doze' };
const TIERS = [
  ['Ás de Espadas', ['E1']], ['Ás de Paus', ['P1']], ['7 de Espadas', ['E7']], ['7 de Ouros', ['O7']],
  ['Todos os 3', ['E3', 'P3', 'C3', 'O3']], ['Todos os 2', ['E2', 'P2', 'C2', 'O2']], ['Ás de Copas e de Ouros', ['C1', 'O1']],
  ['Todos os 12', ['E12', 'P12', 'C12', 'O12']], ['Todos os 11', ['E11', 'P11', 'C11', 'O11']], ['Todos os 10', ['E10', 'P10', 'C10', 'O10']],
  ['7 de Copas e de Paus', ['C7', 'P7']], ['Todos os 6', ['E6', 'P6', 'C6', 'O6']], ['Todos os 5', ['E5', 'P5', 'C5', 'O5']], ['Todos os 4', ['E4', 'P4', 'C4', 'O4']],
];
const POS = {}; TIERS.forEach(([, ids], i) => ids.forEach(id => { POS[id] = i; }));
const img = id => 'cards/' + id + '.webp';
const suitName = id => SUITS.find(s => s[0] === id[0])[1];
const num = id => +id.slice(1);
const cardName = id => (NUMNAME[num(id)] || num(id)) + ' de ' + suitName(id);
const spokenCard = id => SPOKEN[num(id)] + ' de ' + suitName(id).toLowerCase();

const MODEL_NAMES = ['10B','10C','10E','10O','11B','11C','11E','11O','12B','12C','12E','12O','1B','1C','1E','1O','2B','2C','2E','2O','3B','3C','3E','3O','4B','4C','4E','4O','5B','5C','5E','5O','6B','6C','6E','6O','7B','7C','7E','7O','8B','8C','8E','8O','9B','9C','9E','9O','J'];
const SUIT_MAP = { B: 'P', C: 'C', E: 'E', O: 'O' };
function toCard(cls) {
  const m = /^(\d+)([BCEO])$/.exec(MODEL_NAMES[cls] || '');
  if (!m) return null;
  const n = +m[1];
  return n === 8 || n === 9 ? null : SUIT_MAP[m[2]] + n;
}
const SEAT_COLORS = ['#ffcf3f', '#5ec8ff', '#ff8a6b', '#7ee081', '#c99bff', '#ffa94d'];
const VALUE_NAMES = { 1: 'Truco!', 2: 'Retruco!', 3: 'Vale quatro!', 4: 'Vale quatro' };

/* ================= Ajustes ================= */
const DEFAULTS = { n: 2, names: ['', '', '', '', '', ''], target: 24, mode: 'turn', reset: 4, thr: 0.6, camera: '', voice: 'natural', sayTurn: true, sayCards: false, orient: 'any', rot: 0 };
let S = { ...DEFAULTS };
try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('juiz-truco-2') || '{}') }; } catch (e) { /* sem armazenamento */ }
if (!Array.isArray(S.names)) S.names = DEFAULTS.names.slice();
const saveS = () => { try { localStorage.setItem('juiz-truco-2', JSON.stringify(S)); } catch (e) { /* ok */ } };
const pname = i => (S.names[i] || '').trim() || 'Jogador ' + (i + 1);
const teamOf = i => S.n === 2 ? i : i % 2;
const teamSeats = t => Array.from({ length: S.n }, (_, i) => i).filter(i => teamOf(i) === t);
const teamName = t => S.n === 2 ? pname(t) : 'Time ' + (t ? 'B' : 'A');
const teamWho = t => teamSeats(t).map(pname).join(' e ');
const teamSpoken = t => S.n === 2 ? pname(t) : 'O time de ' + teamWho(t);

/* ================= Estado da partida ================= */
const emptyTable = () => Array.from({ length: 6 }, () => ({ card: null, det: null, fixed: false }));
function freshMatch() {
  return { score: [0, 0], hand: 1, mao: 0, leader: 0, value: 1, rounds: [], table: emptyTable(), used: [], roundDone: false, handDone: false, over: false, log: [], undo: [] };
}
let G = freshMatch();
try { const saved = JSON.parse(localStorage.getItem('juiz-truco-partida') || 'null'); if (saved && saved.score) G = { ...freshMatch(), ...saved }; } catch (e) { /* ok */ }
const saveG = () => { try { localStorage.setItem('juiz-truco-partida', JSON.stringify(G)); } catch (e) { /* ok */ } };
const usedSet = () => new Set([...G.used, ...G.table.slice(0, S.n).map(s => s.card).filter(Boolean), ...G.table.slice(0, S.n).map(s => s.det).filter(Boolean)]);

const order = () => Array.from({ length: S.n }, (_, k) => (G.leader + k) % S.n);
const nextSeat = () => order().find(i => !G.table[i].card);

function roundResult() {
  const played = order().filter(i => G.table[i].card).map(i => ({ i, c: G.table[i].card, p: POS[G.table[i].card] }));
  if (!played.length) return null;
  const best = Math.min(...played.map(x => x.p));
  const top = played.filter(x => x.p === best);
  const teams = new Set(top.map(x => teamOf(x.i)));
  return { top, tie: teams.size > 1, full: played.length === S.n, winSeat: top[0].i };
}
function decideHand(r, maoTeam) {
  const w = t => r.filter(x => x === t).length;
  if (w(0) >= 2) return 0;
  if (w(1) >= 2) return 1;
  const [a, b, c] = r;
  if (r.length >= 2) {
    if (a === 'tie' && b !== 'tie') return b;
    if (a !== 'tie' && b === 'tie') return a;
  }
  if (r.length === 3) {
    if (a !== 'tie' && b !== 'tie' && a !== b) return c === 'tie' ? a : c;
    if (a === 'tie' && b === 'tie') return c === 'tie' ? maoTeam : c;
  }
  return null;
}

/* Pontos */
function addPoints(team, pts, reason) {
  G.undo.push(JSON.stringify({ score: G.score, log: G.log, over: G.over }));
  if (G.undo.length > 20) G.undo.shift();
  G.score[team] = Math.max(0, G.score[team] + pts);
  G.log.push((pts >= 0 ? '+' : '') + pts + ' ' + teamName(team) + ' · ' + reason);
  if (G.score[team] >= S.target && !G.over) {
    G.over = true;
    say('Fim de jogo! ' + teamSpoken(team) + ' venceu a partida, ' + G.score[team] + ' a ' + G.score[1 - team] + '!', true);
    toast('🏆 ' + teamName(team) + ' venceu!', 6000);
  }
  saveG(); render();
}

/* ================= Fluxo do jogo ================= */
function placeCard(id, seat, fromCamera) {
  if (G.over) return;
  if (G.handDone) newHand(true);
  else if (G.roundDone) nextRound(true);
  let k = seat;
  if (k == null) k = nextSeat();
  if (k == null) return;
  G.table[k] = { card: id, det: id, fixed: false };
  saveG();
  const r = roundResult();
  if (r && r.full) { resolveRound(); return; }
  render();
  const nx = nextSeat();
  if (fromCamera) {
    const parts = [];
    if (S.sayCards) parts.push(pname(k) + ', ' + spokenCard(id) + '.');
    if (S.sayTurn && nx != null) parts.push('Vez de ' + pname(nx) + '.');
    if (parts.length) say(parts.join(' '));
  }
}

function resolveRound() {
  const r = roundResult();
  G.leaderBefore = G.leader;
  G.roundDone = true;
  const res = r.tie ? 'tie' : teamOf(r.winSeat);
  G.rounds.push(res);
  const nth = ['Primeira', 'Segunda', 'Terceira'][G.rounds.length - 1];
  let msg = r.tie ? nth + ' rodada empardou.' : pname(r.winSeat) + ' ganhou a ' + nth.toLowerCase() + ' com ' + spokenCard(r.top[0].c) + '.';
  if (!r.tie) G.leader = r.winSeat;
  const hw = decideHand(G.rounds, teamOf(G.mao));
  if (hw != null || G.rounds.length >= 3) {
    const team = hw == null ? teamOf(G.mao) : hw;
    G.handDone = true;
    const pts = G.value;
    msg += ' ' + teamSpoken(team) + ' ganha a mão e marca ' + pts + (pts > 1 ? ' pontos.' : ' ponto.');
    addPoints(team, pts, 'mão ' + G.hand + (pts > 1 ? ' (' + VALUE_NAMES[pts - 1].replace('!', '') + ')' : ''));
    if (!G.over) msg += ' Placar: ' + G.score[0] + ' a ' + G.score[1] + '.';
  } else if (S.sayTurn) {
    msg += ' ' + pname(G.leader) + ' começa a próxima.';
  }
  saveG(); render();
  if (!G.over) say(msg, true);
}

function nextRound(silent) {
  if (G.handDone) { newHand(silent); return; }
  G.used.push(...G.table.slice(0, S.n).map(s => s.card).filter(Boolean));
  G.table = emptyTable(); G.roundDone = false;
  saveG(); render();
  if (!silent && S.sayTurn) say('Vez de ' + pname(G.leader) + '.');
}
function newHand(silent) {
  if (G.over) return;
  G.hand++; G.mao = (G.mao + 1) % S.n; G.leader = G.mao; G.value = 1; G.rounds = []; G.used = [];
  G.table = emptyTable(); G.roundDone = false; G.handDone = false;
  saveG(); render();
  if (!silent && S.sayTurn) say('Mão ' + G.hand + '. Vez de ' + pname(G.leader) + '.');
}
function newMatch() {
  G = freshMatch(); G.mao = 0; saveG(); render();
  say('Nova partida! Vez de ' + pname(0) + '.');
}

/* ================= Tela ================= */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT;
function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms); }

function render() {
  // placar
  $('#sc0').textContent = G.score[0]; $('#sc1').textContent = G.score[1];
  $('#scoreSub').textContent = 'até ' + S.target;
  // truco
  $('#trucoTxt').textContent = G.value >= 4 ? 'Vale 4' : VALUE_NAMES[G.value];
  $('#valTxt').textContent = 'vale ' + G.value;
  // vez
  const r = roundResult(), nx = nextSeat();
  const tn = $('#turn'); tn.textContent = '';
  let title, sub;
  if (G.over) { const w = G.score[0] >= S.target ? 0 : 1; title = '🏆 ' + teamName(w) + ' venceu!'; sub = 'Toque no placar para uma nova partida'; }
  else if (G.handDone) { title = 'Mão encerrada'; sub = 'Recolham as cartas. Próxima mão começa com ' + pname((G.mao + 1) % S.n); }
  else if (G.roundDone) { title = r.tie ? 'Empardou' : pname(r.winSeat) + ' ganhou a rodada'; sub = 'Próxima rodada começa com ' + pname(G.leader); }
  else { title = 'Vez de ' + pname(nx); sub = 'Mão ' + G.hand + ' · ' + (G.rounds.length + 1) + 'ª rodada · mão de ' + pname(G.mao) + (G.value > 1 ? ' · valendo ' + G.value : ''); }
  tn.append(title); const sm = document.createElement('small'); sm.textContent = sub; tn.append(sm);
  // rodadas
  $('#rounds').innerHTML = [0, 1, 2].map(i => {
    const x = G.rounds[i];
    const cls = x === undefined ? (i === G.rounds.length && !G.handDone ? 'now' : '') : x === 'tie' ? 'tie' : 't' + x;
    const lab = x === undefined ? (i + 1) + 'ª' : x === 'tie' ? (i + 1) + 'ª empate' : (i + 1) + 'ª ' + (S.n === 2 ? pname(x) : 'Time ' + (x ? 'B' : 'A'));
    return `<span class="${cls}">${esc(lab)}</span>`;
  }).join('');
  // mesa
  const winners = new Set(r && r.full && !r.tie ? r.top.map(x => x.i) : []);
  const el = $('#slots'); el.setAttribute('style', '--n:' + S.n);
  el.innerHTML = order().map(i => {
    const s = G.table[i], c = s.card;
    const cls = ['slot', !G.roundDone && i === nx ? 'next' : '', winners.has(i) ? 'win' : '', r && r.full && c && !winners.has(i) && !r.tie ? 'lose' : ''].join(' ');
    return `<div class="${cls}">
      <div class="nm"><i style="background:${teamOf(i) ? 'var(--t1)' : 'var(--t0)'}"></i>${esc(pname(i))}</div>
      <button class="place" data-i="${i}" aria-label="Carta de ${esc(pname(i))}${c ? ': ' + cardName(c) : ', vazio'}">${c ? `<img src="${img(c)}" alt="">${s.fixed ? '<span class="fix">corrigida</span>' : ''}` : (i === nx ? 'vez' : '')}</button>
      <div class="rk">${c ? (POS[c] + 1) + 'º' : '&nbsp;'}</div>
    </div>`;
  }).join('');
  renderBoard();
}

function renderBoard() {
  $('#scoreInfo').textContent = 'Jogo até ' + S.target + ' · mão ' + G.hand;
  $('#board').innerHTML = [0, 1].map(t => `<div class="team t${t}"><h4>${esc(teamName(t))}</h4>${S.n > 2 ? `<div class="who">${esc(teamWho(t))}</div>` : ''}
    <div class="big">${G.score[t]}</div><div class="bar"><i style="width:${Math.min(100, G.score[t] / S.target * 100)}%"></i></div></div>`).join('');
  $('#adj').innerHTML = [0, 1].map(t => `<div><b>${esc(teamName(t))}</b><div class="btns">
    <button data-t="${t}" data-p="1">+1</button><button data-t="${t}" data-p="2">+2</button><button data-t="${t}" data-p="3">+3</button><button data-t="${t}" data-p="-1">−1</button></div></div>`).join('');
  $('#log').innerHTML = G.log.slice(-30).reverse().map(l => `<li>${esc(l)}</li>`).join('') || '<li>Nenhum ponto ainda.</li>';
}

/* ================= Diálogos ================= */
function openDialog(d) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
function closeDialog(d) { try { d.close(); } catch (e) { d.removeAttribute('open'); } }
$$('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) closeDialog(d); }));

const sheet = $('#sheet');
let sheetMode = 'view', sheetSlot = -1;
$('#picker').innerHTML = SUITS.map(([s, n]) => `<div class="suit"><h3>${n}</h3><div class="cards">${NUMS.map(k =>
  `<figure><button data-id="${s}${k}" aria-label="${cardName(s + k)}, ${POS[s + k] + 1}º mais forte"><img src="${img(s + k)}" alt="" loading="lazy"></button><b>${POS[s + k] + 1}º</b></figure>`).join('')}</div></div>`).join('');
function openSheet(mode, i) {
  sheetMode = mode; sheetSlot = mode === 'pick' ? i : -1;
  $('#sheetTitle').textContent = mode === 'pick' ? 'Carta de ' + pname(i) : 'Cartas do truco';
  $('#sheetSub').textContent = mode === 'pick' ? 'Toque na carta certa. O número embaixo é a força: 1º é a mais forte.' : 'As 40 cartas do jogo. O número embaixo é a força: 1º é a mais forte.';
  $('#rmBtn').hidden = !(mode === 'pick' && G.table[i].card);
  const used = usedSet();
  $$('#picker button').forEach(b => { b.disabled = mode !== 'pick'; b.classList.toggle('used', mode === 'pick' && used.has(b.dataset.id) && G.table[i].card !== b.dataset.id); });
  openDialog(sheet); sheet.scrollTop = 0;
}
$('#picker').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (!b || sheetMode !== 'pick' || sheetSlot < 0) return;
  const id = b.dataset.id, old = G.table[sheetSlot];
  closeDialog(sheet);
  if (old.card) {
    G.table[sheetSlot] = { card: id, det: old.det || id, fixed: !!old.det && old.det !== id };
    saveG();
    if (G.roundDone) { // refaz o resultado da rodada com a carta corrigida
      reopenRound(); const r = roundResult(); if (r && r.full) resolveRound(); else render();
    } else render();
  } else {
    if (G.roundDone || G.handDone) { toast('A rodada já fechou. Use Próxima para começar outra.'); return; }
    placeCard(id, sheetSlot, false);
  }
});
function reopenRound() {
  // desfaz a última rodada fechada (para correções)
  if (!G.roundDone) return;
  const last = G.rounds.pop();
  if (G.handDone && G.undo.length) { const u = JSON.parse(G.undo.pop()); G.score = u.score; G.log = u.log; G.over = u.over; }
  G.handDone = false; G.roundDone = false;
  if (last !== undefined && G.leaderBefore != null) G.leader = G.leaderBefore;
}
$('#rmBtn').addEventListener('click', () => {
  const s = G.table[sheetSlot];
  if (s.det) ignore.set(s.det, performance.now());
  if (G.roundDone) reopenRound();
  G.table[sheetSlot] = { card: null, det: null, fixed: false };
  saveG(); closeDialog(sheet); render();
});
$('#closeSheet').addEventListener('click', () => closeDialog(sheet));
$('#slots').addEventListener('click', e => { const p = e.target.closest('.place'); if (p) openSheet('pick', +p.dataset.i); });
$('#deckBtn').addEventListener('click', () => openSheet('view'));
$('#homeDeck').addEventListener('click', () => openSheet('view'));

// placar
$('#scoreBtn').addEventListener('click', () => { renderBoard(); openDialog($('#scoreDlg')); });
$('#closeScore').addEventListener('click', () => closeDialog($('#scoreDlg')));
$('#pointsBtn').addEventListener('click', () => { renderBoard(); openDialog($('#scoreDlg')); });
$('#adj').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  const t = +b.dataset.t, p = +b.dataset.p;
  addPoints(t, p, p > 0 ? 'pontos avulsos' : 'ajuste');
  if (p > 0) say(teamSpoken(t) + ' marca ' + p + (p > 1 ? ' pontos.' : ' ponto.') + ' Placar: ' + G.score[0] + ' a ' + G.score[1] + '.');
});
$('#undoBtn').addEventListener('click', () => {
  if (!G.undo.length) { toast('Nada para desfazer'); return; }
  const u = JSON.parse(G.undo.pop()); G.score = u.score; G.log = u.log; G.over = u.over; saveG(); render(); toast('Desfeito');
});
$('#newMatchBtn').addEventListener('click', () => {
  const b = $('#newMatchBtn');
  if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Toque de novo para zerar'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Nova partida'; }, 3000); return; }
  b.dataset.sure = ''; b.textContent = 'Nova partida'; closeDialog($('#scoreDlg')); newMatch();
});

// truco
$('#trucoBtn').addEventListener('click', () => {
  if (G.over || G.handDone) { toast('Espere a próxima mão'); return; }
  if (G.value >= 4) { toast('Já está valendo 4'); return; }
  const call = VALUE_NAMES[G.value];
  G.value = G.value === 1 ? 2 : G.value + 1; saveG(); render();
  say(call + ' Agora vale ' + G.value + '.', true);
});
// correu
$('#runBtn').addEventListener('click', () => {
  if (G.over || G.handDone) { toast('Espere a próxima mão'); return; }
  const prize = G.value > 1 ? G.value - 1 : 1;
  $('#runSub').textContent = 'Quem corre entrega ' + prize + (prize > 1 ? ' pontos' : ' ponto') + ' para o outro lado.';
  $('#runChoices').innerHTML = [0, 1].map(t => `<button class="btn" data-t="${t}">${esc(teamName(t))} correu${S.n > 2 ? ' (' + esc(teamWho(t)) + ')' : ''}</button>`).join('');
  openDialog($('#runDlg'));
});
$('#closeRun').addEventListener('click', () => closeDialog($('#runDlg')));
$('#runChoices').addEventListener('click', e => {
  const b = e.target.closest('button[data-t]'); if (!b) return;
  const ran = +b.dataset.t, win = 1 - ran, prize = G.value > 1 ? G.value - 1 : 1;
  closeDialog($('#runDlg'));
  G.handDone = true; G.roundDone = true;
  addPoints(win, prize, 'mão ' + G.hand + ' (' + teamName(ran) + ' correu)');
  say(teamSpoken(ran) + ' correu. ' + teamSpoken(win) + ' marca ' + prize + (prize > 1 ? ' pontos.' : ' ponto.') + (G.over ? '' : ' Placar: ' + G.score[0] + ' a ' + G.score[1] + '.'), true);
});
// próxima
$('#nextBtn').addEventListener('click', () => {
  if (G.over) { renderBoard(); openDialog($('#scoreDlg')); return; }
  markVisibleAsIgnored();
  if (G.handDone) newHand(false);
  else if (G.roundDone) nextRound(false);
  else { toast('A rodada ainda não fechou'); }
});

/* ================= Ajustes ================= */
function renderNames() {
  $$('[data-names]').forEach(box => {
    box.innerHTML = Array.from({ length: S.n }, (_, i) =>
      `<label><span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${teamOf(i) ? 'var(--t1)' : 'var(--t0)'};margin-right:5px"></i>${i + 1}º a jogar${S.n > 2 ? ' · time ' + (teamOf(i) ? 'B' : 'A') : ''}</span><input data-i="${i}" maxlength="16" autocomplete="off" placeholder="Jogador ${i + 1}"></label>`).join('');
    box.querySelectorAll('input').forEach(inp => { inp.value = S.names[+inp.dataset.i] || ''; });
  });
}
function syncSegs() {
  $$('[data-players] button').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.n === S.n)));
  $$('[data-target] button').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.t === S.target)));
}
document.addEventListener('click', e => {
  const p = e.target.closest('[data-players] button[data-n]');
  if (p && +p.dataset.n !== S.n) {
    S.n = +p.dataset.n; saveS(); G = freshMatch(); saveG(); syncSegs(); renderNames(); render();
  }
  const t = e.target.closest('[data-target] button[data-t]');
  if (t) { S.target = +t.dataset.t; saveS(); syncSegs(); render(); }
});
document.addEventListener('input', e => { const i = e.target.closest('[data-names] input'); if (i) { S.names[+i.dataset.i] = i.value; saveS(); } });
document.addEventListener('change', e => {
  const i = e.target.closest('[data-names] input');
  if (!i) return;
  $$('[data-names] input[data-i="' + i.dataset.i + '"]').forEach(x => { if (x !== i) x.value = i.value; });
  render();
});
function syncForm() {
  $('#setMode').value = S.mode; $('#setReset').value = String(S.reset); $('#setThr').value = String(S.thr);
  $('#setVoiceKind').value = S.voice; $('#setSayTurn').checked = S.sayTurn; $('#setSayCards').checked = S.sayCards; $('#setOrient').value = S.orient;
  syncSegs(); renderNames(); voiceStatus();
}
$('#setMode').addEventListener('change', e => { S.mode = e.target.value; saveS(); });
$('#setReset').addEventListener('change', e => { S.reset = +e.target.value; saveS(); });
$('#setThr').addEventListener('change', e => { S.thr = +e.target.value; saveS(); });
$('#setVoiceKind').addEventListener('change', e => { S.voice = e.target.value; saveS(); if (S.voice === 'natural') loadVoice(); voiceStatus(); });
$('#setSayTurn').addEventListener('change', e => { S.sayTurn = e.target.checked; saveS(); });
$('#setSayCards').addEventListener('change', e => { S.sayCards = e.target.checked; saveS(); });
$('#setOrient').addEventListener('change', e => { S.orient = e.target.value; saveS(); applyOrientation(); });
$('#setCamera').addEventListener('change', e => { S.camera = e.target.value; saveS(); if (camOn) startCamera(); });
$('#testVoice').addEventListener('click', () => { unlockAudio(); say('Olá! Eu sou o juiz de truco. Vez de ' + pname(0) + '.', true); });
$('#homeSettings').addEventListener('click', () => { syncForm(); openDialog($('#settings')); });
$('#gameSettings').addEventListener('click', () => { syncForm(); openDialog($('#settings')); });
$('#closeSettings').addEventListener('click', () => closeDialog($('#settings')));
$('#settings').addEventListener('close', render);

/* ================= Voz ================= */
let audioCtx = null, ttsWorker = null, ttsReady = false, ttsLoading = false, ttsProgress = 0, ttsError = '';
const ttsWait = new Map(); let ttsId = 0, sayChain = Promise.resolve(), sayGen = 0, currentSrc = null;
function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* ok */ }
}
function voiceStatus() {
  const el = $('#voiceState'); if (!el) return;
  el.textContent = S.voice !== 'natural' ? '' : ttsReady ? 'Voz natural pronta.' : ttsError ? 'Voz natural indisponível (' + ttsError + '). Usando a voz do aparelho.' : ttsLoading ? 'Baixando a voz natural: ' + ttsProgress + '%. Enquanto isso, usa a voz do aparelho.' : 'A voz natural vai baixar quando a partida começar.';
}
function loadVoice() {
  if (ttsReady || ttsLoading || S.voice !== 'natural') return;
  ttsLoading = true; ttsError = ''; voiceStatus();
  try { ttsWorker = new Worker('tts-worker.js', { type: 'module' }); } catch (e) { ttsLoading = false; ttsError = 'navegador sem suporte'; voiceStatus(); return; }
  ttsWorker.onmessage = e => {
    const m = e.data;
    if (m.type === 'progress') { ttsProgress = m.total ? Math.round(m.got / m.total * 100) : Math.min(99, Math.round(m.got / 640000)); voiceStatus(); }
    else if (m.type === 'ready') { ttsReady = true; ttsLoading = false; voiceStatus(); }
    else if (m.type === 'audio' || m.type === 'error') {
      const w = ttsWait.get(m.id);
      if (w) { ttsWait.delete(m.id); m.type === 'audio' ? w.ok(m) : w.fail(new Error(m.message)); }
      else if (m.type === 'error' && !ttsReady) { ttsLoading = false; ttsError = m.message; voiceStatus(); }
    }
  };
  ttsWorker.onerror = () => { ttsLoading = false; ttsError = 'erro ao carregar'; voiceStatus(); };
  ttsWorker.postMessage({ type: 'load' });
}
function synth(text) {
  return new Promise((ok, fail) => { const id = ++ttsId; ttsWait.set(id, { ok, fail }); ttsWorker.postMessage({ type: 'speak', id, text }); });
}
function playPcm(audio, rate) {
  return new Promise(ok => {
    try {
      unlockAudio();
      const buf = audioCtx.createBuffer(1, audio.length, rate); buf.copyToChannel(audio, 0);
      const src = audioCtx.createBufferSource(); src.buffer = buf; src.connect(audioCtx.destination);
      src.onended = () => ok(); currentSrc = src; src.start();
    } catch (e) { ok(); }
  });
}
function systemSpeak(text) {
  return new Promise(ok => {
    if (!('speechSynthesis' in window)) { ok(); return; }
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'pt-BR'; u.rate = 1.05;
      const vs = speechSynthesis.getVoices();
      const v = vs.find(x => /^pt[-_]br/i.test(x.lang) && /natural|neural|online|google/i.test(x.name)) || vs.find(x => /^pt[-_]br/i.test(x.lang)) || vs.find(x => /^pt/i.test(x.lang));
      if (v) u.voice = v;
      u.onend = u.onerror = () => ok(); speechSynthesis.speak(u);
      setTimeout(ok, 15000);
    } catch (e) { ok(); }
  });
}
function stopSpeech() {
  sayGen++;
  try { if (currentSrc) currentSrc.stop(); } catch (e) { /* ok */ }
  try { speechSynthesis.cancel(); } catch (e) { /* ok */ }
  sayChain = Promise.resolve();
}
function say(text, important) {
  if (S.voice === 'off' || !text) return;
  if (important) stopSpeech();
  const gen = sayGen;
  // começa a sintetizar já, toca na ordem
  const pre = S.voice === 'natural' && ttsReady ? synth(text).catch(() => null) : null;
  sayChain = sayChain.then(async () => {
    if (gen !== sayGen) return;
    const a = pre ? await pre : null;
    if (gen !== sayGen) return;
    if (a) await playPcm(a.audio, a.rate); else await systemSpeak(text);
  });
}

/* ================= Tela cheia, orientação, tela acesa ================= */
const root = document.documentElement;
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
async function enterFullscreen() {
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  if (req && !fsEl()) { try { await req.call(root, { navigationUI: 'hide' }); } catch (e) { /* ok */ } }
  applyOrientation();
}
function applyOrientation() {
  try {
    if (!screen.orientation || !screen.orientation.lock) return;
    if (S.orient === 'any') { screen.orientation.unlock && screen.orientation.unlock(); return; }
    screen.orientation.lock(S.orient).catch(() => {});
  } catch (e) { /* ok */ }
}
$('#fsBtn').addEventListener('click', () => { if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else enterFullscreen(); });
if (!(root.requestFullscreen || root.webkitRequestFullscreen)) $('#fsBtn').hidden = true;
let wakeLock = null;
async function keepAwake() { try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* ok */ } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#game').hidden) keepAwake(); });
$('#dockToggle').addEventListener('click', () => $('#dock').classList.toggle('min'));

/* ================= Reconhecimento (worker) ================= */
let worker = null, modelReady = false, modelLoading = null, pending = null, reqId = 0;
function loadModel() {
  if (modelLoading) return modelLoading;
  modelLoading = (async () => {
    $('#loading').hidden = false;
    const res = await fetch('model/cartas.onnx');
    if (!res.ok) throw new Error('não achei o modelo');
    const total = +res.headers.get('Content-Length') || 31462070;
    const reader = res.body.getReader(); const parts = []; let got = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      parts.push(value); got += value.length;
      const pc = Math.min(100, Math.round(got / total * 100));
      $('#loadBar').style.width = pc + '%'; $('#loadTxt').textContent = pc < 100 ? pc + '%' : 'Preparando…';
    }
    const buf = new Uint8Array(got); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
    worker = new Worker('worker.js');
    await new Promise((ok, fail) => {
      worker.onmessage = e => {
        const m = e.data;
        if (m.type === 'ready') { modelReady = true; ok(); }
        else if (m.type === 'error' && !modelReady) fail(new Error(m.message));
        else if (pending && m.id === pending.id) { const p = pending; pending = null; m.type === 'result' ? p.ok(m) : p.fail(new Error(m.message)); }
      };
      worker.onerror = e => fail(new Error(e.message || 'erro no worker'));
      worker.postMessage({ type: 'load', model: buf.buffer }, [buf.buffer]);
    });
    $('#loading').hidden = true;
  })();
  modelLoading.catch(err => { modelLoading = null; $('#loading').hidden = true; showCamOff('Não deu para carregar o reconhecimento (' + err.message + '). Toque nos lugares da mesa para escolher as cartas.', true); });
  return modelLoading;
}
function infer(data, size) {
  return new Promise((ok, fail) => { const id = ++reqId; pending = { id, ok, fail }; worker.postMessage({ type: 'run', id, data, size, thr: S.thr }, [data.buffer]); });
}

/* ================= Câmera ================= */
const video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
const crop = document.createElement('canvas'); const cctx = crop.getContext('2d', { willReadFrequently: true });
const small = document.createElement('canvas'); const sctx = small.getContext('2d', { willReadFrequently: true });
const vid = { vw: 1280, vh: 720 };
let stream = null, camOn = false, paused = false, loopT = null, busy = false, lastMs = 0;

function setPill(text, cls) { const p = $('#camState'); p.textContent = text; p.className = 'pill ' + (cls || ''); }
function showCamOff(msg, canRetry) { $('#camOffMsg').textContent = msg; $('#camRetry').hidden = !canRetry; $('#camOff').hidden = false; setPill('Sem câmera'); }
async function startCamera() {
  stopCamera();
  $('#camOff').hidden = true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { showCamOff('A câmera só funciona quando o site abre com https. Toque nos lugares da mesa para escolher as cartas.', false); return; }
  setPill('Ligando a câmera…', 'busy');
  const vc = S.camera ? { deviceId: { exact: S.camera } } : { facingMode: { ideal: 'environment' } };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...vc, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (err) {
    if (S.camera) { S.camera = ''; saveS(); return startCamera(); }
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    showCamOff(denied ? 'A câmera não foi liberada. Libere a câmera para este site e toque em Ligar a câmera.' : 'Não achei uma câmera. Toque nos lugares da mesa para escolher as cartas.', true);
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch (e) { /* ok */ }
  const track = stream.getVideoTracks()[0];
  try { const cap = track.getCapabilities ? track.getCapabilities() : {}; if (cap.zoom && cap.zoom.min < 1.0001) await track.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }); } catch (e) { /* ok */ }
  camOn = true; listCameras();
  try { await loadModel(); } catch (e) { return; }
  refSmall = null; prevSmall = null;
  setPill('Olhando a mesa', 'live');
  schedule(0);
}
function stopCamera() {
  camOn = false; clearTimeout(loopT);
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  video.srcObject = null; octx.clearRect(0, 0, overlay.width, overlay.height);
}
async function listCameras() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const sel = $('#setCamera'); sel.innerHTML = '<option value="">Traseira (padrão)</option>';
    devs.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Câmera ' + (i + 1); sel.append(o); });
    sel.value = devs.some(d => d.deviceId === S.camera) ? S.camera : '';
  } catch (e) { /* ok */ }
}
$('#camRetry').addEventListener('click', () => startCamera());

/* --- leitura tipo scanner --- */
const SW = 96;                // largura da imagem pequena usada para ver movimento
let prevSmall = null, refSmall = null, lastMotion = 0, lastFull = 0, lastSeenCard = 0, emptyScans = 0;
let lastDets = [], lastDetsT = 0, scanBox = null, scanBoxT = 0;
const ignore = new Map();

function grabSmall() {
  const sh = Math.max(1, Math.round(SW * vid.vh / vid.vw));
  if (small.width !== SW || small.height !== sh) { small.width = SW; small.height = sh; }
  sctx.drawImage(video, 0, 0, SW, sh);
  const d = sctx.getImageData(0, 0, SW, sh).data, g = new Uint8Array(SW * sh);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
  return { g, w: SW, h: sh };
}
function diffBox(a, b) {
  let n = 0, x1 = 1e9, y1 = 1e9, x2 = -1, y2 = -1;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const i = y * a.w + x;
    if (Math.abs(a.g[i] - b.g[i]) > 28) { n++; if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
  }
  return { n, frac: n / (a.w * a.h), x1, y1, x2, y2 };
}
function motionOf(a, b) { let s = 0; for (let i = 0; i < a.g.length; i += 2) s += Math.abs(a.g[i] - b.g[i]); return s / (a.g.length / 2); }

function schedule(ms) { clearTimeout(loopT); loopT = setTimeout(tick, ms); }
async function tick() {
  if (!camOn) return;
  if (paused || !modelReady || busy || video.readyState < 2 || !video.videoWidth || document.hidden) { schedule(200); return; }
  vid.vw = video.videoWidth; vid.vh = video.videoHeight;
  const now = performance.now();
  const cur = grabSmall();
  if (prevSmall && prevSmall.h === cur.h && motionOf(cur, prevSmall) > 4.5) lastMotion = now;
  prevSmall = cur;
  const stable = now - lastMotion > 450;
  if (!stable) { setPill('Mesa mexendo…', 'busy'); drawOverlay(); schedule(120); return; }

  let region = null;
  if (refSmall && refSmall.h === cur.h) {
    const d = diffBox(cur, refSmall);
    if (d.frac > 0.004) {
      const k = vid.vw / cur.w;
      const bw = (d.x2 - d.x1 + 1) * k, bh = (d.y2 - d.y1 + 1) * k;
      const side = Math.max(bw, bh) * 1.35, minSide = Math.min(vid.vw, vid.vh) * 0.22;
      if (side < Math.min(vid.vw, vid.vh) * 0.75) {
        const s = Math.max(side, minSide), cx = (d.x1 + d.x2 + 1) / 2 * k, cy = (d.y1 + d.y2 + 1) / 2 * k;
        region = { x: Math.max(0, Math.min(vid.vw - s, cx - s / 2)), y: Math.max(0, Math.min(vid.vh - s, cy - s / 2)), s: Math.min(s, vid.vw, vid.vh) };
      } else region = 'full';
    }
  } else region = 'full';
  if (!region && now - lastFull > 2500) region = 'full';
  if (!region) { drawOverlay(); schedule(150); return; }

  busy = true;
  try {
    let dets;
    if (region === 'full') { dets = await scan(0, 0, Math.max(vid.vw, vid.vh), 416, true); lastFull = performance.now(); }
    else { dets = await scan(region.x, region.y, region.s, 320, false); }
    refSmall = cur;
    handleDetections(dets, region === 'full');
    setPill((region === 'full' ? 'Mesa toda' : 'Carta nova') + ' · ' + (lastMs < 1000 ? Math.round(lastMs) + ' ms' : (lastMs / 1000).toFixed(1) + ' s'), 'live');
  } catch (e) { setPill('Erro na leitura, tentando de novo', 'busy'); }
  finally { busy = false; }
  drawOverlay();
  schedule(120);
}
async function scan(x0, y0, side, size, full) {
  if (crop.width !== size) { crop.width = crop.height = size; }
  cctx.fillStyle = '#727272'; cctx.fillRect(0, 0, size, size);
  const k = size / side;
  cctx.drawImage(video, x0, y0, Math.min(side, vid.vw - x0), Math.min(side, vid.vh - y0), 0, 0, Math.min(side, vid.vw - x0) * k, Math.min(side, vid.vh - y0) * k);
  scanBox = { x: x0, y: y0, s: side, full }; scanBoxT = performance.now();
  const px = cctx.getImageData(0, 0, size, size).data, area = size * size, data = new Float32Array(3 * area);
  for (let i = 0, j = 0; i < area; i++, j += 4) { data[i] = px[j] / 255; data[area + i] = px[j + 1] / 255; data[2 * area + i] = px[j + 2] / 255; }
  const res = await infer(data, size);
  lastMs = res.ms;
  return res.dets.map(d => ({ ...d, x1: x0 + d.x1 / k, y1: y0 + d.y1 / k, x2: x0 + d.x2 / k, y2: y0 + d.y2 / k, id: toCard(d.cls) }));
}
function markVisibleAsIgnored() { const now = performance.now(); lastDets.forEach(d => { if (d.id) ignore.set(d.id, now); }); }

function handleDetections(dets, full) {
  const now = performance.now();
  lastDets = dets; lastDetsT = now;
  const cards = dets.filter(d => d.id);
  if (cards.length) { lastSeenCard = now; emptyScans = 0; } else if (full) emptyScans++;
  cards.forEach(d => { if (ignore.has(d.id)) ignore.set(d.id, now); });
  for (const [id, t] of ignore) if (now - t > 4000) ignore.delete(id);
  // mesa vazia: vira a rodada/mão
  if (full && !cards.length && S.reset > 0 && (G.roundDone || G.handDone) && now - lastSeenCard > S.reset * 1000 && emptyScans >= 1) {
    if (G.handDone) newHand(false); else nextRound(false);
    return;
  }
  // cartas novas
  const known = usedSet();
  const fresh = [];
  cards.sort((a, b) => b.score - a.score).forEach(d => { if (!known.has(d.id) && !ignore.has(d.id) && !fresh.some(f => f.id === d.id)) fresh.push(d); });
  for (const d of fresh) {
    if (G.over) break;
    let seat = null;
    if (S.mode === 'seat') {
      if (G.handDone) newHand(true); else if (G.roundDone) nextRound(true);
      seat = seatsByAngle((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2).find(i => !G.table[i].card);
      if (seat == null) { ignore.set(d.id, now); continue; }
    }
    placeCard(d.id, seat, true);
  }
}

/* lugares pela posição (modo "lado da mesa") */
function seatAngle(k) { return (90 + k * 360 / S.n + S.rot * 180 / S.n) * Math.PI / 180; }
function angDiff(a, b) { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; }
function seatsByAngle(cx, cy) {
  const a = Math.atan2(cy - vid.vh / 2, cx - vid.vw / 2);
  return Array.from({ length: S.n }, (_, k) => k).sort((x, y) => angDiff(a, seatAngle(x)) - angDiff(a, seatAngle(y)));
}

/* desenho por cima da câmera (vídeo cobre a tela toda) */
function drawOverlay() {
  const r = overlay.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr);
  if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
  octx.clearRect(0, 0, W, H);
  if (!camOn || !video.videoWidth) return;
  const d = Math.max(W / vid.vw, H / vid.vh), ox = (W - vid.vw * d) / 2, oy = (H - vid.vh * d) / 2;
  const now = performance.now();
  const fs = Math.max(12, Math.round(14 * dpr));
  octx.font = `800 ${fs}px system-ui,sans-serif`; octx.textBaseline = 'middle';
  // moldura de "scanner" na área lida
  if (scanBox && now - scanBoxT < 900 && !scanBox.full) {
    const x = ox + scanBox.x * d, y = oy + scanBox.y * d, s = scanBox.s * d, L = Math.min(40 * dpr, s / 4);
    octx.strokeStyle = '#ffcf3f'; octx.lineWidth = 4 * dpr; octx.beginPath();
    [[x, y, 1, 1], [x + s, y, -1, 1], [x, y + s, 1, -1], [x + s, y + s, -1, -1]].forEach(([px, py, sx, sy]) => { octx.moveTo(px + sx * L, py); octx.lineTo(px, py); octx.lineTo(px, py + sy * L); });
    octx.stroke();
  }
  if (now - lastDetsT > 4000) return;
  const known = new Map(); G.table.slice(0, S.n).forEach((s, i) => { if (s.det) known.set(s.det, i); if (s.card) known.set(s.card, i); });
  lastDets.forEach(det => {
    const x = ox + det.x1 * d, y = oy + det.y1 * d, w = (det.x2 - det.x1) * d, h = (det.y2 - det.y1) * d;
    const k = det.id && known.has(det.id) ? known.get(det.id) : -1;
    const col = !det.id ? '#9aa39c' : k >= 0 ? (teamOf(k) ? '#5ec8ff' : '#ffcf3f') : G.used.includes(det.id) ? '#ffffff88' : '#ffffff';
    octx.lineWidth = 3 * dpr; octx.strokeStyle = col; rr(x, y, w, h, 8 * dpr); octx.stroke();
    const label = det.id ? cardName(det.id) + (k >= 0 ? ' · ' + pname(k) : '') : 'fora do truco';
    const tw = octx.measureText(label).width + 14 * dpr, th = fs + 10 * dpr, ly = y - th - 4 * dpr < 0 ? y + 4 * dpr : y - th - 4 * dpr;
    octx.fillStyle = col; rr(x, ly, tw, th, 6 * dpr); octx.fill(); octx.fillStyle = '#111'; octx.fillText(label, x + 7 * dpr, ly + th / 2);
  });
}
function rr(x, y, w, h, r) { octx.beginPath(); octx.moveTo(x + r, y); octx.arcTo(x + w, y, x + w, y + h, r); octx.arcTo(x + w, y + h, x, y + h, r); octx.arcTo(x, y + h, x, y, r); octx.arcTo(x, y, x + w, y, r); octx.closePath(); }
new ResizeObserver(() => drawOverlay()).observe(overlay);

$('#pauseBtn').addEventListener('click', () => {
  paused = !paused;
  $('#pauseBtn').classList.toggle('on', paused);
  $('#pauseBtn').querySelector('span').textContent = paused ? 'Voltar' : 'Pausar';
  setPill(paused ? 'Leitura pausada' : 'Olhando a mesa', paused ? '' : 'live');
});

/* ================= Telas ================= */
function showGame(withCamera) {
  unlockAudio(); enterFullscreen(); keepAwake(); loadVoice();
  $('#home').hidden = true; $('#game').hidden = false;
  render();
  if (withCamera) startCamera();
  else showCamOff('Modo sem câmera: toque no lugar de quem é a vez para escolher a carta.', true);
  setTimeout(() => say((G.hand === 1 && !G.rounds.length && !G.table.some(s => s.card) ? 'Boa partida! ' : '') + 'Vez de ' + pname(nextSeat() ?? G.leader) + '.'), 600);
}
$('#startCam').addEventListener('click', () => showGame(true));
$('#startManual').addEventListener('click', () => showGame(false));
$('#backBtn').addEventListener('click', () => {
  stopCamera(); stopSpeech();
  $('#game').hidden = true; $('#home').hidden = false;
  if (fsEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
});

syncSegs(); renderNames(); render();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!self.crossOriginIsolated) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        let done = false; try { done = sessionStorage.getItem('juiz-coi') === '1'; sessionStorage.setItem('juiz-coi', '1'); } catch (e) { done = true; }
        if (!done && !$('#home').hidden) location.reload();
      });
    }
  });
}

window.__juiz = { get G() { return G; }, get ms() { return lastMs; }, get ready() { return modelReady; }, get tts() { return { ttsReady, ttsLoading, ttsError, ttsProgress }; }, say };
})();
