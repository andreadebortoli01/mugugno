'use strict';
// Validated dark categorical palette (fixed order, colour follows the member, never rank)
const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263', '#1aa0c4', '#b5772f', '#c77dd6', '#86a62b'];
const OTHER = '#6b7d86';
const TEXT = '#eef3f5', TEXT2 = '#93a7b0', GRID = '#24353f', SURFACE = '#16222a';

let data = { members: [], entries: [], bets: [], profiles: [] };
let range = 0;
let current = null;      // member id in modal
let weight = 1;          // selected value in modal
const W_LABEL = { 1: 'Normale', 2: 'Seria', 3: 'Pesante', 5: 'Leggendaria' };
const wOf = (e) => e.weight || 1;
const sumW = (list) => list.reduce((a, e) => a + wOf(e), 0);
let lastAdded = null;    // for undo
let charts = {};

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (n) => n.trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
const colorOf = (m) => (m && m.color) || (m && m.slot != null && m.slot < SERIES.length ? SERIES[m.slot] : OTHER);
const member = (id) => data.members.find((m) => m.id === id);
const hasAccount = (id) => data.profiles.some((p) => p.memberId === id);
const byUser = (uid) => { const p = data.profiles.find((x) => x.userId === uid); return p ? member(p.memberId) : null; };
// you can delete what you recorded yourself (and old complaints without an author)
const canDelete = (e) => !data.uid || !e.createdBy || e.createdBy === data.uid;
const fmtDate = (ts) => new Date(ts).toLocaleString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// `store` comes from store-local.js (desktop app) or store-supabase.js (web)
async function init() {
  await store.ready();
  await reload();
  bind();
  renderAll();
  let t;
  store.onChange(() => { clearTimeout(t); t = setTimeout(async () => { await reload(); renderAll(); }, 300); });
}
async function reload() {
  data = await store.load();
  data.bets = data.bets || [];
  data.profiles = data.profiles || [];
  data.borsa = data.borsa || { results: [], pools: [], inplay: [] };
  data.members.forEach((m, i) => { if (m.slot == null) m.slot = i; });
}
// apply one change to storage; on failure re-sync with what is really stored
async function persist(op) {
  try { await store.apply(op, data); }
  catch (err) {
    console.error(err);
    toast('Errore nel salvataggio: ' + (err.message || err));
    await reload();
    renderAll();
  }
}

/* ---------- helpers ---------- */
function normTopic(t) {
  t = t.trim().replace(/\s+/g, ' ');
  if (!t) return '';
  const existing = allTopics().find((x) => x.toLowerCase() === t.toLowerCase());
  return existing || t.charAt(0).toUpperCase() + t.slice(1);
}
function allTopics() {
  const c = {};
  data.entries.forEach((e) => (c[e.topic] = (c[e.topic] || 0) + wOf(e)));
  return Object.keys(c).sort((a, b) => c[b] - c[a]);
}
function countFor(id, list = data.entries) { return sumW(list.filter((e) => e.memberId === id)); }
function nFor(id, list = data.entries) { return list.filter((e) => e.memberId === id).length; }
// members ordered by points (then number of complaints, then original order)
function ranked(list = data.entries) {
  return data.members
    .map((m, i) => ({ m, i, p: countFor(m.id, list), n: nFor(m.id, list) }))
    .sort((a, b) => b.p - a.p || b.n - a.n || a.i - b.i)
    .map((x) => x.m);
}
function inRange() {
  if (!range) return data.entries;
  const from = Date.now() - range * 864e5;
  return data.entries.filter((e) => e.ts >= from);
}

/* ---------- render ---------- */
function renderAll() {
  $('#grandTotal').textContent = sumW(data.entries);
  renderCards();
  if ($('#view-charts').classList.contains('active')) renderCharts();
  if ($('#view-history').classList.contains('active')) renderHistory();
  if ($('#view-members').classList.contains('active')) renderMembers();
  if ($('#view-borsa').classList.contains('active')) renderBorsa();
}

function avatarHtml(m, cls = '') {
  return `<div class="avatar ${cls}" style="background:${colorOf(m)}">${esc(initials(m.name))}</div>`;
}

