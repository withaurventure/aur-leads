// Today: one list of what needs you, most urgent first — replies to answer, visits, calls, WhatsApp
// follow-ups, closing tenders and anything broken — then a few hand-picked leads to contact next.
// Replaces the old Home, Today's run, Replies and Today's follow-ups screens.
import { rest, rpc } from '../api.js';
import { esc, icon, num, timeAgo, loading, toast } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { outreachBrand } from '../outreach.js';
import { blankFilters, LEAD_COLS } from './leads.js';
import { hookFor, scoreRing } from '../sorting.js';
import { sendWaFollowup } from '../send.js';
import { telLink } from '../leadactions.js';

export const BIZ_FILTER = {
  all: '', studio: '&brand=in.(studio,both)&segment=neq.web3', printing: '&brand=in.(printing,both)', web3: '&segment=eq.web3',
};
const BIZ = [['all', 'All'], ['studio', 'Studio'], ['printing', 'Printing'], ['web3', 'Web3']];
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);

export async function renderHome(ctx, _p, view, alive) {
  const { state } = ctx;
  if (!BIZ_FILTER[state.brand] && state.brand !== 'all') state.brand = 'all';
  view.innerHTML = loading();
  const b = BIZ_FILTER[state.brand] || '';
  const [t, ct, visits, senders, opps, cfg, unread, hot] = await Promise.all([
    rpc('home_today', { p_biz: state.brand }),
    rpc('contacted_today').catch(() => ({})),
    rpc('visits_upcoming').catch(() => []),
    rpc('senders_overview').catch(() => []),
    rest(`v_leads?select=${LEAD_COLS}&kind=eq.prospect&status=eq.new&reachable=is.true&chain=is.false&later_reason=is.null&not_fit_reason=is.null${b}&order=good_fit_at.desc.nullslast,tier.asc.nullslast,score.desc.nullslast,first_seen_at.desc&limit=3`),
    pitchConfig(),
    rest('notifications?select=id&read_at=is.null&dismissed_at=is.null', { count: true }).then((r) => r.total).catch(() => 0),
    rest(`audits?open_count=gte.2&last_opened_at=gte.${new Date(Date.now() - 7 * 864e5).toISOString()}&select=lead_id,open_count,lead:leads(id,name,phone,whatsapp,status)&order=last_opened_at.desc&limit=5`).catch(() => []),
  ]);
  if (!alive()) return;

  const day = new Date().toDateString();
  const done = state.todayDone?.day === day ? state.todayDone : (state.todayDone = { day, ids: {} });
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(now));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const first = String(cfg.sender || '').split(' ')[0];

  // everything that needs you, in one list
  const items = [];
  (ct.answer || []).forEach((x) => items.push({ key: 'a' + x.id, id: x.id, tone: 'red', ic: 'whatsapp', tag: 'Reply', name: x.name, why: x.why, act: 'thread', cta: 'Answer', phone: x.phone }));
  const vt = visits.filter((v) => v.state === 'planned' && v.plan_date <= istToday());
  if (vt.length) items.push({ key: 'visits', tone: 'violet', ic: 'walk', tag: 'Visit', name: `${vt.length} visit${vt.length === 1 ? '' : 's'} today`, why: [...new Set(vt.map((v) => v.area))].slice(0, 3).join(', '), act: 'visits', cta: 'Open' });
  (ct.callback || []).forEach((x) => items.push({ key: 'c' + x.id, id: x.id, tone: 'amber', ic: 'phone', tag: 'Call', name: x.name, why: x.why, act: 'call', cta: 'Call', phone: x.phone }));
  hot.filter((a) => a.lead && !['replied', 'meeting', 'won', 'lost', 'do_not_contact'].includes(a.lead.status)).forEach((a) =>
    items.push({ key: 'h' + a.lead_id, id: a.lead_id, tone: 'amber', ic: 'eye', tag: 'Hot', name: a.lead.name, why: `Opened your free check ${a.open_count} times. A good moment to call.`, act: 'call', cta: 'Call', phone: a.lead.whatsapp || a.lead.phone }));
  (ct.wa || []).forEach((x) => items.push({ key: 'w' + x.outreach_id, id: x.id, tone: 'green', ic: 'clock', tag: 'Follow-up', name: x.name, why: `Follow-up ${x.step} of ${x.total}: ${String(x.text || '').slice(0, 70)}…`, act: 'wa', cta: 'Send', raw: x }));
  (t.tenders_soon || []).forEach((x, i) => {
    const days = Math.max(0, Math.round((new Date(x.end_at) - now) / 864e5));
    items.push({ key: 'tn' + i + x.title, tone: 'violet', ic: 'tender', tag: 'Tender', name: `Closes ${days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`}`, why: [x.title, x.org].filter(Boolean).join(' · ').slice(0, 80), act: 'tenders', cta: 'Open' });
  });
  senders.filter((s) => s.state === 'bad' || (s.state === 'none' && s.waiting > 0)).forEach((s) =>
    items.push({ key: 'snd' + s.brand, tone: 'grey', ic: 'at', tag: 'Fix', name: s.state === 'bad' ? `${s.email} is set up wrongly` : `Connect ${s.email}`, why: s.waiting ? `${s.waiting} email${s.waiting === 1 ? '' : 's'} waiting to go from it` : 'Emails cannot go out from it', act: 'set-senders', cta: 'Fix' }));
  if (t.bounces) items.push({ key: 'bounce', tone: 'grey', ic: 'mail', tag: 'Fix', name: `${t.bounces} email${t.bounces === 1 ? '' : 's'} bounced`, why: 'Fix the address so follow-ups reach them', act: 'rv-contacts', cta: 'Fix' });

  const nDone = items.filter((x) => done.ids[x.key]).length;
  const left = items.length - nDone;
  const goal = Math.min(cfg.dailyGoal || 5, 10);
  const sent = t.sent_today || 0;
  const week = t.week || [];
  const weekSent = week.reduce((a, d) => a + d.sent, 0);

  view.innerHTML = `
    <header class="hp-head">
      <div class="hp-title"><small>${esc(now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}</small>
        <h1>${esc(hello)}${first ? ', ' + esc(first) : ''}</h1></div>
      <button class="icon-btn bell" data-go="alerts" aria-label="Notifications${unread ? `, ${unread} unread` : ''}">${icon('bell')}${unread ? `<span class="bell-count">${unread > 9 ? '9+' : unread}</span>` : ''}</button>
    </header>

    <section class="card today-head">
      <span class="ring ring-hot" style="--p:${items.length ? Math.round((nDone / items.length) * 100) : 100}%;--s:60px" role="img" aria-label="${nDone} of ${items.length} done"><b>${nDone}/${items.length}</b></span>
      <div><strong>${items.length ? (left ? `${left} thing${left === 1 ? '' : 's'} to do, about ${Math.max(2, left * 3)} minutes` : 'All done for today') : 'Nothing needs you right now'}</strong>
        <small class="muted">${ct.auto_today ? `${ct.auto_today} email follow-up${ct.auto_today === 1 ? '' : 's'} go out by themselves today.` : 'Emails go out by themselves. These need you.'}</small></div>
    </section>

    ${items.length ? `<div class="do-list">${items.map((x) => {
      const isDone = !!done.ids[x.key];
      return `<div class="do ${isDone ? 'done' : ''}">
        <span class="u-ic ${x.tone}">${icon(x.ic)}</span>
        <button class="do-main" data-open="${esc(x.key)}"><span class="do-tag ${x.tone}">${esc(x.tag)}</span><strong>${esc(x.name)}</strong><small>${esc(x.why || '')}</small></button>
        ${isDone ? `<span class="pill ok">${icon('check', 'inline')}Done</span>`
          : x.act === 'call' && x.phone ? `<a class="btn btn-small btn-outline" href="${esc(telLink({ id: x.id, name: x.name, phone: x.phone }))}" data-tap="${esc(x.key)}">${icon('phone')}Call</a>`
          : `<button class="btn btn-small ${x.act === 'wa' ? 'btn-wa' : x.tone === 'red' ? 'btn-primary' : 'btn-outline'}" data-act="${esc(x.key)}">${esc(x.cta)}</button>`}
      </div>`;
    }).join('')}</div>` : ''}

    <section class="section">
      <div class="section-head"><div><h2>Contact next</h2><small class="muted">${sent >= goal ? `${num(sent)} first messages today. That is enough: quality beats volume.` : `${num(sent)} of ${goal} first messages today. Pick the ones that fit best.`}</small></div>
        <button class="link-btn" data-go="leads:${t.good_fits ? 'good' : 'all'}">See all ${num(t.worth)}</button></div>
      <div class="segmented" role="tablist" aria-label="Business">
        ${BIZ.map(([v, l]) => `<button role="tab" aria-selected="${state.brand === v}" data-brand="${v}">${l}</button>`).join('')}
      </div>
      ${opps.length ? opps.map((l) => {
        const brand = outreachBrand(l);
        const local = /prayagraj|allahabad/i.test(l.city || '');
        return `<article class="opp2">
          <button class="opp2-main" data-lead="${l.id}">${scoreRing(l.score, 44)}
            <span class="lc-text"><span class="opp2-brand">${brand === 'printing' ? 'AUR Printing' : 'AUR Studio'}${l.good_fit_at ? ' · Good fit' : ''}</span>
              <strong>${esc(l.name)}</strong><span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
              <span class="hook">${esc(hookFor(l, cfg))}</span></span></button>
          <div class="opp2-act"><button class="btn btn-small btn-primary" data-send="${l.id}">${icon('share')}Message</button>
            ${local ? `<button class="btn btn-small btn-outline" data-visit="${l.id}">${icon('walk')}Visit</button>` : ''}
            <button class="btn btn-small btn-ghost" data-later="${l.id}">Later</button></div>
        </article>`;
      }).join('') : '<div class="empty">No new reachable leads right now. The agent keeps looking.</div>'}
    </section>

    <button class="card week-line" data-go="stats">${icon('pulse')}<span><b>This week:</b> ${num(weekSent)} sent · ${num(t.week_replies)} ${t.week_replies === 1 ? 'reply' : 'replies'} · ${num(t.week_meetings)} meeting${t.week_meetings === 1 ? '' : 's'} · ${num(visits.filter((v) => v.state !== 'planned').length)} visit${visits.filter((v) => v.state !== 'planned').length === 1 ? '' : 's'}</span>${icon('right', 'chev')}</button>
    <p class="attribution">Map data © OpenStreetMap contributors · Powered by Geoapify</p>`;

  const find = (k) => items.find((x) => x.key === k);
  const mark = (x) => { done.ids[x.key] = 1; ctx.rerender(); };
  const open = (x) => {
    if (x.act === 'thread' || x.act === 'call' || x.act === 'wa') ctx.go('thread', { id: x.id });
    else if (x.act === 'tenders') ctx.go('tenders');
    else ctx.go(x.act);
  };
  view.querySelectorAll('[data-open]').forEach((el) => { el.onclick = () => open(find(el.dataset.open)); });
  view.querySelectorAll('[data-tap]').forEach((a) => {
    a.addEventListener('click', () => { const x = find(a.dataset.tap); done.ids[x.key] = 1; rpc('touch_lead', { p_id: x.id }).catch(() => {}); });
  });
  view.querySelectorAll('[data-act]').forEach((el) => {
    el.onclick = async () => {
      const x = find(el.dataset.act);
      if (x.act === 'wa') {
        try { await sendWaFollowup({ ...x.raw, lead_id: x.id, name: x.name }); toast('Recorded. Tap Send in WhatsApp.'); mark(x); } catch (e) { toast(e.message); }
        return;
      }
      if (x.act === 'thread') done.ids[x.key] = 1;
      open(x);
    };
  });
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
      } else ctx.go(screen);
    };
  });
  view.querySelectorAll('[data-lead]').forEach((el) => { el.onclick = () => ctx.go('lead', { id: el.dataset.lead }); });
  view.querySelectorAll('[data-send]').forEach((x) => { x.onclick = () => ctx.go('outreach', { id: x.dataset.send }); });
  view.querySelectorAll('[data-visit]').forEach((x) => {
    x.onclick = async () => {
      x.disabled = true;
      const d = new Date(Date.now() + 330 * 60000 + 864e5).toISOString().slice(0, 10);
      try { await rpc('plan_visits', { p_ids: [x.dataset.visit], p_date: d }); toast('Added to tomorrow\'s visits'); ctx.rerender(); }
      catch (e) { toast(e.message); x.disabled = false; }
    };
  });
  view.querySelectorAll('[data-later]').forEach((x) => {
    x.onclick = async () => {
      x.disabled = true;
      try { await rpc('set_later', { p_id: x.dataset.later, p_later: true }); toast('Saved for later'); ctx.rerender(); }
      catch (e) { toast('Could not save: ' + e.message); x.disabled = false; }
    };
  });
}
