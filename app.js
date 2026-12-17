/* Juiz de truco — app web
   Reconhece as cartas do baralho espanhol pela câmera, coloca cada carta no lugar do jogador,
   mostra quem ganhou a mão, fala o resultado e zera a mesa quando ela fica vazia. */
(() => {
'use strict';

/* ---------- Cartas e força ---------- */
const SUITS = [['E', 'Espadas'], ['P', 'Paus'], ['C', 'Copas'], ['O', 'Ouros']];
const NUMS = [1, 2, 3, 4, 5, 6, 7, 10, 11, 12];
const NUMNAME = { 1: 'Ás', 10: 'Sota (10)', 11: 'Cavalo (11)', 12: 'Rei (12)' };
const SPOKEN = { 1: 'Ás', 10: 'Dez', 11: 'Onze', 12: 'Doze' };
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
const spokenName = id => (SPOKEN[num(id)] || num(id)) + ' de ' + suitName(id);

/* Classes do modelo (ordem exportada) -> carta do app. 8, 9 e coringa ficam de fora do truco. */
const MODEL_NAMES = ['10B','10C','10E','10O','11B','11C','11E','11O','12B','12C','12E','12O','1B','1C','1E','1O','2B','2C','2E','2O','3B','3C','3E','3O','4B','4C','4E','4O','5B','5C','5E','5O','6B','6C','6E','6O','7B','7C','7E','7O','8B','8C','8E','8O','9B','9C','9E','9O','J'];
const SUIT_MAP = { B: 'P', C: 'C', E: 'E', O: 'O' };
function toCard(cls) {
  const m = /^(\d+)([BCEO])$/.exec(MODEL_NAMES[cls] || '');
  if (!m) return null;
  const n = +m[1];
  if (n === 8 || n === 9) return null;
  return SUIT_MAP[m[2]] + n;
}
const outsideName = cls => MODEL_NAMES[cls] === 'J' ? 'Coringa' : (MODEL_NAMES[cls] || '').replace(/[BCEO]$/, '') + ' (fora do truco)';

const SEAT_COLORS = ['#ffcf3f', '#5ec8ff', '#ff7a6b', '#7ee081', '#c99bff', '#ffa94d'];

/* ---------- Ajustes ---------- */
const DEFAULTS = { n: 4, names: ['', '', '', '', '', ''], mode: 'seat', reset: 5, thr: 0.6, camera: '', voice: '', speakResult: true, speakCards: false, rot: 0 };
let S = { ...DEFAULTS };
try { S = { ...DEFAULTS, ...JSON.parse(localStorage.getItem('juiz-truco') || '{}') }; } catch (e) { /* sem armazenamento */ }
if (!Array.isArray(S.names)) S.names = DEFAULTS.names.slice();
const save = () => { try { localStorage.setItem('juiz-truco', JSON.stringify(S)); } catch (e) { /* ok */ } };
const pname = i => (S.names[i] || '').trim() || 'Jogador ' + (i + 1);

/* ---------- Atalhos ---------- */
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastT;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- Estado da mesa ---------- */
let slots = Array.from({ length: 6 }, () => ({ card: null, det: null, fixed: false }));
let hand = 1, spokenThisHand = false, history = [];
const ignore = new Map();   // cartas que não devem voltar sozinhas (id -> última vez vista)
const hits = new Map();     // id -> {n, frame, box}
let frame = 0, lastAny = 0, lastDets = [];

function result() {
  const played = slots.slice(0, S.n).map((s, i) => s.card && { i, c: s.card, p: POS[s.card] }).filter(Boolean);
  if (played.length < 2) return null;
  const best = Math.min(...played.map(x => x.p));
  const top = played.filter(x => x.p === best);
  const teams = new Set(top.map(x => x.i % 2));
  return { top, best, tie: top.length > 1 && teams.size > 1, full: played.length === S.n };
}
function verdictText(r) {
  if (!r) return null;
  if (r.tie) return {
    show: 'Empardou!', sub: 'Empate: ' + r.top.map(x => pname(x.i)).join(' e '),
    say: 'Empardou! ' + r.top.map(x => pname(x.i) + ' com ' + spokenName(x.c)).join(' e ') + '.', short: 'Empardou',
  };
  const w = r.top[0];
  const team = S.n > 2 && r.top.length > 1 ? ' (mesmo time)' : '';
  return {
    show: pname(w.i) + ' ganhou!', sub: cardName(w.c) + ' é a mais forte da mesa' + team,
    say: pname(w.i) + ' ganhou com ' + spokenName(w.c) + '!', short: pname(w.i),
  };
}

/* ---------- Desenho da mesa ---------- */
function renderSlots() {
  const r = result();
  const winners = new Set(r && !r.tie ? r.top.map(x => x.i) : []);
  const el = $('#slots');
  el.style.setProperty('--n', S.n);
  el.setAttribute('style', '--n:' + S.n);
  el.innerHTML = Array.from({ length: S.n }, (_, i) => {
    const s = slots[i], c = s.card;
    const cls = ['slot', winners.has(i) ? 'win' : '', r && r.full && c && !winners.has(i) && !r.tie ? 'lose' : ''].join(' ');
    return `<div class="${cls}">
      <div class="nm"><i style="background:${SEAT_COLORS[i]}"></i>${esc(pname(i))}</div>
      <button class="place" data-i="${i}" aria-label="Carta de ${esc(pname(i))}${c ? ': ' + cardName(c) : ', vazio'}">${c ? `<img src="${img(c)}" alt="">${s.fixed ? '<span class="fix">corrigida</span>' : ''}` : 'Toque para escolher'}</button>
      <div class="rk">${c ? (winners.has(i) ? 'Ganhou · ' : '') + (POS[c] + 1) + 'º' : '&nbsp;'}</div>
    </div>`;
  }).join('');
  const v = verdictText(r), vd = $('#verdict');
  vd.textContent = '';
  if (v && r.full) {
    vd.append(v.show); const sm = document.createElement('small'); sm.textContent = v.sub; vd.append(sm);
  } else {
    const k = slots.slice(0, S.n).filter(s => s.card).length;
    vd.append(k === 0 ? 'Joguem as cartas' : (S.n - k > 1 ? `Faltam ${S.n - k} cartas` : 'Falta 1 carta'));
    if (v) { const sm = document.createElement('small'); sm.textContent = 'Por enquanto: ' + v.sub.toLowerCase(); vd.append(sm); }
  }
  $('#handInfo').textContent = 'Mão ' + hand + (paused ? ' · leitura pausada' : '');
  $('#history').innerHTML = history.slice(-8).reverse().map(h => `<span>Mão ${h.hand}: <b>${esc(h.text)}</b></span>`).join('');
  return { r, v };
}

function afterChange() {
  const { r, v } = renderSlots();
  if (r && r.full && v && !spokenThisHand) {
    spokenThisHand = true;
    if (S.speakResult) speak(v.say);
  }
}

function newHand(auto) {
  const r = result(), v = verdictText(r);
  const had = slots.slice(0, S.n).some(s => s.card);
  if (had && r && r.full && v) history.push({ hand, text: v.short });
  if (had) hand++;
  // cartas que ainda estão na mesa não voltam sozinhas até sumirem da câmera
  if (!auto) for (const id of hits.keys()) if (hits.get(id).frame >= frame - 1) ignore.set(id, performance.now());
  slots = Array.from({ length: 6 }, () => ({ card: null, det: null, fixed: false }));
  spokenThisHand = false;
  if (auto && had) toast('Mesa vazia: começando a mão ' + hand);
  try { speechSynthesis.cancel(); } catch (e) { /* ok */ }
  renderSlots();
}

/* ---------- Lugares na mesa (pela posição da carta) ---------- */
function seatAngle(k) { return (90 + k * 360 / S.n + S.rot * 180 / S.n) * Math.PI / 180; }
function angDiff(a, b) { let d = Math.abs(a - b) % (2 * Math.PI); return d > Math.PI ? 2 * Math.PI - d : d; }
function seatsByDistance(cx, cy, vw, vh) {
  const a = Math.atan2(cy - vh / 2, cx - vw / 2);
  return Array.from({ length: S.n }, (_, k) => k).sort((x, y) => angDiff(a, seatAngle(x)) - angDiff(a, seatAngle(y)));
}

function placeCard(id, box) {
  let k = -1;
  if (S.mode === 'seat' && box) {
    k = seatsByDistance((box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2, vid.vw, vid.vh).find(i => !slots[i].card);
  } else {
    k = slots.slice(0, S.n).findIndex(s => !s.card);
  }
  if (k == null || k < 0) { ignore.set(id, performance.now()); toast('A mesa já está cheia. Toque em Nova mão para recomeçar.'); return; }
  slots[k] = { card: id, det: id, fixed: false };
  if (S.speakCards && !(result() && result().full)) speak(pname(k) + ': ' + spokenName(id));
  afterChange();
}

/* ---------- Escolher carta à mão / ver baralho ---------- */
const sheet = $('#sheet');
let sheetMode = 'view', sheetSlot = -1;
$('#picker').innerHTML = SUITS.map(([s, n]) => `<div class="suit"><h3>${n}</h3><div class="cards">${NUMS.map(k =>
  `<figure><button data-id="${s}${k}" aria-label="${cardName(s + k)}, ${POS[s + k] + 1}º mais forte"><img src="${img(s + k)}" alt="" loading="lazy"></button><b>${POS[s + k] + 1}º</b></figure>`).join('')}</div></div>`).join('');

function openDialog(d) { try { d.showModal(); } catch (e) { d.setAttribute('open', ''); } }
function closeDialog(d) { try { d.close(); } catch (e) { d.removeAttribute('open'); } }
function openSheet(mode, i) {
  sheetMode = mode; sheetSlot = mode === 'pick' ? i : -1;
  $('#sheetTitle').textContent = mode === 'pick' ? 'Carta de ' + pname(i) : 'Cartas do truco';
  $('#sheetSub').textContent = mode === 'pick'
    ? 'Toque na carta certa. O número embaixo é a força: 1º é a mais forte.'
    : 'As 40 cartas do jogo. O número embaixo é a força: 1º é a mais forte.';
  $('#rmBtn').hidden = !(mode === 'pick' && slots[i] && slots[i].card);
  const used = new Set(slots.slice(0, S.n).map(s => s.card).filter(Boolean));
  document.querySelectorAll('#picker button').forEach(b => {
    b.disabled = mode !== 'pick';
    b.classList.toggle('used', mode === 'pick' && used.has(b.dataset.id) && slots[i].card !== b.dataset.id);
  });
  openDialog(sheet); sheet.scrollTop = 0;
}
$('#picker').addEventListener('click', e => {
  const b = e.target.closest('button[data-id]');
  if (!b || sheetMode !== 'pick' || sheetSlot < 0) return;
  const id = b.dataset.id;
  slots.forEach((s, j) => { if (j !== sheetSlot && s.card === id) { if (s.det) ignore.set(s.det, performance.now()); slots[j] = { card: null, det: null, fixed: false }; } });
  const old = slots[sheetSlot];
  slots[sheetSlot] = { card: id, det: old.det || id, fixed: !!old.det && old.det !== id };
  closeDialog(sheet);
  afterChange();
});
$('#rmBtn').addEventListener('click', () => {
  const s = slots[sheetSlot];
  if (s && s.det) ignore.set(s.det, performance.now());
  slots[sheetSlot] = { card: null, det: null, fixed: false };
  spokenThisHand = false;
  closeDialog(sheet); renderSlots();
});
$('#closeSheet').addEventListener('click', () => closeDialog(sheet));
sheet.addEventListener('click', e => { if (e.target === sheet) closeDialog(sheet); });
$('#slots').addEventListener('click', e => { const p = e.target.closest('.place'); if (p) openSheet('pick', +p.dataset.i); });
$('#deckBtn').addEventListener('click', () => openSheet('view'));
$('#homeDeck').addEventListener('click', () => openSheet('view'));

/* ---------- Voz (português do Brasil) ---------- */
const hasSpeech = 'speechSynthesis' in window;
function voices() { try { return hasSpeech ? speechSynthesis.getVoices() : []; } catch (e) { return []; } }
function fillVoices() {
  const sel = $('#setVoice'), vs = voices();
  const br = vs.filter(v => /^pt[-_]br/i.test(v.lang)), pt = vs.filter(v => /^pt/i.test(v.lang) && !/^pt[-_]br/i.test(v.lang));
  sel.innerHTML = '';
  const add = (val, lab) => { const o = document.createElement('option'); o.value = val; o.textContent = lab; sel.append(o); };
  add('', br.length ? 'Automática (português do Brasil)' : (hasSpeech ? 'Automática' : 'Sem voz neste aparelho'));
  br.forEach(v => add(v.name, v.name + ' · Brasil'));
  pt.forEach(v => add(v.name, v.name + ' · Portugal'));
  sel.value = vs.some(v => v.name === S.voice) ? S.voice : '';
}
if (hasSpeech) speechSynthesis.onvoiceschanged = fillVoices;
function speak(text) {
  if (!hasSpeech) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR'; u.rate = 1.02;
    const vs = voices();
    const v = vs.find(x => x.name === S.voice) || vs.find(x => /^pt[-_]br/i.test(x.lang)) || vs.find(x => /^pt/i.test(x.lang));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch (e) { /* ok */ }
}
$('#speakBtn').addEventListener('click', () => {
  const v = verdictText(result());
  speak(v ? (result().full ? v.say : 'Por enquanto, ' + v.say) : 'Ainda não tem cartas na mesa.');
});

/* ---------- Ajustes (início e diálogo) ---------- */
function renderNames(box) {
  box.innerHTML = Array.from({ length: S.n }, (_, i) =>
    `<label><span><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${SEAT_COLORS[i]};margin-right:5px"></i>Lugar ${i + 1}${S.n > 2 ? (i % 2 ? ' · time B' : ' · time A') : ''}</span><input data-i="${i}" maxlength="16" autocomplete="off" placeholder="Jogador ${i + 1}"></label>`).join('');
  box.querySelectorAll('input').forEach(inp => { inp.value = S.names[+inp.dataset.i] || ''; });
}
function syncSeg() {
  document.querySelectorAll('.seg button').forEach(b => b.setAttribute('aria-checked', String(+b.dataset.n === S.n)));
  renderNames($('#homeNames')); renderNames($('#setNames'));
}
function setPlayers(n) {
  if (n === S.n) return;
  S.n = n; S.rot = 0; save(); syncSeg();
  slots.forEach((s, i) => { if (i >= n) slots[i] = { card: null, det: null, fixed: false }; });
  renderSlots();
}
document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', e => { const b = e.target.closest('button[data-n]'); if (b) setPlayers(+b.dataset.n); }));
document.querySelectorAll('.names').forEach(box => {
  box.addEventListener('input', e => { const i = e.target.dataset.i; if (i == null) return; S.names[+i] = e.target.value; save(); });
  box.addEventListener('change', () => { syncSeg(); renderSlots(); });
});
function syncForm() {
  $('#setMode').value = S.mode; $('#setReset').value = String(S.reset); $('#setThr').value = String(S.thr);
  $('#setSpeakResult').checked = S.speakResult; $('#setSpeakCards').checked = S.speakCards;
  fillVoices(); syncSeg();
}
$('#setMode').addEventListener('change', e => { S.mode = e.target.value; save(); });
$('#setReset').addEventListener('change', e => { S.reset = +e.target.value; save(); });
$('#setThr').addEventListener('change', e => { S.thr = +e.target.value; save(); });
$('#setVoice').addEventListener('change', e => { S.voice = e.target.value; save(); });
$('#setSpeakResult').addEventListener('change', e => { S.speakResult = e.target.checked; save(); });
$('#setSpeakCards').addEventListener('change', e => { S.speakCards = e.target.checked; save(); });
$('#setCamera').addEventListener('change', e => { S.camera = e.target.value; save(); if (camOn) startCamera(); });
$('#testVoice').addEventListener('click', () => speak('Olá! Eu sou o juiz de truco. Boa partida!'));
$('#homeSettings').addEventListener('click', () => { syncForm(); openDialog($('#settings')); });
$('#gameSettings').addEventListener('click', () => { syncForm(); openDialog($('#settings')); });
$('#closeSettings').addEventListener('click', () => { closeDialog($('#settings')); renderSlots(); });
$('#settings').addEventListener('close', () => { renderSlots(); });

/* ---------- Tela cheia e tela acesa ---------- */
const root = document.documentElement;
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
function enterFullscreen() {
  const req = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!req || fsEl()) return;
  try { const p = req.call(root, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ok */ }
}
function toggleFullscreen() {
  if (fsEl()) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); }
  else enterFullscreen();
}
$('#fsBtn').addEventListener('click', toggleFullscreen);
if (!(root.requestFullscreen || root.webkitRequestFullscreen)) $('#fsBtn').hidden = true;
let wakeLock = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) { /* ok */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !$('#game').hidden) keepAwake(); });

