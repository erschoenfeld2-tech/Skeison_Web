#!/usr/bin/env bash
# Spielt 1_rb_steam_stunden.sql in der lokalen DB ein, testet und rollt alles zurueck (die DB bleibt unveraendert).
# Zweiter Durchlauf prueft den Rueckweg.
set -e
cd "$(dirname "$0")/../../.."
db=$(docker ps --format '{{.Names}}' | grep -m1 '^supabase_db_')
ohne() { sed -E '/^(begin|commit);\r?$/d' "$1"; }
lauf() { docker exec -i "$db" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q; }
{ echo 'begin;'; ohne supabase/1_rb_steam_stunden.sql; cat hosting/dev/lokal-db/rb-steam-stunden-tests.sql; echo 'rollback;'; } | lauf
{ echo 'begin;'; ohne supabase/1_rb_steam_stunden.sql; ohne supabase/1_rb_steam_stunden_rueckweg.sql; echo 'rollback;'; } | lauf
echo ok
