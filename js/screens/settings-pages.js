// Settings pages: Outreach & offers · Brands & pitch · Where and what to look for · Data & display
import { rpc, rest } from '../api.js';
import { esc, icon, num, toast, loading, pageHeader, confirmBox } from '../ui.js';
import { pitchConfig, savePitchConfig } from '../brands.js';
import { store } from '../store.js';
import { buildQuery, blankFilters, downloadCsv } from './leads.js';
import { hourLabel } from './settings.js';

const DAY_CHOICES = [1, 2, 3, 5, 7, 10, 14];

/* ---------- Outreach & offers ---------- */
export async function renderSetOutreach(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Outreach & offers') + loading();
  const cfg = structuredClone(await pitchConfig(true));
  if (!alive()) return;
  const o = { daily_email_cap: 40, send_hours_ist: [9, 19], skip_sundays: true, ...cfg.outreach };
  const st = { goal: cfg.dailyGoal, days: [...(cfg.followupDays || [])], from: o.send_hours_ist[0], to: o.send_hours_ist[1], brand: 'studio', dirty: false };
  const hourOpts = (sel, min, max) => Array.from({ length: max - min + 1 }, (_, i) => min + i).map((h) => `<option value="${h}" ${h === sel ? 'selected' : ''}>${hourLabel(h)}</option>`).join('');

  function followText() {
    const d = [...st.days].sort((a, b) => a - b);
    if (!d.length) return 'No follow-ups: a lead moves to No reply 4 days after the first message.';
    return `${d.length} follow-up${d.length === 1 ? '' : 's'}: day ${d.join(', day ')}, then the lead moves to No reply. Any reply stops them at once.`;
  }
  function preview() {
    const b = cfg[st.brand];
    const n = (view.querySelector('#of-name')?.value ?? b.starter?.name ?? '').trim();
    const inc = (view.querySelector('#of-inc')?.value ?? b.starter?.includes ?? '').trim();
    if (!n) return 'No starter offer: first messages will not mention one.';
    return st.brand === 'studio' ? `To start small, our ${n} covers ${inc}.` : `For your first order: ${inc}.`;
  }

  function draw() {
    const b = cfg[st.brand];
    view.innerHTML = `
      ${pageHeader('Outreach & offers')}
      <section class="card">
        <h2>Daily rhythm</h2>
        <div class="stepper-row"><span><strong>Daily goal</strong><small class="muted">New businesses to message each day</small></span>
          <div class="stepper"><button type="button" data-goal="-1" aria-label="Lower the goal">−</button><output id="goal">${st.goal}</output><button type="button" data-goal="1" aria-label="Raise the goal">+</button></div></div>
        <div class="two"><label class="field">Send emails from<select id="h-from">${hourOpts(st.from, 6, 14)}</select></label>
          <label class="field">until<select id="h-to">${hourOpts(st.to, 12, 22)}</select></label></div>
        <label class="switch-row"><span><span>Skip Sundays</span><small class="muted">No emails or follow-ups go out on Sundays</small></span><input type="checkbox" role="switch" id="skip-sun" ${o.skip_sundays ? 'checked' : ''}></label>
      </section>
      <section class="card">
        <h2>Follow-ups <small class="muted">pick up to 3 days</small></h2>
        <div class="chips wrap">${[...new Set([...DAY_CHOICES, ...st.days])].sort((a, b) => a - b).map((d) => `<button type="button" class="chip" aria-pressed="${st.days.includes(d)}" data-day="${d}">Day ${d}</button>`).join('')}</div>
        <p class="note-box" id="fu-text">${esc(followText())}</p>
      </section>
      <section class="card">
        <div class="o-head"><h2>Starter offers</h2><small class="muted">No prices shown</small></div>
        <div class="segmented" role="tablist" aria-label="Brand">
          <button role="tab" aria-selected="${st.brand === 'studio'}" data-brand="studio">AUR Studio</button>
          <button role="tab" aria-selected="${st.brand === 'printing'}" data-brand="printing">AUR Printing</button></div>
        <label class="field">Offer name<input id="of-name" value="${esc(b.starter?.name || '')}" placeholder="Leave empty to offer nothing"></label>
        <label class="field">What they get<textarea id="of-inc" rows="3">${esc(b.starter?.includes || '')}</textarea></label>
        <div class="preview-box"><small>Preview in the first message</small><p id="of-prev">${esc(preview())}</p></div>
      </section>
      <section class="card">
        <h2>Sending</h2>
        <div class="stepper-row"><span><strong>Safety cap</strong><small class="muted">Most emails a day, so Gmail stays happy</small></span>
          <input id="cap" class="num-in" type="number" inputmode="numeric" min="1" max="80" value="${esc(o.daily_email_cap)}"></div>
        <label class="switch-row"><span><span>Ask before every send</span><small class="muted">Show the confirm screen each time you tap Send</small></span><input type="checkbox" role="switch" id="confirm-send" ${cfg.confirmSend !== false ? 'checked' : ''}></label>
        <p class="muted small">Emails go from the Gmail account your script runs in. Change it in the Apps Script, not here.</p>
      </section>
      <div class="action-bar"><button class="btn btn-primary btn-block" data-save>Save changes</button></div>`;
    bind();
  }
  const keepOffer = () => {
    const n = view.querySelector('#of-name'), i = view.querySelector('#of-inc');
    if (n) cfg[st.brand].starter = { name: n.value.trim(), includes: i.value.trim() };
  };
  function bind() {
    view.querySelectorAll('[data-goal]').forEach((b) => { b.onclick = () => { st.goal = Math.max(1, Math.min(60, st.goal + Number(b.dataset.goal))); view.querySelector('#goal').textContent = st.goal; }; });
    view.querySelectorAll('[data-day]').forEach((b) => {
      b.onclick = () => {
        const d = Number(b.dataset.day);
        if (st.days.includes(d)) st.days = st.days.filter((x) => x !== d);
        else if (st.days.length >= 3) { toast('Pick at most 3 follow-up days'); return; } else st.days.push(d);
        b.setAttribute('aria-pressed', String(st.days.includes(d)));
        view.querySelector('#fu-text').textContent = followText();
      };
    });
    view.querySelectorAll('[data-brand]').forEach((b) => { b.onclick = () => { keepOffer(); st.brand = b.dataset.brand; readCommon(); draw(); }; });
    ['#of-name', '#of-inc'].forEach((s) => { view.querySelector(s).oninput = () => { view.querySelector('#of-prev').textContent = preview(); }; });
    view.querySelector('[data-save]').onclick = save;
  }
  function readCommon() {
    st.from = Number(view.querySelector('#h-from').value); st.to = Number(view.querySelector('#h-to').value);
    o.skip_sundays = view.querySelector('#skip-sun').checked;
    o.daily_email_cap = Number(view.querySelector('#cap').value) || 40;
    cfg.confirmSend = view.querySelector('#confirm-send').checked;
  }
  async function save() {
    keepOffer(); readCommon();
    if (st.to - st.from < 2) { toast('Leave at least 2 hours between the start and end of sending'); return; }
    const btn = view.querySelector('[data-save]'); btn.disabled = true; btn.textContent = 'Saving…';
    try {
      const saved = await rpc('save_outreach_settings', { p: { daily_email_cap: o.daily_email_cap, send_hours_ist: [st.from, st.to], followup_days: [...st.days].sort((a, b) => a - b), skip_sundays: o.skip_sundays } });
      await savePitchConfig({ ...cfg, dailyGoal: st.goal, followupDays: saved.followup_days, outreach: saved });
      toast('Saved. New messages use these settings.');
      ctx.back();
    } catch (e) { toast(e.message.replace(/^Server said: /, '')); btn.disabled = false; btn.textContent = 'Save changes'; }
  }
  draw();
}

