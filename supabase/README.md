# Supabase

`schema.sql` is the source of truth for table structure, indexes, RLS policies, and triggers used by the app.

## Drift policy

The Supabase dashboard is editable. If you change the DB there (add a column, tweak an RLS policy, etc.), **mirror the change in `schema.sql` and commit it** in the same change. Otherwise the next reviewer can't tell what production looks like.

## Applying

For a brand-new project: paste `schema.sql` into the dashboard SQL editor, or `supabase db push`.

For an existing project: write a new file in `supabase/migrations/` (see naming pattern of existing
files — `YYYYMMDD_description.sql`). The CI job `deploy-migrations` runs only when started by hand
(Actions → CI → Run workflow), behind the `production` approval gate; it never runs on push. Mirror
the change into `schema.sql` in the same PR so it stays the source of truth for table structure.

## ⚠️ "Supabase Preview" check: do not "fix" it by renaming migrations

That check is the Supabase GitHub integration. On every push to `main` it tries to apply
`supabase/migrations/` to **production** (`cnkvscwmdfkajhotcijl`). It fails on
`duplicate key ... schema_migrations_pkey (20260430)` because many old files share a date, and most
were applied by hand so production's history table does not list them. That failure is what stops
old migrations (some delete data) from being re-applied to live data.

Right fix: turn off "Deploy to production" in Supabase → Project Settings → Integrations → GitHub.
Only make versions unique after `supabase migration repair --status applied` covers every migration
already on production.

Function migrations (`CREATE OR REPLACE FUNCTION`) must follow the `SET search_path` + ownership
guard + `REVOKE`/`GRANT` rules in the repo's `CLAUDE.md` — Security Advisor has flagged regressions
here multiple times.
