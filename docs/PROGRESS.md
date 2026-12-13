# Progress

Last updated: 14 December 2026. The full plan is in [SPEC.md](SPEC.md).

## Done

Confirmed working on the real Supabase project:

- **Setup and login:** one test account per role, each seeing only its own data.
- **CSV upload:** row checks, preview, import, past uploads, and two sample files.
- **Lender dashboard:** totals, and assigning loans to an agent.
- **Contact-hours block:** a contact was refused at night.

Also done, tested locally only:

- **Agent screen:** assigned loans with search, starting a contact, phone number and caller code, recording the outcome.
- **Theme:** deep green, with sapphire blue for links and keyboard focus.
- **Database rules, no screens yet:** the borrower's caller check, contact log and disputes. Covered by `npm run test:db`, not yet tried on real Supabase.

## Still to test on real Supabase

- [ ] Daytime contact, between 8 am and 7 pm IST: it is allowed and appears under Recent contacts.
- [ ] Pause a loan: contact is refused, then allowed again after Resume.
- [ ] Agent screen.

## Next

1. **Borrower page:** loans, caller check, contact log with a Dispute button.
2. **Installable app:** add to home screen, offline message.

## Remember

- Run each new file in `supabase/migrations/` once in the Supabase SQL Editor. All four so far are done.
- Keys stay in `.env.local`, which git ignores.
- The code is backed up in a private GitHub repository.
- Made-up data only. See "Before real borrower data" in the spec.