/* ---------- Modelo (roda num worker) ---------- */
let worker = null, modelReady = false, modelLoading = null, pending = null, reqId = 0;
function loadModel() {
  if (modelLoading) return modelLoading;
  modelLoading = (async () => {
    $('#loading').hidden = false;
    const res = await fetch('model/cartas.onnx');
    if (!res.ok) throw new Error('não achei o arquivo do modelo');
    const total = +res.headers.get('Content-Length') || 31250253;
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
        else if (pending && (m.type === 'result' || m.type === 'error') && m.id === pending.id) { const p = pending; pending = null; m.type === 'result' ? p.ok(m) : p.fail(new Error(m.message)); }
      };
      worker.onerror = e => fail(new Error(e.message || 'erro no worker'));
      worker.postMessage({ type: 'load', model: buf.buffer }, [buf.buffer]);
    });
    $('#loading').hidden = true;
  })();
  modelLoading.catch(err => {
    modelLoading = null;
    $('#loading').hidden = true;
    showCamOff('Não deu para carregar o reconhecimento (' + err.message + '). Você ainda pode tocar nos lugares e escolher as cartas.', true);
  });
  return modelLoading;
}
function infer(data) {
  return new Promise((ok, fail) => {
    const id = ++reqId; pending = { id, ok, fail };
    worker.postMessage({ type: 'run', id, data, thr: S.thr }, [data.buffer]);
  });
}

