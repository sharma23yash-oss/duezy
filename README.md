# Duezy

Dues made easy: loan collections for Indian lenders. See [the v1 spec](docs/SPEC.md) and [progress so far](docs/PROGRESS.md). Made-up data only.

## Set up

1. Create a free Supabase project.
2. In its SQL Editor, run each file in `supabase/migrations/` once, in filename order.
3. Turn off "Allow new users to sign up" in the Authentication settings.
4. `cp .env.example .env.local`, then fill in `.env.local`. Git ignores this file. Never commit keys.
5. `npm install`
6. `npm run seed` creates the test logins and made-up loans.
7. `npm run dev`, then open http://localhost:3000

## Put it online

See [the deployment steps](docs/DEPLOY.md). Demo data only.

## Test logins

All use `TEST_USER_PASSWORD` from `.env.local`.

| Email | Opens | Loans visible |
|---|---|---|
| admin@duezy.test | `/admin` | 0, by design |
| lender@duezy.test | `/lender` | 3 |
| agent@duezy.test | `/agent` | 2 |
| borrower@duezy.test | `/borrower` | 1 |

The counts are for a fresh setup. Uploading the sample files raises the lender's.

## Sample files

- `samples/sample-loans.csv`: 10 valid loans, one of which updates DEMO-1001.
- `samples/sample-loans-with-errors.csv`: 2 valid loans and 7 rows with different problems.

## Checks

- `npm run demo:contact` logs a made-up contact on DEMO-1001 as the test agent. It is refused outside 8 am to 7 pm IST, on a paused loan, or above the contact limits.
- `npm run test:csv` tests how CSV files are read.
- `npm run test:db` tests the access rules, contact hours, dispute pauses and contact limits. It needs no Supabase project.
- `npm run check:agent` signs in to your Supabase project as the test agent and looks for disputes and lender replies. It changes no loans, contacts or disputes. Keep `npm run dev` running to check the pages too.
- `npm run typecheck` and `npm run build`
