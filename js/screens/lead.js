// Lead detail: why it scored, contacts (one tap), status, follow-up, notes, timeline,
// Create pitch, Won → AUR Desk, Do not contact.
import { rest, rpc, enc } from '../api.js';
import { esc, icon, num, brandTags, STATUS, pageHeader, toast, confirmBox, timeAgo, fmtDate, dateInput, loading } from '../ui.js';
import { telLink, waLink, mailLink, webLink, noteContact, setStatus, updateLead, logEvent } from '../leadactions.js';
import { sendToDesk, DESK_URL } from '../handoff.js';
import { cleanX, cleanTelegram } from '../quickadd.js';
import { auditLink, buildAudit } from '../audit.js';
import { outreachBrand, printItems } from '../outreach.js';
import { markFit, chooseNotFit, whyBadge, hookFor, scoreRing } from '../sorting.js';
import { buildAuditPdf, sharePdf } from '../pdf.js';
import { pitchConfig } from '../brands.js';

const EVENT_LABEL = { found: 'Found', contacts_found: 'Contacts found', new_instagram: 'Instagram found', new_website: 'Website found',
  website_down: 'Website down', rating_changed: 'Rating changed', reviews_up: 'More reviews', status_changed: 'Map listing changed',
  merged: 'Merged duplicate', unmerged: 'Merge undone', pitch_sent: 'Pitch sent', hiring: 'Hiring', sorted: 'Sorted', audit: 'Audit', audit_sent: 'Audit sent', audit_opened: 'Audit opened', outreach: 'Message sent', followup_sent: 'Follow-up sent', reply: 'Reply', no_reply: 'No reply', send_failed: 'Not sent', you: 'You' };
const MARKETING_ROLE = /marketing|community|social media|content|growth|brand|\bkol\b|ambassador|\bpr\b|public relations|communications|creative|graphic design|visual design|video editor|influencer|go-to-market|\bgtm\b/i;

