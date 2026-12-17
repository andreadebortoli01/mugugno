'use strict';
/* Borsa del Mugugno — hidden weekly betting game with play credits.
   Opened by holding the logo for 5 seconds.
   Two bets per person per week: how many complaints, and which topic will be the most frequent.
   The server settles the bets (bet_results) and checks the credits: the page only shows them.
   Uses globals from app.js (data, $, esc, member, ranked, avatarHtml, colorOf, persist, toast, normTopic). */

const START_CREDITS = 100;
const HOLD_MS = 5000;
let betKind = 'count';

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

function weekEntries(targetId, k) {
  const s = fromKey(k).getTime(), e = addDays(fromKey(k), 7).getTime();
  return data.entries.filter((x) => x.memberId === targetId && x.ts >= s && x.ts < e);
}
const weekCount = (targetId, k) => weekEntries(targetId, k).length;
const tkey = (t) => String(t || '').trim().toLowerCase();

// topics by number of complaints in a list -> [{ topic, n }] most frequent first
function topicStats(list) {
  const c = {};
  for (const e of list) { const k = tkey(e.topic); (c[k] = c[k] || { topic: e.topic, n: 0 }).n++; }
  return Object.values(c).sort((a, b) => b.n - a.n);
}
// the week's most frequent topic(s) (ties all count, like on the server)
function weekTop(targetId, k) {
  const st = topicStats(weekEntries(targetId, k));
  return st.length ? st.filter((x) => x.n === st[0].n) : [];
}

/* ---------- credits (from the server's settlement) ---------- */
function wallets() {
  const w = {};
  for (const m of data.members) w[m.id] = { total: START_CREDITS, inPlay: 0, won: 0, settled: 0 };
  for (const r of data.borsa.results) { const p = w[r.playerId]; if (!p) continue; p.total += r.net; p.settled++; if (r.net > 0) p.won++; }
  for (const x of data.borsa.inplay) if (w[x.playerId]) w[x.playerId].inPlay = x.stake;
  for (const p of Object.values(w)) p.available = p.total - p.inPlay;
  return w;
}
const resultOf = (betId) => data.borsa.results.find((r) => r.betId === betId);
const betText = (b) => (b.kind === 'topic' ? `si lamenterà di <b>${esc(b.topic)}</b>` : `farà <b>${b.guess}</b> lamentel${b.guess === 1 ? 'a' : 'e'}`);

