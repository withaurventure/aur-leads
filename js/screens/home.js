// Home: today at a glance. The daily goal and Today's run, what needs you now (most urgent first),
// today's opportunities, the pipeline and this week. One switch for All / Studio / Printing / Web3.
import { rest, rpc } from '../api.js';
import { esc, icon, num, timeAgo, loading, toast } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { outreachBrand } from '../outreach.js';
import { blankFilters, LEAD_COLS } from './leads.js';
import { hookFor, scoreRing } from '../sorting.js';

export const BIZ_FILTER = {
  all: '', studio: '&brand=in.(studio,both)&segment=neq.web3', printing: '&brand=in.(printing,both)', web3: '&segment=eq.web3',
};
const BIZ = [['all', 'All'], ['studio', 'Studio'], ['printing', 'Printing'], ['web3', 'Web3']];

export async function renderHome(ctx, _p, view, alive) {
  const { state } = ctx;
  if (!BIZ_FILTER[state.brand] && state.brand !== 'all') state.brand = 'all';
  view.innerHTML = loading();
  const b = BIZ_FILTER[state.brand] || '';
  const [t, opps, cfg, unread] = await Promise.all([
    rpc('home_today', { p_biz: state.brand }),
    rest(`v_leads?select=${LEAD_COLS}&kind=eq.prospect&status=eq.new&reachable=is.true&chain=is.false&later_reason=is.null&not_fit_reason=is.null${b}&order=good_fit_at.desc.nullslast,tier.asc.nullslast,score.desc.nullslast,first_seen_at.desc&limit=3`),
    pitchConfig(),
    rest('notifications?select=id&read_at=is.null&dismissed_at=is.null', { count: true }).then((r) => r.total).catch(() => 0),
  ]);
  if (!alive()) return;

  const goal = cfg.dailyGoal || 10;
  const sent = t.sent_today || 0;
  const left = Math.max(0, goal - sent);
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(now));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = String(cfg.sender || '').split(' ')[0];
  const fresh = t.last_collect && Date.now() - new Date(t.last_collect).getTime() < 2 * 3600e3;
  const sendTo = Number((cfg.outreach?.send_hours_ist || [9, 19])[1]);

  // what needs you, most urgent first
  const urgent = [];
  if (t.replies) urgent.push({ go: 'replies', ic: 'whatsapp', tone: 'red', title: `${t.replies} ${t.replies === 1 ? 'reply' : 'replies'} waiting`, sub: 'Answer within the hour for the best chance', tag: 'Hot' });
  if (t.wa_due) urgent.push({ go: 'ctoday', ic: 'clock', tone: 'amber', title: `${t.wa_due} WhatsApp follow-up${t.wa_due === 1 ? '' : 's'} due`, sub: 'Written for you, one tap each', tag: 'Due' });
  if (t.callbacks) urgent.push({ go: 'ctoday', ic: 'phone', tone: 'amber', title: `${t.callbacks} call${t.callbacks === 1 ? '' : 's'} to make today`, sub: 'Reminders you set after a call', tag: 'Today' });
  (t.tenders_soon || []).forEach((x) => {
    const days = Math.max(0, Math.round((new Date(x.end_at) - now) / 864e5));
    urgent.push({ go: 'tenders', ic: 'tender', tone: 'violet', title: `Tender closes ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`, sub: [x.title, x.org].filter(Boolean).join(' · ').slice(0, 80), tag: 'Tender' });
  });
  if (t.bounces) urgent.push({ go: 'rv-contacts', ic: 'mail', tone: 'grey', title: `${t.bounces} email${t.bounces === 1 ? '' : 's'} bounced`, sub: 'Fix the address so follow-ups reach them', tag: 'Fix' });

  const f = t.funnel || [0, 0, 0, 0, 0];
  const fmax = Math.max(1, ...f);
  const replyRate = f[1] >= 10 && f[2] ? Math.round(f[1] / f[2]) : 0;
  const week = t.week || [];
  const wmax = Math.max(1, ...week.map((d) => d.sent));
  const weekSent = week.reduce((a, d) => a + d.sent, 0);
  const dayName = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'narrow' });

  view.innerHTML = `
    <header class="hp-head">
      <div class="hp-title"><small>${esc(now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</small>
        <h1>${esc(hello)}${first ? ', ' + esc(first) : ''}</h1>
        <small class="hp-agent"><span class="hdot ${fresh ? 'ok' : 'warn'}" aria-hidden="true"></span>${t.last_collect ? `Agent ${fresh ? 'running' : 'quiet'} · last run ${esc(timeAgo(t.last_collect))}` : 'Agent has not run yet'}</small></div>
      <button class="icon-btn bell" data-go="alerts" aria-label="Notifications${unread ? `, ${unread} unread` : ''}">${icon('bell')}${unread ? `<span class="bell-count">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
      <button class="icon-btn" data-go="settings" aria-label="Settings">${icon('gear')}</button>
    </header>
    <div class="segmented" role="tablist" aria-label="Business">
      ${BIZ.map(([v, l]) => `<button role="tab" aria-selected="${state.brand === v}" data-brand="${v}">${l}</button>`).join('')}
    </div>

    <section class="goal-card">
      <div class="goal-top">
        <span class="goal-ring" style="--p:${Math.min(100, Math.round((sent / goal) * 100))}%" role="img" aria-label="${sent} of ${goal} messages sent today"><b>${num(sent)}<small>/${num(goal)}</small></b><span>sent</span></span>
        <div><h2>${left ? `${left} message${left === 1 ? '' : 's'} to go today` : 'Daily goal done'}</h2>
          <p>${left ? `About ${left * 2} minutes. Emails go out until ${sendTo % 12 || 12} ${sendTo < 12 ? 'am' : 'pm'}.` : 'Follow-ups go out by themselves. Replies will show here.'}</p></div>
      </div>
      <div class="goal-kpis">
        <button data-go="replies"><b>${num(t.replies)}</b><span>replies waiting</span></button>
        <button data-go="ctoday"><b>${num(t.wa_due)}</b><span>follow-ups due</span></button>
        <button data-go="leads:new"><b>${num(t.new_today)}</b><span>new leads today</span></button>
      </div>
      <button class="btn btn-light btn-block" data-go="run">${icon('share')}${left ? "Start today's run" : 'Send a few more'}</button>
    </section>

    ${urgent.length ? `<section class="section">
      <div class="section-head"><div><h2>Needs you now</h2><small class="muted">Most urgent first</small></div></div>
      <div class="urgent-list">${urgent.map((u) => `<button class="urgent" data-go="${u.go}">
        <span class="u-ic ${u.tone}">${icon(u.ic)}</span>
        <span class="set-text"><strong>${esc(u.title)}</strong><small>${esc(u.sub)}</small></span>
        <span class="u-tag ${u.tone}">${esc(u.tag)}</span></button>`).join('')}</div>
    </section>` : ''}

    <section class="section">
      <div class="section-head"><div><h2>Today's opportunities</h2><small class="muted">Free audit + starter offer, ready to send</small></div>
        <button class="link-btn" data-go="leads:${t.good_fits ? 'good' : 'all'}">See all ${num(t.worth)}</button></div>
      ${opps.length ? opps.map((l) => {
        const brand = outreachBrand(l);
        return `<article class="opp2">
          <button class="opp2-main" data-lead="${l.id}">${scoreRing(l.score, 44)}
            <span class="lc-text"><span class="opp2-brand">${brand === 'printing' ? 'AUR Printing' : 'AUR Studio'}${l.good_fit_at ? ' · Good fit' : ''}</span>
              <strong>${esc(l.name)}</strong><span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
              <span class="hook">${esc(hookFor(l, cfg))}</span></span></button>
          <div class="opp2-act"><button class="btn btn-small btn-primary" data-send="${l.id}">${icon('share')}${brand === 'studio' ? 'Send audit + offer' : 'Send offer'}</button>
            <button class="btn btn-small btn-ghost" data-later="${l.id}">Later</button></div>
        </article>`;
      }).join('') : '<div class="empty">No new reachable leads right now. The agent keeps looking.</div>'}
    </section>

    <section class="section">
      <div class="section-head"><h2>Pipeline</h2><button class="link-btn" data-go="contacted">Open Contacted</button></div>
      <div class="card funnel">${['New to work on', 'Contacted', 'Replied', 'Meeting', 'Won'].map((label, i) => `
        <div class="fn-row"><span>${label}</span><span class="fn-bar"><i class="c${i}" style="width:${Math.max(3, Math.round(Math.sqrt(f[i] / fmax) * 100))}%"></i></span><b>${num(f[i])}</b></div>`).join('')}
        ${replyRate ? `<p class="muted small">1 in ${replyRate} contacted leads has replied so far.</p>` : ''}</div>
    </section>

    <section class="section">
      <div class="section-head"><h2>This week</h2><button class="link-btn" data-go="stats">Your numbers</button></div>
      <button class="card week" data-go="stats" aria-label="This week: ${weekSent} sent">
        <div class="week-bars">${week.map((d, i) => `<span><i style="height:${Math.max(4, Math.round((d.sent / wmax) * 56))}px" class="${i === week.length - 1 ? 'today' : ''}"></i><small>${esc(dayName(d.day))}</small></span>`).join('')}</div>
        <p>${num(weekSent)} sent · ${num(t.week_replies)} ${t.week_replies === 1 ? 'reply' : 'replies'} · ${num(t.week_meetings)} meeting${t.week_meetings === 1 ? '' : 's'}</p>
      </button>
    </section>
    <p class="attribution">Map data © OpenStreetMap contributors · Powered by Geoapify</p>`;

  view.querySelectorAll('[data-brand]').forEach((x) => { x.onclick = () => { state.brand = x.dataset.brand; ctx.rerender(); }; });
  view.querySelectorAll('[data-go]').forEach((el) => {
    el.onclick = () => {
      const [screen, preset] = el.dataset.go.split(':');
      if (screen === 'leads') {
        const lf = state.leadFilters;
        Object.assign(lf, blankFilters());
        if (state.brand !== 'all') lf.business = [state.brand];
        if (preset) lf.view = preset;
        ctx.tab('leads');
      } else if (['contacted', 'tenders', 'review'].includes(screen)) ctx.tab(screen);
      else ctx.go(screen);
    };
  });
  view.querySelectorAll('[data-lead]').forEach((el) => { el.onclick = () => ctx.go('lead', { id: el.dataset.lead }); });
  view.querySelectorAll('[data-send]').forEach((x) => { x.onclick = () => ctx.go('outreach', { id: x.dataset.send }); });
  view.querySelectorAll('[data-later]').forEach((x) => {
    x.onclick = async () => {
      x.disabled = true;
      try { await rpc('set_later', { p_id: x.dataset.later, p_later: true }); toast('Saved for later'); ctx.rerender(); }
      catch (e) { toast('Could not save: ' + e.message); x.disabled = false; }
    };
  });
}