/* ---------- Brands & pitch (the PDF and message details) ---------- */
export async function renderSetBrands(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Brands & pitch') + loading();
  const cfg = await pitchConfig(true);
  if (!alive()) return;
  const block = (key, title) => {
    const b = cfg[key];
    return `<section class="card">
      <h2>${esc(title)}</h2>
      <label class="field">Name on the PDF<input data-k="${key}.name" value="${esc(b.name)}"></label>
      <label class="field">Tagline<input data-k="${key}.tagline" value="${esc(b.tagline)}" placeholder="Optional"></label>
      <label class="field">WhatsApp<input data-k="${key}.whatsapp" type="tel" inputmode="tel" value="${esc(b.whatsapp)}"></label>
      <label class="field">Email<input data-k="${key}.email" type="email" inputmode="email" value="${esc(b.email)}" placeholder="${key === 'printing' ? 'Add when the printing email is ready' : ''}"></label>
      <label class="field">Social handle<input data-k="${key}.handle" value="${esc(b.handle)}" placeholder="Optional, e.g. @withaurstudio"></label>
      <label class="field">Services <small class="muted">one per line: Title | short description</small>
        <textarea data-k="${key}.services" rows="6">${esc(b.services.join('\n'))}</textarea></label>
    </section>`;
  };
  view.innerHTML = `${pageHeader('Brands & pitch', { sub: 'Shown in messages, audits and PDF pitches' })}
    <form id="pitch-form" novalidate>
      <section class="card"><h2>You</h2><label class="field">Your name on pitches<input data-k="sender" value="${esc(cfg.sender)}"></label></section>
      ${block('studio', 'AUR Studio')}
      ${block('printing', 'AUR Printing Studio')}
      <div class="action-bar"><button class="btn btn-primary btn-block" type="submit">Save</button></div>
    </form>`;
  view.querySelector('#pitch-form').onsubmit = async (e) => {
    e.preventDefault();
    const next = structuredClone(cfg);
    view.querySelectorAll('[data-k]').forEach((el) => {
      const [a, b] = el.dataset.k.split('.');
      const v = el.value.trim();
      if (!b) next[a] = v;
      else next[a][b] = b === 'services' ? v.split('\n').map((s) => s.trim()).filter(Boolean) : v;
    });
    if (!next.studio.services.length || !next.printing.services.length) { toast('Keep at least one service for each brand'); return; }
    try { await savePitchConfig(next); toast('Saved'); ctx.back(); } catch (err) { toast(err.message); }
  };
}

