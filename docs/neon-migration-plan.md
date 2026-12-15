# Moving van-training + the ROI reporter from Supabase to Neon

A test-first plan. Written 2026-12-15.

## Goal

Get the Supabase organization down to two active projects (Journeyman and KENSO) so it can drop from Pro (about $45/month, going by Supabase's own pricing example for three projects) to Free. Van-training and the ROI Mailchimp reporter both live in the one Supabase project `Van.Training`, so they move together, each into its own Neon project on Neon's Free plan.

## Ground rules

- **Supabase stays the live system until cutover (Phase 5).** Every step before that reads from Supabase and never writes to it.
- **Nothing is deleted until Phase 7**, and only after two weeks of running on Neon plus a full backup file saved in two places.
- **Each phase has an exit check.** If a check fails, stop there. Nothing is lost, because the live apps never left Supabase.
- **Until cutover, all testing uses a copy** on a Neon test branch, through Vercel preview deployments. Production keeps pointing at Supabase.

## What moves and what stays

| Thing | Today | After |
|---|---|---|
| Van-training tables (20 tables; ~32 MB together with ROI's) | Supabase `Van.Training` | Neon project `van-training` |
| ROI tables (`roi_*`, 6 tables) | Same Supabase project | Neon project `roi-reporter` (separate) |
| Logins (8 accounts, shared by both apps) | Supabase Auth | Neon Managed Better Auth. Each app gets its own login list; everyone sets a new password |
| Security rules (54 policies) | Supabase RLS | Same rules on Neon. `auth.uid()` and `auth.jwt()->>'email'` exist there with the same meaning |
| Reminder scheduler (`van_training_reminders`, every 10 min, pg_cron + pg_net) | Inside Supabase | Neon scheduled Function Trigger calling `/api/sendReminders`, every 30 min (see budget below) |
| ROI keys (Mailchimp, Broadstreet) | Vercel env vars | Unchanged |
| Garmin scripts (`scripts/garmin_*.py`) | Supabase REST + service key | Direct Postgres connection to Neon |
| Journeyman, KENSO | Supabase | Stay on Supabase (org drops to Free) |

Unused leftover tables (`profiles`, `sms_settings`, `nutrition_settings`, `notification_log`, `garmin_activities`, `garmin_sync_runs`) get copied too. It costs nothing and avoids guessing.

---

## Phase 0: Safety net (nothing changes)

1. Take a full `pg_dump` of the Supabase `Van.Training` database, including the `auth` schema, and save it to `backups/2026-12-xx/` (OneDrive) plus one other place.
2. Export the ROI essentials separately as plain files: `roi_advertisers` (23 rows) and `roi_allowed_emails`.
3. Confirm two ROI unknowns:
   - What writes `roi_broadstreet_placements`? The web app only reads it, so some script or job fills it, and that writer will need re-pointing.
   - Does `roi_reports.created_by` / `roi_report_jobs.created_by` hold a user ID or an email? If it's an ID, it needs re-pointing like van-training's.
4. Confirm the Neon organization is on the Free plan with room for 2 more projects (12 of 100 are in use).

**Exit check:** backup file restores cleanly into a scratch database; the ROI essentials files open and look right.

## Phase 1: Prove the riskiest part first (iPhone sign-in)

Neon's login keeps the session in a cookie on Neon's domain, not van.training's. Safari blocks cookies from other domains, so the session might not survive on iPhone, especially in the home-screen app (needed for push). If this can't be made to work, the move is off, so test it before doing anything else.

1. Create the Neon project `van-training`: Postgres 17 (matches Supabase), region aws-us-east-1 (next to Vercel's functions), autoscaling capped at 0.25 CU. Turn on the Data API with Managed Better Auth.
2. On a git branch, build a throwaway sign-in page and deploy it as a Vercel preview.
3. Open `https://test.van.training/neon-test.html`. On your iPhone and your friend's phone, add it to the Home Screen as a second icon, "VT Test". A home-screen app keeps its own login, separate from Safari's, and that icon is how you actually use van-training, so test inside it rather than only in Safari.

   The test address is served by a separate Vercel project, `van-training-neon-test`, not by the live project. Vercel puts its own login wall on every address of the live project except the live domains, so branch previews there can't be opened from a home-screen icon or by your friend. To update the test site, deploy a clean copy of the `neon-migration` branch to that project with `vercel deploy --prod`.
4. Inside the test icon: sign up, sign in, force-close it, reopen it, and check again the next day.
5. If the session doesn't stick, route the auth calls through van.training's own domain (a Vercel rewrite to the Neon auth URL) so the cookie becomes first-party, then retest.

**Exit check:** you stay signed in inside the home-screen test icon on both phones after a day. If no fix works, stop here: Supabase is untouched and the Neon project can simply be deleted.

## Phase 2: Copy the data (Supabase is only read)

Done on a Neon branch named `rehearsal`, so it can be wiped and re-run any number of times.

1. Dump the `public` schema from Supabase.
2. Strip the Supabase-only pieces:
   - `pg_cron`, `pg_net` and `supabase_vault`
   - grants to `anon` and `service_role`
   - the 23 foreign keys that point at `auth.users`
3. Restore into the `rehearsal` branch.
4. Re-grant table access to Neon's roles. Neon calls the logged-out role `anonymous`, not `anon`. Grant to `authenticated` only, unless a table truly needs to be readable while logged out.
5. Create the Neon accounts on the branch: you, your friend and the test account.
6. **Re-point accounts.** Match old and new accounts by email, then swap the old ID for the new one in every column that pointed at `auth.users`. The 23 foreign keys removed in step 2 list them all. Mostly that's `user_id` in these 12 tables:
   - ai_usage, cardio_sessions, exercise_swaps, historical_lift_sets, notification_log, notification_settings, nutrition_settings, push_subscriptions, sessions, sms_settings, splits, workout_checkins

   Then re-add those foreign keys pointing at `neon_auth.user`. Check its ID type first: the docs say UUID, but confirm on the branch.
7. The same steps for ROI go into the separate `roi-reporter` project. Its `roi_is_allowed()` check reads the email from the login token, which works the same on Neon.
8. Save all of this as one script, so the cutover in Phase 5 is a re-run rather than new work.

**Exit check:** row counts match Supabase table by table, and your workout history, peak lifts and splits show under your new account.

## Phase 3: Change the code (on a git branch; live site untouched)

**Van-training, browser:**
- Swap `@supabase/supabase-js` for Neon's Supabase-compatible client (`@neon/neon-js/supabase`). This touches `src/utils/supabaseClient.ts` and the env vars. Most `.from()` and `auth.*` calls stay as they are.
- Rebuild `ForgotPassword.tsx` and `ResetPassword.tsx`. Neon's `updateUser` can't change passwords; it uses `requestPasswordReset` and its reset flow instead.
- Set up a sender for reset emails. Neon's shared sender is fine for testing; use a custom sender (e.g. Resend) for production.

**Van-training, server (`api/`):**
- Replace `supabase.auth.getUser(token)` in `api/_lib/auth.ts` and the endpoints that call it directly. The replacement verifies the token against Neon's public keys (JWKS, using the `jose` library).
- Endpoints that only touch the caller's own data call the Data API with the caller's token, so the security rules protect them the same way.
- The parts that need to see everyone's data use a server-only direct database connection:
  - `sendReminders`
  - `increment_ai_usage` (AI rate limit)
  - `exercise_usage_stats` (admin stats)
  - signup and account deletion (via the Admin plugin)
- **Signup gating:** Neon lets anyone sign up directly by default. The invite code in `api/signup.ts` would no longer stop strangers from creating accounts. The data rules still keep their data separate, but they could use the AI coach (a cost risk). Fix: the server endpoints only serve accounts marked as invited.

**Van-training, reminders:**
- Create a Neon scheduled Function Trigger that calls `https://www.van.training/api/sendReminders` with `CRON_SECRET` every 30 minutes. Reminders then arrive up to 30 minutes after the set time (today it's up to 10).

**Van-training, Garmin scripts:** switch to a direct Postgres connection string.

**ROI app (Next.js):**
- Swap `@supabase/ssr` for Neon's Next.js auth SDK. It runs auth through the app's own API route, so the Safari cookie problem doesn't apply there.
- Point its queries at Neon and re-point whatever fills `roi_broadstreet_placements`.
- Mailchimp and Broadstreet keys stay as they are.

**Exit check:**
- The build and `npm test` pass.
- A rules-check script on the `rehearsal` branch confirms:
  - your friend can't see your data, and you can't see theirs
  - your friend can't edit the global exercise catalog or global swaps
  - logged-out requests get nothing back

## Phase 4: The official test (you and your friend, real data copy)

1. Deploy both apps to Vercel previews pointed at the `rehearsal` branch. Production stays on Supabase the whole time.
2. Use van-training through the "VT Test" home-screen icon from Phase 1. Your real icon keeps working on Supabase alongside it, with its own login and notifications.
3. Walk through the checklist on both phones.

   **Van-training:**
   - [ ] Sign in, sign out, stay signed in overnight (in the home-screen icon, and in Safari)
   - [ ] Dashboard numbers match the live site for the same account
   - [ ] Log a full workout; set history, peak strength and muscle decay pages
   - [ ] Edit a split, build a split, Coach Van chat (Production key only)
   - [ ] Push: test notification, then a scheduled reminder arriving within 30 min
   - [ ] Settings: export data; delete-account on the test account only
   - [ ] Admin portal and exercise catalog edits (you only)
   - [ ] Forgot-password email arrives and works

   **ROI reporter:**
   - [ ] Sign in; the 23 advertisers and settings are intact
   - [ ] Run a real report end to end (Mailchimp + Broadstreet)
   - [ ] Saved reports open

4. Leave it running for a week or so and check Neon's compute-hours meter (see budget below).

Anything written during the test lands on the throwaway branch and is discarded.

**Exit check:** every box is ticked, the compute meter projects comfortably under 100 CU-hours/month, and you say go.

## Phase 5: Cutover (about an hour, reversible)

1. Pick a time when neither of you is logging a workout.
2. Re-run the Phase 2 script against Neon's `main` branch with a fresh copy of the data, and verify the row counts.
3. Create the real accounts and re-point them. You'll each set a new password via the reset email.
4. Switch the Supabase reminder job off so reminders don't send twice. Don't delete it.
5. Set the Vercel Production env vars to Neon, merge the branch and deploy. Do the same for ROI.
6. Open your normal home-screen icon. No need to delete or re-add it, because the address doesn't change. Sign in once with your new password, then run the short version of the checklist.
7. Check a reminder still arrives on that icon without turning notifications back on. Its notification sign-up is copied and re-pointed with your data, so it should keep working. If it doesn't, toggle notifications off and on in Settings.
8. Delete the "VT Test" icon.

**To undo:** set the env vars back, redeploy, and switch the Supabase job back on. You're back on Supabase within minutes. Anything logged on Neon in the meantime would need copying back, which is a small job with two users.

## Phase 6: Run on Neon for two weeks, with Supabase kept intact

- Supabase stays exactly as it is, so the undo above still works. That may mean one more month on Pro.
- Set up a nightly backup now. Neon's Free plan has no scheduled backups, only a 6-hour undo window and 1 manual snapshot. Easiest option: a GitHub Actions workflow in `TimVanC/van-training` that runs `pg_dump` for both Neon projects and keeps each copy for 30–90 days.
- Watch the compute hours.

## Phase 7: The only permanent steps

1. Take a final full Supabase backup, including logins, and save it in two places.
2. Remove `Van.Training` from the Supabase org, either way:
   - **Preferred:** move it to a separate Free organization and pause it there, so it stays restorable for 90 days. Paused projects don't count toward the Free limit. Supabase can only pause Free projects, so check this works when you get there.
   - **Otherwise:** delete it.
3. Downgrade the Supabase org to Free, leaving Journeyman and KENSO active.

On the Free plan, Supabase also stops automatic backups for Journeyman and KENSO, and pauses projects after a week of very low activity. Revisit before KENSO's public launch.

---

## Neon Free plan budget (per project, per month)

| Limit | Allowance | Van-training's expected use |
|---|---|---|
| Compute | 100 CU-hours (= 400 hours at 0.25 CU) | Reminders every 30 min wake the database about 48×/day for ~5 min each, about 33 CU-hours. App use adds roughly 10–20. **Every 10 min would keep it awake all month (~180 CU-hours) and the database would shut off mid-month**, so 30 min it is. |
| Storage | 1 GB | ~32 MB |
| Data out | 5 GB | Far below |
| Logins | 60,000 monthly users | 2–3 |
| Backups | No scheduled backups; 6-hour undo; 1 manual snapshot | Covered by the nightly GitHub Actions backup (Phase 6) |
| Functions (scheduler) | 1M calls, 10 active hours | ~1,440 calls/month |

If a project runs out of compute hours, that project's database pauses until the next month. Data isn't lost, and a temporary upgrade to Neon's Launch plan (pay-as-you-go, no minimum) restores it.

## Open questions to settle during the work

1. Does the Neon login session survive on iPhone Safari and in the home-screen app? (Phase 1 answers this.)
2. Is `neon_auth.user.id` a UUID column, so the old foreign keys can point at it? (Phase 2)
3. Which Supabase auth calls does Neon's compatibility client really match (`onAuthStateChange`, `getSession`, `getUser`)? (Phases 1 and 3)
4. What fills `roi_broadstreet_placements`, and what does `created_by` store in the ROI tables? (Phase 0)
5. Is real compute use under budget? (Measured in Phase 4)

## Sources

- Neon: [Migrate from Supabase](https://neon.com/docs/auth/migrate/from-supabase) (password accounts can't be carried over)
- Neon: [pg_session_jwt](https://neon.com/docs/extensions/pg_session_jwt) (`auth.uid()`, `auth.jwt()`)
- Neon: [Authentication flow](https://neon.com/docs/auth/authentication-flow) (session cookie, anyone-can-sign-up)
- Neon: [JWT plugin](https://neon.com/docs/auth/guides/plugins/jwt) (JWKS verification, email claim, 15-min tokens)
- Neon: [Plans](https://neon.com/docs/introduction/plans) (Free plan limits)
- Neon: [pg_cron](https://neon.com/docs/extensions/pg_cron) (only runs while the database is awake; prefer Function Triggers)
- Supabase: [Billing FAQ](https://supabase.com/docs/guides/platform/billing-faq) (2 free projects, Pro example of $45 for 3)
- Supabase: [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)
