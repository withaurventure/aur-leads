// More: everything that is not part of the daily loop, in one place.
import { rpc, rest } from '../api.js';
import { esc, icon, num, loading } from '../ui.js';

export async function renderMore(ctx, _p, view, alive) {
  view.innerHTML = `<header class="page-head plain"><div class="page-head-text"><h1>More</h1></div></header>${loading()}`;
  const [visits, senders, review, tenders, unread] = await Promise.all([
    rpc('visits_upcoming').catch(() => []),
    rpc('senders_overview').catch(() => []),
    rpc('review_summary').catch(() => null),
    rest('tenders?select=id&status=eq.new&fit_score=gte.6', { count: true }).then((r) => r.total).catch(() => 0),
    rest('notifications?select=id&read_at=is.null&dismissed_at=is.null', { count: true }).then((r) => r.total).catch(() => 0),
  ]);
  if (!alive()) return;
  const planned = visits.filter((v) => v.state === 'planned').length;
  const sBad = senders.filter((s) => s.state === 'bad' || s.state === 'none').length;
  const queue = review ? ['dupes', 'strange', 'contacts', 'rules'].reduce((a, k) => a + (Number(review[k]) || 0), 0) : 0;

  const row = (go, ic, label, sub, badge = '', tone = '') => `
    <button class="set-row" data-go="${go}">
      <span class="set-ic">${icon(ic)}</span>
      <span class="set-text"><strong>${esc(label)}</strong><small>${esc(sub)}</small></span>
      ${badge ? `<span class="pill ${tone}">${esc(badge)}</span>` : ''}${icon('right', 'chev')}</button>`;
  const group = (title, rows) => `<section class="set-group"><h2>${esc(title)}</h2><div class="set-card">${rows.join('')}</div></section>`;

  view.innerHTML = `
    <header class="page-head plain"><div class="page-head-text"><h1>More</h1></div>
      <button class="icon-btn bell" data-go="alerts" aria-label="Notifications${unread ? `, ${unread} unread` : ''}">${icon('bell')}${unread ? `<span class="bell-count">${unread > 9 ? '9+' : unread}</span>` : ''}</button></header>
    ${group('Selling', [
      row('visits', 'walk', 'Visits', 'Meet Prayagraj leads in person, by area', planned ? `${planned} planned` : '', planned ? 'ok' : ''),
      row('tenders', 'tender', 'Tenders', 'Printing bids from your tender alerts', tenders ? `${num(tenders)} open` : '', tenders ? 'warn' : ''),
      row('stats', 'pulse', 'Results', 'What you sent, who replied, what is working'),
    ])}
    ${group('Keeping it clean', [
      row('review', 'merge', 'Review', 'Duplicates, odd leads, broken contacts and rules', queue ? String(queue) : '', queue ? 'warn' : ''),
    ])}
    ${group('Setup', [
      row('set-senders', 'at', 'Sending accounts', 'Studio, Printing Studio and Venture Gmail', sBad ? `${sBad} not ready` : 'All connected', sBad ? 'bad' : 'ok'),
      row('alerts', 'bell', 'Notifications', unread ? `${unread} unread` : 'All read', unread ? String(unread) : '', 'bad'),
      row('settings', 'gear', 'Settings', 'Outreach, brands, where to look, alerts, health, security'),
    ])}`;
  view.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => ctx.go(b.dataset.go); });
}