/* ---------- Where and what to look for ---------- */
const TIER = { 1: 'Prayagraj', 2: 'Lucknow, Varanasi, Kanpur', 3: 'Rest of UP', 4: 'Metros' };
const JOBS = [
  ['aur-collect', 'Lead search'], ['aur-enrich', 'Website reader'], ['aur-web3', 'Web3 jobs'], ['aur-outreach', 'Follow-up emails'],
  ['aur-morning', 'Morning summary'], ['aur-evening', 'Goal reminder and great leads'], ['aur-health', 'Health check'], ['aur-weekly-sweep', 'Duplicate check'],
];
function cronText(c) {
  if (!c) return 'not scheduled';
  const [m, h, , , dow] = c.split(' ');
  const ist = (hh, mm) => { const t = (Number(hh) * 60 + Number(mm) + 330) % 1440; const H = Math.floor(t / 60); return `${H % 12 || 12}:${String(t % 60).padStart(2, '0')} ${H < 12 ? 'am' : 'pm'}`; };
  if (/^\*\/\d+$/.test(m) && h === '*') return `every ${m.slice(2)} minutes`;
  if (m.includes(',') && h === '*') return `every ${60 / m.split(',').length} minutes`;
  if (/^\d+$/.test(m) && h === '*') return 'every hour';
  if (/^\d+$/.test(m) && /^\*\/\d+$/.test(h)) return `every ${h.slice(2)} hours`;
  if (/^\d+$/.test(m) && /^\d+$/.test(h)) return `${dow !== '*' ? 'weekly, ' : 'daily at '}${ist(h, m)}`;
  return c;
}

