// Contacted, one lead: the whole conversation, suggested replies, Log call, Remind me.
// Also: Today's follow-ups (what needs your phone today) and How did the call go?
import { rest, rpc, enc } from '../api.js';
import { esc, icon, timeAgo, toast, loading, pageHeader, confirmBox } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { telLink, waNumber, mailLink, setStatus } from '../leadactions.js';
import { intentOf, suggestions, isHinglish, hinglish } from '../replyhelp.js';
import { sendWaFollowup } from '../send.js';
import { won } from './lead.js';

const when = (t) => new Date(t).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/* ---------- the conversation ---------- */
export async function renderThread(ctx, { id }, view, alive) {
  view.innerHTML = pageHeader('Conversation') + loading();
  const [rows, outs, events, cfg] = await Promise.all([
    rest(`v_leads?id=eq.${enc(id)}&select=*`),
    rest(`outreach?lead_id=eq.${enc(id)}&select=id,state,steps,current_step,next_step_at,wa_pending_step,wa_to,email_to,replied_at,replied_via,reply_snippet,created_at&order=created_at.asc`),
    rest(`lead_events?lead_id=eq.${enc(id)}&select=type,detail,created_at&order=created_at.asc&limit=200`),
    pitchConfig(),
  ]);
  if (!alive()) return;
  const l = rows[0];
  if (!l) { view.innerHTML = pageHeader('Conversation') + '<div class="empty">Lead not found.</div>'; return; }
  const logs = outs.length ? await rest(`outreach_log?outreach_id=in.(${outs.map((o) => o.id).join(',')})&select=outreach_id,step,channel,status,detail,created_at&order=created_at.asc`) : [];
  if (!alive()) return;
  const o = outs[outs.length - 1];

  // timeline: what you sent, what they did, what happened
  const items = [];
  logs.forEach((g) => {
    const out = outs.find((x) => x.id === g.outreach_id);
    const s = out?.steps?.[g.step] || {};
    const text = g.channel === 'email' ? (s.email?.text || '') : (s.wa || '');
    items.push({ at: g.created_at, side: 'out', head: `${g.channel === 'email' ? 'Email' : 'WhatsApp'} · ${g.step ? `follow-up ${g.step}` : 'first message'}${g.status === 'failed' ? ' · not sent' : ''}`,
      text: text.split('\n').filter(Boolean).slice(0, 4).join('\n'), bad: g.status === 'failed', note: g.status === 'failed' ? g.detail : '' });
  });
  events.forEach((e) => {
    if (e.type === 'reply') items.push({ at: e.created_at, side: 'in', head: 'Reply by ' + ((e.detail || '').match(/^Replied by ([^:]+)/)?.[1] || 'message'), text: (e.detail || '').replace(/^Replied by [^:]*:?\s*/, '').replace(/^“|”$/g, '') });
    else if (e.type === 'audit_opened') items.push({ at: e.created_at, side: 'sys', text: 'Opened your audit page' });
    else if (e.type === 'call') items.push({ at: e.created_at, side: 'sys', text: e.detail });
    else if (['you', 'no_reply', 'sorted'].includes(e.type) && !/^(Called|WhatsApp chat opened|Email opened)$/.test(e.detail || '')) items.push({ at: e.created_at, side: 'sys', text: e.detail });
  });
  items.sort((a, b) => new Date(a.at) - new Date(b.at));
  // the same system line many times in a row (e.g. audit opened 4 times) becomes one line with a count
  for (let k = items.length - 1; k > 0; k--) {
    const a = items[k - 1], b = items[k];
    if (a.side === 'sys' && b.side === 'sys' && a.text.replace(/ \(\d+×\)$/, '') === b.text.replace(/ \(\d+×\)$/, '')) {
      const n = (Number((a.text.match(/\((\d+)×\)$/) || [])[1]) || 1) + (Number((b.text.match(/\((\d+)×\)$/) || [])[1]) || 1);
      a.text = a.text.replace(/ \(\d+×\)$/, '') + ` (${n}×)`; a.at = b.at; items.splice(k, 1);
    }
  }

  const lastReply = [...items].reverse().find((x) => x.side === 'in')?.text || o?.reply_snippet || '';
  const it = intentOf(lastReply);
  const hi = isHinglish(lastReply);
  const pick = (k) => (hi ? hinglish(k, l) : suggestions(k, l, cfg))[0];
  const drafts = [['Answer', pick(it.k)], ['Book a call', pick('call')], ['Share work', pick('work')]];
  const d = ctx.state.threadDraft?.id === id ? ctx.state.threadDraft.i : 0;
  const stages = [['replied', 'Replied'], ['meeting', 'Talking'], ['proposal_sent', 'Proposal sent'], ['won', 'Won'], ['lost', 'Lost']];
  const fuState = !o ? 'Not messaged by the app' : o.state === 'active' ? (o.wa_pending_step != null ? 'WhatsApp follow-up waiting' : `Next follow-up ${o.next_step_at ? new Date(o.next_step_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'soon'}`) : o.state === 'replied' ? 'Follow-ups stopped: they replied' : o.state === 'no_reply' ? 'Follow-ups finished' : 'Follow-ups stopped';
  const subj = o?.steps?.[0]?.email?.subject;

  view.innerHTML = `
    ${pageHeader(l.name, { sub: [l.category, l.city].filter(Boolean).join(' · '), action: `<button class="icon-btn" data-lead aria-label="Open lead details">${icon('right')}</button>` })}
    <div class="chips" role="group" aria-label="Stage">${stages.map(([k, t]) => `<button class="chip" aria-pressed="${l.status === k}" data-st="${k}">${t}</button>`).join('')}</div>
    <p class="fu-state ${o?.state === 'active' ? 'on' : ''}">${icon(o?.state === 'active' ? 'clock' : 'check', 'inline')}${esc(fuState)}
      ${o?.state === 'active' ? '<button class="link-btn" data-stop>Stop follow-ups</button>' : ''}</p>
    <div class="thread">${items.length ? items.map((x) => x.side === 'sys'
      ? `<p class="t-sys">${esc(x.text)} · ${esc(timeAgo(x.at))}</p>`
      : `<div class="t-msg ${x.side} ${x.bad ? 'bad' : ''}"><small>${esc(x.head)} · ${esc(when(x.at))}</small><p>${esc(x.text)}</p>${x.note ? `<small class="t-note">${esc(x.note)}</small>` : ''}</div>`).join('')
      : '<p class="muted">No messages yet.</p>'}</div>
    ${o?.wa_pending_step != null ? `<section class="card wa-due"><strong>WhatsApp follow-up ${o.wa_pending_step} is ready</strong><p class="small">${esc((o.steps?.[o.wa_pending_step]?.wa || '').slice(0, 220))}</p>
      <button class="btn btn-wa btn-small" data-wa-fu>${icon('whatsapp')}Send it</button></section>` : ''}
    <section class="card composer">
      <h2>Suggested replies${lastReply ? ` <small class="muted">· they ${esc(it.label.toLowerCase())}</small>` : ''}</h2>
      <div class="chips">${drafts.map(([t], i) => `<button class="chip" aria-pressed="${d === i}" data-d="${i}">${t}</button>`).join('')}</div>
      <label class="field"><span class="sr-only">Your reply</span><textarea id="reply" rows="4">${esc(drafts[d][1])}</textarea></label>
      <div class="two">
        ${waNumber(l) ? `<button class="btn btn-wa btn-small" data-send-wa>${icon('whatsapp')}WhatsApp</button>` : ''}
        ${l.email ? `<button class="btn btn-outline btn-small" data-send-mail>${icon('mail')}Email</button>` : ''}
      </div>
    </section>
    <div class="action-bar">
      ${telLink(l) ? `<a class="btn btn-outline" href="${esc(telLink(l))}" data-call>${icon('phone')}Call</a>` : ''}
      <button class="btn btn-primary" data-log>${icon('check')}Log call</button>
      <button class="btn btn-ghost" data-remind>${icon('clock')}Remind me</button>
    </div>`;

  const touch = (detail) => {
    rpc('touch_lead', { p_id: id }).catch(() => {});
    rest('lead_events', { method: 'POST', body: { lead_id: id, type: 'you', detail } }).catch(() => {});
  };
  view.querySelector('[data-lead]').onclick = () => ctx.go('lead', { id });
  view.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { ctx.state.threadDraft = { id, i: Number(b.dataset.d) }; view.querySelector('#reply').value = drafts[Number(b.dataset.d)][1]; view.querySelectorAll('[data-d]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }; });
  view.querySelectorAll('[data-st]').forEach((b) => {
    b.onclick = async () => {
      const k = b.dataset.st;
      if (k === 'won') { await won(ctx, l); return; }
      try { await setStatus(l, k); toast('Stage saved'); ctx.rerender(); } catch (e) { toast(e.message); }
    };
  });
  const sw = view.querySelector('[data-send-wa]');
  if (sw) sw.onclick = () => {
    const text = view.querySelector('#reply').value.trim();
    window.open(`https://wa.me/${waNumber(l)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    touch('Answered on WhatsApp: ' + text.slice(0, 200)); toast('Opened WhatsApp. Marked as answered.');
  };
  const sm = view.querySelector('[data-send-mail]');
  if (sm) sm.onclick = () => {
    const text = view.querySelector('#reply').value.trim();
    location.href = `mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(subj ? 'Re: ' + subj : l.name)}&body=${encodeURIComponent(text)}`;
    touch('Answered by email: ' + text.slice(0, 200));
  };
  const fu = view.querySelector('[data-wa-fu]');
  if (fu) fu.onclick = async () => { try { await sendWaFollowup({ outreach_id: o.id, step: o.wa_pending_step, wa_to: o.wa_to, text: o.steps[o.wa_pending_step].wa }); toast('Follow-up sent'); ctx.rerender(); } catch (e) { toast(e.message); } };
  const stop = view.querySelector('[data-stop]');
  if (stop) stop.onclick = async () => { try { await rpc('stop_outreach', { p_id: o.id }); toast('Follow-ups stopped'); ctx.rerender(); } catch (e) { toast(e.message); } };
  const call = view.querySelector('[data-call]');
  if (call) call.addEventListener('click', () => { setTimeout(() => ctx.go('outcome', { id }), 800); });
  view.querySelector('[data-log]').onclick = () => ctx.go('outcome', { id });
  view.querySelector('[data-remind]').onclick = async () => {
    const at = await pickTime(`Remind me about ${l.name}`);
    if (!at) return;
    try { await rpc('set_reminder', { p_lead: id, p_at: at, p_text: `Follow up with ${l.name}` }); toast(`Reminder set for ${when(at)}`); }
    catch (e) { toast(e.message); }
  };
}

/* ---------- pick a time ---------- */
export function quickTimes() {
  const ist = (dayOffset, h, m = 0) => {
    const now = new Date();
    const d = new Date(now.getTime() + 330 * 60000);
    d.setUTCDate(d.getUTCDate() + dayOffset); d.setUTCHours(h, m, 0, 0);
    return new Date(d.getTime() - 330 * 60000);
  };
  const t6 = ist(0, 18);
  return [
    ...(t6 > new Date(Date.now() + 30 * 60000) ? [['Today 6 pm', t6]] : [['Tomorrow 9:30 am', ist(1, 9, 30)]]),
    ['Tomorrow 11 am', ist(1, 11)], ['In 3 days', ist(3, 11)],
  ];
}
export function pickTime(title) {
  const d = document.getElementById('confirm');
  const opts = quickTimes();
  d.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div><h2 class="sheet-title">${esc(title)}</h2>
    <div class="sheet-actions">${opts.map(([l], i) => `<button class="btn btn-outline" data-t="${i}">${esc(l)}</button>`).join('')}
      <label class="field">Pick a time<input type="datetime-local" id="pt"></label>
      <button class="btn btn-primary" data-ok>Set reminder</button><button class="btn btn-ghost" data-no>Cancel</button></div>`;
  return new Promise((resolve) => {
    const done = (v) => { d.close(); resolve(v); };
    d.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => done(opts[Number(b.dataset.t)][1].toISOString()); });
    d.querySelector('[data-ok]').onclick = () => { const v = d.querySelector('#pt').value; if (v) done(new Date(v + ':00+05:30').toISOString()); else toast('Pick a time first'); };
    d.querySelector('[data-no]').onclick = () => done(null);
    d.oncancel = (e) => { e.preventDefault(); done(null); };
    d.showModal();
  });
}

/* ---------- Today's follow-ups ---------- */
export async function renderToday(ctx, _p, view, alive) {
  view.innerHTML = pageHeader("Today's follow-ups") + loading();
  const [t, cfg] = await Promise.all([rpc('contacted_today'), pitchConfig()]);
  if (!alive()) return;
  const done = ctx.state.todayDone && ctx.state.todayDone.day === new Date().toDateString() ? ctx.state.todayDone : (ctx.state.todayDone = { day: new Date().toDateString(), ids: {} });
  const groups = [
    ['Answer first · replied', (t.answer || []).map((x) => ({ key: 'a' + x.id, ...x, cta: 'Reply', act: 'thread' }))],
    ['WhatsApp follow-ups · one tap', (t.wa || []).map((x) => ({ key: 'w' + x.outreach_id, ...x, why: `Follow-up ${x.step} of ${x.total}: ${String(x.text || '').slice(0, 70)}…`, cta: 'Send', act: 'wa' }))],
    ['Call back', (t.callback || []).map((x) => ({ key: 'c' + x.id, ...x, cta: 'Call', act: 'call' }))],
  ].filter((g) => g[1].length);
  const all = groups.flatMap((g) => g[1]);
  const n = all.filter((x) => done.ids[x.key]).length;
  const left = all.length - n;
  const hrs = (cfg.outreach?.send_hours_ist || [9, 19]).map((h) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`).join(' to ');

  view.innerHTML = `${pageHeader("Today's follow-ups")}
    <section class="card today-head">
      <span class="ring ring-hot" style="--p:${all.length ? Math.round((n / all.length) * 100) : 100}%;--s:60px" role="img" aria-label="${n} of ${all.length} done"><b>${n}/${all.length}</b></span>
      <div><strong>${all.length ? (left ? `${left} left, about ${left * 2} minutes` : 'All done for today') : 'Nothing needs your phone today'}</strong>
        <small class="muted">Emails go out by themselves. These need your phone.</small></div>
    </section>
    ${groups.map(([title, items]) => `<h2 class="mini-title">${esc(title)}</h2>${items.map((x) => {
      const isDone = !!done.ids[x.key];
      return `<div class="td ${isDone ? 'done' : ''}">
        <button class="td-main" data-open="${x.id}"><strong>${esc(x.name)}</strong><small>${esc(x.why || '')}</small></button>
        ${isDone ? `<span class="pill ok">${icon('check', 'inline')}Done</span>`
          : `<button class="btn btn-small ${x.act === 'wa' ? 'btn-wa' : x.act === 'call' ? 'btn-outline' : 'btn-primary'}" data-act="${x.key}">${esc(x.cta)}</button>
             <button class="btn btn-small btn-ghost" data-done="${x.key}" aria-label="Mark ${esc(x.name)} done">${icon('check')}</button>`}
      </div>`;
    }).join('')}`).join('')}
    <p class="note-box">Also going out automatically today: ${t.auto_today || 0} email follow-up${t.auto_today === 1 ? '' : 's'}. Emails only go out ${esc(hrs)}.</p>`;

  const mark = async (x) => {
    done.ids[x.key] = 1;
    if (x.act !== 'wa') await rpc('touch_lead', { p_id: x.id }).catch(() => {});
    ctx.rerender();
  };
  view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => ctx.go('thread', { id: b.dataset.open }); });
  view.querySelectorAll('[data-done]').forEach((b) => { b.onclick = () => mark(all.find((x) => x.key === b.dataset.done)); });
  view.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      const x = all.find((y) => y.key === b.dataset.act);
      if (x.act === 'thread') { ctx.go('thread', { id: x.id }); return; }
      if (x.act === 'wa') {
        try { await sendWaFollowup(x); toast('Recorded. Tap Send in WhatsApp.'); await mark(x); } catch (e) { toast(e.message); }
        return;
      }
      if (x.phone) location.href = `tel:${String(x.phone).replace(/[^\d+]/g, '')}`;
      await rpc('touch_lead', { p_id: x.id }).catch(() => {});
      done.ids[x.key] = 1;
      setTimeout(() => ctx.go('outcome', { id: x.id }), 700);
    };
  });
}

/* ---------- How did the call go? ---------- */
const OUTCOMES = [
  ['meet', 'Interested', 'Wants a meeting', 'Stage moves to Talking. A reminder is set for the meeting.', true],
  ['cb', 'Call back', 'Busy, try later', 'Stays in Replied. You get a phone alert at the time you pick.', true],
  ['prop', 'Send proposal', 'Asked for details', 'Stage moves to Proposal sent. A nudge is set for 2 days later.', false],
  ['won', 'Won', 'Said yes', 'Stage moves to Won and the lead is added to AUR Desk as a client.', false],
  ['no', 'Not interested', 'Said no for now', 'Moves to Lost. Comes back to Future prospects after 90 days quiet.', false],
  ['bad', 'Wrong number', 'Or switched off', 'The number is removed so it is never called or messaged again. Email and Instagram stay.', false],
];
const TOOK = ['Online Kickstart', 'Website', 'Social media', 'Google profile', 'Ads', 'Printing'];

export async function renderOutcome(ctx, { id, preset }, view, alive) {
  view.innerHTML = pageHeader('How did the call go?') + loading();
  const rows = await rest(`v_leads?id=eq.${enc(id)}&select=*`);
  if (!alive()) return;
  const l = rows[0];
  if (!l) { view.innerHTML = pageHeader('How did the call go?') + '<div class="empty">Lead not found.</div>'; return; }
  const st = { o: preset || 'meet', w: 1, took: new Set(), at: null };
  const times = quickTimes();

  function draw() {
    const o = OUTCOMES.find((x) => x[0] === st.o);
    view.innerHTML = `${pageHeader('How did the call go?', { sub: l.name })}
      <div class="oc-grid" role="radiogroup" aria-label="Outcome">${OUTCOMES.map(([k, t, s]) => `<button role="radio" aria-checked="${st.o === k}" class="oc oc-${k}" data-o="${k}"><strong>${esc(t)}</strong><small>${esc(s)}</small></button>`).join('')}</div>
      <p class="note-box"><strong>What happens next:</strong> ${esc(o[3])}</p>
      ${o[4] ? `<h2 class="mini-title">Remind me</h2><div class="chips wrap">${times.map(([t], i) => `<button class="chip" aria-pressed="${st.w === i}" data-w="${i}">${esc(t)}</button>`).join('')}
        <button class="chip" aria-pressed="${st.w === -1}" data-w="-1">${st.at && st.w === -1 ? esc(new Date(st.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : 'Pick a time'}</button></div>` : ''}
      ${st.o === 'won' ? `<h2 class="mini-title">What did they take?</h2><div class="chips wrap">${TOOK.map((t) => `<button class="chip" aria-pressed="${st.took.has(t)}" data-took="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <p class="muted small">Saving opens AUR Desk so you can start onboarding.</p>` : ''}
      <label class="field">Note<textarea id="note" rows="3" placeholder="e.g. Wants the website back first, Instagram later. Free after 6 pm.">${esc(st.note || '')}</textarea></label>
      <div class="action-bar"><button class="btn btn-primary btn-block" data-save>Save</button></div>`;
    bind();
  }
  function bind() {
    const keepNote = () => { st.note = view.querySelector('#note').value; };
    view.querySelectorAll('[data-o]').forEach((b) => { b.onclick = () => { keepNote(); st.o = b.dataset.o; draw(); }; });
    view.querySelectorAll('[data-took]').forEach((b) => { b.onclick = () => { keepNote(); const t = b.dataset.took; if (st.took.has(t)) st.took.delete(t); else st.took.add(t); draw(); }; });
    view.querySelectorAll('[data-w]').forEach((b) => {
      b.onclick = async () => {
        keepNote();
        const w = Number(b.dataset.w);
        if (w === -1) { const at = await pickTime('When should I remind you?'); if (!at) return; st.at = at; }
        st.w = w; draw();
      };
    });
    view.querySelector('[data-save]').onclick = async (e) => {
      keepNote();
      const btn = e.currentTarget;
      const o = OUTCOMES.find((x) => x[0] === st.o);
      if (st.o === 'bad' && !(await confirmBox({ title: 'Remove this number?', text: `${l.phone || l.whatsapp || 'The number'} will not be called or messaged again.`, ok: 'Remove number', danger: true }))) return;
      const at = o[4] ? (st.w === -1 ? st.at : times[st.w][1].toISOString()) : null;
      btn.disabled = true;
      try {
        await rpc('log_call', { p: { lead_id: l.id, outcome: st.o, at, note: st.note || '', took: [...st.took] } });
        toast({ meet: 'Saved. Meeting reminder set.', cb: 'Saved. You will be reminded.', prop: 'Saved. Nudge set for 2 days later.', won: 'Saved as Won', no: 'Saved as Lost', bad: 'Number removed' }[st.o]);
        if (st.o === 'won') { await won(ctx, { ...l, status: 'contacted' }); return; }
        ctx.back();
      } catch (err) { toast(err.message.replace(/^Server said: /, '')); btn.disabled = false; }
    };
  }
  draw();
}
