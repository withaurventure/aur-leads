// Review: keep your lead list clean. The hub (list health and four queues), then
// possible duplicates (one pair at a time), strange leads, contact fixes, and rules learned from your sorting.
import { rest, rpc, enc } from '../api.js';
import { esc, icon, num, pageHeader, toast, timeAgo, loading, emptyBox, confirmBox } from '../ui.js';

/* ---------- hub ---------- */
export async function renderReview(ctx, _p, view, alive) {
  view.innerHTML = loading();
  const s = await rpc('review_summary');
  if (!alive()) return;
  const total = s.dupes + s.strange + s.contacts + s.rules;
  const q = [
    ['rv-dupes', 'merge', 'blue', 'Possible duplicates', 'Same address or map spot, different names. Merge or keep apart.', s.dupes],
    ['rv-strange', 'warn', 'red', 'Strange leads', 'ATMs, people’s names, wrong types, closed places.', s.strange],
    ['rv-contacts', 'phone', 'amber', 'Contact fixes', 'Bounced emails, landlines that are not on WhatsApp, dead websites.', s.contacts],
    ['rv-rules', 'star', 'green', 'Rules the app learned', 'From your "Not a fit" choices. Approve to hide similar leads.', s.rules],
  ];
  view.innerHTML = `
    <header class="page-head plain"><div class="page-head-text"><h1>Review</h1><small>Keep your lead list clean${total ? ` · about ${Math.max(1, Math.round(total / 8))} minute${Math.round(total / 8) > 1 ? 's' : ''} of work` : ''}</small></div></header>
    <section class="health-card">
      <span class="ring ring-${s.health >= 90 ? 'hot' : s.health >= 70 ? 'warm' : 'cool'}" style="--p:${s.health}%;--s:76px" role="img" aria-label="List health ${s.health} of 100"><b>${s.health}</b></span>
      <div><small>of 100</small><strong>List health: ${s.health >= 90 ? 'very good' : s.health >= 70 ? 'good' : 'needs a clean-up'}</strong>
        <p>${total ? `Clear the ${num(total)} item${total === 1 ? '' : 's'} below to raise it. Bad data is what wastes your messages.` : 'Nothing to review. Your list is clean.'}</p></div>
    </section>
    <div class="rv-queues">${q.map(([go, ic, tone, t, sub, n]) => `<button class="rv-q" data-go="${go}">
      <span class="u-ic ${tone}">${icon(ic)}</span><span class="set-text"><strong>${esc(t)}</strong><small>${esc(sub)}</small></span>
      <span class="rv-n ${n && tone === 'red' ? 'hot' : ''}">${num(n)}</span>${icon('right', 'chev')}</button>`).join('')}</div>
    <h2 class="mini-title">Done for you this week</h2>
    <div class="mini-kpis three-up">
      <div class="mini-kpi"><b>${num(s.auto_merged)}</b><span>exact duplicates merged</span></div>
      <div class="mini-kpi"><b>${num(s.chains)}</b><span>chains hidden</span></div>
      <div class="mini-kpi"><b>${num(s.gov_hidden)}</b><span>government hidden</span></div>
    </div>
    <button class="btn btn-ghost btn-block" data-go="rv-rules:history">${icon('undo')}See everything merged or hidden, and undo</button>`;
  view.querySelectorAll('[data-go]').forEach((b) => {
    b.onclick = () => { const [scr, tab] = b.dataset.go.split(':'); if (tab) ctx.state.rulesTab = tab; ctx.go(scr); };
  });
}

