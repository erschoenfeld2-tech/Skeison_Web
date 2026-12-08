-- Skeison Games, Sammlung und Gruppen-Kalender: Funde des Supabase-Advisors vom 08.12.2026 (nach spiele_preise.sql einspielen).
-- Nur Indizes, keine Aenderung an Daten, Rechten oder Funktionen; abwaertskompatibel und beliebig oft ausfuehrbar.
--
-- Performance "unindexed_foreign_keys": Fremdschluessel ohne passenden Index. Betrifft vor allem das Loeschen eines Kontos
-- (on delete cascade/set null von auth.users sucht sonst jede Tabelle ganz ab) und das Loeschen von Spielen, Terminen und Karten.
--
-- Security (bewusst so, keine Aenderung):
--   - "authenticated_security_definer_function_executable" fuer alle sp_*, sc_*, grp_*-Funktionen: das sind die Schnittstellen
--     der Seiten; jede prueft auth.uid(), hat search_path = '' und ist fuer anon gesperrt (geprueft 08.12.).
--   - "rls_enabled_no_policy" fuer grp_invite_links: Zugriff nur ueber grp_link_*-Funktionen, direkt liest niemand die Tokens.
--   - sc_price_queue/sc_price_store erscheinen nicht mehr (nur service_role, spiele_preise.sql).

create index if not exists grp_event_mentions_mentioned_by on public.grp_event_mentions (mentioned_by);
create index if not exists grp_events_created_by on public.grp_events (created_by);
create index if not exists grp_groups_created_by on public.grp_groups (created_by);
create index if not exists grp_invite_links_created_by on public.grp_invite_links (created_by);
create index if not exists grp_members_invited_by on public.grp_members (invited_by);
create index if not exists grp_slot_votes_user on public.grp_slot_votes (user_id);
create index if not exists sc_reports_card on public.sc_reports (card_id);
create index if not exists sc_reports_reporter on public.sc_reports (reporter);
create index if not exists sp_meetings_current_game on public.sp_meetings (current_game);
create index if not exists sp_meetings_grp_event on public.sp_meetings (grp_event);
create index if not exists sp_meetings_grp_group on public.sp_meetings (grp_group);
create index if not exists sp_rounds_created_by on public.sp_rounds (created_by);
create index if not exists sp_rounds_game on public.sp_rounds (game_id);
create index if not exists sp_rounds_winner on public.sp_rounds (winner);
