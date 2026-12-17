'use strict';
/* Borsa del Mugugno — hidden weekly betting game with play credits.
   Opened by holding the logo for 10 seconds.
   Balances are never stored: they are recomputed from the bets and the complaints,
   so nobody can edit their own credits. Uses globals from app.js (data, $, esc, member, ...). */

const START_CREDITS = 100;
const EXACT_BONUS = 0.5;          // +50% of the stake for an exact guess
const HOLD_MS = 10000;
const PLAYER_KEY = 'mugugno-player';

/* ---------- weeks (Monday 00:00 local time) ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
function mondayOf(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
const wkey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function fromKey(k) { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); }
const fmtDay = (d) => d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
const weekLabel = (k) => { const s = fromKey(k); return `${fmtDay(s)} – ${fmtDay(addDays(s, 6))}`; };

// the week you can bet on right now: this week until Monday 23:59, then next week
function bettingWeek(now = new Date()) {
  const cur = mondayOf(now);
  return now < addDays(cur, 1) ? wkey(cur) : wkey(addDays(cur, 7));
}
const isOpen = (k, now = new Date()) => now < addDays(fromKey(k), 1);
const isSettled = (k, now = new Date()) => now >= addDays(fromKey(k), 7);

function weekCount(targetId, k) {
  const s = fromKey(k).getTime(), e = addDays(fromKey(k), 7).getTime();
  return data.entries.filter((x) => x.memberId === targetId && x.ts >= s && x.ts < e).length;
}

/* ---------- settlement ---------- */
// For each settled (week, target): the closest guesses win the whole pool, split by stake.
function settle() {
  const groups = {};
  for (const b of data.bets) if (isSettled(b.week)) (groups[b.week + '|' + b.targetId] = groups[b.week + '|' + b.targetId] || []).push(b);
  const results = {};   // bet id -> { actual, diff, win, payout, bonus, net }
  const weeks = {};     // week -> [{ targetId, actual, bets }]
  for (const [key, bets] of Object.entries(groups)) {
    const [week, targetId] = key.split('|');
    const actual = weekCount(targetId, week);
    const best = Math.min(...bets.map((b) => Math.abs(b.guess - actual)));
    const winners = bets.filter((b) => Math.abs(b.guess - actual) === best);
    const pool = bets.reduce((a, b) => a + b.stake, 0);
    const winStake = winners.reduce((a, b) => a + b.stake, 0);
    for (const b of bets) {
      const win = winners.includes(b);
      const payout = win ? Math.round((pool * b.stake) / winStake) : 0;
      const bonus = win && best === 0 ? Math.round(b.stake * EXACT_BONUS) : 0;
      results[b.id] = { actual, diff: Math.abs(b.guess - actual), win, payout, bonus, net: payout + bonus - b.stake };
    }
    (weeks[week] = weeks[week] || []).push({ targetId, actual, pool, bets });
  }
  return { results, weeks };
}

function wallets(results) {
  const w = {};
  for (const m of data.members) w[m.id] = { balance: START_CREDITS, inPlay: 0, won: 0, bets: 0 };
  for (const b of data.bets) {
    const p = w[b.playerId]; if (!p) continue;
    p.bets++;
    const r = results[b.id];
    if (r) { p.balance += r.net; if (r.net > 0) p.won++; }
    else { p.balance -= b.stake; p.inPlay += b.stake; }
  }
  return w;
}

/* ---------- player identity (shared login, so each device picks who it is) ---------- */
const player = () => { const id = localStorage.getItem(PLAYER_KEY); return member(id) ? id : null; };