/* ---------- possible duplicates, one pair at a time ---------- */
const SIDE = 'id,name,city,address,category,phone,whatsapp,email,website,instagram,status,score,first_seen_at,notes';
const FIELDS = [['name', 'Name'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website'], ['address', 'Address'], ['instagram', 'Instagram'], ['category', 'Type']];

export async function renderRvDupes(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Possible duplicates') + loading();
  const pairs = await rest(`duplicate_candidates?status=eq.pending&select=id,similarity,reason,a:leads!duplicate_candidates_lead_a_fkey(${SIDE}),b:leads!duplicate_candidates_lead_b_fkey(${SIDE})&order=similarity.desc.nullslast&limit=50`);
  if (!alive()) return;
  const list = pairs.filter((p) => p.a && p.b);
  const tally = ctx.state.dupTally || (ctx.state.dupTally = { merged: 0, apart: 0 });
  let i = 0;
  let keep = {};

  function draw() {
    const p = list[i];
    if (!p) {
      view.innerHTML = `${pageHeader('Possible duplicates')}<div class="empty">${list.length ? `All checked: ${tally.merged} merged, ${tally.apart} kept apart.` : 'No possible duplicates. Nice and tidy.'}</div>
        <button class="btn btn-ghost btn-block" data-back2>Back to Review</button>`;
      view.querySelector('[data-back2]').onclick = () => ctx.back();
      return;
    }
    // the one you worked on (or with more details) is kept by default
    const info = (x) => (x.status !== 'new' ? 10 : 0) + (x.notes ? 5 : 0) + FIELDS.filter(([k]) => x[k]).length;
    const [A, B] = info(p.a) >= info(p.b) ? [p.a, p.b] : [p.b, p.a];
    const rows = FIELDS.filter(([k]) => A[k] || B[k]).map(([k, label]) => {
      const a = A[k] || null, b = B[k] || null;
      const pick = keep[k] || (a ? 'a' : 'b');
      return { k, label, a, b, pick, match: a && b && String(a).toLowerCase() === String(b).toLowerCase() ? 'Match' : a && b ? 'Different' : 'Only one has it' };
    });
    view.innerHTML = `${pageHeader('Possible duplicates', { sub: `Pair ${i + 1} of ${list.length} · ${tally.merged} merged · ${tally.apart} kept apart` })}
      <p class="pair-why">${esc(p.reason || 'They look alike')} · <strong>${Math.round((p.similarity || 0) * 100)}% alike</strong></p>
      <div class="pair-heads">${[['Keep', A], ['Merge in', B]].map(([t, x]) => `<button class="ph" data-open="${x.id}"><small>${t}</small><strong>${esc(x.name)}</strong><span class="muted small">Score ${x.score ?? '–'} · added ${esc(timeAgo(x.first_seen_at))}${x.status !== 'new' ? ' · contacted' : ''}</span></button>`).join('')}</div>
      <h2 class="mini-title">Pick what to keep after merging</h2>
      <div class="pick-list">${rows.map((r) => `<div class="pk">
        <div class="pk-head"><strong>${esc(r.label)}</strong><span class="pill ${r.match === 'Match' ? 'ok' : r.match === 'Different' ? 'warn' : ''}">${r.match}</span></div>
        <div class="pk-opts" role="radiogroup" aria-label="${esc(r.label)}">
          <button role="radio" aria-checked="${r.pick === 'a'}" data-k="${r.k}" data-v="a" ${r.a ? '' : 'disabled'}>${r.a ? esc(r.a) : '<span class="muted">None</span>'}</button>
          <button role="radio" aria-checked="${r.pick === 'b'}" data-k="${r.k}" data-v="b" ${r.b ? '' : 'disabled'}>${r.b ? esc(r.b) : '<span class="muted">None</span>'}</button></div></div>`).join('')}</div>
      <p class="muted small pad">Notes, messages and history from both are kept. You can undo a merge any time from History.</p>
      <div class="action-bar"><button class="btn btn-ghost" data-skip>Skip</button><button class="btn btn-outline" data-apart>Not the same</button>
        <button class="btn btn-primary" data-merge>${icon('merge')}Merge</button></div>`;

    view.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { keep[b.dataset.k] = b.dataset.v; draw(); }; });
    view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => ctx.go('lead', { id: b.dataset.open }); });
    view.querySelector('[data-skip]').onclick = () => { i++; keep = {}; draw(); };
    view.querySelector('[data-apart]').onclick = async () => {
      try { await rest(`duplicate_candidates?id=eq.${enc(p.id)}`, { method: 'PATCH', body: { status: 'not_duplicate' } }); tally.apart++; i++; keep = {}; draw(); }
      catch (e) { toast(e.message); }
    };
    view.querySelector('[data-merge]').onclick = async (e) => {
      e.currentTarget.disabled = true;
      try {
        await rpc('merge_leads', { p_keep: A.id, p_drop: B.id, p_reason: 'merged by you' });
        const patch = {};
        rows.forEach((r) => { if (r.pick === 'b' && r.b) patch[r.k] = r.b; });
        if (Object.keys(patch).length) await rest(`leads?id=eq.${enc(A.id)}`, { method: 'PATCH', body: patch });
        tally.merged++; i++; keep = {}; toast(`Merged into ${patch.name || A.name}`); draw();
      } catch (err) { toast(err.message); e.currentTarget.disabled = false; }
    };
  }
  draw();
}

