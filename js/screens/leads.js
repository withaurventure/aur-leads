// Leads: smart views, one filter sheet, saved views, detailed or compact cards,
// select several at once, and Sort mode (one lead at a time). Loads 40 at a time.
import { rest, rpc, q, enc } from '../api.js';
import { esc, icon, num, brandTags, loading, emptyBox, toast } from '../ui.js';
import { openQuickAdd } from '../quickadd.js';
import { pitchConfig } from '../brands.js';
import { outreachBrand } from '../outreach.js';
import { markFit, chooseNotFit, whyBadge, badgeHtml, hookFor, reachIcons, scoreRing } from '../sorting.js';

const PAGE = 40;
export const LEAD_COLS = 'id,name,category,city,tier,score,score_reason,brand,segment,kind,status,phone,whatsapp,email,website,website_ok,site_audit,instagram,facebook,x_handle,telegram,linkedin,rating,review_count,enrich_status,no_website,has_mobile,chain_reason,later_reason,good_fit_at,not_fit_reason,site_problem,hiring_jobs,first_seen_at,next_followup_at';

export const VIEWS = [
  ['all', 'To work on'], ['ready', 'Ready to call'], ['good', 'Good fits'], ['site', 'Website problems'],
  ['noig', 'No Instagram'], ['new', 'New this week'], ['hiring', 'Hiring now'], ['later', 'Future prospects'], ['notfit', 'Not a fit'],
];
const WEB = [['none', 'No website'], ['Site down', 'Site down'], ['Not secure', 'Not secure'], ['Out of date', 'Out of date'], ['Not mobile friendly', 'Not mobile friendly'], ['Slow site', 'Slow site']];
const REACH = [['wa', 'WhatsApp'], ['email', 'Email'], ['ig', 'Instagram'], ['phone', 'Any phone']];
const BUSINESS = [['studio', 'AUR Studio'], ['printing', 'AUR Printing'], ['web3', 'Web3']];
const SORTS = [['best', 'Best match first'], ['score', 'Highest score'], ['newest', 'Newest'], ['name', 'Name A–Z']];

export const blankFilters = () => ({ view: 'all', q: '', sort: 'best', business: [], types: [], cities: [], reach: [], web: [], week: false, minScore: 0, showChains: false, everything: false });

// make old saved state (v13 filters) fit the new shape
export function normalizeFilters(f) {
  const b = blankFilters();
  for (const k of Object.keys(b)) if (f[k] === undefined || (Array.isArray(b[k]) && !Array.isArray(f[k]))) f[k] = b[k];
  if (!VIEWS.some(([v]) => v === f.view)) f.view = 'all';
  return f;
}
export const filterCount = (f) => f.business.length + f.types.length + f.cities.length + f.reach.length + f.web.length + (f.week ? 1 : 0) + (f.minScore ? 1 : 0) + (f.showChains ? 1 : 0) + (f.everything ? 1 : 0);

const inList = (vals) => `(${vals.map((v) => q(v)).join(',')})`;

