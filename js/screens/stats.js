// Your numbers (from Home) and What's working (from Contacted). Real counts only: a breakdown needs
// at least 10 messages in a group before it is shown, so small numbers never mislead you.
import { rpc } from '../api.js';
import { esc, icon, num, loading, pageHeader } from '../ui.js';
import { healthParts } from './settings-health.js';

const pct = (r, n) => (n ? Math.round((100 * r) / n) : 0);
const hourLabel = (h) => { const f = (x) => `${x % 12 || 12} ${x < 12 ? 'am' : 'pm'}`; return `${f(h)} to ${f(h + 2)}`; };

function delta(cur, prev, unit = '') {
  if (prev == null) return '';
  const d = cur - prev;
  if (!d) return '<small class="dl same">same as before</small>';
  return `<small class="dl ${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${num(d)}${unit} vs before</small>`;
}

export async function renderStats(ctx, _p, view, alive) {
  const days = ctx.state.statsDays || 7;
  view.innerHTML = pageHeader('Your numbers') + loading();
  const [s, h] = await Promise.all([rpc('stats_period', { p_days: days, p_biz: ctx.state.brand || 'all' }), rpc('agent_health').catch(() => null)]);
  if (!alive()) return;
  const rate = pct(s.replied, s.sent), ratePrev = pct(s.replied_prev, s.sent_prev);
  const dmax = Math.max(1, ...s.days.map((d) => Math.max(d.sent, d.replies)));
  const parts = h ? healthParts(h) : [];
  const ok = parts.filter((p) => p.state === 'ok').length;
  const a = s.audit || {};
  const best = (s.by_hour || [])[0];
  const label = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', days === 7 ? { weekday: 'narrow' } : { day: 'numeric' });

  view.innerHTML = `
    ${pageHeader('Your numbers', { action: `<div class="seg-mini" role="group" aria-label="Period"><button aria-pressed="${days === 7}" data-days="7">7 days</button><button aria-pressed="${days === 30}" data-days="30">30 days</button></div>` })}
    <div class="kpi4">
      <div class="k"><span>Messages sent</span><b>${num(s.sent)}</b>${delta(s.sent, s.sent_prev)}</div>
      <div class="k"><span>Reply rate</span><b>${rate}%</b>${s.sent_prev ? delta(rate, ratePrev, ' points') : ''}</div>
      <div class="k"><span>Meetings booked</span><b>${num(s.meetings)}</b>${delta(s.meetings, s.meetings_prev)}</div>
      <div class="k"><span>New leads found</span><b>${num(s.found)}</b>${delta(s.found, s.found_prev)}</div>
    </div>
    <section class="card">
      <div class="o-head"><h2>Sent and replies</h2><span class="legend"><i class="l-sent"></i>Sent <i class="l-rep"></i>Replies</span></div>
      <div class="bars2 ${days === 30 ? 'thin' : ''}" role="img" aria-label="${num(s.sent)} sent and ${num(s.replied)} replies in ${days} days">
        ${s.days.map((d) => `<span><span class="pair"><i class="b-sent" style="height:${Math.max(2, Math.round((d.sent / dmax) * 90))}px"></i><i class="b-rep" style="height:${Math.max(2, Math.round((d.replies / dmax) * 90))}px"></i></span><small>${esc(label(d.day))}</small></span>`).join('')}
      </div>
    </section>
    <section class="card">
      <h2>What works best</h2>
      ${(s.by_type || []).length ? `<p class="muted small">Reply rate by type of business</p>${hbars(s.by_type)}` : '<p class="muted small">Reply rates by type of business show once a type has 10 or more messages.</p>'}
      <div class="two-facts">
        ${a.with_n >= 10 && a.plain_n >= 10 ? `<div><b>${pct(a.with_r, a.with_n)}% vs ${pct(a.plain_r, a.plain_n)}%</b><span>reply with audit vs plain message</span></div>` : ''}
        ${best ? `<div><b>${esc(hourLabel(Number(best.label)))}</b><span>best time to send (${pct(best.r, best.n)}% reply)</span></div>` : ''}
      </div>
      <button class="link-btn" data-go="results">See everything that works ${icon('right', 'inline')}</button>
    </section>
    ${h ? `<section class="card">
      <div class="o-head"><h2>Agent health</h2><span class="pill ${ok === parts.length ? 'ok' : 'warn'}">${ok} of ${parts.length} OK</span></div>
      ${parts.map((p) => `<div class="hl-row"><span class="hdot ${p.state}" aria-hidden="true"></span><span class="set-text"><strong>${esc(p.name)}</strong><small>${esc(p.sub)}</small></span><span class="pill ${p.state}">${esc(p.state === 'ok' ? 'OK' : 'Check')}</span></div>`).join('')}
      <button class="link-btn" data-go="set-health">Open Connections &amp; health ${icon('right', 'inline')}</button>
    </section>` : ''}`;
  view.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => { ctx.state.statsDays = Number(b.dataset.days); ctx.rerender(); }; });
  view.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => ctx.go(b.dataset.go); });
}