/* ---------- strange leads ---------- */
const KINDS = [['all', 'All'], ['type', 'Wrong type'], ['person', 'Person’s name'], ['closed', 'Closed'], ['gov', 'Government']];
export async function renderRvStrange(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Strange leads') + loading();
  const [all, cats] = await Promise.all([rpc('strange_leads'), rpc('lead_categories', { p_brand: 'all' }).catch(() => [])]);
  if (!alive()) return;
  const f = ctx.state.strangeKind || 'all';
  const shown = all.filter((x) => f === 'all' || x.kind === f);
  const types = (cats || []).map((c) => c.category).slice(0, 40);
  view.innerHTML = `${pageHeader('Strange leads', { sub: `${all.length} left · these look wrong, you decide`, action: shown.length ? '<button class="link-btn danger-text" data-all>Remove all shown</button>' : '' })}
    <div class="chips" role="group" aria-label="Show">${KINDS.map(([k, l]) => `<button class="chip" aria-pressed="${f === k}" data-f="${k}">${l}${k === 'all' ? ' ' + all.length : ''}</button>`).join('')}</div>
    ${shown.length ? shown.map((x) => `<article class="card sl">
      <button class="sl-head" data-open="${x.id}"><strong>${esc(x.name)}</strong><span class="muted small">Listed as: ${esc(x.category || 'no type')} · ${esc(x.area || x.city || '')}</span></button>
      <ul class="sl-flags">${(x.flags || []).map((t) => `<li>${icon('warn', 'inline')}${esc(t)}</li>`).join('')}</ul>
      <label class="field-row"><span>Correct type</span><select data-type="${x.id}"><option value="">Keep “${esc(x.category || 'none')}”</option>${types.map((t) => `<option>${esc(t)}</option>`).join('')}</select></label>
      <div class="two"><button class="btn btn-small btn-ghost" data-keep="${x.id}">Keep</button><button class="btn btn-small btn-outline danger-text" data-remove="${x.id}">Remove</button></div>
    </article>`).join('') : emptyBox('All clear here.')}
    <p class="muted small pad">Removed leads go to History, where you can bring them back.</p>`;
  const act = async (id, action, cat = null) => {
    try { await rpc('review_strange', { p_id: id, p_action: action, p_category: cat }); toast({ keep: 'Kept', remove: 'Removed', retype: 'Type corrected' }[action]); ctx.rerender(); }
    catch (e) { toast(e.message); }
  };
  view.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { ctx.state.strangeKind = b.dataset.f; ctx.rerender(); }; });
  view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => ctx.go('lead', { id: b.dataset.open }); });
  view.querySelectorAll('[data-keep]').forEach((b) => { b.onclick = () => act(b.dataset.keep, 'keep'); });
  view.querySelectorAll('[data-remove]').forEach((b) => { b.onclick = () => act(b.dataset.remove, 'remove'); });
  view.querySelectorAll('[data-type]').forEach((s) => { s.onchange = () => { if (s.value) act(s.dataset.type, 'retype', s.value); }; });
  const ra = view.querySelector('[data-all]');
  if (ra) ra.onclick = async () => {
    if (!(await confirmBox({ title: `Remove ${shown.length} leads?`, text: 'They go to History, where you can bring any of them back.', ok: 'Remove all', danger: true }))) return;
    for (const x of shown) await rpc('review_strange', { p_id: x.id, p_action: 'remove' }).catch(() => {});
    toast(`${shown.length} removed`); ctx.rerender();
  };
}