export function buildQuery(f, offset = 0, limit = PAGE, cols = LEAD_COLS) {
  const p = [`select=${cols}`, 'kind=eq.prospect'];
  const and = [];
  const v = f.view;
  if (!f.everything) {
    if (!f.showChains) p.push('chain=is.false');
    if (v !== 'notfit') p.push('reachable=is.true', 'status=eq.new', 'not_fit_reason=is.null');
    if (v === 'later') p.push('later_reason=not.is.null');
    else if (v !== 'notfit') p.push('later_reason=is.null');
  }
  if (v === 'notfit') p.push('not_fit_reason=not.is.null');
  if (v === 'ready') p.push('has_mobile=is.true', 'score=gte.6');
  if (v === 'good') p.push('good_fit_at=not.is.null');
  if (v === 'site') { p.push('brand=in.(studio,both)'); and.push('or(site_problem.not.is.null,no_website.is.true)'); }
  if (v === 'noig') p.push('brand=in.(studio,both)', 'instagram=is.null', 'enrich_status=not.is.null');
  if (v === 'new' || f.week) p.push(`first_seen_at=gte.${enc(new Date(Date.now() - 7 * 864e5).toISOString())}`);
  if (v === 'hiring') p.push('hiring_jobs=gt.0');
  if (f.skipGood) p.push('good_fit_at=is.null');      // Sort mode: leads you already called a good fit are done

  if (f.business.length) {
    const ors = f.business.map((b) => ({ studio: 'brand.in.(studio,both)', printing: 'brand.in.(printing,both)', web3: 'segment.eq.web3' }[b]));
    and.push(`or(${ors.join(',')})`);
  }
  if (f.types.length) p.push(`category=in.${enc(inList(f.types))}`);
  if (f.cities.length) p.push(`city=in.${enc(inList(f.cities))}`);
  if (f.reach.length) {
    const ors = f.reach.map((r) => ({ wa: 'has_mobile.is.true', email: 'email.not.is.null', ig: 'instagram.not.is.null', phone: 'phone.not.is.null' }[r]));
    and.push(`or(${ors.join(',')})`);
  }
  if (f.web.length) {
    const ors = f.web.map((w) => (w === 'none' ? 'no_website.is.true' : `site_problem.eq.${q(w)}`));
    and.push(`or(${ors.join(',')})`);
  }
  if (f.minScore) p.push(`score=gte.${f.minScore}`);
  const text = (f.q || '').trim();
  if (text) {
    const s = q(`*${text}*`);
    and.push(`or(name.ilike.${s},category.ilike.${s},phone.ilike.${s},email.ilike.${s},city.ilike.${s},x_handle.ilike.${s},telegram.ilike.${s})`);
  }
  if (and.length) p.push(`and=(${enc(and.join(','))})`);
  const order = {
    best: v === 'good' ? 'good_fit_at.desc' : 'tier.asc.nullslast,score.desc.nullslast,first_seen_at.desc',
    score: 'score.desc.nullslast,tier.asc.nullslast,first_seen_at.desc',
    newest: 'first_seen_at.desc', name: 'name.asc',
  }[f.sort] || 'tier.asc.nullslast,score.desc.nullslast';
  p.push(`order=${order}`, `limit=${limit}`, `offset=${offset}`);
  return 'v_leads?' + p.join('&');
}

// midnight today in India, as an ISO timestamp
export function istMidnight(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60000).toISOString();
}

let meta = null;   // cities, types, saved views (loaded once per app start)
export async function leadMeta(force = false) {
  if (meta && !force) return meta;
  const [cities, types, saved] = await Promise.all([
    rpc('lead_cities').catch(() => []),
    rpc('lead_categories', { p_brand: 'all' }).catch(() => []),
    rest('settings?key=eq.lead_views&select=value').then((r) => r?.[0]?.value || []).catch(() => []),
  ]);
  meta = { cities: cities || [], types: types || [], saved: Array.isArray(saved) ? saved : [] };
  return meta;
}
async function saveViews(list) {
  const rows = await rest('settings?key=eq.lead_views&select=key');
  if (rows.length) await rest('settings?key=eq.lead_views', { method: 'PATCH', body: { value: list } });
  else await rest('settings', { method: 'POST', body: { key: 'lead_views', value: list } });
  if (meta) meta.saved = list;
}

