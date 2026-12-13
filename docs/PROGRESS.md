# Progress

Last updated: 14 December 2026. The full plan is in [SPEC.md](SPEC.md).

## Done

Confirmed working on the real Supabase project:

- **Setup and login:** one test account per role, each seeing only its own data.
- **CSV upload:** row checks, preview, import, past uploads, and two sample files.

Also done:

- **Lender dashboard:** totals, loan list with filters, assigning agents, pausing loans, recent contacts. Tested locally, not yet confirmed on real Supabase.
- **Theme:** deep green, with sapphire blue for links and keyboard focus.
- **Database rules, no screens yet:** contact-hours block, caller codes, borrower contact log and disputes. Covered by `npm run test:db`, not yet tried on real Supabase.

## Next

1. **Agent screen:** start a contact, contact-hours block, record the outcome.
2. **Borrower page:** loans, caller check, contact log with a Dispute button.
3. **Installable app:** add to home screen, offline message.

## Remember

- Run each new file in `supabase/migrations/` once in the Supabase SQL Editor. The first three are done. `20261214030000_lender_dashboard.sql` is waiting to be run.
- Keys stay in `.env.local`, which git ignores.
- The code is backed up in a private GitHub repository.
- Made-up data only. See "Before real borrower data" in the spec.