/* ---------- contact fixes ---------- */
export async function renderRvContacts(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Contact fixes') + loading();
  const c = await rpc('contact_issues');
  if (!alive()) return;
  const groups = [
    ['bounced', 'email', 'red', 'Emails that bounced', 'Follow-ups by email are paused'],
    ['landline', 'phone', 'amber', 'Landlines, not on WhatsApp', 'Call instead, or use a mobile number'],
    ['websites', 'website', 'grey', 'Websites not opening', 'Changes their score and audit'],
  ];
  const n = groups.reduce((a, [k]) => a + (c[k] || []).length, 0);
  view.innerHTML = `${pageHeader('Contact fixes', { sub: n ? `Found while sending and checking · ${n} to fix` : 'Nothing to fix' })}
    ${groups.map(([k, field, tone, title, sub]) => (c[k] || []).length ? `<h2 class="mini-title"><span class="hdot ${tone === 'red' ? 'bad' : tone === 'amber' ? 'warn' : 'none'}"></span> ${esc(title)} <small>· ${esc(sub)}</small></h2>
      ${(c[k] || []).map((r) => `<article class="card cf">
        <div class="cf-head"><button class="link-btn strong" data-open="${r.id}">${esc(r.name)}</button><small class="muted">${esc(timeAgo(r.at))}</small></div>
        <p class="cf-bad"><s>${esc(r.bad)}</s> · ${esc(r.problem)}</p>
        ${r.suggest ? `<p class="cf-sug">Also found for them: <strong>${esc(r.suggest)}</strong></p>` : ''}
        <div class="cf-act">
          ${r.suggest ? `<button class="btn btn-small btn-primary" data-use="${r.id}" data-field="${field}" data-val="${esc(r.suggest)}">Use this</button>` : ''}
          <button class="btn btn-small btn-ghost" data-edit="${r.id}">Edit</button>
          ${k === 'landline' ? `<button class="btn btn-small btn-ghost" data-keep="${r.id}" data-field="${field}">Keep, I will call</button>`
            : `<button class="btn btn-small btn-ghost danger-text" data-remove="${r.id}" data-field="${field}">Remove ${field}</button>`}
        </div></article>`).join('')}` : '').join('') || emptyBox('All contacts look fine.')}
    ${(c.websites || []).length ? '<button class="btn btn-outline btn-block" data-recheck>' + icon('refresh') + 'Re-check all dead websites now</button>' : ''}`;
  const fix = async (id, field, action, value = null) => {
    try { await rpc('fix_contact', { p_id: id, p_field: field, p_action: action, p_value: value }); toast('Saved'); ctx.rerender(); }
    catch (e) { toast(e.message); }
  };
  view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => ctx.go('lead', { id: b.dataset.open }); });
  view.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = () => { ctx.state.leadTab = 'overview'; ctx.go('lead', { id: b.dataset.edit }); }; });
  view.querySelectorAll('[data-use]').forEach((b) => { b.onclick = () => fix(b.dataset.use, b.dataset.field, 'use', b.dataset.val); });
  view.querySelectorAll('[data-keep]').forEach((b) => { b.onclick = () => fix(b.dataset.keep, b.dataset.field, 'keep'); });
  view.querySelectorAll('[data-remove]').forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmBox({ title: `Remove this ${b.dataset.field}?`, text: 'It is taken off the lead. You can add a new one with Edit.', ok: 'Remove', danger: true }))) return;
      fix(b.dataset.remove, b.dataset.field, 'remove');
    };
  });
  const rc = view.querySelector('[data-recheck]');
  if (rc) rc.onclick = async () => {
    rc.disabled = true;
    try { const k = await rpc('recheck_dead_websites'); await rpc('run_job_now', { p_job: 'enrich' }).catch(() => {}); toast(`${k} websites will be checked again in the next few minutes`); }
    catch (e) { toast(e.message); } finally { rc.disabled = false; }
  };
}

