/**
 * AUR Leads: sends outreach and audit emails from THIS Gmail account, and watches it for replies.
 *
 * You deploy this same file once in each brand's Gmail:
 *   withaurstudio@gmail.com          → AUR Studio emails
 *   withaurprintingstudio@gmail.com  → AUR Printing Studio emails
 *   withaurventure@gmail.com         → everything else (AUR Venture)
 *
 * Setup in each account (about 5 minutes):
 *   1. Signed in as that account, open script.google.com → New project. Name it "AUR Leads mail".
 *      Paste this file in place of Code.gs.
 *   2. Project Settings (gear) → Script Properties → Add property:
 *        CRON_SECRET = the same value you use for the tender bridge
 *   3. Choose testMail at the top → Run → allow access. A test email arrives in this inbox.
 *   4. Deploy → New deployment → type Web app → Execute as: Me, Who has access: Anyone → Deploy.
 *      Copy the Web app URL (ends in /exec).
 *   5. In AUR Leads: Settings → Sending accounts → that brand → paste the URL → Save → Test.
 *   6. Back here: choose setupReplies → Run. It checks this inbox for replies every 15 minutes.
 * After editing this file: Deploy → Manage deployments → edit → Version: New version → Deploy.
 *
 * Only requests carrying your CRON_SECRET are accepted, and the script refuses to send if the
 * app expected a different account, so mail can never go out from the wrong address.
 */
const OUTREACH_LABEL = 'AUR Leads/Outreach';
const REPLIED_LABEL = 'AUR Leads/Replied';
const OUTREACH_RUN_URL = 'https://vtbosonrqfwhzlnjdrrh.supabase.co/functions/v1/outreach-run';

function label_(name) { return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name); }
function me_() { return String(Session.getEffectiveUser().getEmail() || '').toLowerCase(); }
function mine_() { return [me_()].concat(GmailApp.getAliases().map(function (x) { return String(x).toLowerCase(); })); }

