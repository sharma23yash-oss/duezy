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

## Not yet tested on real Supabase

These pass local tests only, except the app install, which has no automated test.

- [ ] Borrower sees the outcome of a contact but not the agent's note.
- [ ] Agent does not see that a contact was disputed.
- [ ] Dispute replies. First run `supabase/migrations/20261214040000_dispute_replies.sql`. Then the lender opens Disputes, reads the borrower's details, replies and marks it resolved. The borrower sees the reply and the status.
- [ ] Installable app: install it on a computer, and see the offline message.
- [ ] Installable app on a phone. This needs the app to be online at an https address.

## Known gaps

- **Admin screen:** it only shows counts. Lenders and logins are still created by `npm run seed`, and there are no screens for the contact and audit logs.
- **Dispute replies:** the lender gets one reply per dispute and the borrower cannot answer it. Nobody is notified; they see changes when they open Duezy.

## Next

1. Run the new migration and finish the tests above.
2. Build the admin screens.

## Remember

- Run each new file in `supabase/migrations/` once in the Supabase SQL Editor. The first four are done. The fifth, `20261214040000_dispute_replies.sql`, is not.
- Keys stay in `.env.local`, which git ignores.
- The code is backed up in a private GitHub repository.
- If `public/offline.html` changes, change the version in `public/sw.js` too.
- Made-up data only. See "Before real borrower data" in the spec.