function renderCards() {
  const max = Math.max(0, ...data.members.map((m) => countFor(m.id)));
  $('#cards').innerHTML = ranked().map((m) => {
    const n = countFor(m.id);
    const last = [...data.entries].reverse().find((e) => e.memberId === m.id);
    return `<div class="card" data-id="${m.id}" style="--c:${colorOf(m)}">
      ${n && n === max ? '<span class="crown">👑 Re delle lamentele</span>' : ''}
      <div class="top">${avatarHtml(m)}<div><div class="nm">${esc(m.name)}</div>${m.role ? `<span class="role">${esc(m.role)}</span>` : ''}</div></div>
      <div class="count">${n}<small>punt${n === 1 ? 'o' : 'i'} · ${nFor(m.id)} lamentel${nFor(m.id) === 1 ? 'a' : 'e'}</small></div>
      <div class="last">${last ? 'Ultima: <b>' + esc(last.topic) + '</b>' + (wOf(last) > 1 ? ` <span class="wbadge${wOf(last) >= 3 ? ' hi' : ''}">+${wOf(last)}</span>` : '') : 'Nessuna lamentela (per ora)'}</div>
      <button class="plus" data-plus="${m.id}">+ Lamentela</button>
    </div>`;
  }).join('');
}

/* ---------- modal ---------- */
function openModal(id) {
  current = id;
  const m = member(id);
  $('#dAvatar').textContent = initials(m.name);
  $('#dAvatar').style.background = colorOf(m);
  $('#dName').textContent = m.name;
  $('#dCount').textContent = `Finora: ${countFor(id)} punti · ${nFor(id)} lamentele`;
  setWeight(1);
  const topics = allTopics();
  $('#topicList').innerHTML = topics.map((t) => `<option value="${esc(t)}">`).join('');
  // this person's topics, most frequent first (ties: most recent first)
  const mine = {};
  data.entries.filter((e) => e.memberId === id).forEach((e) => {
    const t = (mine[e.topic] = mine[e.topic] || { n: 0, last: 0 });
    t.n++; t.last = Math.max(t.last, e.ts);
  });
  const myTopics = Object.keys(mine).sort((a, b) => mine[b].n - mine[a].n || mine[b].last - mine[a].last);
  const chipList = [...new Set([...myTopics, ...topics])].slice(0, 10);
  $('#chips').innerHTML = chipList.map((t) => `<button type="button" class="chip">${esc(t)}</button>`).join('');
  // pre-fill the most frequent complaint, so one tap on the button is enough
  const suggestion = myTopics[0] || topics[0] || '';
  $('#fTopic').value = suggestion;
  $('#fHint').textContent = !suggestion ? ''
    : myTopics[0] ? (mine[suggestion].n > 1
        ? `Suggerita: la sua lamentela più frequente (${mine[suggestion].n} volte). Tocca un altro tema o scrivi per cambiarla.`
        : 'Suggerita: la sua ultima lamentela. Tocca un altro tema o scrivi per cambiarla.')
    : 'Suggerita: la lamentela più frequente della Clique. Tocca un altro tema o scrivi per cambiarla.';
  markChip();
  $('#fNote').value = '';
  $('#modal').classList.remove('hidden');
  // on a phone don't pop the keyboard: the suggestion is usually what you want
  if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => { $('#fTopic').focus(); $('#fTopic').select(); }, 30);
}
function markChip() {
  const v = $('#fTopic').value.trim().toLowerCase();
  document.querySelectorAll('#chips .chip').forEach((c) => c.classList.toggle('on', c.textContent.toLowerCase() === v));
}
function setWeight(w) {
  weight = w;
  document.querySelectorAll('#weights button').forEach((b) => b.classList.toggle('on', +b.dataset.w === w));
  $('#fSubmit').textContent = `+${w} Lamentela`;
}
function closeModal() { $('#modal').classList.add('hidden'); current = null; }

async function submitEntry(ev) {
  ev.preventDefault();
  const topic = normTopic($('#fTopic').value);
  if (!topic || !current) return;
  const e = { id: crypto.randomUUID(), memberId: current, topic, weight, note: $('#fNote').value.trim(), ts: Date.now() };
  data.entries.push(e);
  lastAdded = e;
  const id = current;
  closeModal();
  await persist({ type: 'addEntry', entry: e });
  renderAll();
  const card = document.querySelector(`.card[data-id="${id}"]`);
  if (card) card.classList.add('bump');
  toast(`+${weight} a ${member(id).name}: “${topic}”` + (weight > 1 ? ` (${W_LABEL[weight]})` : ''), true);
}

