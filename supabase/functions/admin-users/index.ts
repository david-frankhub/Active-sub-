// Edge Function: admin-users
// Supabase Dashboard → Edge Functions → admin-users → edit, paste this whole file, then Deploy.
// Keep "Verify JWT" ON. The service role key is provided to the function automatically.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const FILTERS = ['all', 'complete', 'incomplete', 'suspended', 'banned'] as const;
const LONG_BAN = '876000h'; // about 100 years: effectively until you unsuspend or unban

// A profile is complete when it has both a name and a phone number.
const isComplete = (p: any) =>
  !!String(p.full_name ?? '').trim() && !!String(p.phone ?? '').trim();

const matches = (p: any, filter: string) => {
  switch (filter) {
    case 'complete': return isComplete(p);
    case 'incomplete': return !isComplete(p);
    case 'suspended': return p.status === 'suspended';
    case 'banned': return p.status === 'banned';
    default: return true;
  }
};

async function loadProfiles(db: any) {
  const { data, error } = await db.from('profiles')
    .select('id, full_name, email, phone, role, status, created_at')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw error;
  return data ?? [];
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Who is calling?
  const { data: userData, error: authErr } = await db.auth.getUser(token);
  if (authErr || !userData.user) return reply({ error: 'not_authenticated' }, 401);
  const caller = userData.user;

  // 2. Are they an admin? Checked on the server for every request.
  const { data: me } = await db.from('profiles').select('role').eq('id', caller.id).maybeSingle();
  if (me?.role !== 'admin') return reply({ error: 'forbidden' }, 403);

  let body: any;
  try { body = await req.json(); } catch { return reply({ error: 'bad_request' }, 400); }
  const uid: string = typeof body.user_id === 'string' ? body.user_id : '';

  // Shared guard for actions that change another user.
  async function guardTarget(): Promise<Response | null> {
    if (!uid) return reply({ error: 'bad_request' }, 400);
    if (uid === caller.id) return reply({ error: 'cannot_change_self' }, 400);
    const { data: target } = await db.from('profiles').select('role').eq('id', uid).maybeSingle();
    if (target?.role === 'admin') return reply({ error: 'cannot_change_admin' }, 400);
    return null;
  }

  try {
    switch (body.action) {
      case 'counts': {
        const profiles = await loadProfiles(db);
        const counts = Object.fromEntries(FILTERS.map((f) => [f, profiles.filter((p) => matches(p, f)).length]));
        return reply({ counts });
      }

      case 'list': {
        const filter = (FILTERS as readonly string[]).includes(body.filter) ? body.filter : 'all';
        const profiles = (await loadProfiles(db)).filter((p: any) => matches(p, filter));
        const ids = profiles.map((p: any) => p.id);
        const balances: Record<string, number> = {};
        if (ids.length) {
          const { data: wallets, error } = await db.from('wallets').select('user_id, balance').in('user_id', ids);
          if (error) throw error;
          for (const w of wallets ?? []) balances[w.user_id] = Number(w.balance);
        }
        return reply({
          users: profiles.map((p: any) => ({
            id: p.id,
            full_name: p.full_name,
            email: p.email,
            phone: p.phone,
            role: p.role,
            status: p.status ?? 'active',
            complete: isComplete(p),
            created_at: p.created_at,
            balance: balances[p.id] ?? 0,
          })),
        });
      }

      case 'detail': {
        if (!uid) return reply({ error: 'bad_request' }, 400);
        const { data: profile } = await db.from('profiles')
          .select('id, full_name, email, phone, role, status, created_at').eq('id', uid).maybeSingle();
        if (!profile) return reply({ error: 'not_found' }, 404);

        const { data: wallet } = await db.from('wallets').select('balance').eq('user_id', uid).maybeSingle();
        const { data: orders } = await db.from('orders')
          .select('id, kind, network, plan_name, recipient_phone, amount, status, failure_reason, created_at')
          .eq('user_id', uid).order('created_at', { ascending: false }).limit(50);
        const { data: ledger } = await db.from('wallet_ledger')
          .select('id, kind, amount, balance_after, reference, created_at')
          .eq('user_id', uid).order('created_at', { ascending: false }).limit(50);

        const au = await db.auth.admin.getUserById(uid);
        const u: any = au.data?.user ?? null;

        // One timeline: orders, wallet movements, and account events, newest first.
        const activity = [
          ...(orders ?? []).map((o: any) => ({
            at: o.created_at, type: 'order',
            title: `${o.kind === 'airtime' ? 'Airtime' : (o.plan_name || 'Data')} · ${String(o.network || '').toUpperCase()}`,
            detail: o.recipient_phone, amount: Number(o.amount), status: o.status, note: o.failure_reason,
          })),
          ...(ledger ?? []).map((l: any) => ({
            at: l.created_at, type: 'wallet',
            title: String(l.kind).replace(/_/g, ' '),
            detail: l.reference ?? '', amount: Number(l.amount), balance_after: Number(l.balance_after),
          })),
          u?.created_at ? { at: u.created_at, type: 'event', title: 'Account created' } : null,
          u?.last_sign_in_at ? { at: u.last_sign_in_at, type: 'event', title: 'Last login' } : null,
        ]
          .filter((a: any) => a && a.at)
          .sort((a: any, b: any) => new Date(b.at).getTime() - new Date(a.at).getTime())
          .slice(0, 100);

        return reply({
          profile: { ...profile, status: profile.status ?? 'active' },
          complete: isComplete(profile),
          balance: Number(wallet?.balance ?? 0),
          emailConfirmed: !!u?.email_confirmed_at,
          lastSignIn: u?.last_sign_in_at ?? null,
          activity,
        });
      }

      case 'suspend':
      case 'ban': {
        const blocked = await guardTarget();
        if (blocked) return blocked;
        const status = body.action === 'ban' ? 'banned' : 'suspended';
        const { error: aErr } = await db.auth.admin.updateUserById(uid, { ban_duration: LONG_BAN });
        if (aErr) throw aErr;
        const { error: pErr } = await db.from('profiles').update({ status }).eq('id', uid);
        if (pErr) throw pErr;
        return reply({ ok: true, status });
      }

      case 'unsuspend':
      case 'unban': {
        const blocked = await guardTarget();
        if (blocked) return blocked;
        const { error: aErr } = await db.auth.admin.updateUserById(uid, { ban_duration: 'none' });
        if (aErr) throw aErr;
        const { error: pErr } = await db.from('profiles').update({ status: 'active' }).eq('id', uid);
        if (pErr) throw pErr;
        return reply({ ok: true, status: 'active' });
      }

      case 'delete': {
        const blocked = await guardTarget();
        if (blocked) return blocked;
        // Children first, so nothing points at a deleted row.
        for (const table of ['wallet_ledger', 'orders', 'wallets']) {
          const { error } = await db.from(table).delete().eq('user_id', uid);
          if (error) throw error;
        }
        const { error: pErr } = await db.from('profiles').delete().eq('id', uid);
        if (pErr) throw pErr;
        const { error: dErr } = await db.auth.admin.deleteUser(uid);
        if (dErr) throw dErr;
        return reply({ ok: true });
      }

      default:
        return reply({ error: 'unknown_action' }, 400);
    }
  } catch (err) {
    console.error(err);
    return reply({ error: 'server_error', detail: String((err as Error)?.message ?? err) }, 500);
  }
});
