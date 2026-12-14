# Duezy v1 spec

**Dues made easy.** Duezy helps Indian lenders follow up on overdue loans without harassing borrowers, and helps borrowers check that a caller is genuine.

**Status:** approved 14 December 2026. **Data:** made-up only.

## Who uses it

| Role | Can do | Cannot do |
|---|---|---|
| Admin (you) | Create lenders and logins; see contact and audit logs | Browse borrower records, loans or phone numbers |
| Lender | Upload CSV; see own loans, agents and contact history; assign loans; pause a loan; set contact limits; reply to disputes and resolve them; confirm whether promises to pay were kept | See another lender's data; look up phone numbers in Duezy |
| Agent | See assigned loans; start a contact; record the outcome, with the date and amount of any promise to pay; see today's follow-ups | See unassigned loans; get a phone number outside contact hours, on a paused loan or above the contact limits; see disputes or lender replies |
| Borrower | See own loans; check a caller's code; see every contact attempt on their loans and dispute one | See agent notes or anyone else's loans |

## Features, in build order

0. **Setup and login.** Next.js app, Supabase, one test login per role.
1. **CSV upload.** The lender uploads a file, sees errors by row, then confirms. Good rows are imported and bad rows are skipped. Uploading the same loan number again updates its amounts and due date, but never its borrower, agent or status. Up to 1,000 rows per file. Columns: `borrower_ref, borrower_name, phone, loan_number, principal, outstanding, overdue, next_due_date`.
2. **Lender dashboard.** Total outstanding, total overdue, a loan list with filters, agent assignment, pausing loans, recent contacts. Totals leave out closed loans. Every change of agent is logged.
3. **Agent screen and contact-hours block.** The agent presses "Start contact". From 8:00 am until just before 7:00 pm IST, Duezy logs it and shows the number. At any other time it refuses, logs the refusal, and shows no number.
4. **Borrower page and caller check.** Shows the borrower's loans, a box for the caller's code, and a log of every contact attempt with a Dispute button.
5. **Installable app.** Add to home screen, with an offline message.

## How the caller check works

1. Starting a contact gives the agent a 6-digit code, valid for 10 minutes and usable once.
2. The agent reads it to the borrower, who types it into their own Duezy page.
3. A match shows the agent's name, lender and loan number. No match says: "We could not confirm this caller. Hang up and call your lender."

The caller gives the code, never the borrower. Borrowers should not learn to read codes out to callers, because that is how OTP scams work.

## How the contact block works

The database enforces it using its own clock, so changing a phone's time or bypassing the screen does not help. No user can look up phone numbers directly.

### Contact limits

Each lender sets how many times one borrower can be contacted per day and per week, across all the borrower's loans with that lender. The default is 1 per day and 3 per week; the most is 10 and 70. Days start at midnight IST and weeks on Monday. Every contact Duezy allowed counts, on any channel, by any agent, answered or not. A refusal is logged and shows no number.

**Limit:** Duezy cannot stop an agent who has already seen a number from dialling it later on their own phone, or a lender from using their original CSV. Closing that gap needs calls routed through a paid telephony provider.

## How the contact log and disputes work

The borrower sees the time, channel, agent, lender, loan and outcome of every contact Duezy allowed. Refused attempts are not shown, because no contact took place. Each contact can be disputed once, with a reason and optional details. The lender and admin see disputes; the agent does not, so a borrower can report one safely.

The lender can reply once and mark the dispute resolved, but not resolve it without a reply. Neither can be undone. The borrower sees the reply and one of three statuses: Waiting for lender, Lender replied, or Resolved.

### Dispute pause

A dispute about a contact or a promise pauses contact on that loan until the lender replies to it. With several disputes, every one needs a reply. Resolving is not required. The lender's own pause is separate: a reply never removes it, and resuming never removes a dispute pause.

An agent sees only "Paused", whatever the cause. They could still guess from the timing, since a loan may become paused soon after they contact the borrower.

## How promises to pay work

When an agent records "Promised to pay", they must enter a date (today or later, in IST) and an amount (above zero, up to the outstanding balance). Neither can be changed afterwards.

- **Lender:** sees promises due today, upcoming, to confirm and broken, with totals. Only the lender marks a promise kept, partly kept (with the amount received) or broken, and can correct a mistake. Every mark is logged.
- **To confirm:** a promise whose date has passed is not called broken until the lender says so, because the payment may have arrived. Partly kept and broken are available only after the promised day ends.
- **Agent:** sees promises due today on loans assigned to them now. A follow-up does not bypass contact hours or a paused loan.
- **Borrower:** sees the date, amount and result, and can dispute each promise once. The lender answers it like any other dispute. Agents do not see it.
- **Admin:** does not see promises, because they are loan data.

## Not in v1

Payments, real SMS, WhatsApp or calls, call recording, native apps, languages other than English, automated reminders.

## Free-tier limits

- **Borrower login:** phone OTP needs a paid SMS provider, so test borrowers use email and password.
- **Hosting:** Vercel's free plan is for personal or non-commercial use only. It suits a personal demo, not a paying lender or business use.
- **Supabase:** free projects pause after about a week without activity.

## Before real borrower data

Have a lawyer check the current RBI recovery rules and the DPDP Act. The 8 am to 7 pm window here comes from the product brief; a lender may also need rules on call frequency, holidays and grievances. Move to paid hosting with backups.

## Done when

- All four test logins see only what the table above allows.
- A 500-row CSV imports, with bad rows reported by number.
- Contact is refused at 7:59 am and 7:00 pm IST, and allowed at 8:00 am and 6:59 pm.
- A borrower sees every contact on their own loans, can dispute one and see its status, and never sees agent notes.
- A genuine code verifies once; wrong, reused and expired codes fail.
