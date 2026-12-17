// Web storage: Supabase (Postgres + realtime). Personal accounts (@cliquesrl.it),
// each linked to one Clique member with the Clique code.
(() => {
  const cfg = window.CLIQUE_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fromMember = (r) => ({ id: r.id, name: r.name, role: r.role || '', slot: r.slot, color: r.color || undefined });
  const toMember = (m) => ({ id: m.id, name: m.name, role: m.role || '', slot: m.slot, color: m.color || null });
  const fromEntry = (r) => ({ id: r.id, memberId: r.member_id, topic: r.topic, weight: r.weight, note: r.note || '', ts: Number(r.ts), createdBy: r.created_by || null });
  const toEntry = (e) => ({ id: e.id, member_id: e.memberId, topic: e.topic, weight: e.weight || 1, note: e.note || '', ts: e.ts });
  const fromBet = (r) => ({ id: r.id, playerId: r.player_id, targetId: r.target_id, week: r.week_start, kind: r.kind || 'count', guess: r.guess, topic: r.topic, stake: r.stake, createdAt: r.created_at });
  const toBet = (b) => ({ id: b.id, player_id: b.playerId, target_id: b.targetId, week_start: b.week, kind: b.kind, guess: b.kind === 'count' ? b.guess : null, topic: b.kind === 'topic' ? b.topic : null, stake: b.stake });
  const check = ({ data, error }) => { if (error) throw error; return data; };

  async function selectAll(table, order) {
    // Supabase returns at most 1000 rows per request: page through
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const page = check(await sb.from(table).select('*').order(order).range(from, from + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }

  // Supabase error -> Italian message
  function nice(err) {
    const m = (err && (err.message || err.error_description)) || String(err);
    if (/invalid login credentials/i.test(m)) return 'Email o password sbagliate.';
    if (/database error saving new user|cliquesrl/i.test(m)) return 'Puoi registrarti solo con un indirizzo @cliquesrl.it.';
    if (/already registered|already exists/i.test(m)) return 'Esiste già un account con questa email: accedi.';
    if (/password should be at least|weak/i.test(m)) return 'La password deve avere almeno 8 caratteri.';
    if (/rate limit|too many/i.test(m)) return 'Troppi tentativi: riprova tra qualche minuto.';
    if (/codice clique sbagliato/i.test(m)) return 'Codice Clique sbagliato.';
    if (/gia' un account/i.test(m)) return 'Questo nome ha già un account: scegline un altro o chiedi a chi gestisce Mugugno.';
    return m;
  }

  let session = null, myMember = null;

  /* ---------- login / signup / claim overlay ---------- */
  function showPane(id) {
    document.querySelectorAll('#login .pane').forEach((p) => p.classList.toggle('hidden', p.id !== id));
    document.querySelectorAll('#login .err').forEach((e) => e.classList.add('hidden'));
    const first = document.querySelector(`#${id} input, #${id} select`);
    if (first && !matchMedia('(pointer: coarse)').matches) setTimeout(() => first.focus(), 30);
  }
  function fail(pane, msg) { const e = $(`#${pane} .err`); e.textContent = msg; e.classList.remove('hidden'); }
  function busy(form, on) { const b = form.querySelector('.primary'); b.disabled = on; }

  async function fillClaim() {
    const list = check(await sb.rpc('unclaimed_members')) || [];
    $('#cMember').innerHTML = `<option value="">— scegli il tuo nome —</option>` + list.map((m) => `<option value="${esc(m.id)}">${esc(m.name)}${m.role ? ' · ' + esc(m.role) : ''}</option>`).join('');
    $('#cWho').textContent = session.user.email;
    if (!list.length) fail('paneClaim', 'Tutti i nomi hanno già un account. Chiedi di essere aggiunto ai membri.');
  }

  function waitForAccess() {
    $('#login').classList.remove('hidden');
    return new Promise((resolve) => {
      const done = () => { $('#login').classList.add('hidden'); resolve(); };
      const toClaim = async () => { showPane('paneClaim'); await fillClaim(); };

      document.querySelectorAll('#login [data-pane]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); showPane(a.dataset.pane); }));

      $('#paneLogin').addEventListener('submit', async (ev) => {
        ev.preventDefault(); busy(ev.target, true);
        try {
          const r = await sb.auth.signInWithPassword({ email: $('#lEmail').value.trim(), password: $('#lPwd').value });
          if (r.error) throw r.error;
          session = r.data.session;
          myMember = check(await sb.rpc('my_member'));
          if (myMember) done(); else await toClaim();
        } catch (e) { fail('paneLogin', nice(e)); }
        busy(ev.target, false);
      });

      $('#paneSignup').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const email = $('#sEmail').value.trim().toLowerCase();
        if (!email.endsWith('@cliquesrl.it')) return fail('paneSignup', 'Usa il tuo indirizzo @cliquesrl.it.');
        if ($('#sPwd').value.length < 8) return fail('paneSignup', 'La password deve avere almeno 8 caratteri.');
        if ($('#sPwd').value !== $('#sPwd2').value) return fail('paneSignup', 'Le due password non coincidono.');
        busy(ev.target, true);
        try {
          const r = await sb.auth.signUp({ email, password: $('#sPwd').value });
          if (r.error) throw r.error;
          if (!r.data.session) throw new Error('Esiste già un account con questa email: accedi.');
          session = r.data.session;
          await toClaim();
        } catch (e) { fail('paneSignup', nice(e)); }
        busy(ev.target, false);
      });

      $('#paneClaim').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (!$('#cMember').value) return fail('paneClaim', 'Scegli il tuo nome.');
        busy(ev.target, true);
        try {
          myMember = check(await sb.rpc('claim_member', { p_member: $('#cMember').value, p_code: $('#cCode').value }));
          $('#cCode').value = '';
          done();
        } catch (e) { fail('paneClaim', nice(e)); }
        busy(ev.target, false);
      });

      $('#cLogout').addEventListener('click', async (e) => { e.preventDefault(); await sb.auth.signOut(); session = null; showPane('paneLogin'); });

      if (session) toClaim(); else showPane('paneLogin');
    });
  }

  window.store = {
    async ready() {
      session = (await sb.auth.getSession()).data.session;
      if (session) {
        try { myMember = check(await sb.rpc('my_member')); }
        catch { await sb.auth.signOut(); session = null; }   // e.g. the old shared account
      }
      if (session && myMember) return;
      await waitForAccess();
    },

    async load() {
      const [members, entries, bets, profiles, results, open] = await Promise.all([
        selectAll('members', 'created_at'), selectAll('entries', 'ts'), selectAll('bets', 'created_at'),
        sb.from('profiles').select('user_id, member_id').then(check),
        sb.rpc('bet_results').then(check), sb.rpc('borsa_open').then(check)
      ]);
      return {
        members: members.map(fromMember), entries: entries.map(fromEntry), bets: bets.map(fromBet),
        profiles: profiles.map((p) => ({ userId: p.user_id, memberId: p.member_id })),
        me: myMember, uid: session.user.id,
        borsa: {
          results: (results || []).map((r) => ({ betId: r.bet_id, playerId: r.player_id, won: r.won, payout: r.payout, bonus: r.bonus, net: r.net })),
          pools: ((open && open.pools) || []).map((p) => ({ week: p.week, targetId: p.target_id, kind: p.kind, n: p.n, stake: p.stake })),
          inplay: ((open && open.inplay) || []).map((p) => ({ playerId: p.player_id, stake: p.stake }))
        }
      };
    },

    async apply(op) {
      switch (op.type) {
        case 'addEntry': return check(await sb.from('entries').insert(toEntry(op.entry)));
        case 'deleteEntry': return check(await sb.from('entries').delete().eq('id', op.id));
        case 'addMember': return check(await sb.from('members').insert(toMember(op.member)));
        case 'updateMember': return check(await sb.from('members').update(toMember(op.member)).eq('id', op.member.id));
        case 'addBet': return check(await sb.from('bets').insert(toBet(op.bet)));
        case 'deleteBet': return check(await sb.from('bets').delete().eq('id', op.id));
        case 'deleteMember': return check(await sb.from('members').delete().eq('id', op.id)); // entries cascade
      }
    },

    account: {
      email: () => (session ? session.user.email : ''),
      async changePassword(pw) { const r = await sb.auth.updateUser({ password: pw }); if (r.error) throw new Error(nice(r.error)); },
      async logout() { await sb.auth.signOut(); location.reload(); }
    },

    onChange(cb) {
      sb.channel('clique')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'entries' }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bets' }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, cb)
        .subscribe();
    },

    async exportCsv(csv) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
      a.download = 'lamentele.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return true;
    }
  };
})();
