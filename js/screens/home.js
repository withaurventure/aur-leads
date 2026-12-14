// Home: today's plan. Replies first, WhatsApp follow-ups, then today's opportunities (free audit + starter offer),
// with your numbers and the agent's status below.
import { rest, rpc } from '../api.js';
import { esc, icon, LOGO, num, timeAgo, scoreChip, brandTags, loading, fmtTime, toast } from '../ui.js';
import { telLink, waLink, noteContact } from '../leadactions.js';
import { pitchConfig } from '../brands.js';
import { buildAudit } from '../audit.js';
import { outreachBrand, printItems } from '../outreach.js';
import { blankFilters } from './leads.js';

const BRAND_IN = { all: '', studio: '&brand=in.(studio,both)', printing: '&brand=in.(printing,both)' };
const COLS = 'id,name,category,city,tier,score,score_reason,brand,status,phone,whatsapp,email,next_followup_at';

export async function renderHome(ctx, _p, view, alive) {
  const { state } = ctx;
  view.innerHTML = `${top(state)}${loading()}`;
  bindTop(ctx, view);

  const b = BRAND_IN[state.brand];
  const now = new Date();
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const dayStart = new Date(now.getTime() + 5.5 * 36e5); dayStart.setUTCHours(0, 0, 0, 0);
  const todayIST = new Date(dayStart.getTime() - 5.5 * 36e5).toISOString();   // midnight in India
  const [s, opps, due, replies, waq, sent, cfg] = await Promise.all([
    rpc('app_summary', { p_brand: state.brand }),
    // today's opportunities: reachable, not contacted, worth working on now
    rest(`v_leads?select=${COLS},segment,website,website_ok,instagram,facebook,x_handle,telegram,site_audit,has_mobile,good_fit_at,site_problem,no_website,rating,review_count&kind=eq.prospect&status=eq.new&reachable=is.true&chain=is.false&later_reason=is.null&not_fit_reason=is.null${b}&order=good_fit_at.desc.nullslast,tier.asc.nullslast,score.desc.nullslast,first_seen_at.desc&limit=8`),
    rest(`v_leads?select=${COLS}&kind=eq.prospect&next_followup_at=lte.${now.toISOString()}&status=not.in.(won,lost,do_not_contact)${b}&order=next_followup_at.asc&limit=5`),
    rest(`v_outreach?state=eq.replied&replied_at=gte.${week}&order=replied_at.desc&limit=5`).catch(() => []),
    rest(`v_outreach?state=eq.active&wa_pending_step=not.is.null&order=next_step_at.asc&limit=10`).catch(() => []),
    rest(`outreach?select=id&created_at=gte.${todayIST}`, { count: true }).then((r) => r.total).catch(() => 0),
    pitchConfig(),
  ]);
  if (!alive()) return;
  const all = [...opps, ...due];
  const goal = cfg.dailyGoal || 10;
  const left = Math.max(0, goal - sent);
  const first = String(cfg.sender || '').split(' ')[0];
  const hour = Number(new Intl.DateTimeFormat('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' }).format(now));
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // the hook for each opportunity: its biggest problem (AUR Studio) or what it usually orders (printing)
  const hookFor = (l) => {
    if (outreachBrand(l) === 'printing') return `Usually orders ${printItems(l)}`;
    const a = buildAudit(l, cfg);
    return a.findings.length ? a.findings.slice(0, 2).map((f) => f.title).join(' · ') : 'Short introduction (no problems found yet)';
  };
  const oppCard = (l) => {
    const brand = outreachBrand(l);
    const offer = cfg[brand]?.starter?.name;
    return `
    <article class="opp-card">
      <button class="opp-main" data-lead="${l.id}">
        ${scoreChip(l.score)}
        <span class="row-main"><strong>${esc(l.name)}</strong>
          <span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
          <span class="opp-hook">${icon(brand === 'printing' ? 'file' : 'audit', 'inline')}${esc(hookFor(l))}</span>
          <span class="tags">${l.good_fit_at ? '<span class="tag tag-good">Good fit</span>' : ''}${brandTags(l.brand)}${offer ? `<span class="tag tag-offer">${esc(offer)}</span>` : ''}</span></span>
      </button>
      <div class="opp-actions">
        <button class="btn btn-primary btn-small" data-send="${l.id}">${icon('share')}${brand === 'studio' ? 'Send audit + offer' : 'Send offer'}</button>
        <button class="btn btn-ghost btn-small" data-later="${l.id}">Later</button>
      </div>
    </article>`;
  };
  const leadCard = (l) => `
    <article class="lead-card">
      ${scoreChip(l.score)}
      <button class="lead-card-main" data-lead="${l.id}">
        <strong>${esc(l.name)}</strong>
        <span class="muted">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
        <span class="tags">${brandTags(l.brand)}</span>
      </button>
      <div class="lead-card-actions">
        ${telLink(l) ? `<a class="round-btn" href="${telLink(l)}" data-contact="${l.id}" data-how="Called" aria-label="Call ${esc(l.name)}">${icon('phone')}</a>` : ''}
        ${waLink(l) ? `<a class="round-btn" href="${waLink(l)}" target="_blank" rel="noopener" data-contact="${l.id}" data-how="WhatsApp chat opened" aria-label="WhatsApp ${esc(l.name)}">${icon('whatsapp')}</a>` : ''}
      </div>
    </article>`;
  const kpi = (label, value, go) => `<button class="mini-kpi" data-go="${go}"><b>${esc(value)}</b><span>${esc(label)}</span></button>`;

  view.innerHTML = `${top(state)}
    <section class="today">
      <div class="today-head"><div><span class="today-hello">${esc(hello)}${first ? ', ' + esc(first) : ''}</span>
        <h2>${left ? `${left} ${left === 1 ? 'message' : 'messages'} to go today` : 'Daily goal done'}</h2></div>
        <span class="today-count"><b>${num(sent)}</b>/${num(goal)}</span></div>
      <div class="today-bar" aria-hidden="true"><span style="width:${Math.min(100, Math.round((sent / goal) * 100))}%"></span></div>
      <div class="today-chips">
        <span class="${replies.length ? 'hot' : ''}">${icon('whatsapp', 'inline')}${num(replies.length)} ${replies.length === 1 ? 'reply' : 'replies'}</span>
        <span>${icon('share', 'inline')}${num(waq.length)} follow-up${waq.length === 1 ? '' : 's'}</span>
        <span>${icon('audit', 'inline')}${num(opps.length)} opportunit${opps.length === 1 ? 'y' : 'ies'}</span>
      </div>
    </section>

    ${replies.length ? `<section class="section">
      <div class="section-head"><div><h2>Answer first</h2><small class="muted">They replied. Call or message them now</small></div></div>
      ${replies.map((r) => `<button class="card reply-card" data-lead="${r.lead_id}">
        <span class="reply-dot" aria-hidden="true"></span>
        <span class="row-main"><strong>${esc(r.name)}</strong>
          <span class="muted small">Replied by ${esc(r.replied_via || '')} · ${esc(timeAgo(r.replied_at))}</span>
          ${r.reply_snippet ? `<span class="small">“${esc(r.reply_snippet.slice(0, 140))}”</span>` : ''}</span>
        ${icon('right', 'chev')}</button>`).join('')}
    </section>` : ''}

    ${waq.length ? `<section class="section">
      <div class="section-head"><div><h2>WhatsApp follow-ups</h2><small class="muted">Written for you. One tap each</small></div></div>
      ${waq.map((o) => `<div class="card wa-card">
        <div class="row-main"><strong>${esc(o.name)}</strong><span class="muted small">Follow-up ${o.wa_pending_step} of ${o.total_steps - 1}${o.city ? ' · ' + esc(o.city) : ''}</span>
          <span class="small wa-preview">${esc((o.wa_pending_text || '').slice(0, 160))}${(o.wa_pending_text || '').length > 160 ? '…' : ''}</span></div>
        <div class="two">
          <button class="btn btn-wa btn-small" data-wa-send="${o.id}">${icon('whatsapp')}Send</button>
          <button class="btn btn-outline btn-small" data-wa-replied="${o.id}">They replied</button>
        </div></div>`).join('')}
    </section>` : ''}

    <section class="section">
      <div class="section-head"><div><h2>Today's opportunities</h2><small class="muted">Free audit + starter offer, ready to send. Prayagraj first</small></div><button class="link-btn" data-go="leads:ready">See all</button></div>
      ${opps.length ? opps.map(oppCard).join('') : '<div class="empty">No new reachable leads to message right now. The agent keeps looking.</div>'}
    </section>

    ${due.length ? `<section class="section">
      <div class="section-head"><h2>Follow up by hand</h2><button class="link-btn" data-go="leads:due">See all</button></div>
      ${due.map(leadCard).join('')}
    </section>` : ''}

    <section class="section">
      <div class="section-head"><h2>Your numbers</h2></div>
      <div class="mini-kpis">
        ${kpi('Hot leads', num(s.hot), 'leads:hot')}
        ${kpi('Follow-ups due', num(s.followups_due), 'leads:due')}
        ${kpi('New today', num(s.new_today), 'leads:new')}
        ${kpi('Open tenders', num(s.open_tenders), 'tenders')}
      </div>
    </section>

    ${s.to_review ? `<button class="banner" data-go="review">${icon('merge')}<span><strong>${num(s.to_review)} possible duplicates</strong> to check</span>${icon('right')}</button>` : ''}

    <details class="card agent">
      <summary><span>Agent</span><small class="muted">${s.last_collect ? `searched ${esc(timeAgo(s.last_collect))}` : 'not run yet'} · ${num(s.total)} leads</small></summary>
      <div class="row-kv"><span>Next city</span><strong>${esc(s.next_city || '–')}</strong></div>
      <div class="row-kv"><span>Searches today</span><strong>${num(s.searches_today)}</strong></div>
      <div class="row-kv"><span>Leads checked for contacts</span><strong>${num(s.sites_today)}</strong></div>
      <div class="row-kv"><span>Leads with a phone</span><strong>${num(s.with_phone)} of ${num(s.total)}</strong></div>
    </details>
    <p class="attribution">Map data © OpenStreetMap contributors · Powered by Geoapify</p>`;
  bindTop(ctx, view);

  view.querySelectorAll('[data-go]').forEach((el) => {
    el.onclick = () => {
      const [screen, preset] = el.dataset.go.split(':');
      if (screen === 'leads') {
        const f = ctx.state.leadFilters;
        Object.assign(f, blankFilters());
        if (ctx.state.brand !== 'all') f.business = [ctx.state.brand];
        if (preset === 'hot') f.minScore = 8;
        if (preset === 'ready') f.view = 'ready';
        if (preset === 'good') f.view = 'good';
        if (preset === 'new') f.view = 'new';
        if (preset === 'due') { ctx.tab('contacted'); return; }
        ctx.tab('leads');
      } else ctx.tab(screen);
    };
  });
  view.querySelectorAll('[data-send]').forEach((btn) => { btn.onclick = () => ctx.go('outreach', { id: btn.dataset.send }); });
  view.querySelectorAll('[data-later]').forEach((btn) => {
    btn.onclick = async () => {
      btn.disabled = true;
      try { await rpc('set_later', { p_id: btn.dataset.later, p_later: true }); toast('Saved for later'); ctx.rerender(); }
      catch (e) { toast('Could not save: ' + e.message); btn.disabled = false; }
    };
  });
  view.querySelectorAll('[data-wa-send]').forEach((btn) => {
    btn.onclick = async () => {
      const o = waq.find((x) => x.id === btn.dataset.waSend);
      if (!o) return;
      window.open(`https://wa.me/${o.wa_to}?text=${encodeURIComponent(o.wa_pending_text || '')}`, '_blank', 'noopener');
      try { await rpc('record_send', { p_id: o.id, p_step: o.wa_pending_step, p_channel: 'whatsapp', p_ok: true }); toast('Follow-up sent'); ctx.rerender(); }
      catch (e) { toast('Could not record it: ' + e.message); }
    };
  });
  view.querySelectorAll('[data-wa-replied]').forEach((btn) => {
    btn.onclick = async () => {
      try { await rpc('mark_replied', { p_id: btn.dataset.waReplied, p_via: 'WhatsApp' }); toast('Marked as replied. Follow-ups stopped.'); ctx.rerender(); }
      catch (e) { toast('Could not save: ' + e.message); }
    };
  });
  view.querySelectorAll('[data-lead]').forEach((el) => { el.onclick = () => ctx.go('lead', { id: el.dataset.lead }); });
  view.querySelectorAll('[data-contact]').forEach((el) => {
    el.addEventListener('click', () => {
      const l = all.find((x) => x.id === el.dataset.contact);
      if (l) noteContact(l, el.dataset.how);
    });
  });
}

