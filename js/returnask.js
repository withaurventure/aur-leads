// "How did it go?" — when you tap Call or WhatsApp for a lead and come back to the app,
// it asks straight away, and one tap saves the result. No hunting for the lead afterwards.
import { rpc } from './api.js';
import { esc, icon, toast } from './ui.js';

const KEY = 'aur-return';
const registry = new Map();          // last 10 digits of a number → { id, name }
let ctxRef = null;
let awayAt = 0;
let asking = false;

const last10 = (s) => String(s || '').replace(/\D/g, '').slice(-10);
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; } };
const clear = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };

// screens call this for every lead whose Call / WhatsApp buttons they show
export function registerLead(l) {
  if (!l?.id) return;
  [l.whatsapp, l.phone].map(last10).filter((d) => d.length === 10).forEach((d) => registry.set(d, { id: l.id, name: l.name || '' }));
}

// remember what you are about to do; asked about when you come back
export function expectReturn(p) {
  if (!p?.id) return;
  try { localStorage.setItem(KEY, JSON.stringify({ ...p, at: Date.now() })); } catch { /* ignore */ }
}

function fromHref(href) {
  const kind = /^tel:/i.test(href) ? 'call' : /wa\.me\//i.test(href) ? 'wa' : null;
  if (!kind) return null;
  const l = registry.get(last10(href.replace(/\?.*$/, '')));
  return l ? { ...l, kind, sent: /[?&]text=/.test(href) } : null;
}

export function initReturnAsk(ctx) {
  ctxRef = ctx;
  // any Call / WhatsApp link in the app
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="tel:"], a[href*="wa.me/"]');
    if (!a) return;
    const p = a.dataset.leadId ? { id: a.dataset.leadId, name: a.dataset.leadName || '', kind: /^tel:/.test(a.getAttribute('href')) ? 'call' : 'wa', sent: false } : fromHref(a.getAttribute('href'));
    if (p) expectReturn(p);
  }, true);
  // WhatsApp opened from code (suggested replies, follow-ups)
  const open = window.open;
  window.open = function (url, ...rest) {
    try {
      const cur = read();
      if (!(cur && Date.now() - cur.at < 1500)) { const p = typeof url === 'string' ? fromHref(url) : null; if (p) expectReturn(p); }
    } catch { /* ignore */ }
    return open.call(window, url, ...rest);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { awayAt = Date.now(); return; }
    setTimeout(check, 350);
  });
}

function check() {
  const p = read();
  if (!p || asking) return;
  if (Date.now() - p.at > 3 * 3600e3) { clear(); return; }      // too long ago: forget it
  if (!(awayAt && awayAt >= p.at - 500)) return;                 // you never left the app
  if (document.body.classList.contains('locked')) { setTimeout(check, 1200); return; }
  clear();
  ask(p);
}

const CALL = [
  ['meet', 'Interested', 'Wants to meet or talk more', 'ok'],
  ['cb', 'Call back later', 'Busy, pick a time', ''],
  ['prop', 'Send details', 'Asked for rates or a plan', ''],
  ['na', 'No answer', 'Try again tomorrow 11 am', ''],
  ['no', 'Not interested', 'Moves to Lost', 'bad'],
  ['bad', 'Wrong number', 'Number is removed', 'bad'],
];
const WA_SENT = [
  ['sent', 'Yes, it went', 'Nothing more to do', 'ok'],
  ['replied', 'They already replied', 'Follow-ups stop', 'ok'],
  ['notsent', 'No, I did not send it', 'Puts it back on Today', 'bad'],
];
const WA_CHAT = [
  ['replied', 'They replied or are interested', 'Moves to Replied, follow-ups stop', 'ok'],
  ['msg', 'I sent a message', 'Marked as contacted, follow up in 3 days', ''],
  ['later', 'Talk later', 'Pick a time for a reminder', ''],
  ['no', 'Not interested', 'Moves to Lost', 'bad'],
];

