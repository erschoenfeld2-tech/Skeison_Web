-- Watchlist (skeison.de/gruppen/, Reiter "Watchlist"): welche Filme/Serien-Staffeln jemand gesehen hat.
-- Die Reihen selbst (Titel, Reihenfolge, Quellen) liegen als JSON unter site/shared/watchlist-daten/, nicht in der Datenbank.
-- Reihenfolge: nach allen anderen Dateien, haengt von nichts ausser auth.users ab. Additiv und mehrfach ausfuehrbar
-- (if not exists / drop policy if exists); nichts Bestehendes wird geaendert. Rueckweg: watchlist_rueckweg.sql.
--
-- Datenschutz: Jede Person sieht und aendert nur ihre eigenen Zeilen (RLS), auch Freunde sehen nichts. Keine Funktionen,
-- keine Views, nichts fuer anon. Konto loeschen loescht die Zeilen mit (on delete cascade).
--
-- eintrag_id = '@reihe' ist ein Merker "Reihe steht in Meine Reihen" (gesehen_am = wann hinzugefuegt). Alle anderen
-- eintrag_id sind Eintraege aus der JSON-Datei der Reihe.
create table if not exists public.watchlist_gesehen (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  reihe text not null check (reihe ~ '^[a-z0-9-]{1,40}$'),
  eintrag_id text not null check (eintrag_id ~ '^(@reihe|[a-z0-9-]{1,60})$'),
  gesehen_am timestamptz not null default now(),
  primary key (user_id, reihe, eintrag_id)
);
alter table public.watchlist_gesehen enable row level security;
revoke all on public.watchlist_gesehen from anon, authenticated;
grant select, delete on public.watchlist_gesehen to authenticated;
grant insert (reihe, eintrag_id, gesehen_am) on public.watchlist_gesehen to authenticated;
grant update (gesehen_am) on public.watchlist_gesehen to authenticated;

drop policy if exists "Watchlist: eigene lesen" on public.watchlist_gesehen;
drop policy if exists "Watchlist: eigene anlegen" on public.watchlist_gesehen;
drop policy if exists "Watchlist: eigene aendern" on public.watchlist_gesehen;
drop policy if exists "Watchlist: eigene loeschen" on public.watchlist_gesehen;
create policy "Watchlist: eigene lesen" on public.watchlist_gesehen for select to authenticated using (user_id = (select auth.uid()));
create policy "Watchlist: eigene anlegen" on public.watchlist_gesehen for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Watchlist: eigene aendern" on public.watchlist_gesehen for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Watchlist: eigene loeschen" on public.watchlist_gesehen for delete to authenticated using (user_id = (select auth.uid()));
