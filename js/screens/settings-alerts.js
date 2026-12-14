// Alert settings: phone alerts on/off, what to tell you about (Phone / In app / Off),
// quiet hours, morning summary time, weekly report, and the devices that get alerts.
import { rpc, rest, enc } from '../api.js';
import { esc, icon, toast, loading, pageHeader, timeAgo, fmtDate } from '../ui.js';
import { pushState, enablePush, disablePush, sendTestAlert } from '../push.js';

export const ALERT_TYPES = [
  ['reply', 'Someone replied', 'Email or WhatsApp reply from a lead', true],
  ['tender', 'Good tender', 'Printing and election tenders from your tender emails', true],
  ['audit', 'Audit opened', 'A lead opened the audit you sent', false],
  ['followup', 'Follow-ups ready', 'WhatsApp follow-ups waiting for one tap', false],
  ['lead', 'Great new leads', 'Leads scoring 8 or more, once a day at 5 pm', false],
  ['bounce', 'Message not sent', 'An email bounced or failed', false],
  ['problem', 'Something broke', 'A part of the agent stopped running', false],
  ['goal', 'Goal reminder', 'At 5 pm if today’s goal is not reached', false],
];
const DAYS = [['', 'Off'], ['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'], ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday'], ['0', 'Sunday']];

export async function renderSetAlerts(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Alert settings') + loading();
  const [prefs, ps, subs] = await Promise.all([
    rpc('get_alert_prefs'),
    pushState().catch(() => 'unsupported'),
    rest('push_subscriptions?select=id,endpoint,device,created_at,last_ok_at,fail_count&order=created_at.desc').catch(() => []),
  ]);
  if (!alive()) return;
  const myEndpoint = await currentEndpoint();
  const modes = { ...prefs.modes };
  const quiet = { on: true, from: '22:00', to: '07:30', ...(prefs.quiet || {}) };
  const onPhone = Object.values(modes).filter((m) => m === 'phone').length;

  const pushText = {
    on: `${onPhone} kinds of alert buzz this phone, even when the app is closed.`,
    off: 'Phone alerts are off. Alerts still show in the notification centre.',
    blocked: 'Notifications are blocked for this app. In Chrome: tap the lock icon next to the address → Permissions → Notifications → Allow, then come back.',
    unsupported: 'This browser cannot show app notifications. Use the Android app, or Chrome with AUR Leads added to the home screen.',
  }[ps];
  const seg = (k) => `<div class="seg-mini three" role="radiogroup" aria-label="${esc(ALERT_TYPES.find((t) => t[0] === k)?.[1] || k)}">
      ${[['phone', 'Phone'], ['app', 'In app'], ['off', 'Off']].map(([m, l]) => `<button type="button" role="radio" aria-checked="${(modes[k] || 'phone') === m}" data-mode="${k}" data-m="${m}">${l}</button>`).join('')}</div>`;

  view.innerHTML = `
    ${pageHeader('Alert settings')}
    <section class="card">
      <label class="switch-row big"><span><span>Phone alerts</span><small class="muted">${esc(pushText)}</small></span>
        <input type="checkbox" role="switch" data-push ${ps === 'on' ? 'checked' : ''} ${ps === 'blocked' || ps === 'unsupported' ? 'disabled' : ''}></label>
      ${ps === 'on' ? `<button class="btn btn-outline btn-block" data-test>${icon('bell')}Send a test alert</button>` : ''}
    </section>

    <h2 class="mini-title">What to tell you about</h2>
    <p class="muted small pad">Phone: buzzes your phone. In app: only in the notification centre. Off: not at all.</p>
    <section class="card types">${ALERT_TYPES.map(([k, label, sub, urgent]) => `
      <div class="type-row"><div class="type-head"><span><strong>${esc(label)}</strong><small class="muted">${esc(sub)}</small></span>${urgent ? '<span class="pill bad">Urgent</span>' : ''}</div>${seg(k)}</div>`).join('')}
    </section>

    <h2 class="mini-title">When</h2>
    <section class="card">
      <label class="switch-row"><span><span>Quiet hours</span><small class="muted">Phone alerts wait and arrive together afterwards</small></span><input type="checkbox" role="switch" data-quiet ${quiet.on ? 'checked' : ''}></label>
      <div class="two" ${quiet.on ? '' : 'hidden'} data-quiet-times>
        <label class="field">From<input type="time" id="q-from" value="${esc(quiet.from)}"></label>
        <label class="field">Until<input type="time" id="q-to" value="${esc(quiet.to)}"></label></div>
      <label class="switch-row" ${quiet.on ? '' : 'hidden'} data-quiet-times><span><span>Let urgent alerts through</span><small class="muted">Replies, and tenders closing within 48 hours</small></span><input type="checkbox" role="switch" data-urgent ${prefs.urgent_through !== false ? 'checked' : ''}></label>
      <div class="field-line"><span><strong>Morning summary</strong><small class="muted">One alert with today's plan</small></span>
        <span class="inline-ctrls"><label class="sr-only" for="m-time">Morning summary time</label><input type="time" id="m-time" value="${esc(prefs.morning || '09:00')}" ${modes.summary === 'off' ? 'disabled' : ''}>
        <label class="mini-switch"><span class="sr-only">Morning summary on</span><input type="checkbox" role="switch" data-summary ${modes.summary !== 'off' ? 'checked' : ''}></label></span></div>
      <div class="field-line"><span><strong>Weekly report</strong><small class="muted">Messages, replies, wins and your best type of business</small></span>
        <label class="sr-only" for="w-day">Weekly report day</label>
        <select id="w-day">${DAYS.map(([v, l]) => `<option value="${v}" ${String(modes.weekly === 'off' ? '' : (prefs.weekly_day ?? '')) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    </section>

    <h2 class="mini-title">Devices getting alerts</h2>
    <section class="card">${subs.length ? subs.map((s) => {
      const mine = s.endpoint === myEndpoint;
      return `<div class="device-row"><span class="set-ic">${icon(/android|iphone|mobile/i.test(s.device || '') ? 'device' : 'laptop')}</span>
        <span class="set-text"><strong>${mine ? 'This phone' : esc(deviceName(s.device))}</strong><small>${s.last_ok_at ? `last alert ${esc(timeAgo(s.last_ok_at))}` : `added ${esc(fmtDate(s.created_at))}`}${s.fail_count ? ` · failed ${s.fail_count}×` : ''}</small></span>
        ${mine ? '<span class="pill ok">Active</span>' : `<button class="btn btn-small btn-ghost" data-remove="${s.id}">Remove</button>`}</div>`;
    }).join('') : '<p class="muted small">No device gets phone alerts yet.</p>'}</section>
    <div class="action-bar"><button class="btn btn-primary btn-block" data-save>Save alert settings</button></div>`;

  // phone alerts on/off
  const pushBox = view.querySelector('[data-push]');
  pushBox.onchange = async () => {
    pushBox.disabled = true;
    try {
      if (pushBox.checked) { await enablePush(); await sendTestAlert(); toast('Phone alerts on. A test is on its way.'); }
      else { await disablePush(); toast('Phone alerts off for this phone'); }
      ctx.rerender();
    } catch (e) { toast(e.message); pushBox.checked = !pushBox.checked; pushBox.disabled = false; }
  };
  const test = view.querySelector('[data-test]');
  if (test) test.onclick = async () => { try { await sendTestAlert(); toast('Test sent. It should arrive in a few seconds.'); } catch (e) { toast(e.message); } };
  view.querySelectorAll('[data-mode]').forEach((b) => {
    b.onclick = () => {
      modes[b.dataset.mode] = b.dataset.m;
      view.querySelectorAll(`[data-mode="${b.dataset.mode}"]`).forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    };
  });
  view.querySelector('[data-quiet]').onchange = (e) => { view.querySelectorAll('[data-quiet-times]').forEach((el) => { el.hidden = !e.target.checked; }); };
  view.querySelector('[data-summary]').onchange = (e) => { view.querySelector('#m-time').disabled = !e.target.checked; };
  view.querySelectorAll('[data-remove]').forEach((b) => {
    b.onclick = async () => {
      try { await rest(`push_subscriptions?id=eq.${enc(b.dataset.remove)}`, { method: 'DELETE' }); toast('Device removed'); ctx.rerender(); }
      catch (e) { toast(e.message); }
    };
  });
  view.querySelector('[data-save]').onclick = async (e) => {
    const btn = e.currentTarget;
    const day = view.querySelector('#w-day').value;
    modes.summary = view.querySelector('[data-summary]').checked ? (modes.summary === 'off' || !modes.summary ? 'phone' : modes.summary) : 'off';
    modes.weekly = day === '' ? 'off' : (modes.weekly === 'off' || !modes.weekly ? 'phone' : modes.weekly);
    const p = {
      modes,
      quiet: { on: view.querySelector('[data-quiet]').checked, from: view.querySelector('#q-from').value || '22:00', to: view.querySelector('#q-to').value || '07:30' },
      urgent_through: view.querySelector('[data-urgent]').checked,
      morning: view.querySelector('#m-time').value || '09:00',
      weekly_day: day === '' ? null : Number(day),
    };
    btn.disabled = true; btn.textContent = 'Saving…';
    try { await rpc('save_alert_prefs', { p }); toast('Alert settings saved'); ctx.back(); }
    catch (err) { toast(err.message.replace(/^Server said: /, '')); btn.disabled = false; btn.textContent = 'Save alert settings'; }
  };
}

async function currentEndpoint() {
  try {
    if (!('serviceWorker' in navigator)) return '';
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    return sub?.endpoint || '';
  } catch { return ''; }
}
function deviceName(ua = '') {
  if (/android/i.test(ua)) return 'Android phone';
  if (/iphone|ipad/i.test(ua)) return 'iPhone';
  if (/windows/i.test(ua)) return 'Windows computer';
  if (/mac os/i.test(ua)) return 'Mac';
  if (/linux/i.test(ua)) return 'Linux computer';
  return 'Other device';
}
