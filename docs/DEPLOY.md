# Deploying the demo to Vercel

Demo data only. Vercel's free Hobby plan is for personal or non-commercial use ([terms, section 4](https://vercel.com/legal/terms)). Move to a paid plan before any lender uses Duezy for business.

## Environment variables

Add these two in Vercel. Copy the values from `.env.local`. They are visible in the browser by design; the database rules protect the data.

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Starts with `sb_publishable_` |

**Never add** `SUPABASE_SECRET_KEY` or `TEST_USER_PASSWORD` to Vercel. Only the scripts on your own computer use them.

## 1. Before deploying: Supabase

1. Under Authentication, in the sign-up settings, turn off "Allow new users to sign up".
2. Note the project's region, shown in its settings.
3. Check that every file in `supabase/migrations/` has been run.

## 2. Deploy

1. Sign in to Vercel with the GitHub account that owns this repo, and choose the Hobby plan. On Hobby, commits to a private repo deploy only if the account owner made them.
2. In the team settings, opt out of model training if you do not want Vercel to use the code for it. It is on by default on Hobby.
3. Choose Add New > Project. Give Vercel access to the `duezy` repo only, then import it. Keep the detected Next.js settings.
4. Add the two variables above, then deploy.
5. Under Settings > Functions, choose the region nearest the Supabase region. The default is Washington, D.C. Redeploy to apply it.
6. Under Settings > Deployment Protection, use Standard Protection. Preview links stay private and the main address is public. Choose All Deployments instead to keep everything private to you.

From then on, every push to `main` updates the live site.

## 3. After deploying

1. In Supabase, under Authentication > URL Configuration, set Site URL to the new `https://` address. Duezy sends no sign-in emails today, so this is a precaution.
2. Sign in as each of the four test users.
3. Run `APP_URL=https://your-address npm run check:agent`. Nothing should be skipped.
4. Install the app on a phone.

## Good to know

- Anyone with the address can reach the sign-in page. Share the test password carefully: the admin login uses it too.
- A free Supabase project pauses after about a week of low activity. Resume it from the Supabase dashboard.
- To undo a bad release, open the project's Deployments in Vercel and roll back to the previous one.