/* ---------- rules and history ---------- */
export async function renderRvRules(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Rules and history') + loading();
  const tab = ctx.state.rulesTab || 'suggest';
  const [sug, rules, hist, sum] = await Promise.all([
    rpc('rule_suggestions'), rest('lead_rules?select=*&active=is.true&order=created_at.desc'), rpc('review_history'),
    rpc('review_summary').catch(() => ({})),
  ]);
  if (!alive()) return;
  const builtIn = [
    ['Hide government bodies', 'Their orders come through tenders', 'always on'],
    ['Hide chains and franchises', 'Apollo, Dr Lal and other big brands', 'always on'],
    ['Big hospitals and strong brands to Future prospects', 'They want a strong portfolio first', 'always on'],
    ['Closed leads back to Future prospects', 'After 90 days with no reply', 'always on'],
  ];
  const tabs = [['suggest', `Suggested ${sug.length}`], ['active', 'Active rules'], ['history', 'History']];
  view.innerHTML = `${pageHeader('Rules and history')}
    <div class="segmented" role="tablist" aria-label="Section">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${tab === k}" data-tab="${k}">${l}</button>`).join('')}</div>
    ${tab === 'suggest' ? `<p class="muted small pad">Built from your "Not a fit" choices. Nothing changes until you approve.</p>
      ${sug.length ? sug.map((r, i) => `<article class="card rule">
        <h2>${esc(r.title)}</h2><p class="muted small">${esc(r.because)}</p>
        <p class="small">Affects <strong>${num(r.n)}</strong> leads${r.examples ? `: ${esc(r.examples)}…` : ''}</p>
        <div class="two"><button class="btn btn-small btn-ghost" data-ignore="${i}">Ignore</button><button class="btn btn-small btn-primary" data-approve="${i}">${esc(r.cta)}</button></div>
      </article>`).join('') : emptyBox('No new rules. Keep sorting leads in Sort mode and the app will suggest more.')}`
    : tab === 'active' ? `${rules.length ? rules.map((r) => `<div class="card rule-on"><div class="set-text"><strong>${esc(r.title)}</strong><small>${num(r.affected)} leads · since ${esc(new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}</small></div>
        <button class="btn btn-small btn-ghost" data-end="${r.id}">Turn off</button></div>`).join('') : '<p class="muted small pad">No rules of your own yet.</p>'}
      <h2 class="mini-title">Built in</h2>
      ${builtIn.map(([t, s, st]) => `<div class="card rule-on"><div class="set-text"><strong>${esc(t)}</strong><small>${esc(s)}</small></div><span class="pill ok">${esc(st)}</span></div>`).join('')}
      ${sum.closed ? `<p class="muted small pad">${num(sum.closed)} leads are marked closed on Google: find them under Strange leads.</p>` : ''}`
    : `${hist.length ? `<div class="hist">${hist.map((h, i) => `<div class="hi"><span class="pill ${h.kind === 'merged' ? 'blue' : h.kind === 'hidden' ? 'bad' : 'ok'}">${h.kind === 'merged' ? 'Merged' : h.kind === 'hidden' ? 'Hidden' : 'Rule'}</span>
        <span class="set-text"><strong>${esc(h.name)}</strong><small>${esc(h.sub || '')} · ${esc(timeAgo(h.at))}</small></span>
        ${h.kind === 'rule' && !h.active ? '' : `<button class="btn btn-small btn-ghost" data-undo="${i}">${h.kind === 'rule' ? 'Turn off' : 'Undo'}</button>`}</div>`).join('')}</div>` : emptyBox('Nothing merged or hidden yet.')}`}`;

  view.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { ctx.state.rulesTab = b.dataset.tab; ctx.rerender(); }; });
  view.querySelectorAll('[data-approve]').forEach((b) => {
    b.onclick = async () => {
      const r = sug[Number(b.dataset.approve)];
      b.disabled = true;
      try { const n = await rpc('apply_rule', { p: { kind: r.kind, params: r.params, title: r.title } }); toast(`Rule on: ${n} leads changed`); ctx.rerender(); }
      catch (e) { toast(e.message); b.disabled = false; }
    };
  });
  view.querySelectorAll('[data-ignore]').forEach((b) => {
    b.onclick = async () => { try { await rpc('ignore_rule', { p_key: sug[Number(b.dataset.ignore)].key }); toast('Ignored'); ctx.rerender(); } catch (e) { toast(e.message); } };
  });
  view.querySelectorAll('[data-end]').forEach((b) => {
    b.onclick = async () => { try { await rpc('end_rule', { p_id: Number(b.dataset.end) }); toast('Rule turned off. Leads are back.'); ctx.rerender(); } catch (e) { toast(e.message); } };
  });
  view.querySelectorAll('[data-undo]').forEach((b) => {
    b.onclick = async () => {
      const h = hist[Number(b.dataset.undo)];
      const text = { merged: `${h.name} becomes a separate lead again.`, hidden: `${h.name} goes back to your leads.`, rule: 'Leads the rule changed come back.' }[h.kind];
      if (!(await confirmBox({ title: h.kind === 'rule' ? 'Turn off this rule?' : 'Undo?', text, ok: h.kind === 'rule' ? 'Turn off' : 'Undo' }))) return;
      try {
        if (h.kind === 'merged') await rpc('unmerge_lead', { p_drop: h.id });
        else if (h.kind === 'hidden') await rpc('restore_excluded', { p_id: h.id });
        else await rpc('end_rule', { p_id: Number(h.id) });
        toast('Undone'); ctx.rerender();
      } catch (e) { toast(e.message); }
    };
  });
}

/* ---------- kept for old links ---------- */
export const renderMerged = (ctx) => { ctx.state.rulesTab = 'history'; ctx.replace('rv-rules'); };
export const renderExcluded = (ctx) => { ctx.state.rulesTab = 'history'; ctx.replace('rv-rules'); };