export async function renderLead(ctx, { id }, view, alive) {
  view.innerHTML = pageHeader('Lead') + loading();
  const [rows, events, audits, outs, cfg] = await Promise.all([
    rest(`v_leads?id=eq.${enc(id)}&select=*`),
    rest(`lead_events?lead_id=eq.${enc(id)}&select=type,detail,created_at&order=created_at.desc&limit=40`),
    rest(`audits?lead_id=eq.${enc(id)}&select=token,created_at,sent_via,sent_at,open_count,first_opened_at,last_opened_at,data&order=created_at.desc&limit=1`).catch(() => []),
    rest(`outreach?lead_id=eq.${enc(id)}&select=id,state,current_step,next_step_at,wa_pending_step,email_to,wa_to,email_ok,replied_at,replied_via,reply_snippet,created_at,steps&order=created_at.desc&limit=1`).catch(() => []),
    pitchConfig(),
  ]);
  if (!alive()) return;
  const l = rows[0];
  if (!l) { view.innerHTML = pageHeader('Lead') + '<div class="empty">This lead no longer exists. It may have been merged into another one.</div>'; return; }
  const tab = ctx.state.leadTab || 'overview';
  const list = ctx.state.leadList || [];
  const pos = list.indexOf(l.id);
  const brand = outreachBrand(l);
  const isNew = l.status === 'new';
  const dnc = l.status === 'do_not_contact';

  const reasons = (l.score_reason || '').split(', ').filter(Boolean);
  const maps = l.google_maps_url || (l.lat && l.lng ? `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}` : '');
  const contactRow = (ic, label, value, href, action, how, external = true) => `
    <div class="contact-row">
      <span class="contact-ic">${icon(ic)}</span>
      <span class="contact-text"><small>${esc(label)}</small><strong>${value ? esc(value) : '<span class="muted">Not found yet</span>'}</strong></span>
      ${href ? `<a class="btn btn-small" href="${esc(href)}" ${external ? 'target="_blank" rel="noopener"' : ''} ${how ? `data-how="${esc(how)}"` : ''}>${esc(action)}</a>` : ''}
    </div>`;
  const quick = (ic, label, href, how, external) => href
    ? `<a class="quick" href="${esc(href)}" ${external ? 'target="_blank" rel="noopener"' : ''} ${how ? `data-how="${esc(how)}"` : ''}>${icon(ic)}<span>${esc(label)}</span></a>`
    : `<span class="quick off" aria-disabled="true">${icon(ic)}<span>${esc(label)}</span></span>`;

  // stage tracker
  const STAGES = ['New', 'Messaged', 'Replied', 'Meeting', 'Won'];
  const stageAt = { new: 0, contacted: 1, no_reply: 1, proposal_sent: 1, replied: 2, meeting: 3, won: 4 }[l.status];
  const stageNote = { lost: 'Lost', do_not_contact: 'Do not contact', no_reply: 'No reply yet', proposal_sent: 'Proposal sent' }[l.status];

  const statusChips = Object.entries(STATUS).filter(([k]) => k !== 'do_not_contact')
    .map(([k, v]) => `<button class="chip" aria-pressed="${l.status === k}" data-status="${k}">${esc(v)}</button>`).join('');

  // the audit (live, from what the agent knows) for the Audit tab
  const liveAudit = brand === 'studio' ? buildAudit(l, cfg) : null;
  const offer = cfg[brand]?.starter?.name;
  const badge = whyBadge(l);

  const overview = `
    ${isNew && !dnc && !l.not_fit_reason ? `<section class="card opp-box">
      <div class="o-head"><h2>The opportunity</h2>${offer ? `<span class="tag tag-offer">${esc(offer)}</span>` : ''}</div>
      <p>${esc(hookFor(l, cfg))}${l.rating ? `. ${esc(l.rating)} on Google from ${num(l.review_count)} reviews.` : '.'}</p>
      <button class="btn btn-primary btn-block" data-message>${icon('share')}${brand === 'studio' ? 'Send audit + offer' : 'Send offer'}</button>
    </section>` : ''}
    ${l.not_fit_reason ? `<div class="later-bar is-later"><span><strong>Not a fit:</strong> ${esc(l.not_fit_reason)}</span><button class="btn btn-small btn-primary" data-fit="reset">Undo</button></div>` : ''}
    ${outs[0] || !isNew ? outreachCard(l, outs[0], cfg) : ''}
    ${reasons.length ? `<section class="card">
      <h2>Why it scored ${l.score ?? '–'}</h2>
      <ul class="checks">${reasons.map((r) => `<li class="${/no phone|low value|uncategorised/i.test(r) ? 'minus' : ''}">${icon(/no phone|low value|uncategorised/i.test(r) ? 'close' : 'check')}<span>${esc(r)}</span></li>`).join('')}</ul>
    </section>` : ''}
    <section class="card contacts">
      <div class="o-head"><h2>Contacts</h2><button class="link-btn" data-edit>${icon('edit', 'inline')}Edit</button></div>
      ${contactRow('phone', 'Phone', l.phone, telLink(l), 'Call', 'Called', false)}
      ${contactRow('whatsapp', 'WhatsApp', l.whatsapp || l.phone, waLink(l), 'Chat', 'WhatsApp chat opened')}
      ${contactRow('mail', 'Email', l.email, mailLink(l), 'Mail', 'Email opened', false)}
      ${contactRow('globe', 'Website', l.website ? `${l.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}${l.site_problem ? ` (${l.site_problem.toLowerCase()})` : ''}` : '', webLink(l.website), 'Open')}
      ${contactRow('camera', 'Instagram', l.instagram ? '@' + l.instagram : '', l.instagram ? `https://instagram.com/${l.instagram}` : '', 'View')}
      ${l.segment === 'web3' || l.x_handle ? contactRow('x', 'X (Twitter)', l.x_handle ? '@' + l.x_handle : '', l.x_handle ? `https://x.com/${l.x_handle}` : '', 'Open', 'X opened') : ''}
      ${l.segment === 'web3' || l.telegram ? contactRow('telegram', 'Telegram', l.telegram ? '@' + l.telegram : '', l.telegram ? `https://t.me/${l.telegram}` : '', 'Message', 'Telegram opened') : ''}
      ${l.linkedin ? contactRow('linkedin', 'LinkedIn', l.linkedin.replace(/^https?:\/\/(www\.)?linkedin\.com\//, '').replace(/\/$/, ''), /^https?:/.test(l.linkedin) ? l.linkedin : 'https://' + l.linkedin, 'View', 'LinkedIn opened') : ''}
      ${l.facebook ? contactRow('facebook', 'Facebook', l.facebook.replace(/^https?:\/\/(www\.)?/, ''), l.facebook, 'View') : ''}
      ${maps ? contactRow('pin', 'Map', l.address || l.city || 'Location', maps, 'Map') : ''}
    </section>
    ${hiringCard(l)}`;

  const auditTab = `
    ${auditCard(l, audits[0])}
    ${liveAudit ? `<section class="card">
      <h2>What the agent found${liveAudit.findings.length ? ` · ${liveAudit.findings.length} problem${liveAudit.findings.length === 1 ? '' : 's'}` : ''}</h2>
      ${liveAudit.findings.length ? `<ul class="findings">${liveAudit.findings.map((x) => `<li class="sev-${x.weight >= 3 ? 'high' : 'mid'}"><span class="dot" aria-hidden="true"></span><span><strong>${esc(x.title)}</strong>${x.fix ? `<small class="muted">${esc(x.fix)}</small>` : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No problems found yet. The website reader may not have checked this lead.</p>'}
      ${(liveAudit.positives || []).length ? `<ul class="findings good">${liveAudit.positives.map((p) => `<li><span class="dot" aria-hidden="true"></span><span>${esc(p.title || p)}</span></li>`).join('')}</ul>` : ''}
      <p class="muted small">${l.site_audit?.checked_at ? `Website checked ${esc(timeAgo(l.site_audit.checked_at))}.` : 'Website not checked yet.'} The client sees these on their audit page.</p>
    </section>` : `<section class="card"><h2>What they usually print</h2><p>${esc(printItems(l))}</p>
      <p class="muted small">AUR Printing Studio leads get a short offer instead of an audit.</p></section>`}`;

  const activity = `
    <section class="card">
      <h2>Status</h2>
      <div class="chips wrap">${statusChips}</div>
      <label class="field-row">${icon('clock', 'inline')}<span>Follow up on</span>
        <input type="date" id="followup" value="${dateInput(l.next_followup_at)}">
      </label>
      <label class="field">Notes
        <textarea id="notes" rows="3" placeholder="e.g. Doctor is free after 6 pm">${esc(l.notes || '')}</textarea>
      </label>
      <div class="two"><button class="btn btn-outline" data-logcall>${icon('phone')}Log a call</button>
        <button class="btn btn-outline" data-won>${l.status === 'won' ? 'Open AUR Desk' : 'Won → AUR Desk'}${icon('arrow')}</button></div>
      ${l.status !== 'new' ? '<button class="btn btn-ghost btn-block mt" data-thread>' + icon('whatsapp') + 'Open the conversation</button>' : ''}
    </section>
    <section class="card">
      <h2>Timeline</h2>
      ${events.length ? `<ul class="timeline">${events.map((e) => `
        <li><span class="dot" aria-hidden="true"></span><div><small>${esc(EVENT_LABEL[e.type] || e.type)} · ${esc(timeAgo(e.created_at))}</small><p>${esc(e.detail || '')}</p></div></li>`).join('')}</ul>`
        : '<p class="muted">Nothing yet.</p>'}
      <p class="muted small">First found ${esc(fmtDate(l.first_seen_at))}${l.source ? ` via ${esc(l.source)}` : ''}</p>
    </section>
    <button class="btn btn-ghost btn-block" data-govt>${icon('ban')}Government body: hide this lead</button>
    <button class="btn btn-ghost btn-block danger-text mt" data-dnc>${icon('ban')}${dnc ? 'Allow contact again' : 'Do not contact'}</button>`;

  const bottom = isNew && !dnc
    ? `<button class="btn ${l.later_reason ? 'btn-primary' : 'btn-outline'}" data-fit="${l.later_reason ? 'now' : 'later'}">${icon('clock')}${l.later_reason ? 'Work on it now' : 'Save for later'}</button>
       ${l.not_fit_reason ? `<button class="btn btn-outline" data-fit="reset">${icon('undo')}Undo not a fit</button>` : `<button class="btn btn-outline" data-notfit>${icon('close')}Not a fit</button>`}`
    : `<button class="btn btn-primary" data-message ${dnc ? 'disabled' : ''}>${icon('share')}${outs[0] ? 'Message again' : 'Message'}</button>
       <button class="btn btn-outline" data-won>${l.status === 'won' ? 'Open AUR Desk' : 'Won → AUR Desk'}${icon('arrow')}</button>`;

  view.innerHTML = `
    <section class="lead-hero">
      <div class="lh-top">
        <button class="icon-btn ghost-light" data-back aria-label="Back">${icon('back')}</button>
        <span class="lh-pos">${pos >= 0 ? `Lead ${pos + 1} of ${list.length}` : esc(l.city || '')}</span>
        ${pos > 0 ? `<button class="icon-btn ghost-light" data-step="-1" aria-label="Previous lead">${icon('back')}</button>` : ''}
        ${pos >= 0 && pos < list.length - 1 ? `<button class="icon-btn ghost-light" data-step="1" aria-label="Next lead">${icon('right')}</button>` : ''}
      </div>
      <div class="lh-main">
        ${scoreRing(l.score, 62)}
        <div class="lh-text"><h1>${esc(l.name)}</h1>
          <p>${esc([l.category, l.address || l.city].filter(Boolean).join(' · '))}</p>
          <div class="tags">${brandTags(l.brand)}${badge ? `<span class="tag tag-light">${esc(badge.text)}</span>` : ''}${dnc ? '<span class="tag tag-danger">Do not contact</span>' : ''}${l.later_reason ? '<span class="tag tag-light">Future prospect</span>' : ''}</div></div>
      </div>
      <ol class="stages" aria-label="Stage: ${esc(stageNote || STAGES[stageAt ?? 0])}">${STAGES.map((s, i) => `<li class="${stageAt != null && i <= stageAt ? 'done' : ''} ${i === stageAt ? 'now' : ''}"><span></span>${esc(s)}</li>`).join('')}</ol>
      ${stageNote ? `<p class="lh-note">${esc(stageNote)}</p>` : ''}
    </section>
    <div class="quick-row">
      ${quick('phone', 'Call', telLink(l), 'Called', false)}
      ${quick('whatsapp', 'WhatsApp', waLink(l), 'WhatsApp chat opened', true)}
      ${quick('mail', 'Email', mailLink(l), 'Email opened', false)}
      ${quick('map', 'Map', maps, '', true)}
    </div>
    ${isNew && l.later_reason ? `<div class="later-bar is-later"><span><strong>Saved for later.</strong> ${esc(l.later_reason)}</span></div>` : ''}
    <div class="tabs3" role="tablist" aria-label="Lead sections">
      ${[['overview', 'Overview'], ['audit', brand === 'studio' ? 'Audit' : 'Offer'], ['activity', 'Activity']].map(([k, t]) => `<button role="tab" aria-selected="${tab === k}" data-tab3="${k}">${t}</button>`).join('')}
    </div>
    <div class="tab-panel">${tab === 'audit' ? auditTab : tab === 'activity' ? activity : overview}</div>
    <div class="action-bar two-up">${bottom}</div>`;

  // contact taps: note them (new → contacted, follow-up in 3 days)
  view.querySelectorAll('[data-how]').forEach((a) => a.addEventListener('click', () => noteContact(l, a.dataset.how)));
  view.querySelectorAll('[data-tab3]').forEach((b) => { b.onclick = () => { ctx.state.leadTab = b.dataset.tab3; ctx.rerender(); }; });
  view.querySelectorAll('[data-step]').forEach((b) => { b.onclick = () => ctx.replace('lead', { id: list[pos + Number(b.dataset.step)] }); });

  view.querySelectorAll('[data-status]').forEach((b) => {
    b.onclick = async () => {
      try { await setStatus(l, b.dataset.status); toast(`Marked ${STATUS[b.dataset.status]}`); ctx.rerender(); }
      catch (e) { toast(e.message); }
    };
  });
  const fu = view.querySelector('#followup');
  if (fu) fu.onchange = async (e) => {
    const v = e.target.value;
    try {
      await updateLead(l, { next_followup_at: v ? new Date(v + 'T10:00:00+05:30').toISOString() : null }, v ? `Follow-up set for ${fmtDate(v)}` : 'Follow-up cleared');
      toast(v ? 'Follow-up saved' : 'Follow-up cleared');
    } catch (err) { toast(err.message); }
  };
  const notes = view.querySelector('#notes');
  if (notes) notes.onchange = async () => {
    try { await updateLead(l, { notes: notes.value.trim() || null }); toast('Notes saved'); } catch (err) { toast(err.message); }
  };

  view.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => editContacts(ctx, l); });
  view.querySelectorAll('[data-pitch]').forEach((b) => { b.onclick = () => ctx.go('pitch', { id: l.id }); });
  view.querySelectorAll('[data-message]').forEach((b) => { b.onclick = () => ctx.go('outreach', { id: l.id }); });
  view.querySelectorAll('[data-fit]').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.fit;
      try { await markFit([l.id], k); toast({ later: 'Saved for later', now: 'Moved to your list', reset: 'Back on your list' }[k]); ctx.rerender(); }
      catch (e) { toast('Could not save: ' + e.message); }
    };
  });
  const nf = view.querySelector('[data-notfit]');
  if (nf) nf.onclick = async () => {
    const reason = await chooseNotFit();
    if (!reason) return;
    try {
      await markFit([l.id], 'not', reason); toast('Marked not a fit');
      if (pos >= 0 && pos < list.length - 1) ctx.replace('lead', { id: list[pos + 1] }); else ctx.rerender();
    } catch (e) { toast('Could not save: ' + e.message); }
  };
  const o = outs[0];
  const act = async (fn, args, ok) => { try { await rpc(fn, args); toast(ok); ctx.rerender(); } catch (e) { toast('Could not save: ' + e.message); } };
  view.querySelector('[data-o-replied]')?.addEventListener('click', () => act('mark_replied', { p_id: o.id, p_via: 'WhatsApp' }, 'Marked as replied. Follow-ups stopped.'));
  view.querySelector('[data-o-stop]')?.addEventListener('click', () => act('stop_outreach', { p_id: o.id }, 'Follow-ups stopped'));
  view.querySelector('[data-o-wa]')?.addEventListener('click', async () => {
    const text = o.steps?.[o.wa_pending_step]?.wa || '';
    window.open(`https://wa.me/${o.wa_to}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    act('record_send', { p_id: o.id, p_step: o.wa_pending_step, p_channel: 'whatsapp', p_ok: true }, 'Follow-up sent');
  });
  view.querySelectorAll('[data-audit]').forEach((au) => { au.onclick = () => ctx.go('audit', { id: l.id }); });
  const ap = view.querySelector('[data-audit-pdf]');
  if (ap) ap.onclick = async () => {
    ap.disabled = true; ap.textContent = 'Making PDF…';
    try {
      const file = await buildAuditPdf(audits[0].data, await pitchConfig());
      const r = await sharePdf(file, `Online presence audit for ${audits[0].data.name}`, file.name);
      if (r === 'downloaded') toast('Audit PDF downloaded');
    } catch (e) { toast('Could not make the PDF: ' + e.message); }
    ap.disabled = false; ap.innerHTML = `${icon('file')}PDF`;
  };
  const dncBtn = view.querySelector('[data-dnc]');
  if (dncBtn) dncBtn.onclick = async () => {
    const ok = await confirmBox(dnc
      ? { title: 'Allow contact again?', text: 'The lead goes back to New and gets a fresh score.', ok: 'Allow' }
      : { title: 'Do not contact?', text: 'The lead stays saved (so it is never collected again as new) but drops out of your lists and pitches.', ok: 'Do not contact', danger: true });
    if (!ok) return;
    try { await updateLead(l, { status: dnc ? 'new' : 'do_not_contact' }, dnc ? 'Allowed contact again' : 'Marked do not contact'); ctx.rerender(); }
    catch (e) { toast(e.message); }
  };
  view.querySelectorAll('[data-won]').forEach((b) => { b.onclick = () => won(ctx, l); });
  view.querySelectorAll('[data-logcall]').forEach((b) => { b.onclick = () => ctx.go('outcome', { id: l.id }); });
  view.querySelectorAll('[data-thread]').forEach((b) => { b.onclick = () => ctx.go('thread', { id: l.id }); });
  const gv = view.querySelector('[data-govt]');
  if (gv) gv.onclick = async () => {
    const ok = await confirmBox({ title: 'Hide as a government body?', text: 'Orders from government bodies come through GeM tenders, so this lead leaves your lists. You can bring it back from Review → Hidden as government.', ok: 'Hide it' });
    if (!ok) return;
    try { await updateLead(l, { excluded: 'government (marked by you)', is_hidden: true }, 'Hidden as a government body'); toast('Hidden'); ctx.back(); }
    catch (e) { toast(e.message); }
  };
}

/* ---------- messages and follow-ups ---------- */
const dayList = (d) => 'day ' + (d.length > 1 ? d.slice(0, -1).join(', ') + ' and ' + d[d.length - 1] : d[0]);
function outreachCard(l, o, cfg = {}) {
  if (l.status === 'do_not_contact') return '';
  const when = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (!o) {
    return `<section class="card outreach-card">
      <div class="o-head"><strong>Messages</strong><span class="o-state">Not messaged yet</span></div>
      <p class="muted small">One tap writes a message for WhatsApp and email (with their audit for AUR Studio leads), then ${(cfg.followupDays || []).length ? `follows up on ${dayList(cfg.followupDays)} until they reply` : 'does not follow up (follow-ups are off in Settings)'}.</p>
      <div class="two"><button class="btn btn-primary btn-small" data-message>${icon('share')}Message</button>
        <button class="btn btn-ghost btn-small" data-pitch>${icon('file')}PDF pitch</button></div>
    </section>`;
  }
  const total = Array.isArray(o.steps) ? o.steps.length : 3;
  const labels = ['First message', ...Array.from({ length: total - 1 }, (_, i) => `Follow-up ${i + 1}`)];
  const doneUpTo = o.state === 'replied' || o.state === 'no_reply' || o.state === 'stopped' ? o.current_step : o.current_step;
  const chans = [o.wa_to && 'WhatsApp', o.email_to && (o.email_ok ? 'email' : 'email (bounced)')].filter(Boolean).join(' + ');
  const state = {
    active: o.wa_pending_step != null ? 'WhatsApp follow-up waiting for you' : `Next follow-up ${o.next_step_at ? when(o.next_step_at) : 'soon'}`,
    replied: `Replied by ${o.replied_via || ''} · ${timeAgo(o.replied_at)}`,
    no_reply: 'No reply after the follow-ups',
    stopped: 'Follow-ups stopped',
  }[o.state];
  return `<section class="card outreach-card state-${o.state}">
    <div class="o-head"><strong>Messages</strong><span class="o-state">${esc(state)}</span></div>
    <ol class="o-steps">${labels.map((t, i) => `<li class="${i <= doneUpTo ? 'done' : ''}">${esc(t)}</li>`).join('')}</ol>
    <p class="muted small">Started ${when(o.created_at)} by ${esc(chans)}</p>
    ${o.reply_snippet ? `<blockquote class="reply-quote">“${esc(o.reply_snippet)}”</blockquote>` : ''}
    ${o.state === 'active' ? `<div class="two">
        ${o.wa_pending_step != null ? `<button class="btn btn-wa btn-small" data-o-wa>${icon('whatsapp')}Send follow-up</button>` : `<button class="btn btn-outline btn-small" data-o-replied>They replied</button>`}
        <button class="btn btn-ghost btn-small" data-o-stop>Stop follow-ups</button></div>
        ${o.wa_pending_step != null ? '<button class="link-btn" data-o-replied>They replied (stop follow-ups)</button>' : ''}`
      : `<div class="two"><button class="btn btn-primary btn-small" data-message>${icon('share')}Message again</button>
        <button class="btn btn-ghost btn-small" data-pitch>${icon('file')}PDF pitch</button></div>`}
  </section>`;
}

/* ---------- online presence audit (AUR Studio leads) ---------- */
function auditCard(l, a) {
  const fits = l.segment === 'medical' || l.segment === 'web3' || l.brand === 'studio' || l.brand === 'both';
  if (!fits || l.status === 'do_not_contact') return '';
  if (!a) {
    return `<section class="card audit-status">
      <div><strong>Online audit</strong><span class="muted small">A short, personal report on their website and social media. Sent as a link they can open.</span></div>
      <button class="btn btn-small btn-primary" data-audit>${icon('audit')}Make audit</button>
    </section>`;
  }
  const line = a.sent_at
    ? `Score ${a.data?.score ?? '?'}/10 · sent ${timeAgo(a.sent_at)} by ${(a.sent_via || []).join(' and ')} · `
      + (a.open_count ? `opened ${a.open_count} ${a.open_count === 1 ? 'time' : 'times'}, last ${timeAgo(a.last_opened_at)}` : 'not opened yet')
    : `Score ${a.data?.score ?? '?'}/10 · prepared ${timeAgo(a.created_at)}, not sent yet`;
  return `<section class="card audit-box">
    <div class="o-head"><strong>Online audit</strong><span class="o-state">${(a.data?.findings || []).length} problems found</span></div>
    <p class="muted small">${esc(line)}</p>
    <div class="three">
      <a class="btn btn-outline btn-small" href="${esc(auditLink(a.token))}&preview=1" target="_blank" rel="noopener">${icon('eye')}View</a>
      <button class="btn btn-outline btn-small" data-audit-pdf>${icon('file')}PDF</button>
      <button class="btn btn-ghost btn-small" data-audit>${icon('audit')}Edit</button>
    </div>
  </section>`;
}

/* ---------- jobs the company posted (Web3) ---------- */
function hiringCard(l) {
  const jobs = l.meta?.hiring?.jobs || [];
  if (!jobs.length) return '';
  return `<section class="card">
    <h2>Hiring now</h2>
    <p class="muted small">Jobs posted in the last 6 months. A marketing or community role means they need that work done now.</p>
    <ul class="jobs">${jobs.map((j) => `
      <li><span class="job-main">
          <strong>${esc(j.title || 'Job')}</strong>
          <span class="muted small">${esc([j.location, j.posted_at ? timeAgo(j.posted_at) : ''].filter(Boolean).join(' · '))}</span>
          ${MARKETING_ROLE.test(j.title || '') ? '<span class="tags"><span class="tag job-hot">Marketing role</span></span>' : ''}
        </span>
        ${j.url ? `<a class="btn btn-small" href="${esc(j.url)}" target="_blank" rel="noopener">View job</a>` : ''}
      </li>`).join('')}</ul>
    <p class="muted small">Jobs from web3.career</p>
  </section>`;
}

/* ---------- Won → AUR Desk ---------- */
export async function won(ctx, l) {
  if (l.status === 'won' && l.meta?.desk_client) { location.href = DESK_URL; return; }
  const brand = l.brand === 'both' ? await chooseBrand(l) : (l.brand === 'printing' ? 'printing' : 'studio');
  if (!brand) return;
  const name = brand === 'printing' ? 'AUR Printing Studio' : 'AUR Studio';
  const res = await sendToDesk(l, brand);
  if (!res.ok && res.reason === 'no-desk') {
    const ok = await confirmBox({ title: 'AUR Desk not found on this phone', text: 'Open AUR Desk once on this phone (in Chrome), then try again. The lead will still be marked as Won now.', ok: 'Mark as Won' });
    if (!ok) return;
  }
  try {
    await updateLead(l, { status: 'won', meta: { ...(l.meta || {}), desk_client: res.ok ? res.id : null, desk_brand: brand } });
    await logEvent(l.id, 'you', res.ok ? `Won. Added to AUR Desk as an ${name} client` : res.reason === 'exists' ? `Won. Already in AUR Desk as "${res.name}"` : 'Won');
  } catch (e) { toast(e.message); return; }
  if (res.ok || res.reason === 'exists') {
    const go = await confirmBox({
      title: res.ok ? 'Added to AUR Desk' : 'Already in AUR Desk',
      text: res.ok ? `${l.name} is now an ${name} client in AUR Desk, with its onboarding checklist ready.` : `AUR Desk already has a client called "${res.name}". Nothing was added twice.`,
      ok: 'Open AUR Desk', cancel: 'Stay here',
    });
    if (go) { location.href = DESK_URL; return; }
  }
  ctx.rerender();
}

function chooseBrand(l) {
  const d = document.getElementById('confirm');
  d.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <h2 class="sheet-title">Won for which business?</h2>
    <p class="sheet-text">${esc(l.name)} becomes a client of the one you pick.</p>
    <div class="sheet-actions">
      <button class="btn btn-studio" data-b="studio">AUR Studio</button>
      <button class="btn btn-printing" data-b="printing">AUR Printing Studio</button>
      <button class="btn btn-ghost" data-b="">Cancel</button>
    </div>`;
  return new Promise((resolve) => {
    d.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { d.close(); resolve(b.dataset.b || null); }; });
    d.oncancel = (e) => { e.preventDefault(); d.close(); resolve(null); };
    d.showModal();
  });
}

/* ---------- edit contacts ---------- */
function editContacts(ctx, l) {
  const d = document.getElementById('confirm');
  const f = (id, label, value, type = 'text', mode = 'text') => `
    <label class="field">${esc(label)}<input id="e-${id}" type="${type}" inputmode="${mode}" value="${esc(value || '')}" autocomplete="off"></label>`;
  d.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <h2 class="sheet-title">Edit contacts</h2>
    <form id="edit-form" class="sheet-form">
      ${f('phone', 'Phone', l.phone, 'tel', 'tel')}
      ${f('whatsapp', 'WhatsApp (if different)', l.whatsapp, 'tel', 'tel')}
      ${f('email', 'Email', l.email, 'email', 'email')}
      ${f('website', 'Website', l.website, 'url', 'url')}
      ${f('instagram', 'Instagram username', l.instagram)}
      ${f('x', 'X (Twitter) handle', l.x_handle)}
      ${f('telegram', 'Telegram', l.telegram)}
      ${f('linkedin', 'LinkedIn page', l.linkedin, 'url', 'url')}
      <div class="sheet-actions">
        <button class="btn btn-primary" type="submit">Save</button>
        <button class="btn btn-ghost" type="button" data-no>Cancel</button>
      </div>
    </form>`;
  d.querySelector('[data-no]').onclick = () => d.close();
  d.querySelector('#edit-form').onsubmit = async (e) => {
    e.preventDefault();
    const v = (k) => d.querySelector(`#e-${k}`).value.trim() || null;
    const patch = {
      phone: v('phone'), whatsapp: v('whatsapp'), email: v('email') && v('email').toLowerCase(),
      website: v('website'), instagram: v('instagram') && v('instagram').replace(/^@|.*instagram\.com\//g, '').replace(/[/?#].*$/, '').toLowerCase(),
      x_handle: v('x') && cleanX(v('x')).toLowerCase(), telegram: v('telegram') && cleanTelegram(v('telegram')).toLowerCase(),
      linkedin: v('linkedin'),
    };
    try { await updateLead(l, patch, 'Contacts edited'); d.close(); toast('Saved'); ctx.rerender(); }
    catch (err) { toast(err.message); }
  };
  d.showModal();
}
