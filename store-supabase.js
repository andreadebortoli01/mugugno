// Web storage: Supabase (Postgres + realtime). Everyone logs in with the shared Clique password.
(() => {
  const cfg = window.CLIQUE_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = (s) => document.querySelector(s);

  const fromMember = (r) => ({ id: r.id, name: r.name, role: r.role || '', slot: r.slot, color: r.color || undefined });
  const toMember = (m) => ({ id: m.id, name: m.name, role: m.role || '', slot: m.slot, color: m.color || null });
  const fromEntry = (r) => ({ id: r.id, memberId: r.member_id, topic: r.topic, weight: r.weight, note: r.note || '', ts: Number(r.ts) });
  const toEntry = (e) => ({ id: e.id, member_id: e.memberId, topic: e.topic, weight: e.weight || 1, note: e.note || '', ts: e.ts });
  const fromBet = (r) => ({ id: r.id, playerId: r.player_id, targetId: r.target_id, week: r.week_start, guess: r.guess, stake: r.stake, createdAt: r.created_at });
  const toBet = (b) => ({ id: b.id, player_id: b.playerId, target_id: b.targetId, week_start: b.week, guess: b.guess, stake: b.stake });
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

  window.store = {
    async ready() {
      const { data } = await sb.auth.getSession();
      if (data.session) return;
      $('#login').classList.remove('hidden');
      setTimeout(() => $('#loginPwd').focus(), 30);
      await new Promise((resolve) => {
        $('#loginForm').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          $('#loginErr').classList.add('hidden');
          const { error } = await sb.auth.signInWithPassword({ email: cfg.loginEmail, password: $('#loginPwd').value });
          if (error) { $('#loginErr').classList.remove('hidden'); return; }
          $('#login').classList.add('hidden');
          resolve();
        });
      });
    },

    async load() {
      const [members, entries, bets] = await Promise.all([selectAll('members', 'created_at'), selectAll('entries', 'ts'), selectAll('bets', 'created_at')]);
      return { members: members.map(fromMember), entries: entries.map(fromEntry), bets: bets.map(fromBet) };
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

    onChange(cb) {
      sb.channel('clique')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'entries' }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'members' }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'bets' }, cb)
        .subscribe();
    },

    async exportCsv(csv) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
      a.download = 'lamentele.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return true;
    }
  };
})();