/* ---------- render ---------- */
function renderBorsa() {
  const { results, weeks } = settle();
  const w = wallets(results);
  const me = player();
  const bw = bettingWeek();

  // who am I
  const sel = $('#bPlayer');
  sel.innerHTML = `<option value="">— scegli —</option>` + data.members.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  sel.value = me || '';

  // wallet tiles
  const board = data.members.map((m) => ({ m, ...w[m.id] })).sort((a, b) => b.balance + b.inPlay - (a.balance + a.inPlay));
  const rank = me ? board.findIndex((x) => x.m.id === me) + 1 : 0;
  const mw = me ? w[me] : null;
  $('#bWallet').innerHTML = [
    ['Crediti disponibili', mw ? mw.balance : '—', me ? `giochi come ${member(me).name}` : 'scegli chi sei in alto'],
    ['In gioco', mw ? mw.inPlay : '—', 'puntate non ancora chiuse'],
    ['Posizione', rank ? `${rank}°` : '—', `su ${data.members.length} giocatori`],
    ['Scommesse vinte', mw ? mw.won : '—', mw ? `su ${mw.bets} puntate` : '']
  ].map(([k, v, s]) => `<div class="tile"><div class="k">${k}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join('');

  // bet form
  $('#bWeekLabel').textContent = `· settimana ${weekLabel(bw)} · chiude lunedì ${fmtDay(fromKey(bw))} alle 23:59`;
  const tSel = $('#bTarget'), tCur = tSel.value;
  tSel.innerHTML = ranked().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  if (tCur && member(tCur)) tSel.value = tCur;
  $('#bSubmit').disabled = !me;
  $('#bSubmit').textContent = me ? 'Scommetti' : 'Prima scegli chi sei';
  updateGuessHint();

  // my bets (open + this week's)
  const mine = data.bets.filter((b) => b.playerId === me && !isSettled(b.week)).sort((a, b) => (a.week < b.week ? 1 : -1));
  $('#bMine').innerHTML = !me ? '<div class="hint">Scegli chi sei per vedere le tue puntate.</div>'
    : mine.length ? mine.map((b) => {
      const t = member(b.targetId) || { name: '?' };
      const live = weekCount(b.targetId, b.week);
      const started = new Date() >= fromKey(b.week);
      return `<div class="brow">${avatarHtml(t)}<div class="main"><b>${esc(t.name)}</b>: pronostico <b>${b.guess}</b> · puntata ${b.stake}
        <div class="hint">settimana ${weekLabel(b.week)}${started ? ` · finora ${live}` : ''}</div></div>
        ${isOpen(b.week) ? `<button class="del" data-delbet="${b.id}" title="Ritira la puntata">✕</button>` : '<span class="hint">chiusa</span>'}</div>`;
    }).join('') : '<div class="hint">Nessuna puntata aperta.</div>';

  // leaderboard
  $('#bBoard').innerHTML = board.map((x, i) => `<div class="brow${x.m.id === me ? ' me' : ''}"><span class="pos">${i + 1}</span>${avatarHtml(x.m)}
    <div class="main"><b>${esc(x.m.name)}</b>${x.inPlay ? `<div class="hint">${x.inPlay} in gioco</div>` : ''}</div>
    <div class="credits">${x.balance + x.inPlay}<small> cr</small></div></div>`).join('');

  renderMarket(bw);
  renderHistory(weeks, results);
}

function updateGuessHint() {
  const t = $('#bTarget').value; if (!t) return;
  const cur = mondayOf();
  const past = [1, 2, 3, 4].map((i) => weekCount(t, wkey(addDays(cur, -7 * i))));
  const avg = past.reduce((a, b) => a + b, 0) / 4;
  $('#bGuessHint').textContent = `Media ultime 4 settimane: ${avg.toFixed(1)} · settimana scorsa: ${past[0]}`;
  if ($('#bGuess').dataset.for !== t) { $('#bGuess').value = Math.round(avg); $('#bGuess').dataset.for = t; }
}

function renderMarket(bw) {
  const cur = mondayOf();
  const keys = [7, 6, 5, 4, 3, 2, 1, 0].map((i) => wkey(addDays(cur, -7 * i)));   // oldest -> current
  const rows = ranked().map((m) => {
    const series = keys.map((k) => weekCount(m.id, k));
    const now = series[7], last = series[6];
    const avg = (series[3] + series[4] + series[5] + series[6]) / 4;
    const pool = data.bets.filter((b) => b.targetId === m.id && b.week === bw);
    const max = Math.max(1, ...series);
    const bars = series.map((v, i) => `<i style="height:${Math.max(2, (v / max) * 100)}%;background:${colorOf(m)};opacity:${i === 7 ? 0.55 : 1}" title="${weekLabel(keys[i])}: ${v}"></i>`).join('');
    const trend = last > avg + 0.5 ? '<span class="up">▲ in salita</span>' : last < avg - 0.5 ? '<span class="down">▼ in calo</span>' : '<span class="flat">● stabile</span>';
    return `<div class="mrk">${avatarHtml(m)}<div class="main"><b>${esc(m.name)}</b><div class="hint">${trend}</div></div>
      <div class="spark">${bars}</div>
      <div class="num"><b>${now}</b><span>questa sett.</span></div>
      <div class="num"><b>${last}</b><span>scorsa</span></div>
      <div class="num"><b>${avg.toFixed(1)}</b><span>media 4</span></div>
      <div class="num"><b>${pool.reduce((a, b) => a + b.stake, 0)}</b><span>${pool.length} punt${pool.length === 1 ? 'ata' : 'ate'}</span></div></div>`;
  });
  $('#bMarket').innerHTML = rows.join('');
}

function renderHistory(weeks, results) {
  const keys = Object.keys(weeks).sort().reverse().slice(0, 8);
  $('#bHistory').innerHTML = keys.length ? keys.map((k) => `<div class="hweek"><div class="hwk">Settimana ${weekLabel(k)}</div>${
    weeks[k].sort((a, b) => b.pool - a.pool).map((g) => {
      const t = member(g.targetId) || { name: '?' };
      const bets = [...g.bets].sort((a, b) => results[b.id].net - results[a.id].net);
      return `<div class="hgroup"><div><b>${esc(t.name)}</b> ha fatto <b>${g.actual}</b> lamentel${g.actual === 1 ? 'a' : 'e'} · piatto ${g.pool}</div>
        <div class="hbets">${bets.map((b) => { const r = results[b.id]; const p = member(b.playerId) || { name: '?' };
          return `<span class="hb ${r.net > 0 ? 'w' : r.net < 0 ? 'l' : ''}">${esc(p.name)}: ${b.guess}${r.diff === 0 ? ' 🎯' : ''} → ${r.net > 0 ? '+' : ''}${r.net}</span>`; }).join('')}</div></div>`;
    }).join('')}</div>`).join('')
    : '<div class="hint">Ancora nessuna settimana chiusa con puntate. La prima si chiude domenica a mezzanotte.</div>';
}

/* ---------- actions ---------- */
async function placeBet(ev) {
  ev.preventDefault();
  const me = player(); if (!me) return;
  const targetId = $('#bTarget').value;
  const guess = Math.max(0, Math.min(999, parseInt($('#bGuess').value, 10) || 0));
  const stake = parseInt($('#bStake').value, 10) || 0;
  const { results } = settle();
  const avail = wallets(results)[me].balance;
  const week = bettingWeek();
  if (stake < 1) return toast('La puntata deve essere almeno 1 credito.');
  if (stake > avail) return toast(`Hai solo ${avail} crediti disponibili.`);
  if (data.bets.some((b) => b.playerId === me && b.targetId === targetId && b.week === week))
    return toast(`Hai già puntato su ${member(targetId).name} questa settimana: ritira la puntata per cambiarla.`);
  const bet = { id: crypto.randomUUID(), playerId: me, targetId, week, guess, stake };
  data.bets.push(bet);
  renderBorsa();
  toast(`Puntati ${stake} crediti: ${member(targetId).name} farà ${guess} lamentel${guess === 1 ? 'a' : 'e'}`);
  await persist({ type: 'addBet', bet });
}

function openBorsa() {
  document.querySelectorAll('.nav').forEach((x) => x.classList.remove('active'));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-borsa'));
  renderBorsa();
  window.scrollTo(0, 0);
  if (!player()) toast('Benvenuto nella Borsa del Mugugno. Prima scegli chi sei.');
}

/* ---------- events ---------- */
(function bindBorsa() {
  // secret entrance: hold the logo for 10 seconds
  const logo = document.querySelector('.brand img');
  let timer = null, t0 = 0, raf = 0;
  const stop = () => { clearTimeout(timer); cancelAnimationFrame(raf); timer = null; logo.style.filter = ''; };
  const glow = () => {
    const k = Math.min(1, (Date.now() - t0) / HOLD_MS);
    if (k > 0.3) logo.style.filter = `drop-shadow(0 0 ${Math.round(14 * (k - 0.3) / 0.7)}px rgba(79,184,179,${(k - 0.3) / 0.7}))`;
    raf = requestAnimationFrame(glow);
  };
  logo.addEventListener('pointerdown', (e) => {
    e.preventDefault(); stop(); t0 = Date.now(); raf = requestAnimationFrame(glow);
    timer = setTimeout(() => { stop(); if (navigator.vibrate) navigator.vibrate(60); openBorsa(); }, HOLD_MS);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => logo.addEventListener(ev, stop));
  logo.addEventListener('contextmenu', (e) => e.preventDefault());
  logo.draggable = false;

  $('#bClose').addEventListener('click', () => document.querySelector('.nav[data-view=counter]').click());
  $('#bPlayer').addEventListener('change', (e) => { if (e.target.value) localStorage.setItem(PLAYER_KEY, e.target.value); else localStorage.removeItem(PLAYER_KEY); renderBorsa(); });
  $('#bTarget').addEventListener('change', updateGuessHint);
  document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    $('#bGuess').value = Math.max(0, (parseInt($('#bGuess').value, 10) || 0) + Number(b.dataset.step));
  }));
  $('#bStakeChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-s]'); if (!c) return;
    const me = player(); if (!me) return;
    const avail = wallets(settle().results)[me].balance;
    $('#bStake').value = c.dataset.s === 'all' ? Math.max(1, avail) : Math.min(Number(c.dataset.s), Math.max(1, avail));
  });
  $('#bForm').addEventListener('submit', placeBet);
  $('#bMine').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delbet]'); if (!b) return;
    if (!confirm('Ritirare questa puntata? I crediti tornano disponibili.')) return;
    data.bets = data.bets.filter((x) => x.id !== b.dataset.delbet);
    renderBorsa();
    await persist({ type: 'deleteBet', id: b.dataset.delbet });
  });
})();
