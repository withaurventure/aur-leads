// Visits: meet Prayagraj leads in person. Pick about 10 a week, grouped by area so one trip covers
// several, open the route, print a one-page leave-behind for each, and log each visit on the spot.
import { rest, rpc } from '../api.js';
import { esc, icon, toast, loading, pageHeader, num } from '../ui.js';
import { pitchConfig, BRANDS, parseService } from '../brands.js';
import { buildAudit } from '../audit.js';
import { outreachBrand, printItems } from '../outreach.js';
import { telLink } from '../leadactions.js';
import { pickTime } from './conversation.js';

const WEEK_AIM = 10;
const istToday = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayName = (iso) => {
  const t = istToday();
  if (iso <= t) return iso < t ? 'Overdue' : 'Today';
  if (iso === addDays(t, 1)) return 'Tomorrow';
  return new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
};
const mapsDir = (stops) => {
  const pts = stops.map((s) => (s.lat && s.lng ? `${s.lat},${s.lng}` : encodeURIComponent(`${s.name}, ${s.address || 'Prayagraj'}`)));
  if (!pts.length) return '';
  const dest = pts[pts.length - 1];
  const way = pts.slice(0, -1).slice(0, 9).join('|');
  return `https://www.google.com/maps/dir/?api=1&destination=${dest}${way ? `&waypoints=${way}` : ''}&travelmode=driving`;
};
const pinLink = (v) => (v.lat && v.lng ? `https://www.google.com/maps/search/?api=1&query=${v.lat},${v.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${v.name}, ${v.address || 'Prayagraj'}`)}`);

// a simple nearest-next order, starting from the first stop, so the route does not zig-zag
function order(stops) {
  const left = stops.filter((s) => s.lat && s.lng), out = [];
  const rest_ = stops.filter((s) => !(s.lat && s.lng));
  if (!left.length) return stops;
  out.push(left.shift());
  while (left.length) {
    const c = out[out.length - 1];
    let bi = 0, bd = Infinity;
    left.forEach((s, i) => { const d = (s.lat - c.lat) ** 2 + (s.lng - c.lng) ** 2; if (d < bd) { bd = d; bi = i; } });
    out.push(left.splice(bi, 1)[0]);
  }
  return [...out, ...rest_];
}

export async function renderVisits(ctx, _p, view, alive) {
  const st = ctx.state.visits || (ctx.state.visits = { tab: 'week', biz: 'all', pick: {}, open: '', date: istToday() });
  view.innerHTML = pageHeader('Visits') + loading();
  const [list, cand, cfg] = await Promise.all([
    rpc('visits_upcoming'),
    st.tab === 'plan' ? rpc('visit_candidates', { p_city: 'Prayagraj', p_biz: st.biz }) : Promise.resolve([]),
    pitchConfig(),
  ]);
  if (!alive()) return;
  const planned = list.filter((v) => v.state === 'planned');
  const done = list.filter((v) => v.state !== 'planned');
  const weekEnd = addDays(istToday(), 6);
  const thisWeek = planned.filter((v) => v.plan_date <= weekEnd).length + done.length;
  const todays = order(planned.filter((v) => v.plan_date <= istToday()));

  const visitCard = (v) => `<article class="visit ${v.state}">
      <div class="visit-main">
        <span class="v-brand ${outreachBrand(v)}">${outreachBrand(v) === 'printing' ? 'Printing' : 'Studio'}</span>
        <strong>${esc(v.name)}</strong>
        <small>${esc([v.category, v.area].filter(Boolean).join(' · '))}</small>
        ${v.address ? `<small class="muted">${esc(v.address)}</small>` : ''}
        ${v.state !== 'planned' ? `<small class="v-done">${icon('check', 'inline')}${esc(OUT_LABEL[v.outcome] || 'Visited')}${v.note ? ' · ' + esc(v.note) : ''}</small>` : ''}
      </div>
      ${v.state === 'planned' ? `<div class="visit-act">
        <a class="btn btn-small btn-outline" href="${esc(pinLink(v))}" target="_blank" rel="noopener">${icon('pin')}Map</a>
        ${v.phone ? `<a class="btn btn-small btn-outline" href="${esc(telLink({ id: v.lead_id, name: v.name, phone: v.phone }))}">${icon('phone')}Call</a>` : ''}
        <button class="btn btn-small btn-primary" data-log="${v.id}">${icon('check')}Log visit</button>
        <button class="icon-btn icon-sm" data-drop="${v.id}" aria-label="Remove ${esc(v.name)} from visits">${icon('close')}</button>
      </div>` : ''}
    </article>`;

  const byDate = {};
  planned.forEach((v) => { (byDate[v.plan_date <= istToday() ? istToday() : v.plan_date] ||= []).push(v); });

  const weekTab = `
    <section class="card visit-sum">
      <span class="ring ring-${thisWeek >= WEEK_AIM ? 'hot' : 'warm'}" style="--p:${Math.min(100, Math.round((thisWeek / WEEK_AIM) * 100))}%;--s:58px" role="img" aria-label="${thisWeek} of ${WEEK_AIM} visits this week"><b>${thisWeek}/${WEEK_AIM}</b></span>
      <div><strong>${todays.length ? `${todays.length} visit${todays.length === 1 ? '' : 's'} today` : 'No visits today'}</strong>
        <small class="muted">Aim for about ${WEEK_AIM} a week. Clinics usually have time between 2 and 5 pm.</small></div>
    </section>
    ${todays.length ? `<div class="two visit-tools">
      <a class="btn btn-primary btn-small" href="${esc(mapsDir(todays))}" target="_blank" rel="noopener">${icon('route')}Today's route (${todays.length})</a>
      <button class="btn btn-outline btn-small" data-print="today">${icon('print')}Print leave-behinds</button></div>` : ''}
    ${Object.keys(byDate).sort().map((d) => `<h2 class="mini-title">${esc(dayName(d))} <small class="muted">${byDate[d].length}</small></h2>
      ${order(byDate[d]).map(visitCard).join('')}`).join('')}
    ${!planned.length ? `<div class="empty">No visits planned. Pick a few leads close to each other.
      <button class="btn btn-primary btn-small" data-tab="plan">${icon('plus')}Plan visits</button></div>` : ''}
    ${done.length ? `<h2 class="mini-title">Done this week <small class="muted">${done.length}</small></h2>${done.map(visitCard).join('')}` : ''}`;

  const picked = Object.keys(st.pick).filter((k) => st.pick[k]);
  const dates = [0, 1, 2, 3, 4, 5, 6].map((n) => addDays(istToday(), n));
  const planTab = `
    <div class="chips" role="group" aria-label="Business">${[['all', 'All'], ['studio', 'Studio'], ['printing', 'Printing']].map(([k, l]) => `<button class="chip" aria-pressed="${st.biz === k}" data-biz="${k}">${l}</button>`).join('')}</div>
    <p class="muted small pad">Prayagraj leads you have not visited, grouped by area. Pick ones close together. Replied and good-fit leads are listed first.</p>
    ${cand.length ? cand.map((g) => {
      const open = st.open === g.area || cand.length === 1;
      const n = g.leads.filter((l) => st.pick[l.id]).length;
      return `<section class="area ${open ? 'open' : ''}">
        <button class="area-head" data-area="${esc(g.area)}" aria-expanded="${open}">${icon('pin')}<span class="set-text"><strong>${esc(g.area)}</strong><small>${num(g.count)} lead${g.count === 1 ? '' : 's'}${n ? ` · ${n} picked` : ''}</small></span>${icon('right', 'chev')}</button>
        ${open ? `<div class="area-list">${g.leads.slice(0, 40).map((l) => `
          <label class="check-row pick-row"><input type="checkbox" data-pick="${l.id}" ${st.pick[l.id] ? 'checked' : ''}>
            <span><strong>${esc(l.name)}</strong><small>${esc([l.category, l.status === 'replied' ? 'Replied' : l.good_fit ? 'Good fit' : l.status === 'new' ? 'Not contacted' : 'Messaged, no reply'].filter(Boolean).join(' · '))}</small></span>
            <span class="score-mini">${l.score ?? '–'}</span></label>`).join('')}</div>` : ''}
      </section>`;
    }).join('') : '<div class="empty">No Prayagraj leads with an address are waiting for a visit.</div>'}
    ${picked.length ? `<div class="action-bar plan-bar">
      <label class="field inline">Visit on<select id="v-date">${dates.map((d) => `<option value="${d}" ${st.date === d ? 'selected' : ''}>${esc(dayName(d))}</option>`).join('')}</select></label>
      <button class="btn btn-primary" data-plan>${icon('check')}Plan ${picked.length} visit${picked.length === 1 ? '' : 's'}</button></div>` : ''}`;

  view.innerHTML = `${pageHeader('Visits', { sub: 'Prayagraj · meet them in person' })}
    <div class="segmented" role="tablist" aria-label="Visits">
      <button role="tab" aria-selected="${st.tab === 'week'}" data-tab="week">This week</button>
      <button role="tab" aria-selected="${st.tab === 'plan'}" data-tab="plan">Plan visits</button>
    </div>
    ${st.tab === 'plan' ? planTab : weekTab}`;

  view.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { st.tab = b.dataset.tab; ctx.rerender(); }; });
  view.querySelectorAll('[data-biz]').forEach((b) => { b.onclick = () => { st.biz = b.dataset.biz; ctx.rerender(); }; });
  view.querySelectorAll('[data-area]').forEach((b) => { b.onclick = () => { st.open = st.open === b.dataset.area ? '' : b.dataset.area; ctx.rerender(); }; });
  view.querySelectorAll('[data-pick]').forEach((c) => { c.onchange = () => { st.pick[c.dataset.pick] = c.checked; ctx.rerender(); }; });
  const ds = view.querySelector('#v-date'); if (ds) ds.onchange = () => { st.date = ds.value; };
  const pl = view.querySelector('[data-plan]');
  if (pl) pl.onclick = async () => {
    pl.disabled = true;
    try {
      const n = await rpc('plan_visits', { p_ids: picked, p_date: st.date });
      st.pick = {}; st.tab = 'week';
      toast(`${n} visit${n === 1 ? '' : 's'} planned for ${dayName(st.date).toLowerCase()}`);
      ctx.rerender();
    } catch (e) { toast(e.message); pl.disabled = false; }
  };
  view.querySelectorAll('[data-drop]').forEach((b) => {
    b.onclick = async () => { try { await rpc('drop_visit', { p_id: Number(b.dataset.drop) }); toast('Removed from visits'); ctx.rerender(); } catch (e) { toast(e.message); } };
  });
  view.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => logVisit(ctx, planned.find((v) => String(v.id) === b.dataset.log)); });
  const pr = view.querySelector('[data-print]');
  if (pr) pr.onclick = () => printSheets(todays, cfg);
}

const OUT_LABEL = { meet: 'Interested', cb: 'Call back', prop: 'Wants details', won: 'Won', no: 'Not interested', na: 'Not there', closed: 'Closed or moved' };
const VISIT_OPTS = [
  ['meet', 'Met them, interested', 'Moves to Talking', 'ok'],
  ['prop', 'Wants details or rates', 'Proposal stage, nudge in 2 days', ''],
  ['cb', 'Come back or call later', 'Pick a time', ''],
  ['won', 'Said yes', 'Moves to Won', 'ok'],
  ['na', 'Owner not there', 'Planned again for next week', ''],
  ['no', 'Not interested', 'Moves to Lost', 'bad'],
  ['closed', 'Closed or moved', 'Removed from your leads', 'bad'],
];

function logVisit(ctx, v) {
  if (!v) return;
  const dlg = document.getElementById('confirm');
  dlg.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div>
    <h2 class="sheet-title">How did the visit to ${esc(v.name)} go?</h2>
    <div class="ra-list">${VISIT_OPTS.map(([k, t, s, tone]) => `<button class="ra-opt ${tone}" data-k="${k}"><span class="ra-dot" aria-hidden="true"></span><span class="set-text"><strong>${esc(t)}</strong><small>${esc(s)}</small></span></button>`).join('')}</div>
    <label class="field">Note <small class="muted">(optional)</small><input id="vn" placeholder="e.g. Met Dr Gupta, wants Instagram help"></label>
    <div class="sheet-actions"><button class="btn btn-ghost" data-no>Cancel</button></div>`;
  dlg.querySelector('[data-no]').onclick = () => dlg.close();
  dlg.oncancel = (e) => { e.preventDefault(); dlg.close(); };
  dlg.querySelectorAll('[data-k]').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.k, note = dlg.querySelector('#vn').value;
      let at = null;
      dlg.close();
      if (k === 'cb') { at = await pickTime(`Follow up with ${v.name} when?`); if (!at) return; }
      try {
        await rpc('log_visit', { p: { id: v.id, outcome: k, note, at } });
        if (k === 'na') await rpc('plan_visits', { p_ids: [v.lead_id], p_date: addDays(istToday(), 7) });
        toast(k === 'na' ? 'Planned again for next week' : `Saved: ${OUT_LABEL[k]}`);
        ctx.rerender();
      } catch (e) { toast(e.message); }
    };
  });
  dlg.showModal();
}

