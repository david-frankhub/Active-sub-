(() => {
  const SUPABASE_URL = 'https://bliaazzsfubkdfbvxmze.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_tc1qsAA0obWkGa3hzuToIw_7-Vz68HO'; // publishable key: safe in the browser, protected by row-level security
  const NETS = { mtn: 'MTN', airtel: 'Airtel', glo: 'Glo', '9mobile': '9mobile' };
  const NET_COLOR = { mtn: '#FFCC00', airtel: '#E4002B', glo: '#00A94F', '9mobile': '#9BD400' };
  const ERRORS = {
    insufficient_funds: 'Your wallet balance is too low for this purchase.',
    purchases_disabled: 'Purchases are not open yet. Please check back soon.',
    invalid_phone: 'Enter a valid 11-digit phone number starting with 0.',
    invalid_amount: 'That amount is not allowed.',
    invalid_network: 'Choose a network.',
    plan_unavailable: 'That plan is no longer available. Pick another one.',
    not_authenticated: 'Your session expired. Please log in again.',
    wallet_missing: 'Your wallet could not be found. Contact support.'
  };

  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const naira = n => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 2 }).format(Number(n) || 0);
  const when = d => new Date(d).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const fmtPhone = p => String(p || '').replace(/^(\d{4})(\d{3})(\d{4})$/, '$1 $2 $3');
  let tt;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 3000); }
  function mount(html) { $('#root').innerHTML = html; window.scrollTo(0, 0); }

  if (!window.supabase) {
    mount('<main class="content"><h1>Can’t load ActiveSub</h1><p class="sub">Check your internet connection and refresh the page.</p></main>');
    return;
  }
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const S = { user: null, profile: null, balance: 0, settings: { purchases_enabled: false, airtime_min: 50, airtime_max: 50000 }, recent: [], tab: 'home', sub: null, recovery: false, hist: { which: 'orders', orders: null, ledger: null } };
  const D = { net: 'mtn', phone: '', amount: '', plan: null, plans: [], plansNet: null, busy: false };
  let authMode = 'login', authNotice = '';

  /* ---------- data ---------- */
  async function loadAccount() {
    const uid = S.user.id;
    const [p, w, st, o] = await Promise.all([
      sb.from('profiles').select('id, full_name, phone, email, role, avatar_url, country, state').eq('id', uid).maybeSingle(),
      sb.from('wallets').select('balance').eq('user_id', uid).maybeSingle(),
      sb.from('app_settings').select('key, value'),
      sb.from('orders').select('id, kind, network, plan_name, recipient_phone, amount, status, created_at').order('created_at', { ascending: false }).limit(5)
    ]);
    if (p.error || w.error) throw (p.error || w.error);
    S.profile = p.data; S.balance = w.data ? Number(w.data.balance) : 0;
    (st.data || []).forEach(r => { S.settings[r.key] = r.value; });
    S.recent = o.data || [];
  }
  async function loadPlans() {
    const net = D.net; D.plansNet = net; D.plans = []; D.plan = null; D.loadingPlans = true;
    const { data } = await sb.from('plans').select('id, network, name, validity, price').eq('network', net).order('sort_order').order('price');
    if (D.plansNet === net) { D.plans = data || []; D.loadingPlans = false; if (S.sub === 'data') renderApp(); }
  }
  async function loadHistory() {
    const [o, l] = await Promise.all([
      sb.from('orders').select('id, kind, network, plan_name, recipient_phone, amount, status, failure_reason, created_at').order('created_at', { ascending: false }).limit(50),
      sb.from('wallet_ledger').select('id, kind, amount, balance_after, created_at').order('created_at', { ascending: false }).limit(50)
    ]);
    S.hist.orders = o.data || []; S.hist.ledger = l.data || [];
    if (S.tab === 'history' && !S.sub) renderApp();
  }

  /* ---------- auth screens ---------- */
  const fld = (id, label, attrs, extra = '') => `<div class="field"><div class="field-head"><label for="${id}">${label}</label>${extra}</div><input class="input" id="${id}" ${attrs}><div class="err" id="err-${id}"></div></div>`;
  const strength = pw => { let s = 0; if (pw.length >= 8) s++; if (/\d/.test(pw)) s++; if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++; if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) s++; return s; };

  function renderAuth() {
    const su = authMode === 'signup';
    mount(`<main class="content">
      <div class="brand"><div class="logo" aria-hidden="true">A</div><span class="brand-name">ActiveSub</span></div>
      <h1>${su ? 'Create account' : 'Welcome back'}</h1>
      <p class="sub">${su ? 'Fund once, then buy airtime and data for MTN, Airtel, Glo and 9mobile in seconds.' : 'Sign in to buy airtime and data for MTN, Airtel, Glo and 9mobile instantly.'}</p>
      <div class="seg" data-pos="${su ? 1 : 0}" role="tablist"><span class="pill"></span>
        <button type="button" role="tab" aria-selected="${!su}" data-mode="login">Log in</button>
        <button type="button" role="tab" aria-selected="${su}" data-mode="signup">Create account</button></div>
      ${authNotice ? `<div class="notice" role="status">${esc(authNotice)}</div>` : ''}
      <form id="authForm" class="fade" novalidate>
        ${su ? fld('name', 'Full name', 'placeholder="e.g. Daniel Yakubu" autocomplete="name"') + fld('phone', 'Phone number', 'type="tel" inputmode="numeric" placeholder="080 0000 0000" maxlength="13" autocomplete="tel"') : ''}
        ${fld('email', 'Email address', 'type="email" placeholder="you@example.com" autocomplete="' + (su ? 'email' : 'username') + '"')}
        <div class="field"><div class="field-head"><label for="password">Password</label>${su ? '' : '<button type="button" id="forgot">Forgot password?</button>'}</div>
          <div style="position:relative"><input class="input" id="password" type="password" placeholder="${su ? 'At least 8 characters' : '••••••••'}" autocomplete="${su ? 'new-password' : 'current-password'}" style="padding-right:64px">
          <button type="button" id="toggle" aria-label="Show password" style="position:absolute;right:16px;top:50%;transform:translateY(-50%);color:var(--acc);font-size:13px;font-weight:600">Show</button></div>
          <div class="err" id="err-password"></div>
          ${su ? '<div class="bars" id="bars"><span></span><span></span><span></span><span></span></div><div class="hint" id="strength">Use 8+ characters with a number</div>' : ''}</div>
        ${su ? `<label class="terms"><input type="checkbox" id="terms" class="sr"><span class="box" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M5 12.5l4.5 4.5L19 7.5" stroke="#0A0F1C" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span>I agree to the <a href="terms.html" target="_blank" rel="noopener">Terms</a> and <a href="privacy.html" target="_blank" rel="noopener">Privacy Policy</a>.</span></label><div class="err" id="err-terms"></div>` : ''}
        <div class="formerr" id="formerr" role="alert"></div>
        <button type="submit" class="primary" id="submit">${su ? 'Create account' : 'Log in'}</button>
      </form>
      <div style="display:flex;align-items:center;gap:12px;margin:22px 0 18px;color:var(--muted);font-size:12px;font-weight:500"><span style="flex:1;height:1px;background:var(--line)"></span>or<span style="flex:1;height:1px;background:var(--line)"></span></div>
      <button type="button" class="secondary" id="googleBtn" style="display:flex;align-items:center;justify-content:center;gap:10px"><svg width="18" height="18" viewBox="0 0 24 24"><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.6 3.9-5.5 3.9-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.7 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"/></svg>Continue with Google</button>
      <p class="switch">${su ? 'Already have an account? <button type="button" data-mode="login">Log in</button>' : 'New to ActiveSub? <button type="button" data-mode="signup">Create an account</button>'}</p>
    </main>`);
    document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => { authMode = b.dataset.mode; authNotice = ''; renderAuth(); }));
    $('#toggle').addEventListener('click', () => { const pw = $('#password'), show = pw.type === 'password'; pw.type = show ? 'text' : 'password'; $('#toggle').textContent = show ? 'Hide' : 'Show'; });
    if (su) $('#password').addEventListener('input', e => {
      const v = e.target.value, s = strength(v), colors = ['#F87171', '#F59E0B', '#14B8A6', '#10B981'], labels = ['Too weak', 'Weak', 'Good', 'Strong'];
      document.querySelectorAll('#bars span').forEach((b, i) => b.style.background = i < s ? colors[s - 1] : '');
      $('#strength').textContent = v ? labels[Math.max(s - 1, 0)] : 'Use 8+ characters with a number';
      $('#strength').style.color = v ? colors[Math.max(s - 1, 0)] : '';
    });
    if (!su) $('#forgot').addEventListener('click', forgotPassword);
    $('#authForm').addEventListener('submit', submitAuth);
    $('#googleBtn').addEventListener('click', signInWithGoogle);
  }
  async function signInWithGoogle() {
    clearErrs();
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin + '/' } });
    if (error) $('#formerr').textContent = error.message;
  }
  function clearErrs() { document.querySelectorAll('.err').forEach(e => e.textContent = ''); document.querySelectorAll('.input').forEach(i => i.classList.remove('invalid')); const f = $('#formerr'); if (f) f.textContent = ''; }
  function bad(id, msg) { $('#err-' + id).textContent = msg; const i = $('#' + id); if (i && i.classList) i.classList.add('invalid'); return false; }
  function setBusy(btn, busy, label) { btn.disabled = busy; btn.innerHTML = busy ? '<span class="spin"></span>' : label; }

  async function submitAuth(e) {
    e.preventDefault(); clearErrs();
    const su = authMode === 'signup', email = $('#email').value.trim(), pw = $('#password').value;
    let ok = true, name = '', phone = '';
    if (su) {
      name = $('#name').value.trim(); phone = $('#phone').value.replace(/\s/g, '');
      if (name.length < 2) ok = bad('name', 'Enter your full name');
      if (!/^0\d{10}$/.test(phone)) ok = bad('phone', 'Enter an 11-digit number starting with 0');
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) ok = bad('email', 'Enter a valid email address');
    if (pw.length < (su ? 8 : 1)) ok = bad('password', su ? 'Use at least 8 characters' : 'Enter your password');
    if (su && !$('#terms').checked) { $('#err-terms').textContent = 'Please accept the terms to continue'; ok = false; }
    if (!ok) return;
    const btn = $('#submit'), label = su ? 'Create account' : 'Log in';
    setBusy(btn, true, label);
    if (su) {
      const { data, error } = await sb.auth.signUp({ email, password: pw, options: { data: { full_name: name, phone }, emailRedirectTo: location.origin + '/' } });
      if (error) {
        setBusy(btn, false, label);
        $('#formerr').textContent = /database error|duplicate|already/i.test(error.message) ? 'That phone number or email is already registered, or something is invalid.' : error.message;
      } else if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        // Supabase returns no error for an existing verified email (to hide which emails are registered), so detect it here.
        setBusy(btn, false, label);
        $('#formerr').textContent = 'An account with this email already exists. Log in instead.';
      } else if (!data.session) {
        signupEmail = email; renderSignupCode();
      }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password: pw });
      if (error) {
        setBusy(btn, false, label);
        if (/not confirmed/i.test(error.message)) {
          signupEmail = email;
          await sb.auth.resend({ type: 'signup', email });
          renderSignupCode('Your email isn’t verified yet. We’ve sent you a new code.');
        } else {
          $('#formerr').textContent = /invalid login/i.test(error.message) ? 'Wrong email or password.' : error.message;
        }
      }
    }
  }
  let resetEmail = '', resendInt = null;
  async function forgotPassword() {
    clearErrs();
    const email = $('#email').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return bad('email', 'Enter your email above first');
    await sendResetCode(email);
  }
  async function sendResetCode(email) {
    // No redirectTo: the "Reset password" email template contains {{ .Token }}, so the user gets a code, not a link.
    const { error } = await sb.auth.resetPasswordForEmail(email);
    if (error) {
      toast(/seconds|rate/i.test(error.message) ? 'Please wait a minute before requesting another code.' : 'Could not send the code. Try again.');
      return;
    }
    resetEmail = email;
    renderCodeEntry();
    toast('If that email has an account, a 6-digit code is on its way.');
  }
  function startResendTimer(seconds = 60) {
    clearInterval(resendInt);
    let left = seconds;
    const tick = () => {
      const btn = $('#resend'), txt = $('#resendTxt');
      if (!btn) { clearInterval(resendInt); return; }
      btn.disabled = left > 0;
      btn.textContent = left > 0 ? `Resend in ${left}s` : 'Resend code';
      txt.textContent = left > 0 ? 'Didn’t get it?' : '';
      if (left <= 0) clearInterval(resendInt);
      left--;
    };
    tick();
    resendInt = setInterval(tick, 1000);
  }
  function renderCodeEntry() {
    mount(`<main class="content">
      <button class="back" id="backBtn" type="button">← Back</button>
      <div class="brand"><div class="logo" aria-hidden="true">A</div><span class="brand-name">ActiveSub</span></div>
      <h1>Enter your code</h1>
      <p class="sub">We sent a 6-digit code to <strong>${esc(resetEmail)}</strong>. It expires in 1 hour.</p>
      <form id="codeForm" class="fade" novalidate>
        <div class="field"><div class="field-head"><label for="otp">Verification code</label></div>
          <input class="input" id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="text-align:center;font-size:24px;letter-spacing:.4em;font-weight:600"><div class="err" id="err-otp"></div></div>
        <div class="formerr" id="formerr" role="alert"></div>
        <button class="primary" id="submit" type="submit">Verify code</button>
      </form>
      <p class="switch"><span id="resendTxt"></span> <button type="button" id="resend" disabled>Resend code</button></p>
    </main>`);
    $('#backBtn').addEventListener('click', () => { clearInterval(resendInt); renderAuth(); });
    $('#otp').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });
    $('#resend').addEventListener('click', () => sendResetCode(resetEmail));
    $('#codeForm').addEventListener('submit', verifyResetCode);
    startResendTimer();
    $('#otp').focus();
  }
  async function verifyResetCode(e) {
    e.preventDefault(); clearErrs();
    const token = $('#otp').value.trim();
    if (token.length !== 6) return bad('otp', 'Enter the 6-digit code from your email');
    const btn = $('#submit'); setBusy(btn, true, 'Verify code');
    S.recovery = true; // set before verifying so the sign-in event opens the new-password screen
    const { error } = await sb.auth.verifyOtp({ email: resetEmail, token, type: 'recovery' });
    if (error) {
      S.recovery = false; setBusy(btn, false, 'Verify code');
      $('#formerr').textContent = /expired/i.test(error.message) ? 'That code has expired. Request a new one.' : 'That code is not right. Check it and try again.';
      return;
    }
    clearInterval(resendInt);
    route();
  }
  let signupEmail = '';
  function renderSignupCode(note = '') {
    mount(`<main class="content">
      <button class="back" id="backBtn" type="button">← Back</button>
      <div class="brand"><div class="logo" aria-hidden="true">A</div><span class="brand-name">ActiveSub</span></div>
      <h1>Verify your email</h1>
      <p class="sub">We sent a 6-digit code to <strong>${esc(signupEmail)}</strong>. Enter it to activate your account.</p>
      ${note ? `<div class="notice" role="status">${esc(note)}</div>` : ''}
      <form id="codeForm" class="fade" novalidate>
        <div class="field"><div class="field-head"><label for="otp">Verification code</label></div>
          <input class="input" id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" style="text-align:center;font-size:24px;letter-spacing:.4em;font-weight:600"><div class="err" id="err-otp"></div></div>
        <div class="formerr" id="formerr" role="alert"></div>
        <button class="primary" id="submit" type="submit">Verify email</button>
      </form>
      <p class="switch"><span id="resendTxt"></span> <button type="button" id="resend" disabled>Resend code</button></p>
    </main>`);
    $('#backBtn').addEventListener('click', () => { clearInterval(resendInt); authMode = 'signup'; renderAuth(); });
    $('#otp').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 6); });
    $('#resend').addEventListener('click', resendSignupCode);
    $('#codeForm').addEventListener('submit', verifySignupCode);
    startResendTimer();
    $('#otp').focus();
  }
  async function resendSignupCode() {
    const { error } = await sb.auth.resend({ type: 'signup', email: signupEmail });
    if (error) {
      toast(/seconds|rate/i.test(error.message) ? 'Please wait a minute before requesting another code.' : 'Could not resend the code. Try again.');
      return;
    }
    renderSignupCode('A new code is on its way.');
  }
  async function verifySignupCode(e) {
    e.preventDefault(); clearErrs();
    const token = $('#otp').value.trim();
    if (token.length !== 6) return bad('otp', 'Enter the 6-digit code from your email');
    const btn = $('#submit'); setBusy(btn, true, 'Verify email');
    const { error } = await sb.auth.verifyOtp({ email: signupEmail, token, type: 'signup' });
    if (error) {
      setBusy(btn, false, 'Verify email');
      $('#formerr').textContent = /expired/i.test(error.message) ? 'That code has expired. Request a new one.' : 'That code is not right. Check it and try again.';
      return;
    }
    clearInterval(resendInt);
    route();
  }
  function renderRecovery() {
    mount(`<main class="content"><div class="brand"><div class="logo" aria-hidden="true">A</div><span class="brand-name">ActiveSub</span></div>
      <h1>New password</h1><p class="sub">Choose a new password for your account.</p>
      <form id="recForm" novalidate>${fld('npw', 'New password', 'type="password" placeholder="At least 8 characters" autocomplete="new-password"')}
      <div class="formerr" id="formerr" role="alert"></div><button class="primary" id="submit" type="submit">Save password</button></form></main>`);
    $('#recForm').addEventListener('submit', async e => {
      e.preventDefault(); clearErrs();
      const pw = $('#npw').value; if (pw.length < 8) return bad('npw', 'Use at least 8 characters');
      const btn = $('#submit'); setBusy(btn, true, 'Save password');
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) { setBusy(btn, false, 'Save password'); $('#formerr').textContent = error.message; return; }
      S.recovery = false; toast('Password updated'); route();
    });
  }

  /* ---------- app screens ---------- */
  const IC = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
    history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    account: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>'
  };
  const orderTitle = o => o.kind === 'airtime' ? `${NETS[o.network]} airtime` : `${NETS[o.network]} ${esc(o.plan_name || 'data')}`;
  const orderRow = o => `<div class="row"><div><div class="t">${orderTitle(o)}</div><div class="s">${esc(fmtPhone(o.recipient_phone))} · ${when(o.created_at)}${o.status === 'failed' && o.failure_reason ? '<br>' + esc(o.failure_reason) : ''}</div></div><div class="r">${naira(o.amount)}<br><span class="badge b-${esc(o.status)}">${o.status === 'failed' ? 'Failed · refunded' : esc(o.status[0].toUpperCase() + o.status.slice(1))}</span></div></div>`;
  const banner = () => S.settings.purchases_enabled === true ? '' : '<div class="banner">Purchases are not open yet. You can create your account and look around; buying switches on once our network provider is connected.</div>';

  function viewHome() {
    const first = esc((S.profile?.full_name || 'there').split(' ')[0]);
    return `<div class="app-head"><div><div class="greet">Welcome back</div><h2>${first}</h2></div>${avatarHTML(S.profile)}</div>
      <div class="wallet"><div class="lbl">Wallet balance</div><div class="bal">${naira(S.balance)}</div><button data-act="sub" data-v="fund">Fund wallet</button></div>
      ${banner()}
      ${promoCard()}
      <div class="actions">
        <button class="act" data-act="sub" data-v="airtime"><span class="ic">☎</span>Buy airtime</button>
        <button class="act" data-act="sub" data-v="data"><span class="ic">⇅</span>Buy data</button>
        <button class="act" data-act="tab" data-v="history"><span class="ic">◷</span>History</button>
        <button class="act" data-act="tab" data-v="account"><span class="ic">☺</span>Account</button></div>
      <h3>Recent orders</h3>
      ${S.recent.length ? `<div class="list">${S.recent.map(orderRow).join('')}</div>` : '<div class="empty">No orders yet. Your purchases will show up here.</div>'}`;
  }
  const back = '<button class="back" data-act="back">← Back</button>';
  const netChips = () => `<div class="chips" role="group" aria-label="Network">${Object.keys(NETS).map(n => `<button class="chip" type="button" data-act="net" data-v="${n}" aria-pressed="${D.net === n}"><span class="dot" style="background:${NET_COLOR[n]}"></span>${NETS[n]}</button>`).join('')}</div>`;
  const phoneField = () => `<div class="field" style="margin-top:20px"><div class="field-head"><label for="rphone">Phone number to recharge</label></div><input class="input" id="rphone" type="tel" inputmode="numeric" maxlength="13" placeholder="080 0000 0000" value="${esc(D.phone)}"><div class="err" id="err-rphone"></div></div>`;

  function viewAirtime() {
    return `${back}<h2>Buy airtime</h2>${banner()}<h3>Network</h3>${netChips()}${phoneField()}
      <div class="field"><div class="field-head"><label for="ramount">Amount (₦${S.settings.airtime_min} – ₦${Number(S.settings.airtime_max).toLocaleString('en-NG')})</label></div><input class="input" id="ramount" type="text" inputmode="numeric" maxlength="6" placeholder="e.g. 500" value="${esc(D.amount)}"><div class="err" id="err-ramount"></div>
      <div class="quick">${[100, 200, 500, 1000, 2000].map(a => `<button type="button" data-act="quick" data-v="${a}">₦${a.toLocaleString('en-NG')}</button>`).join('')}</div></div>
      <button class="primary" data-act="continue" data-kind="airtime">Continue</button>`;
  }
  function viewData() {
    if (D.plansNet !== D.net) loadPlans();
    const loading = D.plansNet !== D.net || D.loadingPlans === true;
    const plans = loading ? '<div class="empty">Loading plans…</div>' : D.plans.length
      ? `<div class="list">${D.plans.map(p => `<button class="plan" type="button" data-act="plan" data-v="${esc(p.id)}" aria-pressed="${D.plan === p.id}"><div><div class="t">${esc(p.name)}</div><div class="s">${esc(p.validity || '')}</div></div><div class="t">${naira(p.price)}</div></button>`).join('')}</div>`
      : `<div class="empty">No ${NETS[D.net]} data plans are available yet.</div>`;
    return `${back}<h2>Buy data</h2>${banner()}<h3>Network</h3>${netChips()}${phoneField()}<h3>Choose a plan</h3>${plans}<div style="height:12px"></div><button class="primary" data-act="continue" data-kind="data" ${D.plan ? '' : 'disabled'}>Continue</button>`;
  }
  function viewFund() {
    return `${back}<h2>Fund wallet</h2><div class="wallet"><div class="lbl">Current balance</div><div class="bal" style="margin-bottom:0">${naira(S.balance)}</div></div>
      <div class="banner">Wallet funding is being set up. Card and bank-transfer top-ups will appear here once our payment partner is connected. Your balance is safe and nothing is charged until then.</div>`;
  }
  function viewHistory() {
    const h = S.hist, which = h.which;
    if (h.orders === null) { loadHistory(); }
    let body;
    if (h.orders === null) body = '<div class="empty">Loading…</div>';
    else if (which === 'orders') body = h.orders.length ? `<div class="list">${h.orders.map(orderRow).join('')}</div>` : '<div class="empty">No orders yet.</div>';
    else body = h.ledger.length ? `<div class="list">${h.ledger.map(l => `<div class="row"><div><div class="t">${{ funding: 'Wallet funding', purchase: 'Purchase', refund: 'Refund', adjustment: 'Adjustment' }[l.kind] || esc(l.kind)}</div><div class="s">${when(l.created_at)} · Balance ${naira(l.balance_after)}</div></div><div class="r ${Number(l.amount) > 0 ? 'pos' : 'neg'}">${Number(l.amount) > 0 ? '+' : '−'}${naira(Math.abs(l.amount))}</div></div>`).join('')}</div>` : '<div class="empty">No wallet activity yet.</div>';
    return `<h2>History</h2><div class="seg" data-pos="${which === 'orders' ? 0 : 1}" role="tablist"><span class="pill"></span><button type="button" role="tab" aria-selected="${which === 'orders'}" data-act="hist" data-v="orders">Orders</button><button type="button" role="tab" aria-selected="${which === 'ledger'}" data-act="hist" data-v="ledger">Wallet</button></div><div style="height:16px"></div>${body}`;
  }
  function viewAccount() {
    const p = S.profile || {};
    return `<h2>Account</h2>
      <div style="display:flex;align-items:center;gap:14px;margin-top:18px">${avatarHTML(p)}<label class="secondary" style="cursor:pointer;flex:1;display:flex;align-items:center;justify-content:center;height:48px;border-radius:14px">Change photo<input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" hidden></label></div>
      <div class="field" style="margin-top:20px"><div class="field-head"><label for="aname">Full name</label></div><input class="input" id="aname" value="${esc(p.full_name)}" maxlength="80" autocomplete="name"><div class="err" id="err-aname"></div></div>
      <button class="secondary" data-act="savename">Save name</button>
      <div class="list" style="margin-top:20px"><div class="row"><div class="s">Phone</div><div class="t">${esc(fmtPhone(p.phone) || '—')}</div></div><div class="row"><div class="s">Location</div><div class="t">${esc([p.state, p.country].filter(Boolean).join(', ') || '—')}</div></div><div class="row"><div class="s">Email</div><div class="t" style="overflow-wrap:anywhere;text-align:right">${esc(p.email || '')}</div></div></div>
      ${supportRows()}
      <p class="sub" style="margin-top:18px"><a href="terms.html" target="_blank" rel="noopener">Terms</a> · <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>
      <div style="height:18px"></div><button class="secondary" data-act="logout" style="color:var(--err)">Log out</button>`;
  }
  // Fixed WhatsApp button: stays on screen while the page scrolls (number comes from the "support" setting).
  function waFloat() {
    const wa = String((S.settings.support || {}).whatsapp || '').replace(/\D/g, '').replace(/^0/, '234');
    if (!wa) return '';
    const text = encodeURIComponent('Hello ActiveSub, I need help.');
    return `<a class="wa-float" href="https://wa.me/${wa}?text=${text}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#0A0F1C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.1A8.4 8.4 0 1 1 21 11.5z"/></svg></a>`;
  }

  function renderApp() {
    let body;
    if (S.sub === 'airtime') body = viewAirtime(); else if (S.sub === 'data') body = viewData(); else if (S.sub === 'fund') body = viewFund();
    else body = { home: viewHome, history: viewHistory, account: viewAccount }[S.tab]();
    const NAV_IC = {
      data: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 9a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>',
      airtime: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>'
    };
    const item = (v, label, icon, on) => `<button data-act="nav" data-v="${v}" ${on ? 'aria-current="page"' : ''}>${icon}<span>${label}</span></button>`;
    const bar = `<nav class="tabbar" aria-label="Main"><div class="in">${item('data', 'Data', NAV_IC.data, S.sub === 'data')}${item('airtime', 'Airtime', NAV_IC.airtime, S.sub === 'airtime')}<button class="fab" data-act="nav" data-v="home" aria-label="Home">${IC.home}</button>${item('history', 'History', IC.history, !S.sub && S.tab === 'history')}${item('account', 'Account', IC.account, !S.sub && S.tab === 'account')}</div></nav>`;
    const active = document.activeElement && document.activeElement.id;
    mount(`<main class="content app fade">${body}</main>${bar}${waFloat()}`);
    if (active && $('#' + active)) { const el = $('#' + active); el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {} }
    window.scrollTo(0, 0);
  }

  /* ---------- ordering ---------- */
  function openSheet(html) { closeSheet(); const o = document.createElement('div'); o.className = 'overlay'; o.id = 'overlay'; o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`; o.addEventListener('click', e => { if (e.target === o && !D.busy) closeSheet(); }); document.body.appendChild(o); history.pushState({ app: true, tab: S.tab, sub: S.sub, sheet: true }, ''); }
  function closeSheet() { const o = $('#overlay'); if (o) o.remove(); }
  function startOrder(kind) {
    const phone = D.phone.replace(/\s/g, '');
    if (!/^0\d{10}$/.test(phone)) return bad('rphone', 'Enter a valid 11-digit phone number');
    let amount, label;
    if (kind === 'airtime') {
      amount = Number(D.amount);
      if (!Number.isInteger(amount) || amount < S.settings.airtime_min || amount > S.settings.airtime_max) return bad('ramount', `Enter a whole amount from ₦${S.settings.airtime_min} to ₦${Number(S.settings.airtime_max).toLocaleString('en-NG')}`);
      label = `${NETS[D.net]} airtime`;
    } else {
      const p = D.plans.find(x => x.id === D.plan); if (!p) return;
      amount = Number(p.price); label = `${NETS[D.net]} ${p.name}${p.validity ? ' · ' + p.validity : ''}`;
    }
    const enough = S.balance >= amount, canBuy = S.settings.purchases_enabled === true;
    const key = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
    openSheet(`<h2>Confirm purchase</h2><div class="kv"><span>Item</span><span>${esc(label)}</span></div><div class="kv"><span>Send to</span><span>${esc(fmtPhone(phone))}</span></div><div class="kv"><span>Amount</span><span>${naira(amount)}</span></div><div class="kv"><span>Wallet balance</span><span>${naira(S.balance)}</span></div>
      ${!canBuy ? '<div class="banner">Purchases are not open yet.</div>' : !enough ? '<div class="banner">Your wallet balance is too low. Fund your wallet first.</div>' : ''}
      <div class="formerr" id="sheeterr" role="alert"></div>
      <button class="primary" id="payBtn" ${canBuy && enough ? '' : 'disabled'}>Pay ${naira(amount)}</button><div style="height:10px"></div><button class="secondary" id="cancelBtn">Cancel</button>`);
    $('#cancelBtn').addEventListener('click', closeSheet);
    $('#payBtn').addEventListener('click', async () => {
      if (D.busy) return; D.busy = true; setBusy($('#payBtn'), true, '');
      const { data, error } = await sb.rpc('place_order', { p_kind: kind, p_network: D.net, p_plan_id: kind === 'data' ? D.plan : null, p_phone: phone, p_amount: kind === 'airtime' ? amount : null, p_idempotency_key: key });
      D.busy = false;
      if (error) { setBusy($('#payBtn'), false, `Pay ${naira(amount)}`); $('#sheeterr').textContent = ERRORS[(error.message || '').trim()] || 'Something went wrong. Please try again.'; return; }
      closeSheet(); D.amount = ''; D.plan = null; S.sub = null; S.tab = 'history'; S.hist = { which: 'orders', orders: null, ledger: null };
      await loadAccount().catch(() => {}); renderApp(); toast('Order placed. We’ll update its status here.');
    });
  }

  /* ---------- events ---------- */
  document.addEventListener('input', e => {
    if (e.target.id === 'rphone') D.phone = e.target.value.replace(/[^\d ]/g, '');
    else if (e.target.id === 'ramount') D.amount = e.target.value.replace(/\D/g, '');
  });
  document.addEventListener('click', async e => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const v = el.dataset.v;
    switch (el.dataset.act) {
      case 'nav': {
        const dest = { data: ['home', 'data'], airtime: ['home', 'airtime'], home: ['home', null], history: ['history', null], account: ['account', null] }[v];
        if (dest) { if (v === 'history') S.hist = { which: S.hist.which, orders: null, ledger: null }; navigate(dest[0], dest[1]); }
        break;
      }
      case 'tab': if (v === 'history') S.hist = { which: S.hist.which, orders: null, ledger: null }; navigate(v, null); break;
      case 'sub': navigate(S.tab, v); break;
      case 'back': if (history.state && history.state.sub) history.back(); else navigate(S.tab, null); break;
      case 'net': D.net = v; D.plan = null; renderApp(); break;
      case 'plan': D.plan = v; renderApp(); break;
      case 'quick': D.amount = v; renderApp(); break;
      case 'hist': S.hist.which = v; renderApp(); break;
      case 'continue': clearErrs(); startOrder(el.dataset.kind); break;
      case 'savename': {
        clearErrs(); const name = $('#aname').value.trim();
        if (name.length < 2) return bad('aname', 'Enter your full name');
        const { error } = await sb.from('profiles').update({ full_name: name }).eq('id', S.user.id);
        if (error) toast('Could not save. Try again.'); else { S.profile.full_name = name; toast('Name saved'); }
        break;
      }
      case 'logout': await sb.auth.signOut(); break;
    }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.user && !S.recovery && !$('#overlay')) loadAccount().then(() => { if (isProfileComplete(S.profile) && !S.sub && S.tab === 'home') renderApp(); }).catch(() => {}); });

  /* ---------- profile completion ---------- */
  const NG_STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT (Abuja)', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];
  const COUNTRIES = ['Nigeria', 'Ghana', 'Cameroon', 'Benin', 'Togo', 'Niger', 'Other'];
  const isProfileComplete = p => !!p && ['full_name', 'phone', 'country', 'state'].every(k => String(p[k] ?? '').trim() !== '');
  const avatarHTML = (p, cls = 'avatar') => p?.avatar_url
    ? `<img class="${cls}" src="${esc(p.avatar_url)}" alt="" style="object-fit:cover">`
    : `<div class="${cls}" aria-hidden="true">${esc((p?.full_name || 'A')[0].toUpperCase())}</div>`;
  let pendingAvatar = null;

  // Promo card: edited from the app_settings row "promo" (enabled, title, body, optional https link).
  function promoCard() {
    const p = S.settings.promo;
    if (!p || !p.enabled || !p.title) return '';
    const link = p.link && /^https:\/\//.test(p.link)
      ? `<a href="${esc(p.link)}" target="_blank" rel="noopener" style="display:inline-block;margin-top:12px;color:#A7F3D0;font-weight:600">Learn more →</a>` : '';
    return `<div style="margin-top:16px;padding:18px;border-radius:20px;background:linear-gradient(135deg,#1E3A8A,#0F766E);box-shadow:0 14px 30px rgba(15,118,110,.25)">
      <div style="font-size:11px;font-weight:700;letter-spacing:.08em;color:#A7F3D0;text-transform:uppercase">Offer</div>
      <div style="font-size:18px;font-weight:700;margin-top:6px">${esc(p.title)}</div>
      ${p.body ? `<div style="font-size:14px;color:#D1FAE5;margin-top:6px;line-height:1.5">${esc(p.body)}</div>` : ''}
      ${link}</div>`;
  }

  // Static WhatsApp help card on the home screen (number comes from the "support" setting).
  function whatsappCard() {
    const wa = String((S.settings.support || {}).whatsapp || '').replace(/\D/g, '').replace(/^0/, '234');
    if (!wa) return '';
    const text = encodeURIComponent('Hello ActiveSub, I need help.');
    return `<a href="https://wa.me/${wa}?text=${text}" target="_blank" rel="noopener" style="margin-top:16px;display:flex;align-items:center;gap:14px;padding:16px 18px;border-radius:20px;background:var(--card);border:1px solid var(--line);text-decoration:none;color:var(--txt)">
      <span style="width:44px;height:44px;border-radius:14px;background:#25D366;display:grid;place-items:center;flex-shrink:0"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#0A0F1C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.6 8.6 0 0 1-3.6-.8L3 21l1.9-5.1A8.4 8.4 0 1 1 21 11.5z"/></svg></span>
      <span><span style="display:block;font-weight:700">Need help?</span><span style="display:block;font-size:13px;color:var(--muted);margin-top:2px">Chat with us on WhatsApp</span></span></a>`;
  }

  // Support buttons: edited from the app_settings row "support" (whatsapp number, email).
  function supportRows() {
    const s = S.settings.support || {};
    const wa = String(s.whatsapp || '').replace(/\D/g, '').replace(/^0/, '234');
    const btn = 'display:flex;align-items:center;justify-content:center;height:48px;border-radius:14px;text-decoration:none';
    const parts = [];
    if (wa) parts.push(`<a class="secondary" href="https://wa.me/${wa}" target="_blank" rel="noopener" style="${btn}">WhatsApp support</a>`);
    if (s.email) parts.push(`<a class="secondary" href="mailto:${esc(s.email)}" style="${btn}">Email support</a>`);
    return parts.length ? `<h3 style="margin:20px 0 10px">Support</h3><div style="display:grid;gap:10px">${parts.join('')}</div>` : '';
  }

  function stateField(country, value = '') {
    const label = country === 'Nigeria' ? 'State' : 'State or region';
    const input = country === 'Nigeria'
      ? `<select class="input" id="pstate"><option value="">Choose your state</option>${NG_STATES.map(s => `<option ${s === value ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>`
      : `<input class="input" id="pstate" value="${esc(value)}" placeholder="State or region" autocomplete="address-level1">`;
    return `<div class="field"><div class="field-head"><label for="pstate">${label}</label></div>${input}<div class="err" id="err-pstate"></div></div>`;
  }

  async function uploadAvatar(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP image.');
    if (file.size > 2 * 1024 * 1024) throw new Error('Image must be 2 MB or smaller.');
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${S.user.id}/avatar-${Date.now()}.${ext}`;
    const { error } = await sb.storage.from('avatars').upload(path, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
  }

  function renderCompleteProfile() {
    const p = S.profile || {};
    const country = p.country || 'Nigeria';
    mount(`<main class="content">
      <div class="brand"><div class="logo" aria-hidden="true">A</div><span class="brand-name">ActiveSub</span></div>
      <h1>Complete your profile</h1>
      <p class="sub">We need these details to deliver your purchases and keep your account secure. Your photo is optional.</p>
      <form id="profileForm" class="fade" novalidate>
        <div style="display:flex;align-items:center;gap:16px;margin-top:22px">
          <div id="avatarBox">${avatarHTML({ ...p, avatar_url: pendingAvatar ? null : p.avatar_url })}</div>
          <label class="secondary" style="cursor:pointer;flex:1;display:flex;align-items:center;justify-content:center;height:48px;border-radius:14px">Choose photo<input type="file" id="avatarInput" accept="image/jpeg,image/png,image/webp" hidden></label>
        </div>
        <div class="field" style="margin-top:20px"><div class="field-head"><label for="pname">Full name</label></div><input class="input" id="pname" value="${esc(p.full_name || '')}" maxlength="80" autocomplete="name"><div class="err" id="err-pname"></div></div>
        <div class="field"><div class="field-head"><label for="pphone">Phone number</label></div><input class="input" id="pphone" type="tel" inputmode="numeric" placeholder="080 0000 0000" maxlength="13" value="${esc(p.phone || '')}" autocomplete="tel"><div class="err" id="err-pphone"></div></div>
        <div class="field"><div class="field-head"><label for="pcountry">Country</label></div><select class="input" id="pcountry">${COUNTRIES.map(c => `<option ${c === country ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
        <div id="stateBox">${stateField(country, p.state || '')}</div>
        <div class="formerr" id="formerr" role="alert"></div>
        <button type="submit" class="primary" id="submit">Save and continue</button>
      </form>
      <button class="secondary" id="profileLogout" style="margin-top:12px;color:var(--err)">Log out</button>
    </main>`);
    $('#profileForm').addEventListener('submit', saveProfile);
    $('#profileLogout').addEventListener('click', () => sb.auth.signOut());
  }

  async function saveProfile(e) {
    e.preventDefault(); clearErrs();
    const name = $('#pname').value.trim();
    const phone = $('#pphone').value.replace(/\s/g, '');
    const country = $('#pcountry').value;
    const state = $('#pstate').value.trim();
    if (name.length < 2) return bad('pname', 'Enter your full name');
    if (!/^0\d{10}$/.test(phone)) return bad('pphone', 'Enter an 11-digit number starting with 0');
    if (!state) return bad('pstate', country === 'Nigeria' ? 'Choose your state' : 'Enter your state or region');
    const btn = $('#submit'); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const update = { full_name: name, phone, country, state };
      if (pendingAvatar) update.avatar_url = await uploadAvatar(pendingAvatar);
      const { error } = await sb.from('profiles').update(update).eq('id', S.user.id);
      if (error) throw error;
      pendingAvatar = null;
      S.profile = { ...(S.profile || {}), ...update };
      toast('Profile saved');
      route();
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Save and continue';
      $('#formerr').textContent = /duplicate|unique/i.test(err.message || '') ? 'That phone number is already linked to another account.' : (err.message || 'Could not save. Try again.');
    }
  }

  // Delegated handlers for the photo pickers (the inputs are re-rendered with each screen).
  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'avatarInput' && t.files[0]) {
      pendingAvatar = t.files[0];
      $('#avatarBox').innerHTML = `<img class="avatar" src="${URL.createObjectURL(pendingAvatar)}" alt="" style="object-fit:cover">`;
    }
    if (t.id === 'pcountry') $('#stateBox').innerHTML = stateField(t.value, '');
    if (t.id === 'photoInput' && t.files[0]) {
      try {
        const url = await uploadAvatar(t.files[0]);
        const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', S.user.id);
        if (error) throw error;
        S.profile.avatar_url = url; renderApp(); toast('Photo updated');
      } catch (err) { toast(err.message || 'Could not upload photo'); }
      t.value = '';
    }
  });

  /* ---------- in-app history (phone back button) ---------- */
  function navigate(tab, sub) {
    S.tab = tab; S.sub = sub;
    history.pushState({ app: true, tab, sub }, '');
    renderApp();
  }
  window.addEventListener('popstate', e => {
    if (!S.user || S.recovery) return;
    if ($('#overlay')) { closeSheet(); return; } // back closes an open sheet first
    const st = e.state && e.state.app ? e.state : { tab: 'home', sub: null };
    S.tab = st.tab; S.sub = st.sub;
    if (isProfileComplete(S.profile)) renderApp();
  });

  /* ---------- routing ---------- */
  async function route() {
    if (S.recovery) return renderRecovery();
    if (!S.user) { Object.assign(D, { phone: '', amount: '', plan: null }); S.profile = null; S.hist = { which: 'orders', orders: null, ledger: null }; S.tab = 'home'; S.sub = null; return renderAuth(); }
    mount('<main class="content"><div class="empty" style="margin:auto">Loading your account…</div></main>');
    try { await loadAccount(); if (!isProfileComplete(S.profile)) return renderCompleteProfile(); renderApp(); }
    catch (err) { mount('<main class="content"><h1>Something went wrong</h1><p class="sub">We couldn’t load your account. Check your connection and try again.</p><p id="loadErr" style="font-size:12px;color:#F87171;word-break:break-word;user-select:text;margin:12px 0">' + esc((err && (err.message || err.details || err.hint)) || String(err)) + '</p><button class="primary" id="retry">Retry</button><button class="secondary" id="loadLogout" style="margin-top:10px">Log out</button></main>'); $('#retry').addEventListener('click', route); $('#loadLogout').addEventListener('click', () => sb.auth.signOut()); }
  }
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') S.recovery = true;
    const prev = S.user && S.user.id; S.user = session ? session.user : null;
    if (event === 'TOKEN_REFRESHED' || (event === 'SIGNED_IN' && prev && S.user && prev === S.user.id)) return;
    setTimeout(route, 0);
  });
  sb.auth.getSession().then(({ data }) => { if (!S.user) { S.user = data.session ? data.session.user : null; route(); } });

  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
