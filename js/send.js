// Sending a first message (and planning its follow-ups), used by the Send screen and the Today list.
// The first message has no link: the free check (audit) is sent later, once they reply.
import { rpc, callFunction } from './api.js';
import { draftSteps, outreachBrand, defaultSendAs } from './outreach.js';
import { waLink } from './leadactions.js';
import { expectReturn } from './returnask.js';

// Everything needed to send to one lead: which account, and the drafted messages.
export function prepareSend(lead, cfg, sendAs = defaultSendAs(lead)) {
  return {
    brand: outreachBrand(lead), sendAs,
    steps: draftSteps(lead, cfg, sendAs),
    canWa: !!waLink(lead), canEmail: !!lead.email,
  };
}

// Send step 0 now and plan the follow-ups. WhatsApp opens for your one tap; email goes by itself,
// from the Gmail of the account it is sent as.
export async function sendFirst(lead, d, { useWa, useEmail }) {
  const steps = d.steps.map((s) => ({ day: s.day, wa: useWa ? s.wa : null, email: useEmail ? s.email : null }));
  if (useWa) {
    expectReturn({ id: lead.id, name: lead.name, kind: 'wa', sent: true });
    window.open(waLink(lead, steps[0].wa), '_blank', 'noopener');
  }
  const o = await rpc('start_outreach', { p: {
    lead_id: lead.id, brand: d.brand, steps,
    email_to: useEmail ? lead.email : null,
    wa_to: useWa ? String(lead.whatsapp || lead.phone || '').replace(/\D/g, '') : null,
    wa_sent: useWa,
  } });
  if (useEmail) {
    await callFunction('send-audit', { outreach_id: o.id, step: 0, send_as: d.sendAs || 'studio', to: lead.email, ...steps[0].email });
  }
  return o;
}

// A WhatsApp follow-up that is waiting for your tap
export async function sendWaFollowup(o) {
  expectReturn({ id: o.lead_id || o.id, name: o.name || '', kind: 'wa', sent: true });
  window.open(`https://wa.me/${o.wa_to}?text=${encodeURIComponent(o.text || o.wa_pending_text || '')}`, '_blank', 'noopener');
  await rpc('record_send', { p_id: o.outreach_id || o.id, p_step: o.step ?? o.wa_pending_step, p_channel: 'whatsapp', p_ok: true });
}
