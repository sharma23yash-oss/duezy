# Progress

Last updated: 14 December 2026. The full plan is in [SPEC.md](SPEC.md).

All v1 features are built. Version 1 is not finished until the tests below pass.

## Confirmed on the real Supabase project

- **Setup and login:** one test account per role, each seeing only its own data.
- **CSV upload:** row checks, preview, import, past uploads, and two sample files.
- **Lender dashboard:** totals, and assigning loans to an agent.
- **Contact-hours block:** contact refused at night, and no phone number shown.
- **Borrower page:** loan list, and a wrong caller code is refused.

## Not yet tested on real Supabase

These pass local tests only. The first five need to be done between 8 am and 7 pm IST.

- [ ] Agent starts a contact: phone number and caller code appear, and the lender sees it under Recent contacts.
- [ ] Borrower checks the real code: it names the agent and lender, then fails the second time.
- [ ] Borrower sees the contact in their log and disputes it. The lender sees the dispute and the agent does not.
- [ ] Agent saves an outcome with a note. The borrower sees the outcome but not the note.
- [ ] Lender pauses the loan: the agent cannot start a contact until it is resumed.
- [ ] Installable app: install it on a computer, and see the offline message.
- [ ] Installable app on a phone. This needs the app to be online at an https address.

## Known gaps

- **Disputes:** the lender sees the reason on the dashboard, but not the details the borrower typed, and cannot mark a dispute as resolved. The details are saved in the database. Fix before a real pilot.
- **Admin screen:** it only shows counts. Lenders and logins are still created by `npm run seed`, and there are no screens for the contact and audit logs.

## Next

1. Finish the tests above.
2. Show dispute details to the lender and let them resolve disputes.
3. Build the admin screens.

## Remember

- Run each new file in `supabase/migrations/` once in the Supabase SQL Editor. All four so far are done.
- Keys stay in `.env.local`, which git ignores.
- The code is backed up in a private GitHub repository.
- If `public/offline.html` changes, change the version in `public/sw.js` too.
- Made-up data only. See "Before real borrower data" in the spec.
