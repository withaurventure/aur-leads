// Connections & health: is every part of the agent running? Problems in plain words, "Run now" and the log.
import { rpc, rest, enc } from '../api.js';
import { esc, icon, num, timeAgo, toast, loading, fmtTime, pageHeader } from '../ui.js';

const ago = (t) => (t ? timeAgo(t) : 'never');

// one entry per part, in plain words
export function healthParts(h) {
  const st = (s) => (s === 'none' ? 'warn' : s);
  const c = h.collect || {}, e = h.enrich || {}, w = h.web3 || {}, m = h.mail || {}, t = h.tenders || {}, p = h.push || {};
  return [
    { id: 'db', name: 'Supabase database', state: 'ok', short: 'Working',
      sub: `${num(h.numbers?.leads_total)} leads stored`,
      detail: `Your data, the scheduled jobs and the functions answer. Checked ${ago(h.checked_at)}.` },
    { id: 'collect', run: 'collect', job: 'collect', name: 'Lead search', state: st(c.state),
      short: c.state === 'bad' ? (c.error ? 'Last run failed' : `Stopped: last success ${ago(c.last_ok)}`) : c.state === 'none' ? 'Not run yet' : c.state === 'warn' ? `Slow: last success ${ago(c.last_ok)}` : 'Working',
      sub: `Geoapify · every 20 min · last run ${ago(c.last_run)}`,
      detail: c.error ? `The last run failed: ${c.error}` : c.last_run ? `Last run found ${num(c.found)} places and added ${num(c.inserted)} new leads.` : 'No search has run yet. Check the collect function in Supabase.' },
    { id: 'enrich', run: 'enrich', job: 'enrich', name: 'Website reader', state: st(e.state),
      short: e.state === 'bad' ? (e.error ? 'Last run failed' : `Stopped: last success ${ago(e.last_ok)}`) : e.state === 'warn' ? `Slow: last success ${ago(e.last_ok)}` : e.state === 'none' ? 'Not run yet' : 'Working',
      sub: 'Finds emails, Instagram and website problems',
      detail: `${e.error ? `The last run failed: ${e.error} ` : ''}${num(e.pending)} websites are waiting to be read. Last run read ${num(e.found)}.` },
    (() => {
      const snd = h.senders || [];
      const nm = (x) => (x.brand === 'studio' ? 'Studio' : x.brand === 'printing' ? 'Printing' : 'Venture');
      const bad = snd.filter((x) => x.state === 'bad');
      const off = snd.filter((x) => x.state === 'none');
      const state = bad.length || (m.state === 'bad') ? 'bad' : off.length === snd.length && snd.length ? 'warn' : off.length || m.state === 'warn' || snd.some((x) => x.state === 'warn') ? 'warn' : m.state === 'none' ? 'warn' : 'ok';
      return { id: 'mail', go: 'set-senders', name: 'Gmail sending accounts', state,
        short: bad.length ? `${nm(bad[0])} is set up with the wrong Gmail` : off.length ? `${off.map(nm).join(', ')} not connected` : m.state === 'bad' ? 'Emails are failing' : m.state === 'warn' ? 'One email failed' : 'Working',
        sub: `${num(m.sent_today)} sent today · ${num(m.replies_7d)} replies this week`,
        detail: `${snd.map((x) => `${nm(x)} (${x.email}): ${x.state === 'ok' ? `connected, inbox checked ${ago(x.last_check_at)}` : x.state === 'bad' ? `script runs in ${x.verified_email}` : x.state === 'none' ? 'not connected' : (x.last_error || 'connected, not tested or inbox not checked lately')}.`).join(' ')}${m.failed_24h ? ` ${m.failed_24h} failed in the last day: ${m.last_error || 'no details'}.` : ''}${m.bounced_7d ? ` ${m.bounced_7d} bounced this week.` : ''} Fix it in Sending accounts.` };
    })(),
    { id: 'tenders', name: 'Tender alerts', state: st(t.state),
      short: t.state === 'warn' ? `No tender email for ${ago(t.last_email).replace(' ago', '')}` : t.state === 'none' ? 'Not set up yet' : 'Working',
      sub: `Gmail bridge · ${num(t.open_good)} good tenders open`,
      detail: t.last_email ? `Last tender email read ${ago(t.last_email)}. If your tender site still sends alerts, check the Gmail script's trigger.` : 'No tender email has been read yet.' },
    { id: 'web3', run: 'web3', job: 'web3-jobs', name: 'Web3 jobs', state: st(w.state),
      short: w.state === 'bad' ? (w.error ? 'Last run failed' : `Stopped: last success ${ago(w.last_ok)}`) : w.state === 'none' ? 'Not run yet' : w.state === 'warn' ? `Late: last success ${ago(w.last_ok)}` : 'Working',
      sub: 'web3.career · once a day',
      detail: w.error ? `The last run failed: ${w.error}. If it says the token was refused, check the web3.career token in your Supabase secrets, then tap Run now.` : w.last_run ? `Last run ${ago(w.last_run)} found ${num(w.found)} companies.` : 'It has not run yet. Tap Run now.' },
    { id: 'push', name: 'Phone alerts', state: p.state === 'none' ? 'warn' : p.state,
      short: p.state === 'none' ? 'No phone set up' : p.state === 'warn' ? 'Some alerts are stuck' : 'Working',
      sub: `${num(p.devices)} device${p.devices === 1 ? '' : 's'} · last delivered ${ago(p.last_ok)}`,
      detail: p.state === 'none' ? 'Turn on phone alerts in Alert settings.' : p.waiting ? `${p.waiting} alerts are waiting to be sent. Check the notify function in Supabase.` : p.failing ? `${p.failing} device(s) failed last time. Remove old devices in Alert settings.` : 'Alerts reach your phone.' },
  ];
}