const tomorrow11 = () => {
  const d = new Date(Date.now() + 330 * 60000);
  d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(11, 0, 0, 0);
  return new Date(d.getTime() - 330 * 60000).toISOString();
};

function ask(p) {
  const dlg = document.getElementById('confirm');
  if (!dlg) return;
  if (dlg.open) dlg.close();
  asking = true;
  const opts = p.kind === 'call' ? CALL : p.sent ? WA_SENT : WA_CHAT;
  const title = p.kind === 'call' ? `How did the call${p.name ? ` with ${p.name}` : ''} go?` : p.sent ? `Did your WhatsApp${p.name ? ` to ${p.name}` : ''} go?` : `How did the WhatsApp chat${p.name ? ` with ${p.name}` : ''} go?`;
  dlg.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div>
    <h2 class="sheet-title">${esc(title)}</h2>
    <div class="ra-list" role="list">${opts.map(([k, t, s, tone]) => `
      <button class="ra-opt ${tone}" data-k="${k}" role="listitem"><span class="ra-dot" aria-hidden="true"></span><span class="set-text"><strong>${esc(t)}</strong><small>${esc(s)}</small></span></button>`).join('')}</div>
    ${p.kind === 'call' ? '<label class="field">Note <small class="muted">(optional)</small><input id="ra-note" placeholder="e.g. Dr is in OPD till 2 pm"></label>' : ''}
    <div class="sheet-actions">
      ${p.kind === 'call' ? `<button class="btn btn-ghost" data-more>${icon('edit')}More options</button>` : ''}
      <button class="btn btn-ghost" data-skip>Skip</button></div>`;
  const done = () => { asking = false; if (dlg.open) dlg.close(); };
  dlg.oncancel = (e) => { e.preventDefault(); done(); };
  dlg.querySelector('[data-skip]').onclick = done;
  const more = dlg.querySelector('[data-more]');
  if (more) more.onclick = () => { done(); ctxRef?.go('outcome', { id: p.id }); };
  dlg.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.k;
      const note = dlg.querySelector('#ra-note')?.value || '';
      dlg.querySelectorAll('button').forEach((x) => { x.disabled = true; });
      try {
        let msg = 'Saved';
        if (p.kind === 'call') {
          let at = null;
          if (k === 'cb') {
            done();
            const { pickTime } = await import('./screens/conversation.js');
            at = await pickTime(`Call ${p.name || 'them'} back when?`);
            if (!at) return;
          }
          if (k === 'na') at = tomorrow11();
          await rpc('log_call', { p: { lead_id: p.id, outcome: k, at, note } });
          msg = { meet: 'Saved: interested', cb: 'Call-back reminder set', prop: 'Saved. A nudge is set for 2 days', na: 'No answer. Reminder for tomorrow 11 am', no: 'Moved to Lost', bad: 'Number removed' }[k];
        } else if (k === 'replied') {
          await rpc('wa_replied', { p_lead: p.id, p_note: null }); msg = 'Moved to Replied. Follow-ups stopped';
        } else if (k === 'notsent') {
          const r = await rpc('wa_not_sent', { p_lead: p.id }); msg = r === 'followup' ? 'It is back on Today for one tap' : 'Noted as not sent';
        } else if (k === 'msg') {
          await rpc('note_wa_message', { p_lead: p.id }); msg = 'Marked as contacted';
        } else if (k === 'later') {
          done();
          const { pickTime } = await import('./screens/conversation.js');
          const at = await pickTime(`Remind me about ${p.name || 'this lead'}`);
          if (!at) return;
          await rpc('set_reminder', { p_lead: p.id, p_at: at, p_text: `Follow up with ${p.name || 'lead'}` }); msg = 'Reminder set';
        } else if (k === 'no') {
          await rpc('log_call', { p: { lead_id: p.id, outcome: 'no', via: 'whatsapp' } }); msg = 'Moved to Lost';
        }
        done();
        toast(msg);
        ctxRef?.rerender();
      } catch (e) {
        done();
        toast('Could not save: ' + e.message);
      }
    };
  });
  dlg.showModal();
}
