// Sort mode: the leads of your current Leads view, one at a time.
// Good fit → today's queue on Home · Later → Future prospects · Not a fit (with a reason, so the app learns).
import { rest } from '../api.js';
import { esc, icon, num, timeAgo, toast, loading } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { buildQuery, normalizeFilters, VIEWS } from './leads.js';
import { markFit, NOT_FIT_REASONS, hookFor, reachList } from '../sorting.js';

export async function renderSortMode(ctx, _p, view, alive) {
  const base = normalizeFilters({ ...ctx.state.leadFilters });
  if (base.view === 'later' || base.view === 'notfit' || base.view === 'good') base.view = 'all';
  base.skipGood = true;
  const viewName = VIEWS.find(([v]) => v === base.view)?.[1] || 'To work on';
  view.innerHTML = loading('Getting your leads…');
  document.body.classList.add('dark-screen');
  const [res, cfg] = await Promise.all([rest(buildQuery(base, 0, 40), { count: true }), pitchConfig()]);
  if (!alive()) return;
  const queue = res.rows;
  const total = res.total;
  const tally = { good: 0, later: 0, not: 0 };
  const history = [];             // for Undo
  let i = 0;
  let asking = false;

  function draw() {
    const done = tally.good + tally.later + tally.not;
    const head = `
      <header class="sm-head">
        <button class="icon-btn dark" data-exit aria-label="Back to the list">${icon('back')}</button>
        <div class="sm-progress"><div class="sm-row"><strong>Sort mode</strong><span>${num(done)} of ${num(total)} sorted</span></div>
          <div class="sm-bar" role="progressbar" aria-label="Sorted" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><span style="width:${total ? Math.round((done / total) * 100) : 0}%"></span></div></div>
        ${history.length ? `<button class="icon-btn dark" data-undo aria-label="Undo the last choice">${icon('undo')}</button>` : ''}
      </header>
      <div class="sm-tally"><span class="t-good">Good fit ${tally.good}</span><span class="t-later">Later ${tally.later}</span><span class="t-no">Not a fit ${tally.not}</span></div>`;

    const l = queue[i];
    if (!l) {
      view.innerHTML = `<div class="sm">${head}
        <section class="sm-card sm-done">
          ${icon('check', 'big-ic')}
          <h2>${total ? 'All sorted' : 'Nothing to sort'}</h2>
          <p>${total ? `${tally.good} good fit${tally.good === 1 ? '' : 's'} added to today's queue, ${tally.later} saved for later, ${tally.not} not a fit.` : `There are no leads in “${esc(viewName)}” right now.`}</p>
          ${total > queue.length && done >= queue.length ? '<p class="muted small">More leads are waiting. Tap “Sort more” to keep going.</p>' : ''}
          <div class="sm-done-actions">
            ${tally.good ? '<button class="btn btn-primary btn-block" data-home>Open today\'s queue on Home</button>' : ''}
            ${total > queue.length && done >= queue.length ? '<button class="btn btn-outline btn-block" data-more>Sort more</button>' : ''}
            <button class="btn btn-ghost btn-block" data-exit>Back to Leads</button>
          </div>
        </section></div>`;
      bind();
      return;
    }
    const reasons = (l.score_reason || '').split(', ').filter(Boolean);
    view.innerHTML = `<div class="sm">${head}
      <section class="sm-card" aria-live="polite">
        <div class="sm-top">
          <div class="sm-score"><b>${l.score ?? '–'}</b><span>score</span></div>
          <div><h2>${esc(l.name)}</h2><p class="muted">${esc([l.category, l.city].filter(Boolean).join(' · '))}</p></div>
        </div>
        ${reasons.length ? `<div class="sm-why"><h3>Why it scored ${l.score ?? '–'}</h3>
          <ul>${reasons.map((r) => `<li class="${/no phone|low value|uncategorised/i.test(r) ? 'minus' : 'plus'}">${esc(r)}</li>`).join('')}</ul></div>` : ''}
        <p class="sm-hook"><strong>Your opening line:</strong> ${esc(hookFor(l, cfg))}</p>
        <div class="sm-reach">${reachList(l).map(([ic, name, on]) => `<span class="${on ? 'on' : ''}">${icon(ic, 'inline')}${on ? '' : 'No '}${esc(name)}</span>`).join('')}</div>
        <p class="muted small">${l.rating ? `Google rating ${esc(l.rating)} · ${num(l.review_count)} reviews · ` : ''}added ${esc(timeAgo(l.first_seen_at))}</p>
        <button class="link-btn" data-open>Open full details</button>
      </section>
      ${asking ? `<div class="sm-ask"><p>Why is it not a fit? The app learns from this.</p>
        <div class="sm-reasons">${NOT_FIT_REASONS.map((r) => `<button class="btn btn-small" data-reason="${esc(r)}">${esc(r)}</button>`).join('')}</div>
        <button class="btn btn-small sm-cancel" data-cancel-ask>Cancel</button></div>`
      : `<div class="sm-actions">
        <button class="sm-btn no" data-no>${icon('close')}Not a fit</button>
        <button class="sm-btn later" data-later>${icon('clock')}Later</button>
        <button class="sm-btn good" data-good>${icon('check')}Good fit</button>
      </div>`}
      <p class="sm-note">Good fits go into today's queue on Home</p></div>`;
    bind();
  }

  async function choose(fit, reason = null) {
    const l = queue[i];
    try {
      await markFit([l.id], fit, reason);
      tally[fit]++;
      history.push({ id: l.id, fit });
      i++; asking = false;
      draw();
    } catch (e) { toast('Could not save: ' + e.message); }
  }

  function bind() {
    view.querySelectorAll('[data-exit]').forEach((b) => { b.onclick = () => ctx.back(); });
    const g = (s, fn) => { const el = view.querySelector(s); if (el) el.onclick = fn; };
    g('[data-good]', () => choose('good'));
    g('[data-later]', () => choose('later'));
    g('[data-no]', () => { asking = true; draw(); view.querySelector('.sm-ask')?.scrollIntoView({ block: 'end', behavior: 'smooth' }); });
    g('[data-cancel-ask]', () => { asking = false; draw(); });
    g('[data-open]', () => ctx.go('lead', { id: queue[i].id }));
    g('[data-home]', () => ctx.tab('home'));
    g('[data-more]', () => ctx.rerender());
    g('[data-undo]', async () => {
      const last = history.pop();
      try {
        await markFit([last.id], last.fit === 'later' ? 'now' : 'reset');
        if (last.fit === 'later') await markFit([last.id], 'reset');
        tally[last.fit]--; i--; asking = false; draw();
        toast('Undone');
      } catch (e) { history.push(last); toast('Could not undo: ' + e.message); }
    });
    view.querySelectorAll('[data-reason]').forEach((b) => { b.onclick = () => choose('not', b.dataset.reason); });
  }

  draw();
}