/* ---------- Câmera ---------- */
const video = $('#video'), overlay = $('#overlay'), octx = overlay.getContext('2d');
const SIZE = 640;
const prep = document.createElement('canvas'); prep.width = prep.height = SIZE;
const pctx = prep.getContext('2d', { willReadFrequently: true });
const vid = { vw: 1280, vh: 720 };
let stream = null, camOn = false, paused = false, loopT = null, busy = false, lastMs = 0;

function setPill(text, cls) { const p = $('#camState'); p.textContent = text; p.className = 'pill ' + (cls || ''); }
function showCamOff(msg, canRetry) {
  $('#camOffMsg').textContent = msg; $('#camRetry').hidden = !canRetry; $('#camOff').hidden = false; setPill('Sem câmera');
}
async function startCamera() {
  stopCamera();
  $('#camOff').hidden = true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showCamOff('A câmera só funciona quando o site abre com https. Você ainda pode tocar nos lugares e escolher as cartas.', false);
    return;
  }
  setPill('Ligando a câmera…', 'busy');
  const video_c = S.camera ? { deviceId: { exact: S.camera } } : { facingMode: { ideal: 'environment' } };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...video_c, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  } catch (err) {
    if (S.camera) { S.camera = ''; save(); return startCamera(); }
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    showCamOff(denied ? 'A câmera não foi liberada. Libere a câmera para este site nas configurações do navegador e toque em Ligar a câmera.' : 'Não achei uma câmera neste aparelho. Você pode tocar nos lugares e escolher as cartas.', true);
    return;
  }
  video.srcObject = stream;
  try { await video.play(); } catch (e) { /* autoplay com muted funciona */ }
  const track = stream.getVideoTracks()[0];
  // usa a lente mais aberta que o aparelho deixar (zoom mínimo)
  try { const cap = track.getCapabilities ? track.getCapabilities() : {}; if (cap.zoom && cap.zoom.min < 1.0001) await track.applyConstraints({ advanced: [{ zoom: cap.zoom.min }] }); } catch (e) { /* ok */ }
  camOn = true;
  listCameras();
  try { await loadModel(); } catch (e) { return; }
  setPill('Olhando a mesa', 'live');
  schedule(0);
}
function stopCamera() {
  camOn = false; clearTimeout(loopT);
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
  video.srcObject = null;
  octx.clearRect(0, 0, overlay.width, overlay.height);
}
async function listCameras() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const sel = $('#setCamera'); sel.innerHTML = '<option value="">Traseira (padrão)</option>';
    devs.forEach((d, i) => { const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || 'Câmera ' + (i + 1); sel.append(o); });
    sel.value = devs.some(d => d.deviceId === S.camera) ? S.camera : '';
  } catch (e) { /* ok */ }
}
$('#camRetry').addEventListener('click', () => { modelLoading = modelReady ? modelLoading : null; startCamera(); });