export async function renderLeads(ctx, _p, view, alive) {
  const f = normalizeFilters(ctx.state.leadFilters);
  const ui = ctx.state.leadUi || (ctx.state.leadUi = { compact: false });
  view.innerHTML = loading();
  const [m, counts, cfg] = await Promise.all([leadMeta(), rpc('lead_view_counts').catch(() => ({})), pitchConfig()]);
  if (!alive()) return;

  const selected = new Set();
  let selecting = false;
  let offset = 0;
  let rows = [];
  let total = 0;

  const viewCard = ([id, label]) => `<button class="view-card" aria-pressed="${f.view === id}" data-view="${id}">
      <b>${counts[id] == null ? '–' : num(counts[id])}</b><span>${esc(label)}</span></button>`;
  const savedCard = (s, i) => `<button class="view-card saved" data-saved="${i}"><b>${icon('pin', 'inline')}</b><span>${esc(s.name)}</span></button>`;
  const active = activeChips(f);

  view.innerHTML = `
    <header class="page-head plain leads-head">
      <div class="page-head-text"><h1>Leads</h1><small id="total">${num(counts.all || 0)} to work on now</small></div>
      <button class="icon-btn" data-sortmode aria-label="Sort mode: decide on leads one at a time">${icon('cards')}</button>
      <button class="icon-btn" data-select aria-label="Select several leads">${icon('checkbox')}</button>
      <button class="icon-btn" data-add aria-label="Add a lead">${icon('plus')}</button>
    </header>
    <div class="search-row">
      <form class="search" role="search" id="search-form">
        ${icon('search')}
        <label class="sr-only" for="q">Search leads</label>
        <input id="q" type="search" placeholder="Name, phone, area or type" value="${esc(f.q)}" enterkeyhint="search" autocomplete="off">
      </form>
      <button class="filter-btn ${filterCount(f) ? 'on' : ''}" data-filters aria-label="Filters${filterCount(f) ? `, ${filterCount(f)} on` : ''}">${icon('sliders')}${filterCount(f) ? `<span class="badge">${filterCount(f)}</span>` : ''}</button>
    </div>
    <h2 class="mini-title">Smart views</h2>
    <div class="view-cards" role="group" aria-label="Smart views">${VIEWS.map(viewCard).join('')}${m.saved.map(savedCard).join('')}</div>
    ${active.length ? `<div class="active-filters"><span class="muted small">Filters:</span>${active.map(([k, label]) => `<button class="af" data-unset="${esc(k)}" aria-label="Remove filter ${esc(label)}">${esc(label)}${icon('close')}</button>`).join('')}<button class="link-btn" data-clear>Clear</button></div>` : ''}
    <p class="vcount muted small" id="vcount"></p>
    <div class="list-head">
      <label class="select-wrap compact"><span class="sr-only">Sort</span>
        <select id="sort">${SORTS.map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="seg-mini" role="group" aria-label="Card size">
        <button aria-pressed="${!ui.compact}" data-size="detailed">Detailed</button>
        <button aria-pressed="${ui.compact}" data-size="compact">Compact</button>
      </div>
    </div>
    <div id="select-bar" class="select-head" hidden></div>
    <div id="rows" class="lead-cards">${loading()}</div>
    <div id="more"></div>
    <div id="bulk" class="bulk-bar" hidden></div>`;

  const card = (l) => {
    const brand = outreachBrand(l);
    const sel = selected.has(l.id);
    const pick = selecting ? `<label class="pick"><input type="checkbox" data-pick="${l.id}" ${sel ? 'checked' : ''}><span class="sr-only">Select ${esc(l.name)}</span></label>` : '';
    if (ui.compact) {
      return `<article class="lc compact ${sel ? 'sel' : ''}">${pick}
        <button class="lc-main" data-lead="${l.id}">${scoreRing(l.score, 38)}
          <span class="lc-text"><span class="lc-name"><strong>${esc(l.name)}</strong>${badgeHtml(whyBadge(l))}</span>
          <span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span></span></button></article>`;
    }
    return `<article class="lc ${sel ? 'sel' : ''}">${pick}
      <button class="lc-main" data-lead="${l.id}">${scoreRing(l.score)}
        <span class="lc-text"><span class="lc-name"><strong>${esc(l.name)}</strong>${badgeHtml(whyBadge(l))}</span>
          <span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
          ${f.view === 'notfit' ? `<span class="hook muted">${icon('ban', 'inline')}${esc(l.not_fit_reason || '')}</span>`
            : f.view === 'later' ? `<span class="hook muted">${icon('clock', 'inline')}${esc(l.later_reason || '')}</span>`
            : `<span class="hook">${icon(brand === 'printing' ? 'file' : 'audit', 'inline')}${esc(hookFor(l, cfg))}</span>`}</span>
      </button>
      <div class="lc-foot">${reachIcons(l)}${brandTags(l.brand)}
        ${selecting ? '' : f.view === 'notfit' ? `<button class="btn btn-small btn-ghost" data-undo="${l.id}">${icon('undo')}Undo</button>`
          : f.view === 'later' ? `<button class="btn btn-small btn-outline" data-now="${l.id}">Work on it now</button>`
          : `<button class="btn btn-small btn-primary" data-send="${l.id}">${icon('share')}${brand === 'studio' ? 'Audit + offer' : 'Send offer'}</button>`}
      </div></article>`;
  };

  function drawRows() {
    const box = view.querySelector('#rows');
    box.innerHTML = rows.length ? rows.map(card).join('') : emptyBox(f.view === 'all' && !filterCount(f) && !f.q ? 'Nothing to work on right now. The agent keeps looking.' : 'No leads match. Try another view or remove a filter.');
    box.querySelectorAll('[data-lead]').forEach((el) => {
      el.onclick = () => {
        if (selecting) { toggle(el.dataset.lead); return; }
        ctx.state.leadList = rows.map((r) => r.id);
        ctx.go('lead', { id: el.dataset.lead });
      };
    });
    box.querySelectorAll('[data-pick]').forEach((c) => { c.onchange = () => toggle(c.dataset.pick); });
    box.querySelectorAll('[data-send]').forEach((b) => { b.onclick = () => ctx.go('outreach', { id: b.dataset.send }); });
    box.querySelectorAll('[data-undo]').forEach((b) => { b.onclick = () => act([b.dataset.undo], 'reset', null, 'Back on your list'); });
    box.querySelectorAll('[data-now]').forEach((b) => { b.onclick = () => act([b.dataset.now], 'now', null, 'Moved to your list'); });
  }

  async function load(append = false) {
    const res = await rest(buildQuery(f, offset), { count: true });
    if (!alive()) return;
    rows = append ? rows.concat(res.rows) : res.rows;
    total = res.total;
    const label = VIEWS.find(([v]) => v === f.view)?.[1] || '';
    view.querySelector('#vcount').textContent = `${num(total)} ${total === 1 ? 'lead' : 'leads'} in ${label.toLowerCase()}`;
    drawRows();
    const more = view.querySelector('#more');
    more.innerHTML = rows.length < total ? `<button class="btn btn-ghost btn-block" data-more>Show more (${num(total - rows.length)} left)</button>` : '';
    const mb = more.querySelector('[data-more]');
    if (mb) mb.onclick = async () => { mb.disabled = true; mb.textContent = 'Loading…'; offset += PAGE; await load(true); };
  }

  /* ---------- select several ---------- */
  function toggle(id) {
    if (selected.has(id)) selected.delete(id); else selected.add(id);
    drawRows(); drawBulk();
  }
  function drawBulk() {
    const head = view.querySelector('#select-bar');
    const bar = view.querySelector('#bulk');
    head.hidden = bar.hidden = !selecting;
    document.body.classList.toggle('bulk-open', selecting);
    if (!selecting) return;
    const n = selected.size;
    head.innerHTML = `<strong>${n} selected</strong>
      <button class="btn btn-small btn-ghost" data-all>${n && n === rows.length ? 'Select none' : `Select all ${rows.length}`}</button>
      <button class="btn btn-small btn-outline" data-done>Done</button>`;
    bar.innerHTML = `
      <button class="btn btn-primary btn-block" data-b="good" ${n ? '' : 'disabled'}>${icon('check')}Add ${n || ''} to today's queue</button>
      <div class="three">
        <button class="btn btn-ghost" data-b="later" ${n ? '' : 'disabled'}>${icon('clock')}Later</button>
        <button class="btn btn-ghost" data-b="not" ${n ? '' : 'disabled'}>${icon('ban')}Not a fit</button>
        <button class="btn btn-ghost" data-b="csv" ${n ? '' : 'disabled'}>${icon('download')}CSV</button>
      </div>`;
    head.querySelector('[data-done]').onclick = () => { selecting = false; selected.clear(); drawRows(); drawBulk(); };
    head.querySelector('[data-all]').onclick = () => {
      if (selected.size === rows.length) selected.clear(); else rows.forEach((r) => selected.add(r.id));
      drawRows(); drawBulk();
    };
    bar.querySelectorAll('[data-b]').forEach((b) => {
      b.onclick = async () => {
        const ids = [...selected];
        const k = b.dataset.b;
        if (k === 'csv') { downloadCsv(rows.filter((r) => selected.has(r.id)), 'aur-leads-selected'); return; }
        let reason = null;
        if (k === 'not') { reason = await chooseNotFit(ids.length); if (!reason) return; }
        await act(ids, k, reason, { good: `${ids.length} added to today's queue on Home`, later: `${ids.length} saved for later`, not: `${ids.length} marked not a fit` }[k]);
      };
    });
  }
  async function act(ids, fit, reason, msg) {
    try {
      await markFit(ids, fit, reason);
      toast(msg);
      selecting = false; selected.clear(); document.body.classList.remove('bulk-open');
      ctx.rerender();
    } catch (e) { toast('Could not save: ' + e.message); }
  }

  /* ---------- controls ---------- */
  const reload = () => { offset = 0; ctx.rerender(); };
  view.querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => { f.view = b.dataset.view; if (f.view === 'good') f.sort = 'best'; reload(); }; });
  view.querySelectorAll('[data-saved]').forEach((b) => {
    b.onclick = () => { const s = m.saved[Number(b.dataset.saved)]; if (s) { Object.assign(f, blankFilters(), s.f, { q: '' }); reload(); } };
  });
  view.querySelectorAll('[data-unset]').forEach((b) => { b.onclick = () => { unsetFilter(f, b.dataset.unset); reload(); }; });
  const clr = view.querySelector('[data-clear]');
  if (clr) clr.onclick = () => { Object.assign(f, blankFilters(), { view: f.view, sort: f.sort }); reload(); };
  view.querySelector('#sort').onchange = (e) => { f.sort = e.target.value; reload(); };
  view.querySelectorAll('[data-size]').forEach((b) => { b.onclick = () => { ui.compact = b.dataset.size === 'compact'; ctx.rerender(); }; });
  view.querySelector('[data-add]').onclick = () => openQuickAdd(ctx);
  view.querySelector('[data-filters]').onclick = async () => { if (await openFilters(f, m)) reload(); };
  view.querySelector('[data-sortmode]').onclick = () => ctx.go('sortmode');
  view.querySelector('[data-select]').onclick = () => { selecting = !selecting; selected.clear(); drawRows(); drawBulk(); };
  const qi = view.querySelector('#q');
  let t;
  qi.oninput = () => { clearTimeout(t); t = setTimeout(() => { f.q = qi.value; offset = 0; load(); }, 400); };
  view.querySelector('#search-form').onsubmit = (e) => { e.preventDefault(); f.q = qi.value; qi.blur(); offset = 0; load(); };

  await load();
}

