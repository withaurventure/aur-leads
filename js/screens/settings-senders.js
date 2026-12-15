// Settings → Sending accounts: which Gmail each business sends from, whether it is connected,
// a test, and how to connect it. An account that is not connected never sends: its emails wait.
import { rpc, callFunction } from '../api.js';
import { esc, icon, toast, loading, pageHeader, timeAgo, num } from '../ui.js';
import { forgetConfig, SEND_AS } from '../brands.js';

const STATE = {
  ok: ['ok', 'Connected'], warn: ['warn', 'Check'], bad: ['bad', 'Wrong account'], none: ['', 'Not connected'],
};
const WHO = {
  studio: 'Clinics, hospitals, Web3 teams and other marketing leads',
  printing: 'Schools, coaching centres, offices and other printing buyers',
  venture: 'Anything that is not Studio or Printing. Pick "AUR Venture" on the Send screen.',
};

export async function renderSetSenders(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Sending accounts') + loading();
  const list = await rpc('senders_overview');
  if (!alive()) return;
  const editing = ctx.state.senderEdit || null;
  const res = ctx.state.senderResult || {};

  const card = (s) => {
    const [tone, label] = STATE[s.state] || STATE.none;
    const name = SEND_AS[s.brand]?.label || s.brand;
    const r = res[s.brand];
    const facts = s.connected ? [
      s.verified_email ? `Script runs in ${s.verified_email}` : 'Not tested yet',
      s.quota_left != null ? `${num(s.quota_left)} emails left today` : '',
      s.last_check_at ? `Inbox checked ${timeAgo(s.last_check_at)}` : 'Inbox not checked yet: run setupReplies',
    ].filter(Boolean) : [];
    return `<section class="card sender ${s.state}" data-card="${s.brand}">
      <div class="sender-top">
        <span class="set-ic">${icon('at')}</span>
        <div class="set-text"><strong>${esc(name)}</strong><small>${esc(s.email)}</small></div>
        <span class="pill ${tone}">${esc(label)}</span>
      </div>
      <p class="muted small">${esc(WHO[s.brand])}</p>
      ${facts.length ? `<ul class="sender-facts">${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      <div class="mini-kpis three-up sender-kpis">
        <div><b>${num(s.sent_7d)}</b><span>sent this week</span></div>
        <div><b>${num(s.replies_7d)}</b><span>email replies</span></div>
        <div><b>${num(s.waiting)}</b><span>waiting to send</span></div>
      </div>
      ${s.state === 'none' ? `<p class="notice">Not connected, so no email goes out as ${esc(name)}. ${s.waiting ? `${num(s.waiting)} follow-up${s.waiting === 1 ? ' is' : 's are'} waiting and will go once it is connected.` : 'Nothing is sent from any other address instead.'}</p>` : ''}
      ${s.state === 'bad' ? `<p class="notice bad">The script runs in ${esc(s.verified_email)}, not ${esc(s.email)}. Nothing is sent until you deploy it while signed in as ${esc(s.email)} and paste that URL.</p>` : ''}
      ${s.last_error && s.state !== 'bad' && s.state !== 'none' ? `<p class="notice">${esc(s.last_error)}</p>` : ''}
      ${r ? `<p class="notice ${r.ok ? 'ok' : 'bad'}" role="status">${esc(r.text)}</p>` : ''}
      ${editing === s.brand ? form(s) : `<div class="two">
        ${s.connected ? `<button class="btn btn-outline btn-small" data-test="${s.brand}">${icon('refresh')}Test connection</button>
          <button class="btn btn-outline btn-small" data-test-mail="${s.brand}">${icon('mail')}Send test email</button>` : ''}
        <button class="btn ${s.connected ? 'btn-ghost' : 'btn-primary'} btn-small" data-edit="${s.brand}">${icon(s.connected ? 'edit' : 'plus')}${s.connected ? 'Edit' : 'Connect'}</button>
      </div>`}
    </section>`;
  };

  const form = (s) => `<form class="sender-form" data-form="${s.brand}">
      <label class="field">Send from<input name="email" type="email" value="${esc(s.email)}" required></label>
      <label class="field">Sender name <small class="muted">what people see in their inbox</small><input name="from_name" value="${esc(s.from_name)}" required></label>
      <label class="field">Signature<textarea name="signature" rows="3">${esc(s.signature || '')}</textarea></label>
      <label class="field">Gmail script URL <small class="muted">from Deploy → Manage deployments, ends in /exec</small>
        <input name="mail_url" inputmode="url" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(s.mail_url || '')}"></label>
      <details class="howto"><summary>How to connect ${esc(s.email)}</summary>
        <ol>
          <li>On your laptop, sign in to Google as <b>${esc(s.email)}</b> and open script.google.com. New project, name it "AUR Leads mail".</li>
          <li>Paste the Mail.gs file from the update in place of Code.gs and save.</li>
          <li>Project Settings (gear) → Script Properties → add <b>CRON_SECRET</b> with the same value as your tender bridge.</li>
          <li>Pick <b>testMail</b> at the top and press Run. Allow access. A test email lands in this inbox.</li>
          <li>Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Copy the URL and paste it above.</li>
          <li>Save here and tap Test connection. Then back in the script, run <b>setupReplies</b> once so replies are noticed.</li>
        </ol></details>
      <div class="two"><button class="btn btn-primary btn-small" type="submit">${icon('check')}Save</button>
        <button class="btn btn-ghost btn-small" type="button" data-cancel>Cancel</button></div>
    </form>`;

  const bad = list.filter((s) => s.state === 'bad' || s.state === 'none');
  view.innerHTML = `${pageHeader('Sending accounts', { sub: 'Each business emails from its own Gmail' })}
    <section class="card sender-sum">
      <span class="ring ring-${bad.length ? 'warm' : 'hot'}" style="--p:${Math.round(((list.length - bad.length) / Math.max(1, list.length)) * 100)}%;--s:56px" role="img" aria-label="${list.length - bad.length} of ${list.length} connected"><b>${list.length - bad.length}/${list.length}</b></span>
      <div><strong>${bad.length ? `${bad.length} account${bad.length === 1 ? '' : 's'} not ready` : 'All three accounts are connected'}</strong>
        <small class="muted">Each email only goes out from its own account. If that account is not ready, nothing is sent from it, and nothing goes from another address instead.</small></div>
    </section>
    ${list.map(card).join('')}
    <p class="muted small pad">Replies come back to the inbox that sent the email. Each script checks its own inbox every 15 minutes and tells the app.</p>`;

  const setResult = (brand, ok, text) => { ctx.state.senderResult = { ...(ctx.state.senderResult || {}), [brand]: { ok, text } }; };
  const test = async (brand, mail) => {
    try {
      const r = await callFunction('send-audit', { action: 'check_sender', brand, test: mail });
      if (r.ok) setResult(brand, true, mail ? `Connected to ${r.account}. A test email was sent to ${r.test_sent_to}.` : `Connected to ${r.account}. ${r.quota != null ? `${r.quota} emails left today.` : ''}${r.replies_checked ? '' : ' Run setupReplies in the script so replies are noticed.'}`);
      else setResult(brand, false, r.error || 'Test failed');
    } catch (e) { setResult(brand, false, e.message); }
    ctx.rerender();
  };
  view.querySelectorAll('[data-test]').forEach((b) => { b.onclick = () => { b.disabled = true; b.textContent = 'Testing…'; test(b.dataset.test, false); }; });
  view.querySelectorAll('[data-test-mail]').forEach((b) => { b.onclick = () => { b.disabled = true; b.textContent = 'Sending…'; test(b.dataset.testMail, true); }; });
  view.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { ctx.state.senderEdit = b.dataset.edit; ctx.rerender(); }; });
  const cancel = view.querySelector('[data-cancel]');
  if (cancel) cancel.onclick = () => { ctx.state.senderEdit = null; ctx.rerender(); };
  const f = view.querySelector('[data-form]');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    const brand = f.dataset.form;
    const fd = Object.fromEntries(new FormData(f));
    try {
      await rpc('save_sender', { p: { brand, ...fd } });
      forgetConfig();
      ctx.state.senderEdit = null;
      toast('Saved');
      if (fd.mail_url) await test(brand, false); else ctx.rerender();
    } catch (err) { toast(err.message); }
  };
}
