// Outreach drafts: the first message and its follow-ups, written for one lead, for WhatsApp and email.
// Quiet by design: the first message is short, has no link and asks one question. The free check
// (audit) is offered in a follow-up and only sent once they reply.
import { SEND_AS } from './brands.js';

export const FOLLOWUP_DAYS = [3, 7];   // default; the real days come from Settings → Outreach & offers (cfg.followupDays)

const isStudio = (l) => l.segment === 'medical' || l.segment === 'web3' || l.brand === 'studio' || l.brand === 'both';
export const outreachBrand = (l) => (isStudio(l) ? 'studio' : 'printing');
// which Gmail it goes from by default (you can switch to Venture on the Send screen)
export const defaultSendAs = (l) => outreachBrand(l);
const short = (l) => String(l.name || '').replace(/[\s,]+(pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.?|inc\.?|llp|llc)\s*$/i, '').trim() || l.name;
const first = (s) => String(s || '').split(' ')[0];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const toHtml = (text) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1d2321;max-width:560px">${
  String(text).split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</p>`).join('')}</div>`;
const OPT_OUT = 'If this is not relevant, just reply "no" and I will not write again.';

// What a printing buyer of this type usually orders
export function printItems(l) {
  const t = `${l.category || ''} ${l.name || ''}`.toLowerCase();
  if (/school|vidyalaya|academy|public school|convent/.test(t)) return 'school diaries, ID cards, report cards and calendars';
  if (/coaching|institute|classes|tuition|career/.test(t)) return 'pamphlets, banners, brochures and admission forms';
  if (/college|university/.test(t)) return 'prospectus, ID cards, certificates and event banners';
  if (/hospital|clinic|diagnostic|pathology|nursing|medical|dental|lab/.test(t)) return 'prescription pads, letterheads, patient files and signage';
  if (/builder|developer|real estate|construction|properties|infra/.test(t)) return 'brochures, hoardings, site boards and flex banners';
  if (/party|election|samajwadi|bjp|congress|bsp|vidhayak|mla|neta/.test(t)) return 'posters, banners, flags, pamphlets and stickers';
  if (/hotel|restaurant|cafe|banquet|marriage|lawn|event/.test(t)) return 'menus, standees, banners and event branding';
  return 'visiting cards, letterheads, brochures and flex banners';
}
const twoItems = (l) => printItems(l).split(', ').slice(0, 2).join(' and ').replace(' and and ', ' and ');

// The one question each kind of business gets in the first message
export function firstQuestion(l) {
  if (outreachBrand(l) === 'printing') return `who handles printing orders at ${short(l)}, like ${twoItems(l)}? I would like to send you a quote for the next one.`;
  if (l.segment === 'web3') return 'who looks after your X and Telegram community right now?';
  if (l.segment === 'medical') return 'do most of your new patients find you on Google, or mostly through referrals?';
  return 'do new customers find you on Google and Instagram, or mostly by walking in?';
}

// steps[0] = first message, then: nudge, short bump, last message. Each: { day, wa, email: {subject, text, html, from_name} }
function draftBase(lead, cfg, sendAs) {
  const kind = outreachBrand(lead);
  const acct = cfg.senders?.[sendAs] || SEND_AS[sendAs] || SEND_AS[kind];
  const brandName = sendAs === 'venture' ? acct.label : (cfg[kind]?.name || acct.label);
  const N = short(lead), me = cfg.sender || 'Shashank Mishra', f = first(me);
  const from_name = acct.from_name || `${me} · ${brandName}`;
  const wa = cfg[kind]?.whatsapp;
  const sign = `\n\n${acct.signature || `${me}\n${brandName}`}${wa && !(acct.signature || '').includes(wa.replace(/\s/g, '').slice(-6)) ? `\nWhatsApp ${wa}` : ''}`;
  const hello = lead.segment === 'web3' ? 'Hi' : 'Namaste';
  const q = firstQuestion(lead);
  const intro = `I'm ${f} from ${brandName}, ${lead.segment === 'web3' ? 'a small marketing team in India' : 'Prayagraj'}.`;
  const subject = kind === 'printing' ? `Printing for ${N}` : `Quick question, ${N}`;

  const firstMsg = {
    day: 0,
    wa: `${hello} ${N} team, ${intro}\n\nQuick question: ${q}`,
    email: { subject, from_name, text: `Hello ${N} team,\n\n${intro}\n\nQuick question: ${q}\n\n${OPT_OUT}${sign}` },
  };
  const nudge = kind === 'printing' ? {
    wa: `Hi ${N} team, just following up. If anything is coming up (${printItems(lead)}), send me the item and quantity and I will share a quote the same day. ${f}`,
    email: { subject: `Re: ${subject}`, from_name, text: `Hello ${N} team,\n\nJust following up. If anything is coming up (${printItems(lead)}), reply with the item and quantity and I will share a quote the same day.${sign}` },
  } : {
    wa: `Hi ${N} team, just bumping this up. I also did a short free check of how ${N} shows up on Google${lead.segment === 'web3' ? ' and X' : ''}. Shall I send it? It takes 2 minutes to read. ${f}`,
    email: { subject: `Re: ${subject}`, from_name, text: `Hello ${N} team,\n\nJust bumping this up. I also did a short free check of how ${N} shows up online, with 3 simple things to fix. Shall I send it? It takes 2 minutes to read.${sign}` },
  };
  const bump = {
    wa: `Hi ${N} team, in case this got buried: happy to answer anything here. ${f}`,
    email: { subject: `Re: ${subject}`, from_name, text: `Hello ${N} team,\n\nIn case this got buried in your inbox: happy to answer any question here or on WhatsApp.${sign}` },
  };
  const last = kind === 'printing' ? {
    wa: `Hi ${N} team, last message from me. Please save this number for your next printing order, and you will get a quote within the day. ${f}, ${brandName}`,
    email: { subject: `Re: ${subject}`, from_name, text: `Hello ${N} team,\n\nThis is my last note. Please keep my number for your next printing order${wa ? `: ${wa}` : ''}. You will get a quote within the day.${sign}` },
  } : {
    wa: `Hi ${N} team, last message from me. If it is not the right time, no problem at all. Reply any time and I will send that free check. ${f}, ${brandName}`,
    email: { subject: `Re: ${subject}`, from_name, text: `Hello ${N} team,\n\nThis is my last note. If it is not the right time, I understand completely. Reply any time and I will send that free check.${sign}` },
  };
  return [firstMsg, nudge, bump, last].map(withHtml);
}

// The first message, then one follow-up per day you picked in Settings (0 to 3).
// The last one is always the polite "last message"; a third day adds a short bump in between.
export function draftSteps(lead, cfg, sendAs = defaultSendAs(lead)) {
  const [firstMsg, nudge, bump, last] = draftBase(lead, cfg, sendAs);
  const days = (Array.isArray(cfg.followupDays) ? cfg.followupDays : FOLLOWUP_DAYS).slice(0, 3);
  if (!days.length) return [firstMsg];
  if (days.length === 1) return [firstMsg, { ...last, day: days[0] }];
  if (days.length === 2) return [firstMsg, { ...nudge, day: days[0] }, { ...last, day: days[1] }];
  return [firstMsg, { ...nudge, day: days[0] }, { ...bump, day: days[1] }, { ...last, day: days[2] }];
}

function withHtml(s) {
  if (s.email && !s.email.html) s.email.html = toHtml(s.email.text);
  return s;
}
