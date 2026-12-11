#!/usr/bin/env bash
# Applies the migrations to a throwaway local Postgres database and runs the
# RLS tests. Needs a local Postgres you can reach with psql (PG* env vars).
# It never touches your Supabase project.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TEST_DB:-elevanx_rls_test}"
dropdb --if-exists "$DB"
createdb "$DB"
psql -q -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/local-auth-stub.sql
for f in supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$f"
done
for t in supabase/tests/*_test.sql; do
  psql -q -v ON_ERROR_STOP=1 -d "$DB" -f "$t"
done
dropdb "$DB"
