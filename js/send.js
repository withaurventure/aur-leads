// Sending a first message (and planning its follow-ups), used by the Send screen and Today's run.
import { rpc, callFunction } from './api.js';
import { buildAudit, auditLink, prefsFor, newToken } from './audit.js';
import { draftSteps, outreachBrand } from './outreach.js';
import { waLink } from './leadactions.js';

// Everything needed to send to one lead: the audit (AUR Studio), its link and the drafted messages.
export function prepareSend(lead, cfg, token = newToken()) {
  const brand = outreachBrand(lead);
  const prefs = prefsFor(lead.id);
  const audit = brand === 'studio' ? buildAudit(lead, cfg, { off: [...prefs.off], manual: [...prefs.manual] }) : null;
  const useAudit = !!(audit && audit.findings.length);
  return {
    brand, audit, useAudit, token,
    steps: draftSteps(lead, cfg, useAudit ? audit : null, useAudit ? auditLink(token) : null),
    canWa: !!waLink(lead), canEmail: !!lead.email,
  };
}

// Send step 0 now and plan the follow-ups. WhatsApp opens for your one tap; email goes by itself.
export async function sendFirst(lead, d, { useWa, useEmail }) {
  const steps = d.steps.map((s) => ({ day: s.day, wa: useWa ? s.wa : null, email: useEmail ? s.email : null }));
  if (useWa) window.open(waLink(lead, steps[0].wa), '_blank', 'noopener');
  let auditId = null;
  if (d.useAudit) {
    const r = await rpc('save_audit', { p: { lead_id: lead.id, brand: 'studio', data: d.audit, token: d.token } });
    auditId = r.id;
  }
  const o = await rpc('start_outreach', { p: {
    lead_id: lead.id, brand: d.brand, audit_id: auditId, steps,
    email_to: useEmail ? lead.email : null,
    wa_to: useWa ? String(lead.whatsapp || lead.phone || '').replace(/\D/g, '') : null,
    wa_sent: useWa,
  } });
  if (auditId && useWa) await rpc('mark_audit_sent', { p_id: auditId, p_via: 'WhatsApp', p_set_status: false }).catch(() => {});
  if (useEmail) {
    await callFunction('send-audit', { outreach_id: o.id, step: 0, to: lead.email, ...steps[0].email });
    if (auditId) await rpc('mark_audit_sent', { p_id: auditId, p_via: 'email', p_set_status: false }).catch(() => {});
  }
  return o;
}

// A WhatsApp follow-up that is waiting for your tap
export async function sendWaFollowup(o) {
  window.open(`https://wa.me/${o.wa_to}?text=${encodeURIComponent(o.text || o.wa_pending_text || '')}`, '_blank', 'noopener');
  await rpc('record_send', { p_id: o.outreach_id || o.id, p_step: o.step ?? o.wa_pending_step, p_channel: 'whatsapp', p_ok: true });
}
