# Progress

Last updated: 14 December 2026. The full plan is in [SPEC.md](SPEC.md).

All v1 features are built. Version 1 is not finished until the tests below pass.

## Confirmed on the real Supabase project

- **Setup and login:** one test account per role, each seeing only its own data.
- **CSV upload:** row checks, preview, import, past uploads, and two sample files.
- **Lender dashboard:** totals, and assigning loans to an agent.
- **Contact-hours block:** contact refused at night, and no phone number shown.
- **Borrower page:** loan list, and a wrong caller code is refused.
- **Caller check, in the daytime:** the real code works once, then fails.
- **Disputes:** a borrower's dispute is saved and the lender sees it.
- **Outcomes:** the agent's outcome is saved.
- **Pausing a loan:** the agent cannot start a contact until it is resumed.

- **Agents cannot see disputes or replies:** checked with a real agent session against a real dispute and reply, through tables, joins, functions and pages (`npm run check:agent`). No leak was found. Run it again after the newest migration.

## Not yet tested on real Supabase

These pass local tests only, except the app install, which has no automated test.

- [ ] Borrower sees the outcome of a contact but not the agent's note.
- [ ] Agent does not see that a contact was disputed.
- [ ] Dispute replies. The lender opens Disputes, reads the borrower's details, replies and marks it resolved. The borrower sees the reply and the status.
- [ ] Promises to pay:
  - Between 8 am and 7 pm IST, the agent starts a contact and picks "Promised to pay". A past date, or an amount above the balance, is refused.
  - A promise for today shows under Follow up today, and on the lender dashboard with totals.
  - The lender marks it kept. The borrower sees the date, amount and result, and can dispute it.
  - The next day, a promise left unmarked shows under To confirm, and can be marked partly kept or broken.
- [ ] Dispute pause and contact limits. First run `supabase/migrations/20261214060000_dispute_pause_and_contact_limits.sql`. The lender dashboard needs it. Then:
  - Between 8 am and 7 pm IST, the agent starts a contact. A second one the same day is refused, on any loan of that borrower.
  - The borrower disputes the contact. The loan shows Paused, "Dispute needs a reply" to the lender, and only Paused to the agent.
  - The lender pauses the loan too, then replies. It stays paused, "By you", until the lender resumes it.
  - `npm run check:agent` passes with nothing skipped.
- [ ] Installable app: install it on a computer, and see the offline message.
- [ ] Installable app on a phone. This needs the app to be online at an https address.

## Known gaps

- **Admin screen:** it only shows counts. Lenders and logins are still created by `npm run seed`, and there are no screens for the contact and audit logs.
- **Dispute replies:** the lender gets one reply per dispute and the borrower cannot answer it. Nobody is notified; they see changes when they open Duezy.

- **Promises to pay:** marking a promise does not change the loan balance; that still comes from the CSV. A borrower can have several open promises on one loan, and the totals count all of them. "Promised to pay" outcomes saved before this feature have no date or amount, so they are not tracked.

- **Contact limits:** two borrower records with different `borrower_ref` values count separately, even with the same phone number, unless they share a Duezy login. A contact that fails on the agent's side still counts.
- **Dispute pause:** nobody is notified, so a loan stays paused until the lender opens Disputes and replies.

## Next

1. Run the new migration and finish the tests above.
2. Build the admin screens.

## Remember

- Run each new file in `supabase/migrations/` once in the Supabase SQL Editor. The first six are done. Still to run: `20261214060000_dispute_pause_and_contact_limits.sql`.
- Keys stay in `.env.local`, which git ignores.
- The code is backed up in a private GitHub repository.
- If `public/offline.html` changes, change the version in `public/sw.js` too.
- Made-up data only. See "Before real borrower data" in the spec.
