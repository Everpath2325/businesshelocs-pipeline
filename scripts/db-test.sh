#!/usr/bin/env bash
# Runs the database permission tests against a local Postgres (16+).
# Usage: PGHOST=/tmp PGPORT=5432 PGUSER=postgres ./scripts/db-test.sh
set -euo pipefail
DB="bh_rls_test_$$"
psql -q -c "create database $DB"
trap 'psql -q -c "drop database if exists $DB"' EXIT
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/test/supabase_stub.sql
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/schema.sql
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/schema.sql   # must be safe to re-run
psql -q -d "$DB" -f supabase/test/rls_test.sql | tee /tmp/bh_rls.out
grep -q " 0 failed" /tmp/bh_rls.out