function schedule(ms) { clearTimeout(loopT); loopT = setTimeout(tick, ms); }
async function tick() {
  if (!camOn) return;
  if (paused || !modelReady || busy || video.readyState < 2 || !video.videoWidth || document.hidden) { schedule(250); return; }
  busy = true;
  const t0 = performance.now();
  try {
    vid.vw = video.videoWidth; vid.vh = video.videoHeight;
    const s = SIZE / Math.max(vid.vw, vid.vh);
    pctx.fillStyle = '#727272'; pctx.fillRect(0, 0, SIZE, SIZE);
    pctx.drawImage(video, 0, 0, vid.vw * s, vid.vh * s);
    const px = pctx.getImageData(0, 0, SIZE, SIZE).data;
    const area = SIZE * SIZE, data = new Float32Array(3 * area);
    for (let i = 0, j = 0; i < area; i++, j += 4) { data[i] = px[j] / 255; data[area + i] = px[j + 1] / 255; data[2 * area + i] = px[j + 2] / 255; }
    const res = await infer(data);
    lastMs = res.ms;
    const dets = res.dets.map(d => ({ ...d, x1: d.x1 / s, y1: d.y1 / s, x2: d.x2 / s, y2: d.y2 / s, id: toCard(d.cls) }));
    handleDetections(dets);
    setPill('Olhando a mesa · ' + (lastMs < 1000 ? Math.round(lastMs) + ' ms' : (lastMs / 1000).toFixed(1) + ' s'), 'live');
  } catch (e) {
    setPill('Erro na leitura, tentando de novo', 'busy');
  } finally { busy = false; }
  schedule(Math.max(80, 350 - (performance.now() - t0)));
}

