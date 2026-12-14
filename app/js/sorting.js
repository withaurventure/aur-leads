// Sorting leads (Good fit / Not a fit / Later) and the small pieces every lead card shows:
// the "why now" badge, the opening line (hook) and which contacts we have.
import { rpc } from './api.js';
import { esc, icon } from './ui.js';
import { buildAudit } from './audit.js';
import { outreachBrand, printItems } from './outreach.js';

export const NOT_FIT_REASONS = ['Too big', 'Wrong type', 'Already has an agency', 'Bad contact', 'Closed down', 'Other'];

// fit: good | not | later | now | reset
export const markFit = (ids, fit, reason = null) => rpc('mark_fit', { p_ids: ids, p_fit: fit, p_reason: reason });

// Ask why a lead is not a fit. Resolves with the reason, or null if cancelled.
export function chooseNotFit(count = 1) {
  const d = document.getElementById('confirm');
  d.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <h2 class="sheet-title">${count > 1 ? `Why are these ${count} not a fit?` : 'Why is it not a fit?'}</h2>
    <p class="sheet-text">The app learns from this. When one type of business keeps being marked "Wrong type", Settings suggests you stop searching for it.</p>
    <div class="reason-grid">${NOT_FIT_REASONS.map((r) => `<button class="btn btn-outline" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>
    <div class="sheet-actions"><button class="btn btn-ghost" data-r="">Cancel</button></div>`;
  return new Promise((resolve) => {
    d.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => { d.close(); resolve(b.dataset.r || null); }; });
    d.oncancel = (e) => { e.preventDefault(); d.close(); resolve(null); };
    d.showModal();
  });
}

// Why this lead is worth a look right now (one short badge)
export function whyBadge(l) {
  if (l.not_fit_reason) return { text: 'Not a fit', tone: 'muted' };
  if (l.good_fit_at) return { text: 'Good fit', tone: 'good' };
  if (l.site_problem) return { text: l.site_problem, tone: 'warn' };
  if (l.first_seen_at && Date.now() - new Date(l.first_seen_at).getTime() < 3 * 864e5) return { text: 'New', tone: 'new' };
  if (l.hiring_jobs > 0) return { text: 'Hiring now', tone: 'new' };
  if (l.no_website && outreachBrand(l) === 'studio') return { text: 'No website', tone: 'warn' };
  return null;
}
export const badgeHtml = (b) => (b ? `<span class="why why-${b.tone}">${esc(b.text)}</span>` : '');

// The opening line: their biggest online problem (AUR Studio) or what they usually print (printing)
export function hookFor(l, cfg) {
  if (outreachBrand(l) === 'printing') return `Usually orders ${printItems(l)}`;
  const a = buildAudit(l, cfg);
  return a.findings.length ? a.findings.slice(0, 2).map((f) => f.title).join(' · ') : 'Short introduction (no problems found yet)';
}

// which ways you can reach them
export function reachList(l) {
  return [
    ['whatsapp', 'WhatsApp', !!l.has_mobile],
    ['mail', 'Email', !!l.email],
    ['camera', 'Instagram', !!l.instagram],
    ['globe', l.site_problem ? `Website (${l.site_problem.toLowerCase()})` : 'Website', !!l.website],
  ];
}
export function reachIcons(l) {
  const list = reachList(l);
  const label = 'Reachable by ' + (list.filter((x) => x[2]).map((x) => x[1]).join(', ') || 'phone only');
  return `<span class="reach" role="img" aria-label="${esc(label)}">${list.map(([ic, name, on]) =>
    `<span class="reach-ic ${on ? 'on' : ''}" title="${esc(on ? name : 'No ' + name)}">${icon(ic)}</span>`).join('')}</span>`;
}

// score ring (0–10)
export function scoreRing(n, size = 46) {
  const s = Math.max(0, Math.min(10, Number(n) || 0));
  const cls = s >= 8 ? 'hot' : s >= 6 ? 'warm' : 'cool';
  return `<span class="ring ring-${cls}" style="--p:${s * 10}%;--s:${size}px" role="img" aria-label="Score ${s} out of 10"><b>${s || '–'}</b></span>`;
}