function doPost(e) {
  var out;
  try {
    var b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('CRON_SECRET');
    if (!secret || b.secret !== secret) out = { ok: false, error: 'Not allowed' };
    else if (b.action === 'ping') out = { ok: true, account: me_(), quota: MailApp.getRemainingDailyQuota(), replies_checked: lastCheck_() };
    else if (b.expect && mine_().indexOf(String(b.expect).toLowerCase()) < 0)
      out = { ok: false, account: me_(), error: 'This script runs in ' + me_() + ', not ' + b.expect + '. Nothing was sent.' };
    else if (MailApp.getRemainingDailyQuota() < 1) out = { ok: false, account: me_(), error: 'Gmail daily sending limit reached for ' + me_() + '. Try again tomorrow.' };
    else if (b.action === 'test') out = sendTest_(b);
    else if (b.action === 'send_mail') out = sendNew_(b);
    else if (b.action === 'reply_in_thread') out = replyInThread_(b);
    else out = { ok: false, error: 'Unknown action' };
  } catch (err) {
    out = { ok: false, error: String(err && err.message || err).slice(0, 200) };
  }
  if (out && !out.account) out.account = me_();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function opts_(b) {
  var o = { name: b.from_name || 'AUR Venture' };
  if (b.html) o.htmlBody = b.html;
  if (b.reply_to) o.replyTo = b.reply_to;
  return o;
}

// A new email (first message, or audit). Returns its Gmail conversation id.
function sendNew_(b) {
  var msg = GmailApp.createDraft(b.to, b.subject, b.text || '', opts_(b)).send();
  var thread = msg.getThread();
  if (b.label) thread.addLabel(label_(b.label));
  return { ok: true, thread_id: thread.getId(), remaining: MailApp.getRemainingDailyQuota() };
}

// A follow-up inside the same conversation, so the lead sees the whole history.
function replyInThread_(b) {
  var thread = null;
  try { thread = b.thread_id ? GmailApp.getThreadById(b.thread_id) : null; } catch (e) { thread = null; }
  if (!thread) return sendNew_(b);
  var msgs = thread.getMessages();
  var draft = msgs[msgs.length - 1].createDraftReplyAll(b.text || '', opts_(b));
  var to = String(draft.getMessage().getTo() || '').toLowerCase();
  if (to.indexOf(String(b.to).toLowerCase()) < 0) {        // reply would not reach the lead: send fresh instead
    draft.deleteDraft();
    return sendNew_({ to: b.to, subject: 'Re: ' + String(b.subject).replace(/^re:\s*/i, ''), text: b.text, html: b.html, from_name: b.from_name, label: b.label });
  }
  draft.send();
  if (b.label) thread.addLabel(label_(b.label));
  return { ok: true, thread_id: thread.getId(), remaining: MailApp.getRemainingDailyQuota() };
}

// "Send test" in AUR Leads: a short email to this same inbox
function sendTest_(b) {
  GmailApp.sendEmail(me_(), 'AUR Leads: sending test', 'This inbox is connected to AUR Leads as "' + (b.brand_name || 'your brand') +
    '". Emails for that brand will come from ' + me_() + '.', { name: b.from_name || 'AUR Leads' });
  return { ok: true, sent_to: me_(), remaining: MailApp.getRemainingDailyQuota() };
}

function lastCheck_() { return PropertiesService.getScriptProperties().getProperty('LAST_CHECK') || null; }

/** Runs every 15 minutes: finds replies (and bounces) to outreach emails and tells AUR Leads. */
function checkReplies() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('CRON_SECRET');
  if (!secret) throw new Error('Add CRON_SECRET in Project Settings → Script Properties first.');
  var me = mine_();
  var items = [], found = [];
  // replies inside outreach conversations
  GmailApp.search('label:"' + OUTREACH_LABEL + '" -label:"' + REPLIED_LABEL + '" newer_than:60d', 0, 50).forEach(function (t) {
    var msgs = t.getMessages();
    for (var i = msgs.length - 1; i >= 1; i--) {               // message 0 is always ours
      var m = msgs[i], from = String(m.getFrom()).toLowerCase();
      if (me.some(function (x) { return from.indexOf(x) >= 0; })) continue;
      var bounce = /mailer-daemon|postmaster/.test(from) || /delivery status notification|undeliverable|delivery failure|returned mail|address not found/i.test(m.getSubject());
      items.push({ thread_id: t.getId(), snippet: clean_(m), bounce: bounce });
      found.push(t);
      break;
    }
  });
  // bounce notices that Gmail delivered as a separate conversation
  GmailApp.search('from:(mailer-daemon OR postmaster) newer_than:7d -label:"' + REPLIED_LABEL + '"', 0, 30).forEach(function (t) {
    var body = String(t.getMessages()[0].getPlainBody() || '');
    var addr = (body.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).filter(function (a) { return me.indexOf(a.toLowerCase()) < 0 && !/mailer-daemon|google\.com$/i.test(a); })[0];
    if (addr) { items.push({ bounce_to: addr.toLowerCase(), bounce: true }); found.push(t); }
  });
  var res = UrlFetchApp.fetch(OUTREACH_RUN_URL, {
    method: 'post', contentType: 'application/json', headers: { 'x-cron-secret': secret },
    payload: JSON.stringify({ action: 'replies', account: me_(), items: items }), muteHttpExceptions: true,
  });
  if (res.getResponseCode() === 200) {
    var done = label_(REPLIED_LABEL);
    found.forEach(function (t) { t.addLabel(done); });
    props.setProperty('LAST_CHECK', new Date().toISOString());
    console.log(me_() + ': ' + items.length + ' found. AUR Leads: ' + res.getContentText());
  } else {
    console.error('AUR Leads answered ' + res.getResponseCode() + ': ' + res.getContentText().slice(0, 300));
  }
}

function clean_(m) {
  var body = String(m.getPlainBody() || '').split(/\r?\n/).filter(function (l) { return !/^>/.test(l); }).join(' ');
  return body.split(/On .{5,80} wrote:/)[0].replace(/\s+/g, ' ').trim().slice(0, 300);
}

/** Run once: checks this inbox for replies every 15 minutes. */
function setupReplies() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'checkReplies'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('checkReplies').timeBased().everyMinutes(15).create();
  label_(OUTREACH_LABEL); label_(REPLIED_LABEL);
  checkReplies();
}

/** Run once from the editor to check sending works (sends a test to this inbox). */
function testMail() {
  GmailApp.sendEmail(me_(), 'AUR Leads: email test', 'If you can read this, AUR Leads can send from ' + me_() + '.', { name: 'AUR Leads' });
  console.log('Test email sent to ' + me_() + '. Emails left today: ' + MailApp.getRemainingDailyQuota());
}