function top(state) {
  const seg = (v, label) => `<button role="tab" aria-selected="${state.brand === v}" data-brand="${v}">${label}</button>`;
  return `
    <header class="home-head">
      ${LOGO(40)}
      <div class="home-title">
        <h1>AUR <span>Leads</span></h1>
        <small><span class="live-dot" aria-hidden="true"></span>Agent runs every 20 minutes · ${esc(fmtTime(new Date().toISOString()))}</small>
      </div>
      <button class="icon-btn bell" data-alerts aria-label="Alerts">${icon('bell')}<span class="bell-count" id="bell-count" hidden></span></button>
      <button class="icon-btn" data-settings aria-label="Settings">${icon('gear')}</button>
    </header>
    <div class="segmented" role="tablist" aria-label="Business">
      ${seg('all', 'All')}${seg('studio', 'AUR Studio')}${seg('printing', 'AUR Printing')}
    </div>`;
}

function bindTop(ctx, view) {
  view.querySelectorAll('[data-brand]').forEach((b) => { b.onclick = () => { ctx.state.brand = b.dataset.brand; ctx.rerender(); }; });
  const s = view.querySelector('[data-search]'); if (s) s.onclick = () => ctx.tab('leads');
  const g = view.querySelector('[data-settings]'); if (g) g.onclick = () => ctx.go('settings');
  const a = view.querySelector('[data-alerts]');
  if (a) {
    a.onclick = () => ctx.go('alerts');
    rest('notifications?select=id&read_at=is.null&dismissed_at=is.null', { count: true }).then(({ total }) => {
      const el = view.querySelector('#bell-count');
      if (el && total) { el.textContent = total > 9 ? '9+' : String(total); el.hidden = false; }
    }).catch(() => {});
  }
}