function handleDetections(dets) {
  frame++;
  const now = performance.now();
  lastDets = dets;
  if (dets.length) lastAny = now;
  const best = new Map();
  dets.forEach(d => { if (d.id && (!best.has(d.id) || best.get(d.id).score < d.score)) best.set(d.id, d); });
  best.forEach((d, id) => {
    const h = hits.get(id);
    hits.set(id, { n: h && h.frame === frame - 1 ? h.n + 1 : 1, frame, box: d });
    if (ignore.has(id)) ignore.set(id, now);
  });
  for (const [id, t] of ignore) if (now - t > 2500) ignore.delete(id);
  for (const [id, h] of hits) if (frame - h.frame > 30) hits.delete(id);
  let changed = false;
  // aparelho rápido: pede 2 leituras seguidas; aparelho lento: 1 leitura, mas com mais certeza
  const need = lastMs > 1200 ? 1 : 2, minScore = need === 1 ? Math.min(0.9, S.thr + 0.1) : 0;
  best.forEach((d, id) => {
    if (hits.get(id).n < need || d.score < minScore || ignore.has(id)) return;
    if (slots.slice(0, S.n).some(s => s.det === id || s.card === id)) return;
    placeCard(id, d); changed = true;
  });
  const onTable = slots.slice(0, S.n).some(s => s.card);
  if (onTable && S.reset > 0 && now - lastAny > S.reset * 1000) newHand(true);
  drawOverlay();
  return changed;
}

