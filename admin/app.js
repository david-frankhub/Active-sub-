(() => {
  const SUPABASE_URL = 'https://bliaazzsfubkdfbvxmze.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_tc1qsAA0obWkGa3hzuToIw_7-Vz68HO';
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const naira = n => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(Math.abs(Number(n)) || 0);
  const when = d => d ? new Date(d).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
  const fmtPhone = p => String(p || '').replace(/^(\d{4})(\d{3})(\d{4})$/, '$1 $2 $3');
  const MSG = {
    forbidden: 'This account is not an admin.',
    not_authenticated: 'Your session has expired. Log in again.',
    cannot_change_self: 'You can’t change your own admin account.',
    cannot_change_admin: 'Admin accounts can’t be changed from here.'
  };
  const FILTERS = [
    { id: 'all', label: 'All users', empty: 'No users yet.' },
    { id: 'complete', label: 'Profile complete', empty: 'No users have completed their profile.' },
    { id: 'incomplete', label: 'Profile incomplete', empty: 'Every user has completed their profile.' },
    { id: 'suspended', label: 'Suspended', empty: 'No suspended accounts.' },
    { id: 'banned', label: 'Banned', empty: 'No banned accounts.' }
  ];
  const STATUS = {
    active: '<span class="badge ok">Active</span>',
    suspended: '<span class="badge sus">Suspended</span>',
    banned: '<span class="badge ban">Banned</span>'
  };

  let tt;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3000); }

  // Every call is a database function that checks the admin role itself, using the signed-in admin's session.
  const FRIENDLY = {
    forbidden: 'This account is not an admin.',
    cannot_change_self: 'You can’t change your own admin account.',
    cannot_change_admin: 'Admin accounts can’t be changed from here.',
    not_found: 'That user no longer exists.'
  };
  async function api(action, p = {}) {
    const calls = {
      counts: () => sb.rpc('admin_user_counts'),
      list: () => sb.rpc('admin_list_users', { p_filter: p.filter || 'all' }),
      detail: () => sb.rpc('admin_user_detail', { p_user: p.user_id }),
      suspend: () => sb.rpc('admin_set_status', { p_user: p.user_id, p_action: 'suspend' }),
      ban: () => sb.rpc('admin_set_status', { p_user: p.user_id, p_action: 'ban' }),
      unsuspend: () => sb.rpc('admin_set_status', { p_user: p.user_id, p_action: 'unsuspend' }),
      unban: () => sb.rpc('admin_set_status', { p_user: p.user_id, p_action: 'unban' }),
      delete: () => sb.rpc('admin_delete_user', { p_user: p.user_id })
    };
    const { data, error } = await calls[action]();
    if (error) {
      const code = (error.message || '').trim();
      throw new Error(`${FRIENDLY[code] || code || 'Something went wrong.'} [${code}]`);
    }
    if (action === 'counts') return { counts: data };
    if (action === 'list') return { users: data || [] };
    return data;
  }

  const S = { filter: 'all', counts: {} };

  /* ---------- login ---------- */
  function renderLogin(msg = '') {
    $('#root').innerHTML = `
      <div class="head"><div class="brand"><div class="logo">A</div>ActiveSub<span class="tag">ADMIN</span></div></div>
      <h1>Admin login</h1>
      <p class="muted">Only admin accounts can open this dashboard.</p>
      <form id="login" class="card" style="margin-top:22px" novalidate>
        <label class="field">Email<input class="input" id="email" type="email" autocomplete="username"></label>
        <label class="field">Password<input class="input" id="password" type="password" autocomplete="current-password"></label>
        <button class="btn" id="go" type="submit">Log in</button>
        <div class="err" id="lerr">${esc(msg)}</div>
      </form>`;
    $('#login').addEventListener('submit', async e => {
      e.preventDefault();
      const btn = $('#go'); btn.disabled = true; btn.textContent = 'Logging in…';
      const { error } = await sb.auth.signInWithPassword({ email: $('#email').value.trim(), password: $('#password').value });
      if (error) { btn.disabled = false; btn.textContent = 'Log in'; $('#lerr').textContent = 'Wrong email or password.'; return; }
      enter();
    });
  }

  /* ---------- dashboard ---------- */
  function renderDashboard() {
    $('#root').innerHTML = `
      <div class="head"><div class="brand"><div class="logo">A</div>ActiveSub<span class="tag">ADMIN</span></div>
        <button class="btn ghost small" id="logout">Log out</button></div>
      <h1>Users</h1>
      <p class="muted">Choose a category. Tap a user to see their details and activity.</p>
      <div class="cats" id="cats"></div>
      <div class="list" id="list"><div class="empty">Loading…</div></div>`;
    $('#logout').addEventListener('click', () => sb.auth.signOut());
  }

  function drawCats() {
    const box = $('#cats'); if (!box) return;
    box.innerHTML = FILTERS.map(f => `
      <button class="cat" data-f="${f.id}" aria-pressed="${S.filter === f.id}">
        <span class="n">${S.counts[f.id] ?? '–'}</span><span class="l">${esc(f.label)}</span>
      </button>`).join('');
    box.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => {
      S.filter = b.dataset.f; drawCats(); loadUsers();
    }));
  }

  async function loadCounts() {
    try { const { counts } = await api('counts'); S.counts = counts; drawCats(); }
    catch (e) { handleAuthError(e); }
  }

  async function loadUsers() {
    const list = $('#list'); if (!list) return;
    list.innerHTML = '<div class="empty">Loading…</div>';
    try {
      const { users } = await api('list', { filter: S.filter });
      if (!users.length) { list.innerHTML = `<div class="empty">${esc(FILTERS.find(f => f.id === S.filter).empty)}</div>`; return; }
      list.innerHTML = users.map(u => `
        <button class="user" data-id="${esc(u.id)}">
          <div style="min-width:0">
            <div class="n">${esc(u.full_name || 'No name yet')}</div>
            <div class="s">${esc(u.email || '')}${u.phone ? ' · ' + esc(fmtPhone(u.phone)) : ''}</div>
            <div class="badges">
              ${u.complete ? '<span class="badge ok">Profile complete</span>' : '<span class="badge warn">Profile incomplete</span>'}
              ${STATUS[u.status] || ''}
              ${u.role === 'admin' ? '<span class="badge warn">Admin</span>' : ''}
            </div>
          </div>
          <div class="r">${naira(u.balance)}<div class="s" style="margin-top:3px">Joined ${esc(when(u.created_at))}</div></div>
        </button>`).join('');
      list.querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => openUser(b.dataset.id)));
    } catch (e) {
      handleAuthError(e);
      list.innerHTML = `<div class="card" style="font-size:14px;line-height:1.5">
        <strong>Something went wrong</strong>
        <p id="errText" style="margin:10px 0;word-break:break-word;user-select:text;color:var(--err)">${esc(e.message)}</p>
        <button class="btn ghost small" id="copyErr" type="button">Copy error</button>
        <button class="btn ghost small" id="retry" type="button" style="margin-left:8px">Try again</button>
      </div>`;
      $('#copyErr').addEventListener('click', async () => {
        try { await navigator.clipboard.writeText($('#errText').textContent); toast('Error copied'); }
        catch (_) { toast('Select the text and copy it manually'); }
      });
      $('#retry').addEventListener('click', () => refresh());
    }
  }

  function handleAuthError(e) { toast(e.message); return false; }

  /* ---------- user detail ---------- */
  function closeSheet() { const o = $('#overlay'); if (o) o.remove(); }
  function openSheet(inner) {
    closeSheet();
    const o = document.createElement('div');
    o.className = 'overlay'; o.id = 'overlay';
    o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${inner}</div>`;
    o.addEventListener('click', e => { if (e.target === o) closeSheet(); });
    document.body.appendChild(o);
  }

  function actionButtons(status, id) {
    if (status === 'active') return `
      <button class="btn warn" data-do="suspend">Suspend account</button>
      <button class="btn danger" data-do="ban">Ban account</button>`;
    if (status === 'suspended') return `
      <button class="btn ghost" data-do="unsuspend">Unsuspend account</button>
      <button class="btn danger" data-do="ban">Ban account</button>`;
    return `<button class="btn ghost" data-do="unban">Unban account</button>`;
  }

  function activityRow(a) {
    if (a.type === 'order') {
      const failed = a.status === 'failed';
      return `<div class="act"><div style="min-width:0"><div class="t">${esc(a.title)}</div>
        <div class="s">${esc(fmtPhone(a.detail))} · ${esc(when(a.at))}${a.note ? ' · ' + esc(a.note) : ''}</div>
        <div style="margin-top:4px"><span class="badge ${failed ? 'fail' : 'ok'}">${esc(a.status)}</span></div></div>
        <div class="a ${failed ? '' : 'neg'}">${failed ? '' : '−'}${naira(a.amount)}</div></div>`;
    }
    if (a.type === 'wallet') {
      const credit = a.amount > 0;
      return `<div class="act"><div style="min-width:0"><div class="t">${esc(a.title)}</div>
        <div class="s">${esc(a.detail)} · ${esc(when(a.at))}</div></div>
        <div class="a ${credit ? 'pos' : 'neg'}">${credit ? '+' : '−'}${naira(a.amount)}
        <div class="bal">Balance ${naira(a.balance_after)}</div></div></div>`;
    }
    return `<div class="act"><div><div class="t">${esc(a.title)}</div><div class="s">${esc(when(a.at))}</div></div></div>`;
  }

  async function openUser(id) {
    let d;
    try { d = await api('detail', { user_id: id }); }
    catch (e) { handleAuthError(e); return; }
    const p = d.profile;
    const isAdmin = p.role === 'admin';
    openSheet(`
      <div class="head"><h2>${esc(p.full_name || 'No name yet')}</h2><button class="btn ghost small" id="close">Close</button></div>
      <div class="badges" style="margin-top:10px">
        ${d.complete ? '<span class="badge ok">Profile complete</span>' : '<span class="badge warn">Profile incomplete</span>'}
        ${STATUS[p.status] || STATUS.active}
        ${isAdmin ? '<span class="badge warn">Admin</span>' : ''}
      </div>
      <div style="margin-top:12px">
        <div class="kv"><span>Email</span><span>${esc(p.email || '—')}</span></div>
        <div class="kv"><span>Email confirmed</span><span>${d.emailConfirmed ? 'Yes' : 'No'}</span></div>
        <div class="kv"><span>Phone</span><span>${esc(fmtPhone(p.phone) || '—')}</span></div>
        <div class="kv"><span>Wallet balance</span><span>${naira(d.balance)}</span></div>
        <div class="kv"><span>Joined</span><span>${esc(when(p.created_at))}</span></div>
        <div class="kv"><span>Last login</span><span>${esc(when(d.lastSignIn))}</span></div>
      </div>
      <h3>Activity</h3>
      ${d.activity.length ? d.activity.map(activityRow).join('') : '<div class="muted">No activity yet.</div>'}
      ${isAdmin ? '' : `
        <div class="actions">${actionButtons(p.status, id)}
          <button class="btn danger" id="delopen">Delete user</button></div>
        <div class="confirm" id="confirmBox" hidden>
          <p class="muted" style="color:var(--txt)">This permanently deletes the login, profile, wallet, orders and wallet history for <strong>${esc(p.email || p.full_name || 'this user')}</strong>. It can’t be undone.</p>
          <label class="field" style="margin-top:12px">Type DELETE to confirm<input class="input" id="delText" autocomplete="off"></label>
          <button class="btn danger" id="delgo" disabled>Delete permanently</button>
        </div>`}
      <div class="err" id="serr"></div>`);

    $('#close').addEventListener('click', closeSheet);
    if (isAdmin) return;

    document.querySelectorAll('[data-do]').forEach(b => b.addEventListener('click', async () => {
      const action = b.dataset.do;
      const labels = { suspend: 'Account suspended', ban: 'Account banned', unsuspend: 'Account unsuspended', unban: 'Account unbanned' };
      b.disabled = true;
      try {
        await api(action, { user_id: id });
        closeSheet(); toast(labels[action]); refresh();
      } catch (e) { b.disabled = false; $('#serr').textContent = e.message; }
    }));

    $('#delopen').addEventListener('click', () => { $('#confirmBox').hidden = false; $('#delText').focus(); });
    $('#delText').addEventListener('input', e => { $('#delgo').disabled = e.target.value.trim() !== 'DELETE'; });
    $('#delgo').addEventListener('click', async () => {
      const btn = $('#delgo'); btn.disabled = true; btn.textContent = 'Deleting…';
      try {
        await api('delete', { user_id: id });
        closeSheet(); toast('User deleted'); refresh();
      } catch (e) { btn.disabled = false; btn.textContent = 'Delete permanently'; $('#serr').textContent = e.message; }
    });
  }

  function refresh() { loadCounts(); loadUsers(); }

  /* ---------- boot ---------- */
  async function enter() {
    renderDashboard();
    drawCats();
    await loadCounts();
    await loadUsers();
  }
  sb.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { closeSheet(); renderLogin(); } });
  sb.auth.getSession().then(({ data }) => (data.session ? enter() : renderLogin()));
})();
