// Send: the first message for WhatsApp and email, written for this lead, plus the automatic follow-ups.
// You check it, confirm once, and both go out. Follow-ups run by themselves until the lead replies.
import { rest, enc } from '../api.js';
import { sendFirst } from '../send.js';
import { esc, icon, pageHeader, toast, loading } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { draftSteps, outreachBrand, defaultSendAs, toHtml } from '../outreach.js';
import { waLink } from '../leadactions.js';

const drafts = new Map();   // keeps your edits while you move around the app

const dayLabel = (days) => {
  const d = new Date(Date.now() + days * 864e5);
  return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
};

export async function renderOutreach(ctx, { id }, view, alive) {
  view.innerHTML = pageHeader('Send') + loading();
  const [rows, cfg, active] = await Promise.all([
    rest(`v_leads?id=eq.${enc(id)}&select=*`), pitchConfig(),
    rest(`outreach?lead_id=eq.${enc(id)}&state=eq.active&select=id,created_at&limit=1`).catch(() => []),
  ]);
  if (!alive()) return;
  const lead = rows[0];
  if (!lead) { view.innerHTML = pageHeader('Send') + '<div class="empty">Lead not found.</div>'; return; }

  const brand = outreachBrand(lead);
  const wa = waLink(lead);
  const canEmail = !!lead.email;

  let d = drafts.get(id);
  if (!d) {
    const sendAs = defaultSendAs(lead);
    d = { sendAs, steps: draftSteps(lead, cfg, sendAs), useWa: !!wa, useEmail: canEmail, edited: false };
    drafts.set(id, d);
  }
  const acct = () => cfg.senders?.[d.sendAs] || {};
  const ready = () => !!(acct().connected && !acct().wrong);

  const stepBox = (s, i) => `
    <section class="card step-card">
      <h2>${i === 0 ? 'First message' : `Follow-up ${i} <small class="muted">${dayLabel(s.day)}, only if no reply</small>`}</h2>
      ${d.useWa ? `<label class="field">WhatsApp${i > 0 ? ' <small class="muted">(waits for your one tap)</small>' : ''}<textarea data-wa="${i}" rows="${i ? 4 : 6}">${esc(s.wa)}</textarea></label>` : ''}
      ${d.useEmail ? `<label class="field">Email subject<input data-subj="${i}" value="${esc(s.email.subject)}"></label>
        <label class="field">Email${i > 0 ? ' <small class="muted">(sent automatically, in the same conversation)</small>' : ''}<textarea data-mail="${i}" rows="${i ? 6 : 9}">${esc(s.email.text)}</textarea></label>` : ''}
    </section>`;

  const draw = () => {
    view.innerHTML = `
      ${pageHeader('Send', { sub: lead.name })}
      ${active.length ? `<div class="notice">A message sequence is already running for this lead. Sending again stops the old follow-ups and starts new ones.</div>` : ''}
      <section class="card">
        <h2>Send by</h2>
        <label class="check-row"><input type="checkbox" data-use="wa" ${d.useWa ? 'checked' : ''} ${wa ? '' : 'disabled'}>
          <span><strong>WhatsApp</strong><small>${wa ? esc(lead.whatsapp || lead.phone) : 'No mobile number for this lead'}</small></span></label>
        <label class="check-row"><input type="checkbox" data-use="email" ${d.useEmail ? 'checked' : ''} ${canEmail ? '' : 'disabled'}>
          <span><strong>Email</strong><small>${canEmail ? esc(lead.email) : 'No email for this lead'}</small></span></label>
        ${d.useEmail ? `<h3 class="mini-title">Send as</h3>
          <div class="chips wrap" role="group" aria-label="Send as">${Object.entries(cfg.senders || {}).map(([k, a]) => `<button class="chip" aria-pressed="${d.sendAs === k}" data-as="${k}">${esc(a.label)}</button>`).join('')}</div>
          <p class="from-line ${ready() ? '' : 'warn'}">${icon(ready() ? 'check' : 'warn', 'inline')}From <b>${esc(acct().email || '')}</b>${
            ready() ? '' : `: ${acct().wrong ? 'set up with the wrong Gmail' : 'not connected yet'}, so email cannot go out from it. <button class="link-btn" data-senders>${acct().wrong ? 'Fix it' : 'Connect it'}</button>`}</p>` : ''}
        <p class="muted small">${brand === 'studio' ? 'A short message with one question and no link. Your free check is offered in the first follow-up and sent once they reply.' : 'A short message with one question and no link.'}</p>
      </section>
      ${d.steps.map(stepBox).join('')}
      <p class="muted small pad">Follow-ups stop by themselves as soon as they reply by email, or when you tap “They replied”.</p>
      <div class="action-bar">
        <button class="btn btn-primary btn-block" data-send ${(d.useWa || (d.useEmail && ready())) ? '' : 'disabled'}>${icon('share')}Review and send</button>
      </div>`;
    bind();
  };

  const read = () => {
    d.steps.forEach((s, i) => {
      const w = view.querySelector(`[data-wa="${i}"]`); if (w && w.value.trim() !== s.wa) { s.wa = w.value.trim(); d.edited = true; }
      const sj = view.querySelector(`[data-subj="${i}"]`); if (sj && sj.value.trim() !== s.email.subject) { s.email.subject = sj.value.trim(); d.edited = true; }
      const m = view.querySelector(`[data-mail="${i}"]`);
      if (m && m.value.trim() !== s.email.text) { s.email.text = m.value.trim(); s.email.html = toHtml(s.email.text); d.edited = true; }
    });
  };

  async function sendAll() {
    read();
    try {
      await sendFirst(lead, { ...d, brand }, { useWa: d.useWa, useEmail: d.useEmail && ready() });
      drafts.delete(id);
      toast(d.useEmail && ready() ? `Sent from ${acct().email}. Follow-ups are planned.` : 'Recorded. Follow-ups are planned.');
      ctx.go('lead', { id: lead.id });
    } catch (e) {
      toast('Not everything went out: ' + e.message);
    }
  }

  function bind() {
    view.querySelectorAll('[data-back]').forEach((b) => { b.onclick = () => { read(); ctx.back(); }; });
    view.querySelectorAll('[data-use]').forEach((c) => {
      c.onchange = () => { read(); if (c.dataset.use === 'wa') d.useWa = c.checked; else d.useEmail = c.checked; draw(); };
    });
    view.querySelectorAll('[data-as]').forEach((b) => {
      b.onclick = () => {
        read();
        d.sendAs = b.dataset.as;
        // redraft with the new account's name and signature (your edits to the text are kept if you made any)
        if (!d.edited) d.steps = draftSteps(lead, cfg, d.sendAs);
        else d.steps.forEach((s) => { if (s.email) s.email.from_name = acct().from_name; });
        draw();
      };
    });
    const sn = view.querySelector('[data-senders]');
    if (sn) sn.onclick = () => { read(); ctx.go('set-senders'); };
    view.querySelector('[data-send]').onclick = () => {
      read();
      const fu = d.steps.slice(1);
      const followText = fu.length
        ? `If they don't reply: ${fu.map((s, i) => `follow-up ${i + 1} on ${dayLabel(s.day)}`).join(', ')}. Emails go by themselves; WhatsApp ones appear on Today for one tap.`
        : 'No follow-ups are planned (you turned them off in Settings).';
      if (cfg.confirmSend === false) { sendAll(); return; }
      const dlg = document.getElementById('confirm');
      const parts = [d.useWa && `WhatsApp to ${esc(lead.whatsapp || lead.phone)} <small>(opens WhatsApp, you tap Send)</small>`,
                     d.useEmail && ready() && `Email to ${esc(lead.email)} <small>(from ${esc(acct().email || '')}, sent automatically)</small>`].filter(Boolean);
      const skipped = d.useEmail && !ready() ? `<p class="sheet-text warn">The email is not sent: ${esc(acct().label || '')} is not connected. Only WhatsApp goes now.</p>` : '';
      dlg.innerHTML = `
        <div class="sheet-handle" aria-hidden="true"></div>
        <h2 class="sheet-title">Send to ${esc(lead.name)}?</h2>
        <ul class="plain-list">${parts.map((p) => `<li>${icon('check', 'inline')}<span>${p}</span></li>`).join('')}</ul>
        ${skipped}<p class="sheet-text">${followText}</p>
        <div class="sheet-actions">
          <button class="btn btn-primary" data-yes>${icon('share')}Send now</button>
          <button class="btn btn-ghost" data-no>Cancel</button>
        </div>`;
      dlg.querySelector('[data-no]').onclick = () => dlg.close();
      dlg.querySelector('[data-yes]').onclick = () => { dlg.close(); sendAll(); };
      dlg.showModal();
    };
  }

  draw();
}
