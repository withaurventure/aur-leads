// What a reply means (rule-based, English and Hinglish) and short suggested answers you can edit.
// Suggestions never quote a price: the cost is agreed in the conversation.

const RULES = [
  ['no', 'Not interested', /\b(not interested|no need|no thanks|don'?t (message|contact)|stop|unsubscribe|nahi chahiye|zarurat nahi|mat bhejo)\b|^no\b/i],
  ['later', 'Not now', /\b(later|busy|next (month|week|year)|after (diwali|holi|january|exams?)|abhi nahi|baad mein|filhal)\b/i],
  ['cost', 'Asked for cost', /\b(cost|price|charges?|rates?|fees?|budget|kitna|kitne ka|kya rate|quotation|quote)\b/i],
  ['call', 'Wants a call', /\b(call|phone|baat|talk|speak|meet|meeting|milte|visit|come)\b/i],
  ['work', 'Wants examples', /\b(examples?|portfolio|samples?|previous work|work done|clients?)\b/i],
  ['time', 'Asked how long', /\b(how long|kitne din|kab tak|time lagega)\b/i],
  ['yes', 'Interested', /\b(yes|haan|ha\b|ok|okay|interested|sure|please send|details|go ahead|theek|thik)\b/i],
];

export function intentOf(text = '') {
  for (const [k, label, re] of RULES) if (re.test(text)) return { k, label };
  return { k: 'other', label: 'Replied' };
}

export function suggestions(intent, lead, cfg) {
  const me = String(cfg?.sender || '').split(' ')[0] || 'Shashank';
  const doc = /clinic|hospital|dental|eye|skin|diagnos|physio|medical/i.test(`${lead.category || ''} ${lead.name || ''}`) ? 'Doctor' : 'Sir/Ma’am';
  const offer = cfg?.[lead.brand === 'printing' ? 'printing' : 'studio']?.starter?.name;
  const S = {
    yes: [`Thank you, ${doc}. Can I call you today at a time that suits you? It takes 10 minutes to explain the plan.`,
      `Thank you! I will send a short plan on WhatsApp now${offer ? `, starting with our ${offer}` : ''}. ${me}`],
    call: [`Sure, ${doc}. Would today 6 pm or tomorrow 11 am work for a 10-minute call?`, `Thank you. I will call you at the time you said. ${me}`],
    cost: [`It depends on what you need first. Can I call for 10 minutes to understand, then send a clear quote the same day?`,
      `Happy to share. Which part would you like fixed first, so the quote fits exactly that?`],
    work: [`Here is some of our recent work: [PORTFOLIO LINK]. Happy to walk you through it on a short call.`],
    time: [`Most of it is ready within 7 days. Shall I call you to explain the steps?`],
    later: [`Understood, no problem at all. I will check back in a few weeks. All the best!`],
    no: [`Thank you for letting me know. I won't message again. All the best, ${me}.`],
    other: [`Thank you for your reply, ${doc}. Would a short call today or tomorrow be easier to explain?`],
  };
  return S[intent] || S.other;
}

// Hinglish versions for leads that wrote in Hinglish
export function isHinglish(text = '') {
  return /\b(haan|nahi|kya|hai|hain|kitna|kitne|karo|kariye|mein|aap|ji|theek|thik|bhai|batao|chahiye)\b/i.test(text);
}
export function hinglish(intent, lead) {
  const doc = /clinic|hospital|dental|eye|skin|diagnos|physio|medical/i.test(`${lead.category || ''} ${lead.name || ''}`) ? 'Doctor ji' : 'ji';
  const S = {
    yes: [`Namaste ${doc}! Kya aaj 10 minute baat kar sakte hain? Main poora plan samjha deta hoon.`],
    call: [`Namaste ${doc}, aaj shaam 6 baje ya kal 11 baje, kaunsa time theek rahega?`],
    cost: [`Namaste ${doc}, kharcha aapki zarurat par depend karta hai. 10 minute baat karke same din clear quote bhej deta hoon.`],
    time: [`Namaste ${doc}! Zyada tar kaam 7 din mein ho jata hai. Kya kal ek chhoti call kar lein?`],
    work: [`Namaste ${doc}, yeh hamara kaam dekhiye: [PORTFOLIO LINK]. Call par detail mein dikha deta hoon.`],
    later: [`Bilkul ${doc}, koi baat nahi. Kuch hafton baad phir se baat karte hain.`],
    no: [`Theek hai ${doc}, bataane ke liye dhanyavaad. Dobara message nahi karunga.`],
    other: [`Namaste ${doc}, reply ke liye dhanyavaad! Kya aaj ya kal 10 minute baat ho sakti hai?`],
  };
  return S[intent] || S.other;
}