let toastTimer;
// canUndo: only the toast right after a complaint offers "Annulla" (it removes that complaint)
function toast(msg, canUndo = false) {
  $('#toastMsg').textContent = msg;
  $('#toastUndo').classList.toggle('hidden', !canUndo);
  $('#toast').classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.add('hidden'), 5000);
}
async function undo() {
  if (!lastAdded) return;
  const id = lastAdded.id;
  data.entries = data.entries.filter((e) => e.id !== id);
  lastAdded = null;
  $('#toast').classList.add('hidden');
  await persist({ type: 'deleteEntry', id });
  renderAll();
}

/* ---------- charts ---------- */
Chart.defaults.color = TEXT2;
Chart.defaults.font.family = '"Segoe UI", system-ui, sans-serif';
Chart.defaults.borderColor = GRID;
Chart.defaults.plugins.tooltip.backgroundColor = '#0b1216';
Chart.defaults.plugins.tooltip.borderColor = GRID;
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.titleColor = TEXT;
Chart.defaults.plugins.tooltip.bodyColor = TEXT;
Chart.defaults.plugins.tooltip.padding = 10;

function mkChart(key, el, cfg) {
  if (charts[key]) charts[key].destroy();
  charts[key] = new Chart(el, cfg);
}

function renderCharts() {
  const list = inRange();
  const empty = list.length === 0;
  $('#emptyCharts').classList.toggle('hidden', !empty);
  document.querySelector('#view-charts .grid2').classList.toggle('hidden', empty);

  // tiles
  const people = ranked(list).map((m) => ({ m, n: countFor(m.id, list) }));
  const tc = {};
  list.forEach((e) => (tc[e.topic] = (tc[e.topic] || 0) + wOf(e)));
  const topics = Object.entries(tc).sort((a, b) => b[1] - a[1]);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayN = sumW(data.entries.filter((e) => e.ts >= today.getTime()));
  $('#tiles').innerHTML = [
    ['Punti lamentela', sumW(list), `${list.length} lamentele · ` + (range ? `ultimi ${range} giorni` : 'da sempre')],
    ['Re delle lamentele', people[0] && people[0].n ? people[0].m.name : '—', people[0] && people[0].n ? `${people[0].n} punti` : ''],
    ['Tema top', topics[0] ? topics[0][0] : '—', topics[0] ? `${topics[0][1]} punti` : ''],
    ['Oggi', todayN, 'punti registrati oggi']
  ].map(([k, v, s]) => `<div class="tile"><div class="k">${k}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join('');
  if (empty) return;

  const barOpts = (horizontal) => ({
    indexAxis: horizontal ? 'y' : 'x',
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: { grid: { display: !horizontal ? false : true }, ticks: { precision: 0, color: horizontal ? TEXT2 : TEXT } },
      y: { grid: { display: horizontal ? false : true }, ticks: { precision: 0, color: horizontal ? TEXT : TEXT2 } }
    }
  });

  // per persona
  mkChart('people', $('#chPeople'), {
    type: 'bar',
    data: {
      labels: people.map((p) => p.m.name),
      datasets: [{ data: people.map((p) => p.n), backgroundColor: people.map((p) => colorOf(p.m)), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 26 }]
    },
    options: barOpts(true)
  });

  // temi (single series -> one colour)
  const topT = topics.slice(0, 10);
  mkChart('topics', $('#chTopics'), {
    type: 'bar',
    data: { labels: topT.map((t) => t[0]), datasets: [{ data: topT.map((t) => t[1]), backgroundColor: '#3d8a8f', borderRadius: 4, borderSkipped: 'start', maxBarThickness: 26 }] },
    options: barOpts(true)
  });

  // andamento cumulativo per persona, per giorno
  const dayKey = (ts) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const sorted = [...list].sort((a, b) => a.ts - b.ts);
  const start = dayKey(sorted[0].ts), end = dayKey(Date.now());
  const days = [];
  for (let t = start; t <= end; t += 864e5) days.push(dayKey(t + 36e5)); // DST-safe
  const uniqDays = [...new Set(days)];
  const active = ranked(list).filter((m) => countFor(m.id, list) > 0);
  const datasets = active.map((m) => {
    let c = 0;
    const perDay = {};
    sorted.filter((e) => e.memberId === m.id).forEach((e) => (perDay[dayKey(e.ts)] = (perDay[dayKey(e.ts)] || 0) + wOf(e)));
    return {
      label: m.name,
      data: uniqDays.map((d) => (c += perDay[d] || 0)),
      borderColor: colorOf(m), backgroundColor: colorOf(m),
      borderWidth: 2, pointRadius: uniqDays.length > 40 ? 0 : 3, pointHoverRadius: 5, stepped: false, tension: 0.15
    };
  });
  mkChart('time', $('#chTime'), {
    type: 'line',
    data: { labels: uniqDays.map((d) => new Date(d).toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })), datasets },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { color: TEXT, usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8 } },
        tooltip: { itemSort: (a, b) => b.raw - a.raw }
      },
      scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12 } }, y: { beginAtZero: true, ticks: { precision: 0 } } }
    }
  });

  // heatmap persona x tema (sequential teal ramp)
  const hTopics = topics.slice(0, 8).map((t) => t[0]);
  let hmax = 1;
  const grid = active.map((m) => hTopics.map((t) => { const v = sumW(list.filter((e) => e.memberId === m.id && e.topic === t)); hmax = Math.max(hmax, v); return v; }));
  const cell = (v) => {
    if (!v) return `<td style="background:${SURFACE};color:${GRID}">·</td>`;
    const a = 0.18 + 0.82 * (v / hmax);
    return `<td style="background:rgba(79,184,179,${a.toFixed(2)});color:${a > 0.6 ? '#0b1216' : TEXT}" title="${v}">${v}</td>`;
  };
  $('#heat').innerHTML = hTopics.length
    ? `<table><tr><th></th>${hTopics.map((t) => `<th>${esc(t)}</th>`).join('')}</tr>${active.map((m, i) => `<tr><th class="p">${esc(m.name)}</th>${grid[i].map(cell).join('')}</tr>`).join('')}</table>`
    : '';
}

/* ---------- history ---------- */
function renderHistory() {
  const sel = $('#hPerson');
  const cur = sel.value;
  sel.innerHTML = `<option value="">Tutti</option>` + ranked().map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
  sel.value = cur;
  const q = $('#hSearch').value.trim().toLowerCase();
  const rows = [...data.entries].reverse().filter((e) =>
    (!sel.value || e.memberId === sel.value) && (!q || e.topic.toLowerCase().includes(q) || (e.note || '').toLowerCase().includes(q)));
  $('#hList').innerHTML = rows.length ? rows.map((e) => {
    const m = member(e.memberId) || { name: '?', slot: null };
    const by = e.createdBy ? byUser(e.createdBy) : null;
    return `<div class="hrow">${avatarHtml(m)}<div class="main"><div><b>${esc(m.name)}</b> · <span class="t">${esc(e.topic)}</span><span class="wbadge${wOf(e) >= 3 ? ' hi' : ''}">+${wOf(e)}${wOf(e) > 1 ? ' ' + (W_LABEL[wOf(e)] || '') : ''}</span></div>${e.note ? `<div class="n">“${esc(e.note)}”</div>` : ''}</div><div class="d">${fmtDate(e.ts)}${by ? `<br>segnata da ${esc(by.name)}` : ''}</div>${canDelete(e) ? `<button class="del" data-del="${e.id}" title="Elimina">✕</button>` : '<span class="del-sp"></span>'}</div>`;
  }).join('') : '<div class="empty">Nessuna lamentela trovata.</div>';
}

function exportCsv() {
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  const lines = [['Data', 'Persona', 'Tema', 'Punti', 'Nota'].join(';')].concat(
    data.entries.map((e) => [q(new Date(e.ts).toLocaleString('it-IT')), q(member(e.memberId)?.name || '?'), q(e.topic), wOf(e), q(e.note || '')].join(';')));
  store.exportCsv(lines.join('\r\n')).then((ok) => ok && toast('CSV esportato'));
}

/* ---------- members ---------- */
function renderMembers() {
  const acct = store.account && data.me ? member(data.me) : null;
  $('#acct').classList.toggle('hidden', !acct);
  if (acct) {
    $('#acctAv').innerHTML = avatarHtml(acct);
    $('#acctName').textContent = `Sei ${acct.name}`;
    $('#acctEmail').textContent = store.account.email();
  }
  $('#mList').innerHTML = data.members.map((m) => `<div class="mrow" data-id="${m.id}">${avatarHtml(m)}
    <input type="color" data-f="color" value="${colorOf(m)}" title="Colore">
    <input data-f="name" value="${esc(m.name)}"><input data-f="role" value="${esc(m.role || '')}" placeholder="Titolo">
    ${hasAccount(m.id) ? `<span class="acc-badge" title="Ha un account">${m.id === data.me ? 'tu' : 'account'}</span>` : `<button class="del" data-rm="${m.id}" title="Rimuovi">✕</button>`}</div>`).join('');
}
function freeSlot() {
  const used = new Set(data.members.map((m) => m.slot));
  for (let i = 0; i < SERIES.length; i++) if (!used.has(i)) return i;
  return null;
}

/* ---------- events ---------- */
function bind() {
  document.querySelectorAll('.nav').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.nav').forEach((x) => x.classList.toggle('active', x === b));
    document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
    renderAll();
  }));
  $('#cards').addEventListener('click', (e) => { const b = e.target.closest('[data-plus]'); if (b) openModal(b.dataset.plus); });
  $('#mForm').addEventListener('submit', submitEntry);
  $('#fCancel').addEventListener('click', closeModal);
  $('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && current) closeModal(); });
  $('#chips').addEventListener('click', (e) => { const c = e.target.closest('.chip'); if (c) { $('#fTopic').value = c.textContent; markChip(); } });
  $('#fTopic').addEventListener('input', markChip);
  // tapping a pre-filled topic selects it, so typing replaces it
  $('#fTopic').addEventListener('focus', (e) => setTimeout(() => e.target.select(), 0));
  $('#toastUndo').addEventListener('click', undo);
  $('#weights').addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (b) setWeight(+b.dataset.w); });

  $('#range').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    range = +b.dataset.range;
    $('#range').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    renderCharts();
  });

  $('#hSearch').addEventListener('input', renderHistory);
  $('#hPerson').addEventListener('change', renderHistory);
  $('#btnCsv').addEventListener('click', exportCsv);
  $('#hList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    if (!confirm('Eliminare questa lamentela?')) return;
    data.entries = data.entries.filter((x) => x.id !== b.dataset.del);
    renderAll(); await persist({ type: 'deleteEntry', id: b.dataset.del });
  });

  $('#mList').addEventListener('change', async (e) => {
    const row = e.target.closest('.mrow'); if (!row) return;
    const m = member(row.dataset.id); const v = e.target.value.trim();
    if (e.target.dataset.f === 'color') m.color = v;
    else if (e.target.dataset.f === 'name') { if (!v) { e.target.value = m.name; return; } m.name = v; } else m.role = v;
    renderAll(); await persist({ type: 'updateMember', member: m });
  });
  $('#mList').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-rm]'); if (!b) return;
    const m = member(b.dataset.rm); const n = countFor(m.id);
    if (!confirm(`Rimuovere ${m.name} dalla Clique?` + (n ? ` Verranno cancellate anche le sue ${n} lamentele.` : ''))) return;
    data.members = data.members.filter((x) => x.id !== m.id);
    data.entries = data.entries.filter((x) => x.memberId !== m.id);
    data.bets = data.bets.filter((x) => x.playerId !== m.id && x.targetId !== m.id);
    renderAll(); await persist({ type: 'deleteMember', id: m.id });
  });
  $('#acctOut').addEventListener('click', () => { if (confirm('Uscire da Mugugno su questo dispositivo?')) store.account.logout(); });
  $('#acctPwdBtn').addEventListener('click', () => { $('#acctPwd').classList.toggle('hidden'); $('#acctNew').focus(); });
  $('#acctPwd').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('#acctNew').value;
    if (pw.length < 8) return toast('La password deve avere almeno 8 caratteri.');
    try { await store.account.changePassword(pw); $('#acctNew').value = ''; $('#acctPwd').classList.add('hidden'); toast('Password cambiata.'); }
    catch (err) { toast(err.message || String(err)); }
  });
  $('#mAdd').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#mName').value.trim(); if (!name) return;
    const m = { id: crypto.randomUUID(), name, role: $('#mRole').value.trim(), slot: freeSlot() };
    data.members.push(m);
    $('#mName').value = ''; $('#mRole').value = '';
    renderAll(); await persist({ type: 'addMember', member: m });
  });
}

// borsa.js (hidden betting game) is loaded after this file; init waits for the store first
init();
