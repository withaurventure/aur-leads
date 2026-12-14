// Today's run: the day's messages one after another. WhatsApp follow-ups that are due first,
// then good fits and today's opportunities, until your daily goal is reached.
import { rest, rpc } from '../api.js';
import { esc, icon, num, toast, loading, confirmBox, pageHeader } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { LEAD_COLS } from './leads.js';
import { BIZ_FILTER } from './home.js';
import { prepareSend, sendFirst, sendWaFollowup } from '../send.js';

export async function renderRun(ctx, _p, view, alive) {
  view.innerHTML = pageHeader("Today's run") + loading('Getting today’s messages ready…');
  const b = BIZ_FILTER[ctx.state.brand] || '';
  const cfg = await pitchConfig();
  const [t, today] = await Promise.all([rpc('home_today', { p_biz: ctx.state.brand }), rpc('contacted_today')]);
  const goal = cfg.dailyGoal || 10;
  const want = Math.max(3, Math.min(20, goal - (t.sent_today || 0)));
  const leads = await rest(`v_leads?select=${LEAD_COLS}&kind=eq.prospect&status=eq.new&reachable=is.true&chain=is.false&later_reason=is.null&not_fit_reason=is.null${b}&order=good_fit_at.desc.nullslast,tier.asc.nullslast,score.desc.nullslast,first_seen_at.desc&limit=${want}`);
  if (!alive()) return;

  const run = ctx.state.run && ctx.state.run.day === new Date().toDateString() ? ctx.state.run : (ctx.state.run = { day: new Date().toDateString(), done: {}, skipped: {} });
  const queue = [
    ...(today.wa || []).map((w) => ({ key: 'wa:' + w.outreach_id, type: 'wa', name: w.name, meta: `Follow-up ${w.step} of ${w.total}`, kind: `Follow-up ${w.step}`, w })),
    ...leads.map((l) => ({ key: 'lead:' + l.id, type: 'new', name: l.name, meta: [l.category, l.city].filter(Boolean).join(' · '), kind: l.good_fit_at ? 'Good fit' : 'New', l })),
  ];
  const drafts = {};
  let ch = {};

  const isDone = (q) => run.done[q.key] || run.skipped[q.key];
  function draw() {
    const i = queue.findIndex((q) => !isDone(q));
    const sentNow = Object.keys(run.done).length;
    const total = queue.length;
    const head = `${pageHeader("Today's run", { sub: i < 0 ? `${sentNow} sent` : `${queue.filter(isDone).length + 1} of ${total}` })}
      <div class="run-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${queue.filter(isDone).length}"><span style="width:${total ? Math.round((queue.filter(isDone).length / total) * 100) : 0}%"></span></div>`;
    const list = `<h2 class="mini-title">Today's queue</h2><ol class="run-list">${queue.map((q, k) => `<li class="${run.done[q.key] ? 'done' : run.skipped[q.key] ? 'skipped' : k === i ? 'now' : ''}">
        <span class="rl-dot" aria-hidden="true"></span><span class="rl-name">${esc(q.name)}</span><small>${run.done[q.key] ? 'Sent' : run.skipped[q.key] ? 'Skipped' : esc(q.kind)}</small></li>`).join('')}</ol>`;

    if (i < 0) {
      view.innerHTML = `${head}<section class="card run-done">${icon('check', 'big-ic')}
        <h2>${total ? (sentNow ? 'Run finished' : 'All skipped') : 'Nothing to send right now'}</h2>
        <p class="muted">${total ? `${sentNow} sent. Follow-ups go out by themselves on ${dayList(cfg.followupDays || [])}. Replies will show on Home.` : 'No new reachable leads or due follow-ups. The agent keeps looking.'}</p>
        <button class="btn btn-primary btn-block" data-home>Back to Home</button></section>${total ? list : ''}`;
      view.querySelector('[data-home]').onclick = () => ctx.tab('home');
      return;
    }
    const q = queue[i];
    let card;
    if (q.type === 'wa') {
      card = `<section class="card run-card">
        <div class="rc-head"><div><strong>${esc(q.name)}</strong><small class="muted">${esc(q.meta)}</small></div><span class="pill warn">${esc(q.kind)}</span></div>
        <p class="rc-via">${icon('whatsapp', 'inline')}WhatsApp · one tap</p>
        <div class="rc-msg">${esc(q.w.text || '')}</div>
        <button class="link-btn" data-open="${q.w.id}">Open lead</button></section>`;
    } else {
      const d = drafts[q.key] || (drafts[q.key] = prepareSend(q.l, cfg));
      const c = ch[q.key] || (ch[q.key] = d.canEmail ? 'mail' : 'wa');
      const s = d.steps[0];
      card = `<section class="card run-card">
        <div class="rc-head"><div><strong>${esc(q.name)}</strong><small class="muted">${esc(q.meta)}</small></div><span class="pill ${q.kind === 'Good fit' ? 'ok' : ''}">${esc(q.kind)}</span></div>
        <div class="seg-mini two" role="group" aria-label="Send by">
          <button aria-pressed="${c === 'mail'}" data-ch="mail" ${d.canEmail ? '' : 'disabled'}>${icon('mail', 'inline')}Email · sends by itself</button>
          <button aria-pressed="${c === 'wa'}" data-ch="wa" ${d.canWa ? '' : 'disabled'}>${icon('whatsapp', 'inline')}WhatsApp · one tap</button></div>
        ${c === 'mail' ? `<p class="rc-subj"><small>Subject:</small> ${esc(s.email.subject)}</p><div class="rc-msg">${esc(s.email.text)}</div>` : `<div class="rc-msg">${esc(s.wa)}</div>`}
        ${d.useAudit ? `<p class="rc-note">${icon('audit', 'inline')}Free audit page attached</p>` : ''}
        <p class="muted small">Then ${(d.steps.length - 1) || 'no'} follow-up${d.steps.length === 2 ? '' : 's'} by themselves until they reply.</p>
        <button class="link-btn" data-edit="${q.l.id}">${icon('edit', 'inline')}Edit message</button></section>`;
    }
    view.innerHTML = `${head}${card}${list}
      <div class="action-bar"><button class="btn btn-ghost" data-skip>Skip</button>
        <button class="btn btn-primary" data-send>${icon('share')}${q.type === 'wa' || ch[q.key] === 'wa' ? 'Open WhatsApp' : 'Send email'}</button></div>`;
    bind(q);
  }

  function bind(q) {
    view.querySelectorAll('[data-ch]').forEach((x) => { x.onclick = () => { ch[q.key] = x.dataset.ch; draw(); }; });
    view.querySelector('[data-skip]').onclick = () => { run.skipped[q.key] = 1; draw(); };
    const ed = view.querySelector('[data-edit]'); if (ed) ed.onclick = () => ctx.go('outreach', { id: ed.dataset.edit });
    const op = view.querySelector('[data-open]'); if (op) op.onclick = () => ctx.go('lead', { id: op.dataset.open });
    view.querySelector('[data-send]').onclick = async (e) => {
      const btn = e.currentTarget;
      if (cfg.confirmSend !== false && q.type === 'new' && ch[q.key] === 'mail') {
        const ok = await confirmBox({ title: `Email ${q.name}?`, text: `To ${q.l.email}. Follow-ups are planned and stop when they reply.`, ok: 'Send email' });
        if (!ok) return;
      }
      btn.disabled = true;
      try {
        if (q.type === 'wa') await sendWaFollowup(q.w);
        else await sendFirst(q.l, drafts[q.key], { useWa: ch[q.key] === 'wa', useEmail: ch[q.key] === 'mail' });
        run.done[q.key] = 1;
        toast(q.type === 'wa' || ch[q.key] === 'wa' ? 'Recorded. Tap Send in WhatsApp.' : 'Sent');
        draw();
      } catch (err) { toast('Not sent: ' + err.message); btn.disabled = false; }
    };
  }
  draw();
}

const dayList = (d) => (d.length ? 'day ' + (d.length > 1 ? d.slice(0, -1).join(', ') + ' and ' + d[d.length - 1] : d[0]) : 'no days (off)');