/* ---------- the filters that are on, as removable chips ---------- */
function activeChips(f) {
  const out = [];
  f.business.forEach((b) => out.push([`business:${b}`, BUSINESS.find((x) => x[0] === b)?.[1] || b]));
  if (f.types.length) out.push(['types', f.types.length > 2 ? `${f.types.length} types` : f.types.join(', ')]);
  if (f.cities.length) out.push(['cities', f.cities.length > 2 ? `${f.cities.length} cities` : f.cities.join(', ')]);
  if (f.reach.length) out.push(['reach', 'Has ' + f.reach.map((r) => REACH.find((x) => x[0] === r)?.[1]).join(' or ')]);
  if (f.web.length) out.push(['web', f.web.map((w) => WEB.find((x) => x[0] === w)?.[1] || w).join(', ')]);
  if (f.week) out.push(['week', 'Added this week']);
  if (f.minScore) out.push(['minScore', `Score ${f.minScore}+`]);
  if (f.showChains) out.push(['showChains', 'Chains shown']);
  if (f.everything) out.push(['everything', 'Everything (also contacted)']);
  return out;
}
function unsetFilter(f, key) {
  const [k, v] = key.split(':');
  if (k === 'business') f.business = f.business.filter((b) => b !== v);
  else if (Array.isArray(f[k])) f[k] = [];
  else if (k === 'minScore') f.minScore = 0;
  else f[k] = false;
}