function hbars(list, max = Math.max(1, ...list.map((x) => pct(x.r, x.n)))) {
  return `<div class="hbars">${list.slice(0, 6).map((x, i) => `<div class="hb"><span>${esc(x.label)}</span><span class="hb-bar"><i class="${i ? '' : 'top'}" style="width:${Math.max(3, Math.round((pct(x.r, x.n) / max) * 100))}%"></i></span><b>${pct(x.r, x.n)}%</b><small class="muted">${num(x.n)}</small></div>`).join('')}</div>`;
}

const PERIODS = [[7, 'This week'], [30, 'This month'], [0, 'All time']];
const DIMS = [['by_type', 'Type'], ['by_channel', 'Channel'], ['by_city', 'City'], ['by_offer', 'Offer']];

export async function renderResults(ctx, _p, view, alive) {
  const p = ctx.state.resPeriod ?? 30;
  const dim = ctx.state.resDim || 'by_type';
  view.innerHTML = pageHeader("What's working") + loading();
  const s = await rpc('stats_period', { p_days: p || null, p_biz: 'all' });
  if (!alive()) return;
  const F = s.funnel || [0, 0, 0, 0, 0];
  const top = Math.max(1, F[0]);
  const list = s[dim] || [];

  // plain advice from your own numbers (only when there is enough data)
  const tips = [];
  const t = s.by_type || [];
  if (t.length >= 2 && pct(t[0].r, t[0].n) >= 2 * Math.max(1, pct(t[t.length - 1].r, t[t.length - 1].n))) tips.push(`${t[0].label} replies ${Math.round(pct(t[0].r, t[0].n) / Math.max(1, pct(t[t.length - 1].r, t[t.length - 1].n)))} times more than ${t[t.length - 1].label}. Put more ${t[0].label} leads in your queue.`);
  const c = s.by_channel || [];
  if (c.length >= 2) tips.push(`${c[0].label} gets the most replies (${pct(c[0].r, c[0].n)}%).`);
  const hr = (s.by_hour || [])[0];
  if (hr) tips.push(`Messages sent between ${hourLabel(Number(hr.label))} get the most replies.`);
  const st = s.after_step || {};
  const after = Object.entries(st).sort((x, y) => y[1] - x[1])[0];
  if (after && Number(after[1]) >= 3) tips.push(after[0] === '0' ? 'Most replies come to the first message.' : `Most replies come after follow-up ${after[0]}, so keep follow-ups on.`);

  view.innerHTML = `${pageHeader("What's working")}
    <div class="segmented" role="tablist" aria-label="Period">${PERIODS.map(([v, l]) => `<button role="tab" aria-selected="${p === v}" data-p="${v}">${l}</button>`).join('')}</div>
    <section class="card">
      <h2>From message to client</h2>
      ${['Messaged', 'Opened or seen', 'Replied', 'Meeting or proposal', 'Won'].map((l, i) => `<div class="fn-row"><span>${l}</span><span class="fn-bar"><i class="c${Math.min(i + 1, 4)}" style="width:${Math.max(3, Math.round((F[i] / top) * 100))}%"></i></span><b>${num(F[i])}</b><small class="muted">${i ? pct(F[i], top) + '%' : ''}</small></div>`).join('')}
      <p class="muted small">"Opened" counts audit pages that were opened. WhatsApp does not tell us when a message is read.</p>
    </section>
    <section class="card">
      <div class="o-head"><h2>Reply rate by</h2></div>
      <div class="chips" role="group" aria-label="Group by">${DIMS.map(([k, l]) => `<button class="chip" aria-pressed="${dim === k}" data-dim="${k}">${l}</button>`).join('')}</div>
      ${list.length ? hbars(list) : '<p class="muted small">Not enough messages yet.</p>'}
      <p class="muted small">Groups with fewer than 10 messages are not shown.</p>
    </section>
    <section class="card">
      <h2>What to do next</h2>
      ${tips.length ? `<ul class="tips">${tips.map((x) => `<li>${icon('star', 'inline')}${esc(x)}</li>`).join('')}</ul>` : '<p class="muted small">Advice appears once you have sent about 30 messages in this period. Keep going.</p>'}
    </section>`;
  view.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => { ctx.state.resPeriod = Number(b.dataset.p); ctx.rerender(); }; });
  view.querySelectorAll('[data-dim]').forEach((b) => { b.onclick = () => { ctx.state.resDim = b.dataset.dim; ctx.rerender(); }; });
}