/* ---------- render ---------- */
function renderBorsa() {
  const w = wallets();
  const me = data.me && member(data.me) ? data.me : null;
  const bw = bettingWeek();

  $('#bWho').innerHTML = me ? `Giochi come ${avatarHtml(member(me))}<b>${esc(member(me).name)}</b>` : '';

  const board = data.members.map((m) => ({ m, ...w[m.id] })).sort((a, b) => b.total - a.total || b.won - a.won);
  const posOf = (t) => board.filter((x) => x.total > t).length + 1;   // ties share the position
  const rank = me ? posOf(w[me].total) : 0;
  const mw = me ? w[me] : null;
  $('#bWallet').innerHTML = [
    ['Crediti disponibili', mw ? mw.available : '—', me ? `${mw.total} in totale` : ''],
    ['In gioco', mw ? mw.inPlay : '—', 'puntate non ancora chiuse'],
    ['Posizione', rank ? `${rank}°` : '—', `su ${data.members.length} giocatori`],
    ['Scommesse vinte', mw ? mw.won : '—', mw ? `su ${mw.settled} chiuse` : '']
  ].map(([k, v, s]) => `<div class="tile"><div class="k">${k}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join('');

  // bet form
  $('#bWeekLabel').textContent = `· settimana ${weekLabel(bw)} · chiude lunedì ${fmtDay(fromKey(bw))} alle 23:59`;
  const tSel = $('#bTarget'), tCur = tSel.value;
  tSel.innerHTML = ranked().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  if (tCur && member(tCur)) tSel.value = tCur;
  $('#bSubmit').disabled = !me;
  setKind(betKind);

  // my open bets
  const mine = data.bets.filter((b) => b.playerId === me && !isSettled(b.week)).sort((a, b) => (a.week < b.week ? 1 : -1));
  $('#bMine').innerHTML = mine.length ? mine.map((b) => {
    const t = member(b.targetId) || { name: '?' };
    const started = new Date() >= fromKey(b.week);
    const live = b.kind === 'topic'
      ? (() => { const top = weekTop(b.targetId, b.week); return top.length ? `finora in testa: ${top.map((x) => esc(x.topic)).join(' / ')}` : 'finora nessuna lamentela'; })()
      : `finora ${weekCount(b.targetId, b.week)}`;
    return `<div class="brow">${avatarHtml(t)}<div class="main"><b>${esc(t.name)}</b> ${betText(b)} · puntata ${b.stake}
      <div class="hint">settimana ${weekLabel(b.week)}${started ? ` · ${live}` : ''}</div></div>
      ${isOpen(b.week) ? `<button class="del" data-delbet="${b.id}" title="Ritira la puntata">✕</button>` : '<span class="hint">chiusa</span>'}</div>`;
  }).join('') : '<div class="hint">Nessuna puntata aperta.</div>';

  // leaderboard
  $('#bBoard').innerHTML = board.map((x) => `<div class="brow${x.m.id === me ? ' me' : ''}"><span class="pos">${posOf(x.total)}</span>${avatarHtml(x.m)}
    <div class="main"><b>${esc(x.m.name)}</b>${x.inPlay ? `<div class="hint">${x.inPlay} in gioco</div>` : ''}</div>
    <div class="credits">${x.total}<small> cr</small></div></div>`).join('');

  renderMarket(bw);
  renderBorsaHistory();
}

function setKind(k) {
  betKind = k;
  document.querySelectorAll('#bKind button').forEach((b) => b.classList.toggle('on', b.dataset.k === k));
  $('#bCountBox').classList.toggle('hidden', k !== 'count');
  $('#bTopicBox').classList.toggle('hidden', k !== 'topic');
  $('#bSubmit').textContent = !data.me ? 'Accedi per giocare' : k === 'count' ? 'Scommetti sul numero' : 'Scommetti sul tema';
  updateGuessHint();
}

function updateGuessHint() {
  const t = $('#bTarget').value; if (!t) return;
  const cur = mondayOf();
  if (betKind === 'count') {
    const past = [1, 2, 3, 4].map((i) => weekCount(t, wkey(addDays(cur, -7 * i))));
    const avg = past.reduce((a, b) => a + b, 0) / 4;
    $('#bGuessHint').textContent = `Media ultime 4 settimane: ${avg.toFixed(1)} · settimana scorsa: ${past[0]}`;
    if ($('#bGuess').dataset.for !== t) { $('#bGuess').value = Math.round(avg); $('#bGuess').dataset.for = t; }
  } else {
    const mine = data.entries.filter((e) => e.memberId === t);
    const st = topicStats(mine);
    $('#bTopicList').innerHTML = topicStats(data.entries).map((x) => `<option value="${esc(x.topic)}">`).join('');
    $('#bTopicChips').innerHTML = st.slice(0, 6).map((x) => `<button type="button" class="chip" data-topic="${esc(x.topic)}">${esc(x.topic)} <small>${Math.round((100 * x.n) / mine.length)}%</small></button>`).join('');
    $('#bGuessHint').textContent = st.length
      ? `Da sempre il suo tema preferito è “${st[0].topic}” (${st[0].n} su ${mine.length}). Tocca un tema o scrivine uno nuovo.`
      : 'Nessuna lamentela registrata finora: scrivi tu un tema.';
    if ($('#bTopic').dataset.for !== t) { $('#bTopic').value = st.length ? st[0].topic : ''; $('#bTopic').dataset.for = t; }
    markTopicChip();
  }
}
function markTopicChip() {
  const v = tkey($('#bTopic').value);
  document.querySelectorAll('#bTopicChips .chip').forEach((c) => c.classList.toggle('on', tkey(c.dataset.topic) === v));
}

function renderMarket(bw) {
  const cur = mondayOf();
  const keys = [7, 6, 5, 4, 3, 2, 1, 0].map((i) => wkey(addDays(cur, -7 * i)));   // oldest -> current
  const since = fromKey(keys[4]).getTime();
  const rows = ranked().map((m) => {
    const series = keys.map((k) => weekCount(m.id, k));
    const now = series[7], last = series[6];
    const avg = (series[3] + series[4] + series[5] + series[6]) / 4;
    const pools = data.borsa.pools.filter((p) => p.targetId === m.id && p.week === bw);
    const pool = pools.reduce((a, p) => a + p.stake, 0), nBets = pools.reduce((a, p) => a + p.n, 0);
    const fav = topicStats(data.entries.filter((e) => e.memberId === m.id && e.ts >= since))[0];
    const max = Math.max(1, ...series);
    const bars = series.map((v, i) => `<i style="height:${Math.max(2, (v / max) * 100)}%;background:${colorOf(m)};opacity:${i === 7 ? 0.55 : 1}" title="${weekLabel(keys[i])}: ${v}"></i>`).join('');
    const trend = last > avg + 0.5 ? '<span class="up">▲ in salita</span>' : last < avg - 0.5 ? '<span class="down">▼ in calo</span>' : '<span class="flat">● stabile</span>';
    return `<div class="mrk">${avatarHtml(m)}<div class="main"><b>${esc(m.name)}</b><div class="hint">${trend}${fav ? ` · parla di ${esc(fav.topic)}` : ''}</div></div>
      <div class="spark">${bars}</div>
      <div class="num"><b>${now}</b><span>questa sett.</span></div>
      <div class="num"><b>${last}</b><span>scorsa</span></div>
      <div class="num"><b>${avg.toFixed(1)}</b><span>media 4</span></div>
      <div class="num"><b>${pool}</b><span>${nBets} punt${nBets === 1 ? 'ata' : 'ate'}</span></div></div>`;
  });
  $('#bMarket').innerHTML = rows.join('');
}

function renderBorsaHistory() {
  const groups = {};
  for (const b of data.bets) if (isSettled(b.week) && resultOf(b.id)) {
    const k = `${b.week}|${b.targetId}|${b.kind}`;
    (groups[k] = groups[k] || []).push(b);
  }
  const weeks = {};
  for (const [k, bets] of Object.entries(groups)) { const [week, targetId, kind] = k.split('|'); (weeks[week] = weeks[week] || []).push({ targetId, kind, bets, pool: bets.reduce((a, b) => a + b.stake, 0) }); }
  const keys = Object.keys(weeks).sort().reverse().slice(0, 8);
  $('#bHistory').innerHTML = keys.length ? keys.map((k) => `<div class="hweek"><div class="hwk">Settimana ${weekLabel(k)}</div>${
    weeks[k].sort((a, b) => b.pool - a.pool).map((g) => {
      const t = member(g.targetId) || { name: '?' };
      let head;
      if (g.kind === 'topic') {
        const top = weekTop(g.targetId, k);
        head = top.length ? `Il tema più frequente di <b>${esc(t.name)}</b>: <b>${top.map((x) => esc(x.topic)).join(' / ')}</b>` : `<b>${esc(t.name)}</b> non si è lamentato`;
      } else {
        const n = weekCount(g.targetId, k);
        head = `<b>${esc(t.name)}</b> ha fatto <b>${n}</b> lamentel${n === 1 ? 'a' : 'e'}`;
      }
      const bets = [...g.bets].sort((a, b) => resultOf(b.id).net - resultOf(a.id).net);
      return `<div class="hgroup"><div>${head} · piatto ${g.pool}</div>
        <div class="hbets">${bets.map((b) => { const r = resultOf(b.id); const p = member(b.playerId) || { name: '?' };
          const what = b.kind === 'topic' ? esc(b.topic) : b.guess;
          const hit = r.won && (b.kind === 'topic' || r.bonus > 0) ? ' 🎯' : '';
          return `<span class="hb ${r.net > 0 ? 'w' : r.net < 0 ? 'l' : ''}">${esc(p.name)}: ${what}${hit} → ${r.net > 0 ? '+' : ''}${r.net}</span>`; }).join('')}</div></div>`;
    }).join('')}</div>`).join('')
    : '<div class="hint">Ancora nessuna settimana chiusa con puntate. La prima si chiude domenica a mezzanotte.</div>';
}

/* ---------- actions ---------- */
async function placeBet(ev) {
  ev.preventDefault();
  const me = data.me; if (!me) return;
  const targetId = $('#bTarget').value;
  const stake = parseInt($('#bStake').value, 10) || 0;
  const avail = wallets()[me].available;
  const week = bettingWeek();
  const t = member(targetId);
  if (stake < 1) return toast('La puntata deve essere almeno 1 credito.');
  if (stake > avail) return toast(`Hai solo ${avail} crediti disponibili.`);
  if (data.bets.some((b) => b.playerId === me && b.targetId === targetId && b.week === week && b.kind === betKind))
    return toast(`Hai già fatto questa puntata su ${t.name}: ritirala per cambiarla.`);
  const bet = { id: crypto.randomUUID(), playerId: me, targetId, week, kind: betKind, stake };
  if (betKind === 'count') bet.guess = Math.max(0, Math.min(999, parseInt($('#bGuess').value, 10) || 0));
  else {
    bet.topic = normTopic($('#bTopic').value).slice(0, 80);
    if (!bet.topic) return toast('Scrivi o scegli un tema.');
  }
  data.bets.push(bet);
  data.borsa.inplay = data.borsa.inplay.filter((x) => x.playerId !== me).concat({ playerId: me, stake: (data.borsa.inplay.find((x) => x.playerId === me)?.stake || 0) + stake });
  renderBorsa();
  toast(`Puntati ${stake} crediti: ${t.name} ` + (bet.kind === 'topic' ? `si lamenterà di “${bet.topic}”` : `farà ${bet.guess} lamentel${bet.guess === 1 ? 'a' : 'e'}`));
  await persist({ type: 'addBet', bet });
}

function openBorsa() {
  document.querySelectorAll('.nav').forEach((x) => x.classList.remove('active'));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-borsa'));
  renderBorsa();
  window.scrollTo(0, 0);
}

/* ---------- events ---------- */
(function bindBorsa() {
  // secret entrance: hold the logo for 5 seconds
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
  $('#bTarget').addEventListener('change', updateGuessHint);
  $('#bKind').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) setKind(b.dataset.k); });
  $('#bTopicChips').addEventListener('click', (e) => { const c = e.target.closest('[data-topic]'); if (c) { $('#bTopic').value = c.dataset.topic; markTopicChip(); } });
  $('#bTopic').addEventListener('input', markTopicChip);
  document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
    $('#bGuess').value = Math.max(0, (parseInt($('#bGuess').value, 10) || 0) + Number(b.dataset.step));
  }));
  $('#bStakeChips').addEventListener('click', (e) => {
    const c = e.target.closest('[data-s]'); if (!c || !data.me) return;
    const avail = wallets()[data.me].available;
    $('#bStake').value = c.dataset.s === 'all' ? Math.max(1, avail) : Math.min(Number(c.dataset.s), Math.max(1, avail));
  });
  $('#bForm').addEventListener('submit', placeBet);
  $('#bMine').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-delbet]'); if (!b) return;
    if (!confirm('Ritirare questa puntata? I crediti tornano disponibili.')) return;
    const bet = data.bets.find((x) => x.id === b.dataset.delbet);
    data.bets = data.bets.filter((x) => x.id !== b.dataset.delbet);
    const ip = data.borsa.inplay.find((x) => x.playerId === data.me);
    if (ip && bet) ip.stake -= bet.stake;
    renderBorsa();
    await persist({ type: 'deleteBet', id: b.dataset.delbet });
  });
})();
