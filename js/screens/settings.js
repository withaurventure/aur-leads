// Settings home: your account, agent health at a glance, search, and one row per settings page.
import { rpc, rest, currentEmail } from '../api.js';
import { esc, icon, toast, confirmBox, loading } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { runLock, bioAvailable, bioEnabled, enableBio, disableBio } from '../security/lock.js';
import { DESK_URL } from '../handoff.js';
import { pushState } from '../push.js';
import { healthParts } from './settings-health.js';

export const APP_VERSION = '1.6.1';

export async function renderSettings(ctx, _p, view, alive) {
  view.innerHTML = `<header class="page-head"><button class="icon-btn" data-back aria-label="Back">${icon('back')}</button><div class="page-head-text"><h1>Settings</h1></div></header>${loading()}`;
  const [cfg, canBio, bioOn, health, unread, push, finding, prefs] = await Promise.all([
    pitchConfig(true), bioAvailable(), bioEnabled(),
    rpc('agent_health').catch(() => null),
    rest('notifications?select=id&read_at=is.null&dismissed_at=is.null', { count: true }).then((r) => r.total).catch(() => 0),
    pushState().catch(() => 'unsupported'),
    rpc('search_overview').catch(() => null),
    rpc('get_alert_prefs').catch(() => ({})),
  ]);
  if (!alive()) return;

  const parts = health ? healthParts(health) : [];
  const bad = parts.filter((p) => p.state === 'bad');
  const warn = parts.filter((p) => p.state === 'warn');
  const running = parts.filter((p) => p.state === 'ok').length;
  const dot = bad.length ? 'bad' : warn.length ? 'warn' : 'ok';
  const healthLine = !health ? 'Could not check the agent. Run step 16 in Supabase.'
    : bad.length ? `${bad[0].name}: ${bad[0].short}` : warn.length ? `${warn[0].name}: ${warn[0].short}` : 'Everything is running.';

  const snd = health?.senders || [];
  const sBad = snd.filter((x) => x.state === 'bad' || x.state === 'none').length;
  const sendLine = snd.length ? snd.map((x) => `${x.brand === 'studio' ? 'Studio' : x.brand === 'printing' ? 'Printing' : 'Venture'}: ${x.state === 'ok' ? 'connected' : x.state === 'bad' ? 'wrong account' : x.state === 'none' ? 'not connected' : 'check'}`).join(' · ') : 'Which Gmail each business sends from';
  const o = cfg.outreach || {};
  const hours = (o.send_hours_ist || [9, 19]).map((h) => hourLabel(h)).join(' to ');
  const cities = (finding?.cities || []).filter((c) => c.active > 0);
  const types = (finding?.categories || []).filter((c) => c.active > 0);
  const q = prefs?.quiet || {};
  const initials = String(cfg.sender || 'AUR').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

  const row = (go, ic, label, sub, badge = '', tone = '') => `
    <button class="set-row" data-go="${go}" data-search="${esc((label + ' ' + sub).toLowerCase())}">
      <span class="set-ic">${icon(ic)}</span>
      <span class="set-text"><strong>${esc(label)}</strong><small>${esc(sub)}</small></span>
      ${badge ? `<span class="pill ${tone}">${esc(badge)}</span>` : ''}${icon('right', 'chev')}</button>`;
  const group = (title, rows) => `<section class="set-group" data-group><h2>${esc(title)}</h2><div class="set-card">${rows.join('')}</div></section>`;

  view.innerHTML = `
    <header class="page-head"><button class="icon-btn" data-back aria-label="Back">${icon('back')}</button>
      <div class="page-head-text"><h1>Settings</h1></div>
      <button class="icon-btn bell" data-go="alerts" aria-label="Notifications${unread ? `, ${unread} unread` : ''}">${icon('bell')}${unread ? `<span class="bell-count">${unread > 9 ? '9+' : unread}</span>` : ''}</button></header>

    <section class="me-card">
      <div class="me-top"><span class="avatar" aria-hidden="true">${esc(initials)}</span>
        <div><strong>${esc(cfg.sender || 'You')}</strong><small>${esc(currentEmail())}</small></div></div>
      <button class="health-strip" data-go="set-health">
        <span class="hdot ${dot}" aria-hidden="true"></span>
        <span><strong>${health ? `Agent health: ${running} of ${parts.length} running.` : 'Agent health'}</strong> ${esc(healthLine)}</span>${icon('right', 'chev')}</button>
    </section>

    <label class="search set-search">${icon('search')}<span class="sr-only">Search settings</span>
      <input id="set-q" type="search" placeholder="Search settings, e.g. quiet hours" autocomplete="off"></label>

    ${group('Selling', [
      row('set-senders', 'at', 'Sending accounts', sendLine, sBad ? `${sBad} not ready` : 'OK', sBad ? 'bad' : 'ok'),
      row('set-outreach', 'share', 'Outreach & offers', `Daily goal ${cfg.dailyGoal} · follow-ups ${(cfg.followupDays || []).length ? 'day ' + cfg.followupDays.join(', ') : 'off'} · ${hours} · starter offers`),
      row('set-brands', 'edit', 'Brands & pitch', 'AUR Studio, AUR Printing Studio: services, contacts, taglines, sender'),
    ])}
    ${group('Finding leads', [
      row('set-finding', 'map', 'Where and what to look for', finding ? `${cities.length} cities · ${types.length} types of business on${(finding.suggestions || []).length ? ' · suggestions' : ''}` : 'Cities, types of business, schedule', (finding?.suggestions || []).length ? String(finding.suggestions.length) : '', 'warn'),
    ])}
    ${group('Alerts', [
      row('set-alerts', 'bell', 'Alert settings', `Phone alerts ${push === 'on' ? 'on' : 'off'} · quiet ${q.on === false ? 'off' : `${timeLabel(q.from || '22:00')} to ${timeLabel(q.to || '07:30')}`}`, push === 'on' ? 'On' : 'Off', push === 'on' ? 'ok' : ''),
      row('alerts', 'bell', 'Notification centre', unread ? `${unread} unread` : 'All read', unread ? String(unread) : '', 'bad'),
    ])}
    ${group('System', [
      row('set-health', 'pulse', 'Connections & health', 'Database, lead search, website reader, Gmail, tenders, Web3, phone alerts', bad.length ? `${bad.length} issue${bad.length === 1 ? '' : 's'}` : warn.length ? 'Check' : 'OK', bad.length ? 'bad' : warn.length ? 'warn' : 'ok'),
      row('set-data', 'download', 'Data & display', 'Export leads as CSV · re-score · larger text'),
    ])}

    <section class="set-group" data-group><h2>Privacy &amp; security</h2><div class="set-card">
      <button class="set-row" data-pin data-search="change pin lock security"><span class="set-ic">${icon('lock')}</span><span class="set-text"><strong>Change PIN</strong><small>The app locks after 5 minutes in the background</small></span>${icon('right', 'chev')}</button>
      ${canBio ? `<label class="set-row" data-search="fingerprint unlock"><span class="set-ic">${icon('finger')}</span><span class="set-text"><strong>Unlock with fingerprint</strong><small>Instead of typing your PIN</small></span><input type="checkbox" role="switch" data-bio ${bioOn ? 'checked' : ''}></label>` : ''}
      <a class="set-row" href="${DESK_URL}" data-search="aur desk clients"><span class="set-ic">${icon('desk')}</span><span class="set-text"><strong>Open AUR Desk</strong><small>Your clients, quotes and payments</small></span>${icon('right', 'chev')}</a>
      <a class="set-row" href="https://supabase.com/dashboard/project/vtbosonrqfwhzlnjdrrh" target="_blank" rel="noopener" data-search="supabase dashboard"><span class="set-ic">${icon('globe')}</span><span class="set-text"><strong>Open Supabase dashboard</strong><small>Secrets, logs and SQL</small></span>${icon('right', 'chev')}</a>
      <button class="set-row danger" data-signout data-search="sign out log out"><span class="set-ic">${icon('out')}</span><span class="set-text"><strong>Sign out</strong><small>Your leads stay safe in Supabase</small></span></button>
    </div></section>
    <p class="empty" id="set-none" hidden>No setting matches.</p>
    <p class="attribution">AUR Leads ${APP_VERSION} · by AUR Venture<br>Map data © OpenStreetMap contributors · Powered by Geoapify</p>`;

  view.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => ctx.go(b.dataset.go); });
  const si = view.querySelector('#set-q');
  si.oninput = () => {
    const t = si.value.trim().toLowerCase();
    let any = false;
    view.querySelectorAll('[data-group]').forEach((g) => {
      let shown = 0;
      g.querySelectorAll('[data-search]').forEach((r) => { const ok = !t || r.dataset.search.includes(t); r.hidden = !ok; if (ok) shown++; });
      g.hidden = !shown; if (shown) any = true;
    });
    view.querySelector('#set-none').hidden = any;
  };
  view.querySelector('[data-pin]').onclick = async () => { if (await runLock('change')) toast('PIN changed'); };
  const bio = view.querySelector('[data-bio]');
  if (bio) bio.onchange = async () => {
    try {
      if (bio.checked) { await enableBio(); toast('Fingerprint on'); } else { await disableBio(); toast('Fingerprint off'); }
    } catch { bio.checked = false; toast('Fingerprint could not be set up on this phone'); }
  };
  view.querySelector('[data-signout]').onclick = async () => {
    const ok = await confirmBox({ title: 'Sign out?', text: 'Your leads stay safe in Supabase. You will need your Supabase password and a new PIN to sign in again.', ok: 'Sign out', danger: true });
    if (ok) await ctx.signOut();
  };
}

export const hourLabel = (h) => { const n = Number(h); return `${n % 12 || 12} ${n < 12 ? 'am' : 'pm'}`; };
export const timeLabel = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
};
