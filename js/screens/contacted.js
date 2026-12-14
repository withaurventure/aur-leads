// Contacted: everyone you have messaged, by stage. What needs you today at the top,
// each row shows the last message, the next step and how many messages went out.
import { rest, rpc, q, enc } from '../api.js';
import { esc, icon, num, timeAgo, loading, emptyBox } from '../ui.js';

export const STAGES = [
  ['waiting', 'Waiting', 'stage=eq.waiting', 'Sent and waiting. Follow-ups go out by themselves until they reply.'],
  ['replied', 'Replied', 'stage=eq.replied', 'They wrote back. Answer within the hour for the best chance.'],
  ['talking', 'Talking', 'stage=eq.meeting', 'Calls and meetings in progress.'],
  ['proposal', 'Proposal sent', 'stage=eq.proposal', 'Waiting for a yes. Nudge after 2 days.'],
  ['won', 'Won', 'stage=eq.won', 'New clients. Nice work.'],
  ['closed', 'No reply / lost', 'stage=in.(no_reply,lost,stopped)', 'Closed. They come back to Future prospects after 90 days quiet.'],
];
const PAGE = 40;
const day = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

function rowParts(l) {
  const channel = l.messaged_at ? '' : '';
  let last = '', tag = '', next = '', hot = false;
  if (l.stage === 'replied') {
    last = l.reply_snippet ? `“${l.reply_snippet.slice(0, 110)}”` : `Replied by ${l.replied_via || 'email'}`;
    tag = l.replied_at ? `Replied ${timeAgo(l.replied_at)}` : 'Replied'; next = 'Answer now'; hot = true;
  } else if (l.stage === 'waiting') {
    if (l.o_state === 'active' && l.wa_pending_step != null) { last = `WhatsApp follow-up ${l.wa_pending_step} is ready`; next = 'Send it now'; hot = true; }
    else if (l.o_state === 'active') { last = `Message${l.current_step ? ` and ${l.current_step} follow-up${l.current_step === 1 ? '' : 's'}` : ''} sent`; next = l.next_step_at ? `Next follow-up ${day(l.next_step_at)}` : 'Waiting'; }
    else { last = l.messaged_at ? `Messaged ${day(l.messaged_at)}` : 'Contacted'; next = 'Follow up by hand'; }
    tag = l.messaged_at ? `Day ${Math.max(0, Math.floor((Date.now() - new Date(l.messaged_at)) / 864e5))}` : '';
  } else if (l.stage === 'meeting') { last = 'Meeting or call in progress'; next = l.next_followup_at ? `Reminder ${day(l.next_followup_at)}` : 'Set a reminder'; tag = l.last_event_at ? timeAgo(l.last_event_at) : ''; }
  else if (l.stage === 'proposal') { last = 'Proposal sent'; next = l.next_followup_at ? `Nudge ${day(l.next_followup_at)}` : 'Nudge them'; tag = l.last_event_at ? timeAgo(l.last_event_at) : ''; }
  else if (l.stage === 'won') { last = 'Client'; next = 'Open in AUR Desk'; tag = l.last_event_at ? timeAgo(l.last_event_at) : ''; }
  else { last = l.stage === 'lost' ? 'Not interested' : l.stage === 'stopped' ? 'Do not contact' : 'No reply after the follow-ups'; next = 'Back in Future prospects after 90 days'; tag = l.last_event_at ? timeAgo(l.last_event_at) : ''; }
  return { last, tag, next, hot, channel };
}