/* ---------- Desenho por cima da câmera ---------- */
function drawOverlay() {
  const box = $('#camBox').getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.round(box.width * dpr), H = Math.round(box.height * dpr);
  if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
  octx.clearRect(0, 0, W, H);
  if (!camOn || !video.videoWidth) return;
  const d = Math.min(W / vid.vw, H / vid.vh), ox = (W - vid.vw * d) / 2, oy = (H - vid.vh * d) / 2;
  const cx = ox + vid.vw * d / 2, cy = oy + vid.vh * d / 2, R = Math.min(vid.vw, vid.vh) * d / 2;
  const fs = Math.max(12, Math.round(14 * dpr));
  octx.font = `700 ${fs}px system-ui,sans-serif`; octx.textAlign = 'center'; octx.textBaseline = 'middle';
  if (S.mode === 'seat') {
    // divisórias e nomes dos lugares
    octx.setLineDash([6 * dpr, 8 * dpr]); octx.lineWidth = 1.5 * dpr; octx.strokeStyle = '#ffffff55';
    for (let k = 0; k < S.n; k++) {
      const a = seatAngle(k) + Math.PI / S.n;
      octx.beginPath(); octx.moveTo(cx, cy); octx.lineTo(cx + Math.cos(a) * R * 1.6, cy + Math.sin(a) * R * 1.6); octx.stroke();
    }
    octx.setLineDash([]);
    for (let k = 0; k < S.n; k++) {
      const a = seatAngle(k), tx = cx + Math.cos(a) * R * 0.82, ty = cy + Math.sin(a) * R * 0.82;
      const label = pname(k), w = octx.measureText(label).width + 18 * dpr, h = fs + 12 * dpr;
      octx.fillStyle = '#000000a0'; roundRect(tx - w / 2, ty - h / 2, w, h, h / 2); octx.fill();
      octx.fillStyle = SEAT_COLORS[k]; octx.fillText(label, tx, ty);
    }
  }
  // cartas vistas
  lastDets.forEach(det => {
    const x = ox + det.x1 * d, y = oy + det.y1 * d, w = (det.x2 - det.x1) * d, h = (det.y2 - det.y1) * d;
    const k = det.id ? slots.slice(0, S.n).findIndex(s => s.det === det.id || s.card === det.id) : -1;
    const col = !det.id ? '#9aa39c' : k >= 0 ? SEAT_COLORS[k] : '#ffffff';
    octx.lineWidth = 3 * dpr; octx.strokeStyle = col; roundRect(x, y, w, h, 8 * dpr); octx.stroke();
    const label = det.id ? cardName(det.id) : outsideName(det.cls);
    const tw = octx.measureText(label).width + 14 * dpr, th = fs + 10 * dpr;
    const ly = y - th - 4 * dpr < 0 ? y + 4 * dpr : y - th - 4 * dpr;
    octx.fillStyle = col; roundRect(x, ly, tw, th, 6 * dpr); octx.fill();
    octx.fillStyle = '#111'; octx.textAlign = 'left'; octx.fillText(label, x + 7 * dpr, ly + th / 2); octx.textAlign = 'center';
  });
}
function roundRect(x, y, w, h, r) {
  octx.beginPath(); octx.moveTo(x + r, y); octx.arcTo(x + w, y, x + w, y + h, r); octx.arcTo(x + w, y + h, x, y + h, r);
  octx.arcTo(x, y + h, x, y, r); octx.arcTo(x, y, x + w, y, r); octx.closePath();
}
new ResizeObserver(() => drawOverlay()).observe($('#camBox'));

