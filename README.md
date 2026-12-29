# JD CreatorHub

## Database migrations

The migration history in `supabase/migrations/` is not fully synchronized with the remote Supabase migration registry. Do not treat the registry as a complete record of applied migrations.

- Local migrations: 37 files in the current checkout. The remote registry count and migration comparison below are from an earlier audit snapshot and must be rechecked against the target project before any migration is applied.
- Only the three platform subscription migrations (`20261204130000`, `20261205110000`, `20261205140000`) match by version.
- The other local migrations do not have matching registry rows under their versions. Some have same-named rows with different timestamps, and some have no registry row at all. Remote rows without a local file also exist.
- The effects of the unmatched migrations have not all been verified against the live schema.

Until a separate, approved migration audit is complete:

- Do not run `supabase db push`, `supabase db reset`, or any full migration repair.
- Apply new migrations with the `apply_migration` workflow only.
- Do not edit existing migration registry rows.
- Do not rename, delete, or rewrite historical migration files.

## First digital-product launch checklist

Complete and verify every item in the target environment before accepting customers. No secret values belong in this file.

- [ ] Audit local SQL files against the live schema and migration registry; the digital-commerce migration must be reviewed and safely applied before relying on account linking, digital product details, private product files, or tracked customer downloads.
- [ ] Confirm `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_ANON_KEY` exist in the intended Vercel environment. Keep privileged keys server-only.
- [ ] Confirm the private `product-files` Storage bucket and its policies. Paid assets must not be publicly readable; preview assets must be separate.
- [ ] Configure `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` with Test Mode credentials and configure `RAZORPAY_WEBHOOK_SECRET` for the test webhook endpoint. Do not enable Live Mode for this launch.
- [ ] Set the application public URL and configure Supabase authentication redirect, email-confirmation, and password-reset URLs for that deployment.
- [ ] Send a test webhook through the configured public webhook URL and confirm a captured test purchase grants access only after server verification.
- [ ] Confirm the supported payment currencies and countries with the actual Razorpay account configuration; do not infer tax calculation or international support from product metadata.
- [ ] Replace every bracketed legal placeholder in `.v0-cms/legal/` and obtain qualified legal review before launch.
- [ ] Verify support and copyright-report inboxes are monitored, and test the report/suspension workflow.
- [ ] Run the listed test suite, TypeScript check, production build, and `git diff --check`; perform an actual test purchase and download only in a configured test environment.

Legal and trust content is managed in `.v0-cms/legal/`. After cloning, edit it through the CMS dashboard with `npx v0-cms start`.
