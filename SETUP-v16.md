# AUR Leads 1.6: setup

About 30 minutes. Do the steps in this order.

## 1. Database (2 minutes)
Supabase → SQL Editor → paste `18_senders_visits.sql` → Run. It is safe to run again.

This step:
- adds the sending accounts table
- adds visits
- adds "No answer" for calls, and "Did not send" / "They replied" for WhatsApp
- lowers the daily email limit to 15.

## 2. Two Edge Functions (5 minutes)
Supabase → Edge Functions. For each function below, open it, replace all the code with the new file, then Deploy:

| Function | File | Verify JWT |
|---|---|---|
| `send-audit` | `functions/send-audit/index.ts` | ON |
| `outreach-run` | `functions/outreach-run/index.ts` | OFF |

You no longer need the `MAIL_URL` secret. You can delete it.

## 3. One Gmail script per business (5 minutes each)
Do this three times, each time signed in to Google as a different account:

| Business | Account |
|---|---|
| AUR Studio | withaurstudio@gmail.com |
| AUR Printing Studio | withaurprintingstudio@gmail.com |
| AUR Venture | withaurventure@gmail.com |

In each account:
1. Open script.google.com → New project → name it "AUR Leads mail". Paste `Mail.gs` in place of `Code.gs` and save.
2. Go to Project Settings → Script Properties and add `CRON_SECRET`, with the same value as your tender bridge.
3. Choose `testMail` → Run → Allow access. A test email arrives in that inbox.
4. Go to Deploy → New deployment → Web app.
   - Set "Execute as" to Me.
   - Set "Who has access" to Anyone.
   - Copy the URL.
5. In the app, go to More → Sending accounts → that business → Connect. Paste the URL → Save. The app tests it straight away.
6. Back in the script, choose `setupReplies` → Run. This checks that inbox for replies every 15 minutes.

Your old tender bridge script in the Venture account keeps running as it is. You do not need to change it.

If Test says the script "runs in" a different address, you deployed it while signed in to the wrong Google account. Do it again from the right account.

Until an account is connected, nothing is emailed from it. Emails never go from another address instead. Follow-ups for that account wait and go out once it is connected.

## 4. The app (2 minutes)
Upload everything in the `app` folder to the aur-leads GitHub repo, replacing the old files. The files `js/screens/run.js` and `js/screens/replies.js` are gone, so delete them from the repo.

Open the app. It updates itself and the version shows 1.6 in Settings.