/* ---------- the filter sheet ---------- */
export function openFilters(f, m) {
  const d = document.getElementById('filters');
  const w = JSON.parse(JSON.stringify(f));        // working copy; applied on "Show"
  let showAllTypes = false;
  let countTimer;

  const chip = (group, value, label, count) => `<button type="button" class="chip" aria-pressed="${w[group].includes(value)}" data-g="${group}" data-v="${esc(value)}">${esc(label)}${count != null ? ` <span class="chip-n">${num(count)}</span>` : ''}</button>`;
  const flag = (key, label, sub) => `<label class="switch-row"><span><span>${esc(label)}</span><small class="muted">${esc(sub)}</small></span><input type="checkbox" role="switch" data-flag="${key}" ${w[key] ? 'checked' : ''}></label>`;

  function draw() {
    const types = showAllTypes ? m.types : m.types.slice(0, 12);
    d.innerHTML = `
      <div class="sheet-handle" aria-hidden="true"></div>
      <div class="fs-head"><h2 class="sheet-title">Filters</h2>
        <button type="button" class="link-btn" data-reset>Reset</button>
        <button type="button" class="icon-btn" data-x aria-label="Close">${icon('close')}</button></div>
      <div class="fs-body">
        <fieldset><legend>Business</legend><div class="chips wrap">${BUSINESS.map(([v, l]) => chip('business', v, l)).join('')}</div></fieldset>
        <fieldset><legend>Type of business <small class="muted">pick any</small></legend><div class="chips wrap">
          ${types.map((c) => chip('types', c.category, c.category, c.leads)).join('')}
          ${m.types.length > 12 ? `<button type="button" class="chip" data-more-types>${showAllTypes ? 'Fewer' : `All ${m.types.length} types`}</button>` : ''}</div></fieldset>
        <fieldset><legend>City</legend><div class="chips wrap">${m.cities.map((c) => chip('cities', c.city, c.city, c.leads)).join('')}</div></fieldset>
        <fieldset><legend>Can reach on <small class="muted">any of these</small></legend><div class="chips wrap">${REACH.map(([v, l]) => chip('reach', v, l)).join('')}</div></fieldset>
        <fieldset><legend>Website <small class="muted">their problem is your pitch</small></legend><div class="chips wrap">${WEB.map(([v, l]) => chip('web', v, l)).join('')}</div></fieldset>
        <fieldset><legend>Minimum score <output class="score-out">${w.minScore ? w.minScore + '+' : 'any'}</output></legend>
          <label class="sr-only" for="fs-score">Minimum score</label>
          <input id="fs-score" type="range" min="0" max="10" step="1" value="${w.minScore}">
          <div class="range-ends"><span>0 · show all</span><span>10 · only the best</span></div></fieldset>
        <div class="card flat">
          ${flag('week', 'Added this week', 'Only leads found in the last 7 days')}
          ${flag('showChains', 'Show chains and franchises', 'Apollo, Dr Lal and other big brands are hidden by default')}
          ${flag('everything', 'Include contacted and unreachable leads', 'Everything in the database, not only leads to work on')}
        </div>
        ${m.saved.length ? `<fieldset><legend>Saved views</legend>${m.saved.map((s, i) => `<div class="saved-row"><span>${esc(s.name)}</span><button type="button" class="icon-btn" data-del-view="${i}" aria-label="Delete saved view ${esc(s.name)}">${icon('close')}</button></div>`).join('')}</fieldset>` : ''}
      </div>
      <div class="fs-foot">
        <button type="button" class="btn btn-outline" data-save-view>${icon('pin')}Save as view</button>
        <button type="button" class="btn btn-primary" data-apply>Show leads</button>
      </div>`;
    bind();
    liveCount();
  }

  function liveCount() {
    clearTimeout(countTimer);
    countTimer = setTimeout(async () => {
      try {
        const { total } = await rest(buildQuery(w, 0, 1, 'id'), { count: true });
        const b = d.querySelector('[data-apply]'); if (b) b.textContent = `Show ${num(total)} lead${total === 1 ? '' : 's'}`;
      } catch { /* keep the plain label */ }
    }, 250);
  }

  let resolve;
  function bind() {
    d.querySelectorAll('[data-g]').forEach((b) => {
      b.onclick = () => {
        const g = b.dataset.g, v = b.dataset.v;
        w[g] = w[g].includes(v) ? w[g].filter((x) => x !== v) : [...w[g], v];
        b.setAttribute('aria-pressed', String(w[g].includes(v)));
        liveCount();
      };
    });
    const mt = d.querySelector('[data-more-types]');
    if (mt) mt.onclick = () => { showAllTypes = !showAllTypes; draw(); };
    const sc = d.querySelector('#fs-score');
    sc.oninput = () => { w.minScore = Number(sc.value); d.querySelector('.score-out').textContent = w.minScore ? w.minScore + '+' : 'any'; liveCount(); };
    d.querySelectorAll('[data-flag]').forEach((c) => { c.onchange = () => { w[c.dataset.flag] = c.checked; liveCount(); }; });
    d.querySelector('[data-reset]').onclick = () => { Object.assign(w, blankFilters(), { view: w.view, sort: w.sort, q: w.q }); draw(); };
    d.querySelector('[data-x]').onclick = () => finish(false);
    d.querySelector('[data-apply]').onclick = () => { Object.assign(f, w); finish(true); };
    d.querySelectorAll('[data-del-view]').forEach((b) => {
      b.onclick = async () => {
        const list = m.saved.filter((_, i) => i !== Number(b.dataset.delView));
        try { await saveViews(list); toast('Saved view deleted'); draw(); } catch (e) { toast(e.message); }
      };
    });
    d.querySelector('[data-save-view]').onclick = () => {
      const foot = d.querySelector('.fs-foot');
      foot.innerHTML = `<form class="name-view" data-name-form>
          <label class="sr-only" for="fs-name">Name for this view</label>
          <input id="fs-name" maxlength="40" placeholder="e.g. Dental · Prayagraj" required>
          <button class="btn btn-primary" type="submit">Save</button></form>`;
      const input = foot.querySelector('#fs-name'); input.focus();
      foot.querySelector('[data-name-form]').onsubmit = async (e) => {
        e.preventDefault();
        const name = input.value.trim(); if (!name) return;
        const { q: _q, ...keep } = w;
        try { await saveViews([...m.saved.filter((s) => s.name !== name), { name, f: keep }]); toast('View saved. It shows next to the smart views.'); Object.assign(f, w); finish(true); }
        catch (err) { toast('Could not save: ' + err.message); }
      };
    };
  }
  function finish(v) { clearTimeout(countTimer); d.close(); resolve(v); }

  return new Promise((r) => {
    resolve = r;
    d.oncancel = (e) => { e.preventDefault(); finish(false); };
    draw();
    d.showModal();
  });
}

/* ---------- CSV export ---------- */
export function downloadCsv(list, name) {
  const cols = ['name', 'category', 'city', 'score', 'phone', 'whatsapp', 'email', 'website', 'instagram', 'status', 'brand', 'site_problem', 'not_fit_reason', 'later_reason'];
  const cell = (v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(','), ...list.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`${list.length} lead${list.length === 1 ? '' : 's'} exported`);
}