export async function renderContacted(ctx, _p, view, alive) {
  const f = (ctx.state.contacted ||= { stage: '', q: '' });
  view.innerHTML = loading();
  const [sum, today] = await Promise.all([rpc('contacted_summary'), rpc('contacted_today').catch(() => ({}))]);
  if (!alive()) return;
  const counts = sum.stages || {};
  if (!f.stage) f.stage = counts.replied ? 'replied' : 'waiting';
  const st = STAGES.find((s) => s[0] === f.stage) || STAGES[0];
  const todo = { a: (today.answer || []).length, w: (today.wa || []).length, c: (today.callback || []).length };
  const todoN = todo.a + todo.w + todo.c;
  const rate = sum.month_sent ? Math.round((100 * sum.month_replied) / sum.month_sent) : 0;

  view.innerHTML = `
    <header class="page-head plain"><div class="page-head-text"><h1>Contacted</h1>
      <small>${num(sum.in_progress)} in progress${sum.month_sent ? ` · ${rate}% reply rate this month` : ''}</small></div>
      <button class="icon-btn" data-results aria-label="What's working">${icon('pulse')}</button></header>
    ${todoN ? `<button class="todo-banner" data-today>
      <span class="tb-n">${todoN}</span>
      <span class="set-text"><strong>${todoN} thing${todoN === 1 ? '' : 's'} need${todoN === 1 ? 's' : ''} you today</strong>
        <small>${[todo.a && `${todo.a} repl${todo.a === 1 ? 'y' : 'ies'}`, todo.w && `${todo.w} WhatsApp follow-up${todo.w === 1 ? '' : 's'}`, todo.c && `${todo.c} call${todo.c === 1 ? '' : 's'} back`].filter(Boolean).join(' · ')}</small></span>${icon('right', 'chev')}</button>` : ''}
    <form class="search" role="search" id="c-search">${icon('search')}
      <label class="sr-only" for="cq">Search contacted leads</label>
      <input id="cq" type="search" placeholder="Search name, phone, city" value="${esc(f.q)}" enterkeyhint="search" autocomplete="off"></form>
    <div class="stage-tabs" role="tablist" aria-label="Stage">
      ${STAGES.map(([k, label]) => `<button role="tab" aria-selected="${f.stage === k}" data-stage="${k}" class="st-${k}"><span class="st-dot" aria-hidden="true"></span>${esc(label)} <b>${num(counts[k] || 0)}</b></button>`).join('')}
    </div>
    <p class="muted small pad">${esc(st[3])}</p>
    <div id="rows" class="c-rows">${loading()}</div>
    <div id="more"></div>`;

  let offset = 0, rows = [];
  const query = () => {
    const p = ['select=*', st[2]];
    const t = (f.q || '').trim();
    if (t) { const v = q(`*${t}*`); p.push(`or=(${enc(`name.ilike.${v},phone.ilike.${v},city.ilike.${v},email.ilike.${v}`)})`); }
    p.push('order=replied_at.desc.nullslast,next_step_at.asc.nullslast,last_event_at.desc.nullslast', `limit=${PAGE}`, `offset=${offset}`);
    return 'v_pipeline?' + p.join('&');
  };
  async function load(append = false) {
    const res = await rest(query(), { count: true });
    if (!alive()) return;
    rows = append ? rows.concat(res.rows) : res.rows;
    const box = view.querySelector('#rows');
    box.innerHTML = rows.length ? rows.map((l) => {
      const r = rowParts(l);
      const total = Math.max(1, l.total_steps || 1);
      const sentN = l.messaged_at ? Math.min(total, (l.current_step || 0) + 1) : 0;
      return `<button class="c-row" data-lead="${l.id}">
        <span class="c-top"><strong>${esc(l.name)}</strong>${r.tag ? `<span class="pill ${r.hot ? 'bad' : ''}">${esc(r.tag)}</span>` : ''}</span>
        <span class="muted small">${esc([l.category, l.city].filter(Boolean).join(' · '))}</span>
        <span class="c-last">${esc(r.last)}</span>
        <span class="c-foot"><span class="c-next ${r.hot ? 'hot' : ''}">${icon('arrow', 'inline')}${esc(r.next)}</span>
          ${l.messaged_at ? `<span class="c-steps" role="img" aria-label="Messages sent: ${sentN} of ${total}">${Array.from({ length: total }, (_, i) => `<i class="${i < sentN ? 'on' : ''}"></i>`).join('')}</span>` : ''}</span>
      </button>`;
    }).join('') : emptyBox(f.q ? 'Nobody matches.' : 'Nobody in this stage.');
    const more = view.querySelector('#more');
    more.innerHTML = rows.length < res.total ? `<button class="btn btn-ghost btn-block" data-more>Show more (${num(res.total - rows.length)} left)</button>` : '';
    const m = more.querySelector('[data-more]');
    if (m) m.onclick = async () => { m.disabled = true; offset += PAGE; await load(true); };
    box.querySelectorAll('[data-lead]').forEach((el) => { el.onclick = () => ctx.go('thread', { id: el.dataset.lead }); });
  }
  view.querySelectorAll('[data-stage]').forEach((b) => { b.onclick = () => { f.stage = b.dataset.stage; ctx.rerender(); }; });
  const tb = view.querySelector('[data-today]'); if (tb) tb.onclick = () => ctx.go('ctoday');
  view.querySelector('[data-results]').onclick = () => ctx.go('results');
  let timer;
  view.querySelector('#cq').oninput = (e) => { clearTimeout(timer); timer = setTimeout(() => { f.q = e.target.value; offset = 0; load(); }, 350); };
  view.querySelector('#c-search').onsubmit = (e) => { e.preventDefault(); f.q = view.querySelector('#cq').value; offset = 0; load(); };
  await load();
}