export async function renderSetHealth(ctx, _p, view, alive) {
  view.innerHTML = pageHeader('Connections & health') + loading();
  const h = await rpc('agent_health');
  if (!alive()) return;
  const parts = healthParts(h);
  const ok = parts.filter((p) => p.state === 'ok').length;
  const n = h.numbers || {};
  const open = ctx.state.healthOpen ?? (parts.find((p) => p.state === 'bad') || {}).id;
  const label = { ok: 'Working', warn: 'Check', bad: 'Problem' };

  view.innerHTML = `
    ${pageHeader('Connections & health')}
    <section class="card health-sum">
      <span class="ring ring-${ok === parts.length ? 'hot' : 'warm'}" style="--p:${Math.round((ok / parts.length) * 100)}%;--s:64px" role="img" aria-label="${ok} of ${parts.length} parts working"><b>${ok}/${parts.length}</b></span>
      <div><strong>${ok === parts.length ? 'Everything is running' : parts.some((p) => p.state === 'bad') ? 'Something needs you' : 'Mostly healthy'}</strong>
        <small class="muted">Checked ${esc(fmtTime(h.checked_at))}. Tap a part for details.</small></div>
      <button class="icon-btn" data-refresh aria-label="Check again">${icon('refresh')}</button>
    </section>
    <div class="mini-kpis three-up">
      <div class="mini-kpi"><b>${num(n.found_today)}</b><span>leads found today</span></div>
      <div class="mini-kpi"><b>${num(n.emails_today)} / ${num(n.email_cap)}</b><span>emails sent today</span></div>
      <div class="mini-kpi"><b>${num(n.credits_today)}${n.credits_cap ? ' / ' + num(n.credits_cap) : ''}</b><span>Geoapify credits today</span></div>
    </div>
    <div class="health-list">${parts.map((p) => `
      <div class="hp ${p.state}">
        <button class="hp-head" aria-expanded="${open === p.id}" data-open="${p.id}">
          <span class="hdot ${p.state}" aria-hidden="true"></span>
          <span class="set-text"><strong>${esc(p.name)}</strong><small>${esc(p.sub)}</small></span>
          <span class="pill ${p.state}">${esc(p.state === 'ok' ? label.ok : p.short.length < 22 ? p.short : label[p.state])}</span></button>
        ${open === p.id ? `<div class="hp-body"><p>${esc(p.detail)}</p>
          ${p.go ? `<div class="two"><button class="btn btn-small btn-primary" data-goto="${p.go}">${icon('at')}Open Sending accounts</button></div>` : ''}
          ${p.run || p.job ? `<div class="two">${p.run ? `<button class="btn btn-small btn-outline" data-run="${p.run}">${icon('refresh')}Run now</button>` : ''}${p.job ? `<button class="btn btn-small btn-ghost" data-log="${p.job}">${icon('list')}View log</button>` : ''}</div>` : ''}
        </div>` : ''}
      </div>`).join('')}</div>
    <p class="note-box">${icon('lock', 'inline')}API keys are never shown or typed in the app. They live only in your Supabase secrets.</p>`;

  view.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { ctx.state.healthOpen = open === b.dataset.open ? '' : b.dataset.open; ctx.rerender(); }; });
  view.querySelector('[data-refresh]').onclick = () => ctx.rerender();
  view.querySelectorAll('[data-goto]').forEach((b) => { b.onclick = () => ctx.go(b.dataset.goto); });
  view.querySelectorAll('[data-run]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      try { await rpc('run_job_now', { p_job: b.dataset.run }); toast('Started. Check again in a minute or two.'); }
      catch (e) { toast(e.message.replace(/^Server said: /, '')); }
      b.disabled = false;
    };
  });
  view.querySelectorAll('[data-log]').forEach((b) => { b.onclick = () => showLog(b.dataset.log); });
}

async function showLog(job) {
  const d = document.getElementById('confirm');
  d.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div><h2 class="sheet-title">Last runs</h2>${loading()}`;
  d.showModal();
  try {
    const rows = await rest(`run_log?job=eq.${enc(job)}&select=started_at,finished_at,found,inserted,error&order=started_at.desc&limit=10`);
    d.innerHTML = `<div class="sheet-handle" aria-hidden="true"></div><h2 class="sheet-title">Last runs</h2>
      ${rows.length ? `<ul class="log-list">${rows.map((r) => `<li class="${r.error ? 'bad' : ''}">
        <strong>${esc(new Date(r.started_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</strong>
        <span>${r.error ? esc(r.error.slice(0, 200)) : `found ${num(r.found)} · added ${num(r.inserted)}${r.finished_at ? '' : ' · still running or stopped'}`}</span></li>`).join('')}</ul>` : '<p class="sheet-text">No runs yet.</p>'}
      <div class="sheet-actions"><button class="btn btn-ghost" data-no>Close</button></div>`;
  } catch (e) {
    d.innerHTML = `<p class="sheet-text">${esc(e.message)}</p><div class="sheet-actions"><button class="btn btn-ghost" data-no>Close</button></div>`;
  }
  d.querySelector('[data-no]').onclick = () => d.close();
}
