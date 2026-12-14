// AUR Leads — the two brands a pitch can be sent as, and the editable pitch settings
// (services, contact lines, sender name), which are saved in Supabase → settings → pitch_config.
import { rest } from './api.js';

export const BRANDS = {
  studio: {
    id: 'studio',
    logo: 'logos/aur-studio.png',
    // colours read from your logo files
    primary: '#7C5BB3', dark: '#2C2B6E', soft: '#ECEAF5', accent: '#383495',
  },
  printing: {
    id: 'printing',
    logo: 'logos/aur-printing-studio.png',
    primary: '#344B9B', dark: '#1F3373', soft: '#E6ECFF', accent: '#5395D1',
  },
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
    const rows = await rest('settings?key=in.(pitch_config,outreach)&select=key,value');
    const v = rows.find((r) => r.key === 'pitch_config')?.value || {};
    const o = rows.find((r) => r.key === 'outreach')?.value || {};
    cached = {
      studio: { ...DEFAULTS.studio, ...(v.studio || {}), starter: { ...DEFAULTS.studio.starter, ...(v.studio?.starter || {}) } },
      printing: { ...DEFAULTS.printing, ...(v.printing || {}), starter: { ...DEFAULTS.printing.starter, ...(v.printing?.starter || {}) } },
      sender: v.sender || DEFAULTS.sender,
      dailyGoal: Number(v.dailyGoal) || DEFAULTS.dailyGoal,
      confirmSend: v.confirmSend !== false,
      // from settings → outreach (saved in Settings → Outreach & offers)
      followupDays: Array.isArray(o.followup_days) ? o.followup_days.map(Number) : [3, 7],
      outreach: { daily_email_cap: 40, send_hours_ist: [9, 19], skip_sundays: true, ...o },
    };
  } catch {
    cached = cached || structuredClone(DEFAULTS);
  }
  return cached;
}

export async function savePitchConfig(full) {
  const { followupDays, outreach, ...cfg } = full;     // those two live in settings → outreach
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
