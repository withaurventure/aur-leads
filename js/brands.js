// AUR Leads — the two brands a pitch can be sent as, and the editable pitch settings
// (services, contact lines, sender name), which are saved in Supabase → settings → pitch_config.
import { rest } from './api.js';

export const BRANDS = {
  studio: {
    id: 'studio',
    logo: 'logos/aur-studio-horizontal.png',   // full logo (symbol + name): printed sheets and PDFs
    mark: 'logos/aur-studio-symbol.png',        // symbol only: small square spots in the app
    // colours from the AUR Studio brand kit (Dec 2026)
    primary: '#7C5BB3', dark: '#2E2C77', soft: '#F1EDF8', accent: '#3D3A9A',
  },
  printing: {
    id: 'printing',
    logo: 'logos/aur-printing-studio-horizontal.png',
    mark: 'logos/aur-printing-studio-symbol.png',
    // colours from the AUR Printing Studio brand kit (Dec 2026)
    primary: '#1F4FBF', dark: '#14213D', soft: '#EAF0FC', accent: '#E63329',
  },
};

// The three Gmail accounts emails are sent from (Settings → Sending accounts)
export const SEND_AS = {
  studio: { label: 'AUR Studio', email: 'withaurstudio@gmail.com' },
  printing: { label: 'AUR Printing Studio', email: 'withaurprintingstudio@gmail.com' },
  venture: { label: 'AUR Venture', email: 'withaurventure@gmail.com' },
};

const DEFAULTS = {
  studio: {
    name: 'AUR Studio', tagline: 'Credible by Design.',
    whatsapp: '+91 92784 33556', email: 'withaurstudio@gmail.com', handle: '@withaurstudio',
    services: [
      'Social media management | A steady, professional presence on Instagram and Facebook',
      'Google profile growth | More calls and visits from Google Search and Maps',
      'Performance marketing | Ad campaigns aimed at enquiries, managed and reported',
      'Community management | Replies, reviews and messages handled on time',
    ],
    // a small first job that is easy to say yes to (no price here: cost is agreed in the conversation)
    starter: {
      name: 'Online Kickstart',
      includes: 'your Google profile completed and fixed, a WhatsApp enquiry button, and 4 branded posts in your colours, done in 7 days',
    },
  },
  printing: {
    name: 'AUR Printing Studio', tagline: 'Big Prints. Bold Impressions.',
    whatsapp: '+91 92784 33556', email: '', handle: '',
    services: [
      'Flex banners & hoardings | Indoor and outdoor, any size',
      'Posters & pamphlets | Bulk runs for campaigns and admissions',
      'Standees & signage | Reception, OPD, shop and event signage',
      'Visiting cards & letterheads | Consistent brand stationery',
      'Bulk forms & registers | Printed and bound to your format',
    ],
    starter: {
      name: 'First-order offer',
      includes: 'free design for your first bulk order, with a proof on WhatsApp before anything is printed',
    },
  },
  dailyGoal: 10,
  sender: 'Shashank Mishra',
};

let cached = null;
export async function pitchConfig(force = false) {
  if (cached && !force) return cached;
  try {
    const [rows, snd] = await Promise.all([
      rest('settings?key=in.(pitch_config,outreach)&select=key,value'),
      rest('senders?select=brand,email,from_name,signature,mail_url,verified_email').catch(() => []),
    ]);
    const v = rows.find((r) => r.key === 'pitch_config')?.value || {};
    const o = rows.find((r) => r.key === 'outreach')?.value || {};
    const senders = {};
    for (const [k, d] of Object.entries(SEND_AS)) {
      const x = snd.find((r) => r.brand === k) || {};
      senders[k] = { ...d, email: x.email || d.email, from_name: x.from_name || `${v.sender || DEFAULTS.sender} · ${d.label}`, signature: x.signature || '',
        connected: !!x.mail_url, wrong: !!(x.verified_email && x.email && x.verified_email.toLowerCase() !== x.email.toLowerCase()) };
    }
    cached = {
      studio: { ...DEFAULTS.studio, ...(v.studio || {}), starter: { ...DEFAULTS.studio.starter, ...(v.studio?.starter || {}) } },
      printing: { ...DEFAULTS.printing, ...(v.printing || {}), starter: { ...DEFAULTS.printing.starter, ...(v.printing?.starter || {}) } },
      sender: v.sender || DEFAULTS.sender,
      dailyGoal: Number(v.dailyGoal) || DEFAULTS.dailyGoal,
      confirmSend: v.confirmSend !== false,
      // from settings → outreach (saved in Settings → Outreach & offers)
      followupDays: Array.isArray(o.followup_days) ? o.followup_days.map(Number) : [3, 7],
      outreach: { daily_email_cap: 15, send_hours_ist: [9, 19], skip_sundays: true, ...o },
      senders,
    };
  } catch {
    cached = cached || { ...structuredClone(DEFAULTS), senders: structuredClone(SEND_AS), followupDays: [3, 7], outreach: { daily_email_cap: 15, send_hours_ist: [9, 19] } };
  }
  return cached;
}

export async function savePitchConfig(full) {
  const { followupDays, outreach, senders, ...cfg } = full;     // those live in settings → outreach and the senders table
  const rows = await rest('settings?key=eq.pitch_config&select=key');
  if (rows.length) await rest('settings?key=eq.pitch_config', { method: 'PATCH', body: { value: cfg } });
  else await rest('settings', { method: 'POST', body: { key: 'pitch_config', value: cfg } });
  cached = { ...full };
}
export const forgetConfig = () => { cached = null; };

// "Title | description" → { title, text }
export const parseService = (s) => {
  const [title, ...rest] = String(s).split('|');
  return { title: title.trim(), text: rest.join('|').trim() };
};

// Which brand a lead is pitched as by default
export const defaultBrand = (lead) => (lead.brand === 'printing' ? 'printing' : 'studio');