/* ---------- one-page leave-behinds, printed from the phone or laptop ---------- */
async function printSheets(stops, cfg) {
  if (!stops.length) return;
  toast('Preparing pages…');
  const ids = stops.map((s) => s.lead_id).join(',');
  const leads = await rest(`v_leads?id=in.(${ids})&select=*`);
  const byId = Object.fromEntries(leads.map((l) => [l.id, l]));
  const pages = stops.map((s) => sheet(byId[s.lead_id] || s, cfg)).join('');
  let area = document.getElementById('print-area');
  if (!area) { area = document.createElement('div'); area.id = 'print-area'; document.body.appendChild(area); }
  area.innerHTML = pages;
  document.body.classList.add('printing');
  const imgs = [...area.querySelectorAll('img')];
  await Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; }))));
  setTimeout(() => {
    window.print();
    setTimeout(() => { document.body.classList.remove('printing'); area.innerHTML = ''; }, 600);
  }, 150);
}

function sheet(l, cfg) {
  const kind = outreachBrand(l);
  const b = cfg[kind];
  const look = BRANDS[kind];
  const date = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const services = (b.services || []).slice(0, 4).map(parseService);
  let body;
  if (kind === 'studio') {
    const a = buildAudit(l, cfg);
    body = `<h2>A free online check for ${esc(a.name)}</h2>
      <p class="ps-lead">We looked at how ${esc(a.name)} shows up when people search online in ${esc(l.city || 'Prayagraj')}. Here is what we found, and how to fix it.</p>
      ${a.findings.length ? `<ol class="ps-find">${a.findings.slice(0, 3).map((f) => `<li><strong>${esc(f.title)}</strong><span>${esc(f.detail)}</span><em>Fix: ${esc(f.fix)}</em></li>`).join('')}</ol>`
        : '<p>Your basics look good. We can help you get more enquiries from Instagram and Google.</p>'}
      ${a.positives?.length ? `<p class="ps-good"><b>Already good:</b> ${esc(a.positives.slice(0, 3).join(', '))}</p>` : ''}`;
  } else {
    body = `<h2>Printing for ${esc(l.name)}</h2>
      <p class="ps-lead">Bulk printing for businesses like yours, from Prayagraj, with a proof on WhatsApp before anything is printed.</p>
      <p class="ps-items"><b>What we usually print for you:</b> ${esc(printItems(l))}.</p>`;
  }
  return `<section class="ps-page" style="--brand:${look.primary};--dark:${look.dark};--soft:${look.soft}">
    <header class="ps-head"><img src="${look.logo}" alt=""><div><b>${esc(b.name)}</b><span>${esc(b.tagline || '')}</span></div><small>${esc(date)}</small></header>
    ${body}
    <h3>What we do</h3>
    <ul class="ps-svc">${services.map((x) => `<li><b>${esc(x.title)}</b>${x.text ? `<span>${esc(x.text)}</span>` : ''}</li>`).join('')}</ul>
    ${b.starter?.name ? `<div class="ps-offer"><b>${esc(b.starter.name)}</b><span>${esc(b.starter.includes.charAt(0).toUpperCase() + b.starter.includes.slice(1))}</span></div>` : ''}
    <footer class="ps-foot"><b>${esc(cfg.sender)}</b><span>${esc([b.whatsapp && 'WhatsApp ' + b.whatsapp, b.email, b.handle].filter(Boolean).join('  ·  '))}</span></footer>
  </section>`;
}
