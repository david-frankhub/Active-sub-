// Edge Function: admin-users
// Paste this into Supabase Dashboard → Edge Functions → Deploy a new function, named "admin-users".
// Keep "Verify JWT" ON. The service role key is provided to the function automatically; never put it in the browser.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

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

  // 2. Are they an admin? Checked on the server, every request.
  const { data: me } = await db.from('profiles').select('role').eq('id', caller.id).maybeSingle();
  if (me?.role !== 'admin') return reply({ error: 'forbidden' }, 403);

  let body: any;
  try { body = await req.json(); } catch { return reply({ error: 'bad_request' }, 400); }
  const uid: string = typeof body.user_id === 'string' ? body.user_id : '';

  try {
    switch (body.action) {
      case 'list': {
        const q = String(body.q ?? '').trim().slice(0, 80).replace(/[%_,()*]/g, '');
        let query = db.from('profiles').select('id, full_name, email, phone, role, created_at')
          .order('created_at', { ascending: false }).limit(100);
        if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`);
        const { data: profiles, error } = await query;
        if (error) throw error;

        const ids = (profiles ?? []).map((p) => p.id);
        const balances: Record<string, number> = {};
        if (ids.length) {
          const { data: wallets, error: wErr } = await db.from('wallets').select('user_id, balance').in('user_id', ids);
          if (wErr) throw wErr;
          for (const w of wallets ?? []) balances[w.user_id] = Number(w.balance);
        }
        return reply({ users: (profiles ?? []).map((p) => ({ ...p, balance: balances[p.id] ?? 0 })) });
      }

      case 'detail': {
        if (!uid) return reply({ error: 'bad_request' }, 400);
        const { data: profile } = await db.from('profiles')
          .select('id, full_name, email, phone, role, created_at').eq('id', uid).maybeSingle();
        if (!profile) return reply({ error: 'not_found' }, 404);
        const { data: wallet } = await db.from('wallets').select('balance').eq('user_id', uid).maybeSingle();
        const { data: orders } = await db.from('orders')
          .select('id, kind, network, plan_name, recipient_phone, amount, status, failure_reason, created_at')
          .eq('user_id', uid).order('created_at', { ascending: false }).limit(20);
        const { data: ledger } = await db.from('wallet_ledger')
          .select('kind, amount, balance_after, created_at')
          .eq('user_id', uid).order('created_at', { ascending: false }).limit(20);
        const au = await db.auth.admin.getUserById(uid);
        const until = au.data?.user?.banned_until;
        const banned = !!until && new Date(until) > new Date();
        return reply({ profile, balance: Number(wallet?.balance ?? 0), banned, orders: orders ?? [], ledger: ledger ?? [] });
      }

      case 'suspend': {
        if (!uid) return reply({ error: 'bad_request' }, 400);
        if (uid === caller.id) return reply({ error: 'cannot_delete_self' }, 400);
        const { error } = await db.auth.admin.updateUserById(uid, { ban_duration: '876000h' }); // about 100 years
        if (error) throw error;
        return reply({ ok: true });
      }

      case 'unsuspend': {
        if (!uid) return reply({ error: 'bad_request' }, 400);
        const { error } = await db.auth.admin.updateUserById(uid, { ban_duration: 'none' });
        if (error) throw error;
        return reply({ ok: true });
      }

      case 'delete': {
        if (!uid) return reply({ error: 'bad_request' }, 400);
        if (uid === caller.id) return reply({ error: 'cannot_delete_self' }, 400);
        const { data: target } = await db.from('profiles').select('role').eq('id', uid).maybeSingle();
        if (target?.role === 'admin') return reply({ error: 'cannot_delete_admin' }, 400);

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
