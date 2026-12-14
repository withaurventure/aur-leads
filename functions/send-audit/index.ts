// AUR Leads — "send-audit" Edge Function (the app's email sender, Verify JWT ON)
// The app calls this signed in to:
//   • send an audit email (audit_id), or the first message of an outreach (outreach_id + step 0),
//     always from the Gmail of the brand it is sent as (send_as: studio | printing | venture)
//   • check a sending account: {action:"check_sender", brand, test?:true}
// It checks the address is this lead's email, sends through that brand's Gmail script, and records it.
//
// Secrets: CRON_SECRET. Each brand's script URL is saved in the app (Settings → Sending accounts).

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const LABEL: Record<string, string> = { studio: 'AUR Studio', printing: 'AUR Printing Studio', venture: 'AUR Venture' };
const BRANDS = ['studio', 'printing', 'venture'];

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
async function db(path: string) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/${path}`, { headers: dbHeaders() });
  if (!r.ok) throw new Error(`database: ${(await r.text()).slice(0, 150)}`);
  return r.json();
}
export async function rpc(fn: string, args: Record<string, unknown>) {
  const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: dbHeaders(), body: JSON.stringify(args) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn}: ${t.slice(0, 150)}`);
  return t ? JSON.parse(t) : null;
}

async function post(url: string, msg: Record<string, unknown>) {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret) return { ok: false, error: 'CRON_SECRET secret missing' };
  const r = await fetch(url, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, ...msg }) });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return { ok: false, error: `Gmail script answered: ${t.slice(0, 120)}` }; }
}

export async function senderUrl(brand: string) {
  const rows = await db(`senders?brand=eq.${encodeURIComponent(brand)}&select=*`);
  const s = rows?.[0];
  if (!s) return { url: null, s, why: `No sending account for ${LABEL[brand] || brand}` };
  if (s.mail_url) return { url: s.mail_url as string, s };
  return { url: null, s, why: `The ${LABEL[brand]} sending account (${s.email}) is not connected yet. Open Settings → Sending accounts.` };
}

// send through one brand's Gmail; the script itself refuses if it runs in another account
export async function gmail(brand: string, msg: Record<string, unknown>) {
  const { url, s, why } = await senderUrl(brand) as any;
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

// Settings → Sending accounts → Test
export async function checkSender(brand: string, test = false) {
  if (!BRANDS.includes(brand)) return json({ error: 'Unknown sending account' }, 400);
  const { url, s, why } = await senderUrl(brand) as any;
  if (!url) return json({ ok: false, error: why });
  const p = await post(url, { action: 'ping' });
  if (!p?.ok) {
    await rpc('sender_report', { p_brand: brand, p: { error: p?.error || 'The script did not answer' } }).catch(() => {});
    return json({ ok: false, error: p?.error === 'Not allowed' ? 'The script answered "Not allowed": its CRON_SECRET script property is missing or different.' : (p?.error || 'The script did not answer. Check the URL and that it is deployed as a Web app for Anyone.') });
  }
  const match = String(p.account).toLowerCase() === String(s.email).toLowerCase();
  await rpc('sender_report', { p_brand: brand, p: { account: p.account, quota: p.quota, error: match ? '' : `Script runs in ${p.account}, not ${s.email}` } }).catch(() => {});
  if (!match) return json({ ok: false, account: p.account, error: `This script runs in ${p.account}, but ${LABEL[brand]} should send from ${s.email}. Deploy the script while signed in as ${s.email}, then paste that URL.` });
  let sent = null;
  if (test) {
    const t = await post(url, { action: 'test', expect: s.email, from_name: s.from_name, brand_name: LABEL[brand] });
    if (!t?.ok) return json({ ok: false, error: t?.error || 'Test email not sent' });
    sent = t.sent_to;
  }
  return json({ ok: true, account: p.account, quota: p.quota, replies_checked: p.replies_checked || null, test_sent_to: sent });
}

export async function handle(body: any, send = gmail) {
  if (body?.action === 'check_sender') return checkSender(String(body.brand || ''), !!body.test);
  const { audit_id, outreach_id, step = 0, to, subject, html, text, from_name, reply_to } = body || {};
  if (!(audit_id || outreach_id) || !to || !subject || !(html || text)) return json({ error: 'Missing lead, address or message' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'That email address does not look right' }, 400);
  if (String(subject).length > 200 || String(html || '').length > 60000) return json({ error: 'Message too long' }, 400);

  // only to the lead's own email
  const path = outreach_id
    ? `outreach?id=eq.${encodeURIComponent(outreach_id)}&select=id,lead_id,send_as,brand,lead:leads(email)`
    : `audits?id=eq.${encodeURIComponent(audit_id)}&select=id,lead_id,brand,lead:leads(email)`;
  const rows = await db(path);
  if (!rows?.length) return json({ error: 'Lead not found for this message' }, 404);
  if (String(rows[0]?.lead?.email || '').toLowerCase() !== String(to).toLowerCase()) return json({ error: "That address is not this lead's email" }, 400);

  // which account: what the app picked, else the sequence's, else by brand
  let brand = BRANDS.includes(body.send_as) ? body.send_as : (rows[0].send_as || (rows[0].brand === 'printing' ? 'printing' : 'studio'));
  if (outreach_id && body.send_as && body.send_as !== rows[0].send_as) await rpc('set_outreach_sender', { p_id: outreach_id, p_send_as: brand });
  if (!BRANDS.includes(brand)) brand = 'studio';

  // outreach emails: no separate reply-to, so replies land in this brand's inbox and are noticed automatically
  const out = await send(brand, {
    action: 'send_mail', to, subject, html, text, from_name,
    reply_to: outreach_id ? undefined : reply_to, label: outreach_id ? 'AUR Leads/Outreach' : undefined,
  });
  if (outreach_id) {
    await rpc('record_send', { p_id: outreach_id, p_step: step, p_channel: 'email', p_ok: !!out?.ok,
      p_detail: out?.ok ? null : (out?.error || 'not sent'), p_thread: out?.thread_id || null });
  }
  if (!out?.ok) return json({ error: out?.error || 'Gmail did not send it' }, 502);
  return json({ ok: true, from: out.account || null, thread_id: out.thread_id || null, remaining_today: out.remaining ?? null });
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function' && !Deno.env.get('AUR_TEST')) {
  Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    try { return await handle(await req.json()); }
    catch (e) { return json({ error: String((e as Error).message || e).slice(0, 200) }, 500); }
  });
}