/* ---------- Botões do jogo ---------- */
$('#newHand').addEventListener('click', () => newHand(false));
$('#pauseBtn').addEventListener('click', () => {
  paused = !paused;
  $('#pauseBtn').classList.toggle('on', paused);
  $('#pauseBtn').setAttribute('aria-label', paused ? 'Continuar leitura' : 'Pausar leitura');
  setPill(paused ? 'Leitura pausada' : 'Olhando a mesa', paused ? '' : 'live');
  renderSlots();
});
$('#rotateBtn').addEventListener('click', () => {
  if (S.mode !== 'seat') { toast('Os lugares só giram no modo "pelo lado da mesa" (Ajustes).'); return; }
  S.rot = (S.rot + 1) % (2 * S.n); save(); drawOverlay(); toast('Lugares girados');
});

/* ---------- Telas ---------- */
function showGame(withCamera) {
  enterFullscreen(); keepAwake();
  $('#home').hidden = true; $('#game').hidden = false;
  renderSlots();
  if (withCamera) startCamera();
  else showCamOff('Modo sem câmera: toque nos lugares da mesa para escolher as cartas.', true);
  $('#rotateBtn').hidden = !withCamera; $('#pauseBtn').hidden = !withCamera;
}
$('#startCam').addEventListener('click', () => showGame(true));
$('#startManual').addEventListener('click', () => showGame(false));
$('#camRetry').addEventListener('click', () => { $('#rotateBtn').hidden = false; $('#pauseBtn').hidden = false; });
$('#backBtn').addEventListener('click', () => {
  stopCamera();
  $('#game').hidden = true; $('#home').hidden = false;
  if (fsEl()) toggleFullscreen();
  if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
});

syncSeg(); fillVoices(); renderSlots();

/* ---------- Funciona offline depois da primeira vez ---------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    // o service worker libera o modo com vários núcleos (crossOriginIsolated); recarrega uma vez para ativar
    if (!self.crossOriginIsolated) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        let done = false; try { done = sessionStorage.getItem('juiz-coi') === '1'; sessionStorage.setItem('juiz-coi', '1'); } catch (e) { done = true; }
        if (!done && !$('#home').hidden) location.reload();
      });
    }
  });
}

// para testes automáticos
window.__juiz = { get slots() { return slots; }, get hand() { return hand; }, get history() { return history; }, get ms() { return lastMs; }, get ready() { return modelReady; } };
})();