export async function renderSetFinding(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Where and what to look for') + loading();
  const [ov, sched] = await Promise.all([rpc('search_overview'), rpc('agent_schedule').catch(() => ({}))]);
  if (!alive()) return;
  const tab = ctx.state.findTab || 'where';
  const sw = (kind, value, on, label, sub) => `<label class="switch-row"><span><span>${esc(label)}</span><small class="muted">${esc(sub)}</small></span><input type="checkbox" role="switch" data-${kind}="${esc(value)}" ${on ? 'checked' : ''}></label>`;
  const byTier = {};
  (ov.cities || []).forEach((c) => { (byTier[c.tier] = byTier[c.tier] || []).push(c); });
  const sug = ov.suggestions || [];

  view.innerHTML = `${pageHeader('Where and what to look for', { sub: 'The agent searches these every 20 minutes' })}
    ${sug.length ? `<section class="card suggest">
      <h2>${icon('star', 'inline')}Suggestions from your sorting</h2>
      ${sug.map((s) => `<div class="sug-row"><span>You marked <strong>${num(s.marked)} ${esc(s.category)}</strong> leads as the wrong type.</span>
        <button class="btn btn-small btn-outline" data-stop="${esc(s.category)}">Stop searching</button></div>`).join('')}
    </section>` : ''}
    <div class="segmented" role="tablist" aria-label="Section">
      ${[['where', 'Cities'], ['what', 'Types of business'], ['when', 'Schedule']].map(([k, t]) => `<button role="tab" aria-selected="${tab === k}" data-tabf="${k}">${t}</button>`).join('')}</div>
    ${tab === 'where' ? Object.keys(byTier).sort().map((t) => `<section class="card"><h2>${esc(TIER[t] || 'Other')}</h2>
        ${byTier[t].map((c) => sw('city', c.city, c.active > 0, c.city, `${num(c.leads)} lead${c.leads === 1 ? '' : 's'} · ${c.active} of ${c.total} searches on`)).join('')}</section>`).join('')
      : tab === 'what' ? `<section class="card"><p class="muted small">Turn off a type you never want. Leads already found stay in the app; the agent just stops searching for more.</p>
        ${(ov.categories || []).map((c) => sw('cat', c.category, c.active > 0, c.category, `${c.brand === 'printing' ? 'Printing' : 'Studio'} · ${num(c.leads)} lead${c.leads === 1 ? '' : 's'}`)).join('')}</section>`
      : `<section class="card"><h2>When the agent works</h2><p class="muted small">Times are India time.</p>
        <ul class="sched">${JOBS.map(([k, label]) => `<li><span>${esc(label)}</span><strong>${esc(cronText(sched[k]))}</strong></li>`).join('')}</ul>
        <p class="muted small">Change the morning summary time in Alert settings, and sending hours in Outreach &amp; offers.</p></section>
        <section class="card"><h2>Scores</h2><p class="muted small">After you change cities or types, scores update by themselves as leads are re-checked. Re-score now to update every lead at once.</p>
        <button class="btn btn-outline btn-block" data-rescore>${icon('refresh')}Re-score all leads now</button></section>`}`;

  view.querySelectorAll('[data-tabf]').forEach((b) => { b.onclick = () => { ctx.state.findTab = b.dataset.tabf; ctx.rerender(); }; });
  const set = async (args, on, label) => {
    try { const n = await rpc('set_search_active', { ...args, p_active: on }); toast(`${label} ${on ? 'on' : 'off'} (${n} searches)`); }
    catch (e) { toast(e.message); ctx.rerender(); }
  };
  view.querySelectorAll('[data-city]').forEach((c) => { c.onchange = () => set({ p_city: c.dataset.city }, c.checked, c.dataset.city); });
  view.querySelectorAll('[data-cat]').forEach((c) => { c.onchange = () => set({ p_category: c.dataset.cat }, c.checked, c.dataset.cat); });
  view.querySelectorAll('[data-stop]').forEach((b) => {
    b.onclick = async () => {
      const ok = await confirmBox({ title: `Stop searching for ${b.dataset.stop}?`, text: 'Leads already found stay. You can turn it back on under Types of business.', ok: 'Stop searching' });
      if (!ok) return;
      await set({ p_category: b.dataset.stop }, false, b.dataset.stop); ctx.rerender();
    };
  });
  const rs = view.querySelector('[data-rescore]');
  if (rs) rs.onclick = async () => {
    rs.disabled = true;
    try { const n = await rpc('rescore_all'); toast(`${num(n)} leads re-scored`); } catch (e) { toast(e.message); } finally { rs.disabled = false; }
  };
}

/* ---------- Data & display ---------- */
export async function renderSetData(ctx, _p, view, alive) {
  const large = !!(await store.get('largeText'));
  if (!alive()) return;
  view.innerHTML = `${pageHeader('Data & display')}
    <section class="card">
      <h2>Export</h2>
      <p class="muted small">A CSV file opens in Excel or Google Sheets. Up to 5,000 leads.</p>
      <button class="btn btn-outline btn-block" data-export="work">${icon('download')}Leads to work on now</button>
      <button class="btn btn-ghost btn-block" data-export="all">${icon('download')}Every lead (also contacted)</button>
    </section>
    <section class="card">
      <h2>Display</h2>
      <label class="switch-row"><span><span>Larger text</span><small class="muted">Easier to read in daylight</small></span><input type="checkbox" role="switch" data-large ${large ? 'checked' : ''}></label>
    </section>`;
  view.querySelectorAll('[data-export]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const f = { ...blankFilters(), everything: b.dataset.export === 'all', sort: 'score' };
        const rows = await rest(buildQuery(f, 0, 5000));
        downloadCsv(rows, b.dataset.export === 'all' ? 'aur-leads-all' : 'aur-leads-to-work-on');
      } catch (e) { toast(e.message); }
      b.disabled = false;
    };
  });
  view.querySelector('[data-large]').onchange = async (e) => {
    await store.set('largeText', e.target.checked);
    document.documentElement.classList.toggle('large-text', e.target.checked);
  };
}
