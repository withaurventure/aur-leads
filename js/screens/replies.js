// Replies and alerts: everyone who wrote back, leads showing interest (audit opened again and again)
// and emails that bounced. Each reply shows what it means and short suggested answers.
import { rest, rpc } from '../api.js';
import { esc, icon, timeAgo, toast, loading, pageHeader } from '../ui.js';
import { pitchConfig } from '../brands.js';
import { telLink, waNumber } from '../leadactions.js';
import { intentOf, suggestions, isHinglish, hinglish } from '../replyhelp.js';

export async function renderReplies(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Replies and alerts') + loading();
  const since = new Date(Date.now() - 14 * 864e5).toISOString();
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const [rep, hot, bad, cfg] = await Promise.all([
    rest(`v_outreach?state=eq.replied&replied_at=gte.${since}&order=replied_at.desc&limit=30`).catch(() => []),
    rest(`audits?open_count=gte.2&last_opened_at=gte.${week}&select=lead_id,open_count,last_opened_at,lead:leads(id,name,category,brand,phone,whatsapp,status)&order=last_opened_at.desc&limit=20`).catch(() => []),
    rest(`lead_events?type=eq.send_failed&created_at=gte.${week}&select=id,lead_id,detail,created_at,lead:leads(id,name)&order=created_at.desc&limit=20`).catch(() => []),
    pitchConfig(),
  ]);
  if (!alive()) return;
  const leadIds = rep.map((r) => r.lead_id);
  const leads = leadIds.length ? await rest(`leads?id=in.(${leadIds.join(',')})&select=id,name,category,brand,phone,whatsapp,status,last_touch_at`).catch(() => []) : [];
  if (!alive()) return;
  const byId = Object.fromEntries(leads.map((l) => [l.id, l]));

  const items = [
    ...rep.filter((r) => r.replied_via !== 'call').map((r) => {
      const l = byId[r.lead_id] || { id: r.lead_id, name: r.name };
      const it = intentOf(r.reply_snippet || '');
      const hi = isHinglish(r.reply_snippet || '');
      return { k: 'reply', id: r.lead_id, name: r.name, when: r.replied_at, via: r.replied_via || 'email', intent: it, text: r.reply_snippet ? `“${r.reply_snippet}”` : 'Replied. Open the conversation to read it.',
        l, done: l.last_touch_at && new Date(l.last_touch_at) > new Date(r.replied_at), suggest: hi ? [...hinglish(it.k, l), ...suggestions(it.k, l, cfg).slice(0, 1)] : suggestions(it.k, l, cfg) };
    }),
    ...hot.filter((a) => a.lead && !['replied', 'meeting', 'won', 'lost', 'do_not_contact'].includes(a.lead.status)).map((a) => ({
      k: 'signal', id: a.lead_id, name: a.lead.name, when: a.last_opened_at, via: 'Audit page', intent: { k: 'signal', label: `Opened the audit ${a.open_count} times` },
      text: `Looked at the audit page ${a.open_count} times but has not replied yet. A good moment to call.`, l: a.lead,
      suggest: [`Namaste, I saw you had a look at the report. Shall I walk you through it on a short call?`] })),
    ...bad.filter((e) => e.lead).map((e) => ({ k: 'system', id: e.lead_id, name: `Not sent: ${e.lead.name}`, when: e.created_at, via: 'Gmail', intent: { k: 'fix', label: 'Fix needed' },
      text: e.detail || 'The email did not go through.', l: e.lead, suggest: [] })),
  ];
  const tab = ctx.state.repliesTab || 'all';
  const counts = { all: items.length, reply: items.filter((x) => x.k === 'reply').length, signal: items.filter((x) => x.k === 'signal').length, system: items.filter((x) => x.k === 'system').length };
  const shown = items.filter((x) => tab === 'all' || x.k === tab);
  const firstOpen = shown.find((x) => x.k === 'reply' && !x.done) || shown[0];
  const open = ctx.state.repliesOpen ?? (firstOpen ? firstOpen.id + firstOpen.k : '');
  const tone = { yes: 'ok', call: 'ok', time: 'ok', work: 'ok', cost: 'warn', later: '', no: '', other: 'ok', signal: 'hot', fix: 'bad' };

  view.innerHTML = `${pageHeader('Replies and alerts')}
    <div class="chips" role="group" aria-label="Show">${[['all', 'All'], ['reply', 'Replies'], ['signal', 'Hot signals'], ['system', 'System']].map(([k, l]) => `<button class="chip" aria-pressed="${tab === k}" data-tab="${k}">${l} ${counts[k]}</button>`).join('')}</div>
    ${shown.length ? `<div class="rp-list">${shown.map((r) => {
      const isOpen = open === r.id + r.k;
      const initials = r.name.replace(/^Not sent: /, '').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
      return `<article class="rp ${isOpen ? 'open' : ''} ${r.done ? 'done' : ''}">
        <button class="rp-head" data-open="${esc(r.id + r.k)}" aria-expanded="${isOpen}">
          <span class="avatar sm ${r.k}">${esc(initials)}</span>
          <span class="set-text"><strong>${esc(r.name)}</strong><small>${esc(r.text)}</small>
            <span class="rp-meta"><span class="pill ${tone[r.intent.k] || ''}">${esc(r.intent.label)}</span> via ${esc(r.via)} · ${esc(timeAgo(r.when))}${r.done ? ' · answered' : ''}</span></span></button>
        ${isOpen ? `<div class="rp-body">
          ${r.suggest.length ? `<h3>Suggested reply</h3>${r.suggest.map((s, i) => `<button class="sugg" data-sugg="${esc(r.id)}" data-i="${i}">${esc(s)}</button>`).join('')}
            <label class="field"><span class="sr-only">Your reply</span><textarea rows="3" id="rp-text">${esc(r.suggest[0])}</textarea></label>` : ''}
          <div class="rp-actions">
            ${r.k === 'system' ? `<button class="btn btn-small btn-primary" data-fix>${icon('edit')}Fix contact</button>`
              : `${waNumber(r.l) ? `<button class="btn btn-small btn-wa" data-wa="${esc(r.id)}">${icon('whatsapp')}Send on WhatsApp</button>` : ''}
                 ${telLink(r.l) ? `<a class="btn btn-small btn-outline" href="${esc(telLink(r.l))}" data-call="${esc(r.id)}">${icon('phone')}Call now</a>` : ''}`}
            <button class="btn btn-small btn-ghost" data-thread="${esc(r.id)}">Open conversation</button>
            ${r.k === 'reply' ? `<button class="btn btn-small btn-ghost" data-meeting="${esc(r.id)}">Meeting booked</button>` : ''}
          </div></div>` : ''}
      </article>`;
    }).join('')}</div>` : '<div class="empty">No replies or alerts right now. They show here as soon as someone writes back.</div>'}`;

  const cur = shown.find((x) => open === x.id + x.k);
  view.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { ctx.state.repliesTab = b.dataset.tab; ctx.state.repliesOpen = undefined; ctx.rerender(); }; });
  view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { ctx.state.repliesOpen = open === b.dataset.open ? '' : b.dataset.open; ctx.rerender(); }; });
  view.querySelectorAll('[data-sugg]').forEach((b) => { b.onclick = () => { view.querySelector('#rp-text').value = cur.suggest[Number(b.dataset.i)]; }; });
  const wa = view.querySelector('[data-wa]');
  if (wa) wa.onclick = async () => {
    const text = view.querySelector('#rp-text')?.value || '';
    window.open(`https://wa.me/${waNumber(cur.l)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    await rpc('touch_lead', { p_id: cur.id }).catch(() => {});
    rest('lead_events', { method: 'POST', body: { lead_id: cur.id, type: 'you', detail: 'Answered on WhatsApp: ' + text.slice(0, 200) } }).catch(() => {});
    toast('Marked as answered');
  };
  const call = view.querySelector('[data-call]');
  if (call) call.addEventListener('click', () => { rpc('touch_lead', { p_id: cur.id }).catch(() => {}); setTimeout(() => ctx.go('outcome', { id: cur.id }), 600); });
  const th = view.querySelector('[data-thread]'); if (th) th.onclick = () => ctx.go('thread', { id: th.dataset.thread });
  const fx = view.querySelector('[data-fix]'); if (fx) fx.onclick = () => ctx.go('rv-contacts');
  const mt = view.querySelector('[data-meeting]');
  if (mt) mt.onclick = () => ctx.go('outcome', { id: mt.dataset.meeting, preset: 'meet' });
}
