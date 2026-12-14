// Notification centre: everything the agent told you about, grouped Today / Earlier,
// with a filter per kind, one action button each, Dismiss and Mark all read.
import { rest, rpc } from '../api.js';
import { esc, icon, timeAgo, loading, toast } from '../ui.js';

const KIND = {
  reply: ['Replies', 'whatsapp', 'Answer'], audit: ['Leads', 'eye', 'Open lead'], followup: ['Follow-ups', 'share', 'Send now'],
  tender: ['Tenders', 'tender', 'View tender'], summary: ['Summary', 'sun', 'Open today’s plan'], problem: ['System', 'warn', 'Check'],
  bounce: ['System', 'mail', 'Fix contact'], lead: ['Leads', 'star', 'See leads'], goal: ['Summary', 'check', 'Open Today'],
  weekly: ['Summary', 'pulse', 'See results'], test: ['System', 'check', 'OK'], reminder: ['Follow-ups', 'clock', 'Open'],
};
const FILTERS = [['all', 'All'], ['reply', 'Replies'], ['followup', 'Follow-ups'], ['tender', 'Tenders'], ['lead', 'Leads'], ['system', 'System']];
const inFilter = (k, f) => f === 'all' || (f === 'system' ? ['problem', 'bounce', 'test'].includes(k) : f === 'lead' ? ['lead', 'audit'].includes(k) : f === 'followup' ? ['followup', 'reminder'].includes(k) : k === f);

export function openTarget(ctx, url) {
  if (!url || url === 'home') return ctx.tab('home');
  if (['leads', 'contacted', 'more'].includes(url)) return ctx.tab(url);
  if (['tenders', 'review', 'visits'].includes(url)) return ctx.go(url);
  if (url === 'alerts') return ctx.go('alerts');
  if (url === 'health') return ctx.go('set-health');
  if (url.startsWith('lead:')) return ctx.go('lead', { id: url.slice(5) });
  return ctx.tab('home');
}

export async function renderAlerts(ctx, _p, view, alive) {
  const f = ctx.state.alertFilter || 'all';
  view.innerHTML = head(0) + loading();
  const rows = await rest('notifications?select=id,kind,title,body,url,created_at,read_at,delivery&dismissed_at=is.null&order=created_at.desc&limit=80');
  if (!alive()) return;
  const unread = rows.filter((a) => !a.read_at);
  const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const istDay = (t) => new Date(new Date(t).getTime() + 330 * 60000).toISOString().slice(0, 10);
  const summary = f === 'all' ? rows.find((a) => a.kind === 'summary' && istDay(a.created_at) === today) : null;
  const list = rows.filter((a) => a !== summary && inFilter(a.kind, f));
  const groups = [['Today', list.filter((a) => istDay(a.created_at) === today)], ['Earlier', list.filter((a) => istDay(a.created_at) !== today)]].filter((g) => g[1].length);

  const item = (a) => {
    const [, ic, action] = KIND[a.kind] || ['', 'bell', 'Open'];
    const tone = ['problem', 'bounce'].includes(a.kind) ? 'bad' : a.kind === 'tender' ? 'tender' : 'ok';
    return `<article class="nt ${a.read_at ? '' : 'unread'}">
      <span class="nt-ic ${tone}">${icon(ic)}</span>
      <div class="nt-main">
        <div class="nt-top"><strong>${esc(a.title)}</strong><span class="muted small">${esc(timeAgo(a.created_at))}</span></div>
        ${a.body ? `<p>${esc(a.body)}</p>` : ''}
        <div class="nt-actions">
          ${a.kind === 'test' ? '' : `<button class="btn btn-small btn-primary" data-url="${esc(a.url || 'home')}" data-id="${a.id}">${esc(action)}</button>`}
          <button class="btn btn-small btn-ghost" data-dismiss="${a.id}">Dismiss</button>
          ${a.delivery === 'app' ? '<span class="muted small">in app only</span>' : ''}
        </div>
      </div>
      ${a.read_at ? '' : '<span class="nt-dot" aria-label="Unread"></span>'}
    </article>`;
  };

  view.innerHTML = `${head(unread.length)}
    <div class="chips" role="group" aria-label="Show">${FILTERS.map(([k, l]) => `<button class="chip" aria-pressed="${f === k}" data-f="${k}">${l}</button>`).join('')}</div>
    ${summary ? `<section class="sum-card">
      <small>${icon('sun', 'inline')}Morning summary · ${esc(new Date(summary.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }))}</small>
      <p>${esc(summary.body || '')}</p>
      <button class="btn btn-small btn-light" data-url="home" data-id="${summary.id}">Open today's plan</button></section>` : ''}
    ${groups.map(([t, items]) => `<h2 class="mini-title">${t}</h2><div class="nt-list">${items.map(item).join('')}</div>`).join('')}
    ${!groups.length && !summary ? `<div class="empty">${f === 'all' ? 'Nothing here. You are all caught up.' : 'Nothing of this kind.'}</div>` : ''}
    <p class="muted small pad">Change what reaches your phone in <button class="link-btn" data-prefs>Alert settings</button>.</p>`;

  view.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { ctx.state.alertFilter = b.dataset.f; ctx.rerender(); }; });
  view.querySelectorAll('[data-url]').forEach((b) => {
    b.onclick = () => { rpc('read_alerts', { p_ids: [Number(b.dataset.id)] }).catch(() => {}); openTarget(ctx, b.dataset.url); };
  });
  view.querySelectorAll('[data-dismiss]').forEach((b) => {
    b.onclick = async () => {
      const card = b.closest('article');
      try { await rpc('dismiss_alert', { p_id: Number(b.dataset.dismiss) }); card.remove(); toast('Dismissed'); }
      catch (e) { toast(e.message); }
    };
  });
  const all = view.querySelector('[data-readall]');
  if (all) all.onclick = async () => { try { await rpc('read_alerts', { p_ids: null }); ctx.rerender(); } catch (e) { toast(e.message); } };
  view.querySelector('[data-prefs]').onclick = () => ctx.go('set-alerts');
  view.querySelector('[data-settings-alerts]').onclick = () => ctx.go('set-alerts');
}

function head(unread) {
  return `<header class="page-head"><button class="icon-btn" data-back aria-label="Back">${icon('back')}</button>
    <div class="page-head-text"><h1>Notifications</h1><small>${unread ? `${unread} unread` : 'All read'}</small></div>
    ${unread ? '<button class="link-btn" data-readall>Mark all read</button>' : ''}
    <button class="icon-btn" data-settings-alerts aria-label="Alert settings">${icon('sliders')}</button></header>`;
}
