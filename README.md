# JD CreatorHub

## Database migrations

The migration history in `supabase/migrations/` is not fully synchronized with the remote Supabase migration registry. Do not treat the registry as a complete record of applied migrations.

- Local migrations: 25 files. Remote registry rows: 13.
- Only the three platform subscription migrations (`20261204130000`, `20261205110000`, `20261205140000`) match by version.
- The other local migrations do not have matching registry rows under their versions. Some have same-named rows with different timestamps, and some have no registry row at all. Remote rows without a local file also exist.
- The effects of the unmatched migrations have not all been verified against the live schema.

Until a separate, approved migration audit is complete:

- Do not run `supabase db push`, `supabase db reset`, or any full migration repair.
- Apply new migrations with the `apply_migration` workflow only.
- Do not edit existing migration registry rows.
- Do not rename, delete, or rewrite historical migration files.
