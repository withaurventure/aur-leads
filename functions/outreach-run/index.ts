// AUR Leads — "outreach-run" Edge Function (Verify JWT OFF; protected by CRON_SECRET)
//   {action:"run"}      every hour in your sending hours: sends due email follow-ups, each from its
//                       brand's own Gmail (Studio / Printing Studio / Venture), queues WhatsApp
//                       follow-ups for one tap, finishes silent leads as "No reply"
//   {action:"replies"}  from each brand's Gmail script: replies and bounces it found in that inbox
// Secrets: CRON_SECRET. The Gmail scripts are set per brand in the app (Settings → Sending accounts).

const LABEL: Record<string, string> = { studio: 'AUR Studio', printing: 'AUR Printing Studio', venture: 'AUR Venture' };

function dbKey(): string {
  try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'); if (k.default) return k.default; } catch (_) { /* */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}
function dbHeaders() {
  const key = dbKey();
  const h: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}
async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: dbHeaders(), body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn}: ${t.slice(0, 150)}`);
  return t ? JSON.parse(t) : null;
}
async function db(path: string) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, { headers: dbHeaders() });
  if (!r.ok) throw new Error(`database: ${(await r.text()).slice(0, 150)}`);
  return r.json();
}

async function post(url: string, msg: Record<string, unknown>) {
  const secret = Deno.env.get('CRON_SECRET');
  const r = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, ...msg }) });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return { ok: false, error: `Gmail script answered: ${t.slice(0, 120)}` }; }
}

// The script for one brand. Never another brand's: if it is missing, nothing is sent.
const cache = new Map<string, { url: string | null; s: any; why?: string }>();
export async function senderUrl(brand: string) {
  if (cache.has(brand)) return cache.get(brand)!;
  const rows = await db(`senders?brand=eq.${encodeURIComponent(brand)}&select=*`);
  const s = rows?.[0];
  let out: { url: string | null; s: any; why?: string } = { url: null, s, why: undefined };
  if (!s) out.why = `No sending account for ${LABEL[brand] || brand}`;
  else if (s.mail_url) out.url = s.mail_url;
  else out.why = `The ${LABEL[brand]} sending account (${s.email}) is not connected yet. Open Settings → Sending accounts in AUR Leads.`;
  cache.set(brand, out);
  return out;
}

export async function sendAs(brand: string, msg: Record<string, unknown>) {
  const { url, s, why } = await senderUrl(brand);
  if (!url) {
    await rpc('sender_report', { p_brand: brand, p: { error: why } }).catch(() => {});
    return { ok: false, error: why };
  }
  const r = await post(url, { ...msg, from_name: msg.from_name || s.from_name, expect: s.email });
  await rpc('sender_report', { p_brand: brand, p: r?.ok
    ? { sent: true, account: r.account, quota: r.remaining, error: '' }
    : { error: r?.error || 'not sent', ...(r?.account ? { account: r.account } : {}) } }).catch(() => {});
  return r;
}

export const brandOf = (o: any) => o.send_as || (o.brand === 'printing' ? 'printing' : 'studio');

export async function run(send = sendAs) {
  cache.clear();
  const due: any[] = await rpc('due_outreach', { n: 10 });
  const done = { due: due.length, emails: 0, whatsapp_queued: 0, finished: 0, errors: [] as string[] };
  const blocked = new Set<string>();       // a brand whose account is missing or at its limit: skip, retry next hour
  for (const o of due) {
    try {
      const steps = Array.isArray(o.steps) ? o.steps : [];
      const k = o.current_step + 1;
      if (k >= steps.length) { await rpc('advance_outreach', { p_id: o.id, p_step: k }); done.finished++; continue; }
      const st = steps[k] || {};
      const brand = brandOf(o);
      if (o.email_to && o.email_ok && st.email?.subject) {
        if (blocked.has(brand)) continue;                 // stays due; tried again next run
        const r = await send(brand, {
          action: o.gmail_thread_id ? 'reply_in_thread' : 'send_mail', thread_id: o.gmail_thread_id,
          to: o.email_to, subject: st.email.subject, text: st.email.text, html: st.email.html,
          from_name: st.email.from_name, label: 'AUR Leads/Outreach',
        });
        if (!r?.ok && /not connected|limit|runs in/i.test(String(r?.error))) {
          blocked.add(brand); done.errors.push(`${LABEL[brand]}: ${r?.error}`); continue;
        }
        await rpc('record_send', { p_id: o.id, p_step: k, p_channel: 'email', p_ok: !!r?.ok,
          p_detail: r?.ok ? null : (r?.error || 'not sent'), p_thread: r?.thread_id || null });
        if (r?.ok) done.emails++; else done.errors.push(`${o.id}: ${r?.error}`);
      }
      if (o.wa_to && st.wa) done.whatsapp_queued++;
      await rpc('advance_outreach', { p_id: o.id, p_step: k });
    } catch (e) { done.errors.push(`${o.id}: ${String((e as Error).message || e).slice(0, 150)}`); }
  }
  return done;
}

export async function replies(items: any[], account?: string) {
  const out = { replied: 0, bounced: 0, unknown: 0, brand: null as string | null };
  if (account) out.brand = await rpc('sender_checked', { p_account: String(account) }).catch(() => null);
  for (const it of (items || []).slice(0, 100)) {
    let r: string | null = null;
    if (it?.thread_id) r = await rpc('outreach_reply_from_gmail', { p_thread: String(it.thread_id), p_snippet: String(it.snippet || '').slice(0, 300), p_bounce: !!it.bounce });
    else if (it?.bounce_to) r = await rpc('outreach_bounce_by_email', { p_email: String(it.bounce_to) });
    else continue;
    if (r === 'replied') out.replied++; else if (r === 'bounce') out.bounced++; else out.unknown++;
  }
  return out;
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function' && !Deno.env.get('AUR_TEST')) {
  Deno.serve(async (req) => {
    const secret = Deno.env.get('CRON_SECRET');
    if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('Unauthorized', { status: 401 });
    try {
      const b = await req.json().catch(() => ({}));
      const result = b.action === 'replies' ? await replies(b.items, b.account) : await run();
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String((e as Error).message || e) }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  });
}
