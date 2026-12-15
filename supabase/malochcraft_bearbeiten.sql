-- Malochcraft 4 (skeison.de/malocha-craft/): Inhalte, die die Server-Admins selbst auf der Seite aendern (Termine fuer
-- Nether und End, Regeln, Admin-Brett, erlaubte Mods). Eine Zeile je Seite in mc_seiten, Inhalt als JSON (Format unten).
-- Reihenfolge: nach wunschliste.sql (braucht wl_profiles, wl_admins, private.wl_is_admin). Additiv und mehrfach ausfuehrbar,
-- nichts Bestehendes wird geaendert. Rueckweg: malochcraft_bearbeiten_rueckweg.sql.
-- Ohne diese Datei laeuft die Seite trotzdem: Sie zeigt dann data/brett.json und die festen Texte (nur ohne Bearbeiten).
--
-- Rechte: Lesen darf jeder, auch ohne Anmeldung (mc_seite_lesen, nur Inhalt und Zeitpunkt). Aendern duerfen Skeison-Admins
-- (wl_admins) und freigeschaltete Bearbeiter (mc_bearbeiter). Bearbeiter freischalten/entfernen duerfen nur Skeison-Admins,
-- per Freundescode (steht bei jedem im Skeison-Konto) oder E-Mail-Adresse des Kontos. Tabellen sind gesperrt, alles laeuft ueber die mc_*-Funktionen.
-- Jede Speicherung legt die vorige Fassung in mc_verlauf ab (die letzten 50 je Seite), damit man sie zurueckholen kann.
--
-- Inhalt (jsonb):
--   { "termine": { "nether": { "status": "geplant|verschoben|offen", "datum": "2026-12-16"|null, "uhrzeit": "18:00"|"", "notiz": "" },
--                  "end":    { gleich } },
--     "regeln":   [{ "titel": "Respektvoller Umgang", "punkte": ["…"] }],
--     "hinweise": [{ "titel": "", "text": "", "datum": "2026-12-15", "von": "Name", "angepinnt": true }],
--     "mods":     [{ "name": "Xaero's Minimap", "text": "Minikarte" }], "modsHinweis": "",
--     "handbuch": [{ "titel": "", "text": "Zeile = Absatz" }], "handbuchEntwurf": true }

create table if not exists public.mc_seiten (
  id text primary key check (id ~ '^[a-z0-9-]{2,40}$'),
  inhalt jsonb not null default '{}'::jsonb check (jsonb_typeof(inhalt) = 'object'),
  geaendert_am timestamptz not null default now(),
  geaendert_von uuid references public.wl_profiles on delete set null
);
create table if not exists public.mc_verlauf (
  id bigint generated always as identity primary key,
  seite text not null references public.mc_seiten on delete cascade,
  inhalt jsonb not null,
  zeit timestamptz not null,
  von uuid references public.wl_profiles on delete set null
);
create index if not exists mc_verlauf_seite on public.mc_verlauf (seite, id desc);
create table if not exists public.mc_bearbeiter (
  seite text not null references public.mc_seiten on delete cascade,
  user_id uuid not null references public.wl_profiles on delete cascade,
  seit timestamptz not null default now(),
  von uuid references public.wl_profiles on delete set null,
  primary key (seite, user_id)
);
alter table public.mc_seiten enable row level security;
alter table public.mc_verlauf enable row level security;
alter table public.mc_bearbeiter enable row level security;
revoke all on public.mc_seiten, public.mc_verlauf, public.mc_bearbeiter from anon, authenticated;

create or replace function private.mc_darf(p_seite text) returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (private.wl_is_admin()
    or exists (select 1 from public.mc_bearbeiter b where b.seite = p_seite and b.user_id = auth.uid()));
$$;

-- Oeffentlich: Inhalt der Seite (null, wenn es sie nicht gibt)
create or replace function public.mc_seite_lesen(p_seite text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('inhalt', s.inhalt, 'geaendert_am', s.geaendert_am) from public.mc_seiten s where s.id = p_seite;
$$;

-- Angemeldet: Was darf ich auf dieser Seite?
create or replace function public.mc_meine_rechte(p_seite text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('bearbeiten', private.mc_darf(p_seite), 'admin', coalesce(private.wl_is_admin(), false),
    'name', (select p.name from public.wl_profiles p where p.id = auth.uid()));
$$;

-- Speichern. p_stand = geaendert_am, das beim Oeffnen des Editors galt; hat inzwischen jemand anders gespeichert,
-- kommt der Fehler 'veraltet' (nichts wird ueberschrieben). Liefert den neuen Zeitpunkt.
create or replace function public.mc_seite_speichern(p_seite text, p_inhalt jsonb, p_stand timestamptz default null)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare alt public.mc_seiten; jetzt timestamptz := clock_timestamp();
begin
  if not private.mc_darf(p_seite) then raise exception 'keine_rechte' using errcode = '42501'; end if;
  if p_inhalt is null or jsonb_typeof(p_inhalt) <> 'object' then raise exception 'ungueltig'; end if;
  if pg_column_size(p_inhalt) > 60000 then raise exception 'zu_gross'; end if;
  select * into alt from public.mc_seiten where id = p_seite for update;
  if not found then raise exception 'unbekannte_seite'; end if;
  if p_stand is not null and alt.geaendert_am > p_stand + interval '1 millisecond' then raise exception 'veraltet'; end if;
  insert into public.mc_verlauf (seite, inhalt, zeit, von) values (p_seite, alt.inhalt, alt.geaendert_am, alt.geaendert_von);
  delete from public.mc_verlauf v where v.seite = p_seite and v.id not in (select id from public.mc_verlauf where seite = p_seite order by id desc limit 50);
  update public.mc_seiten set inhalt = p_inhalt, geaendert_am = jetzt, geaendert_von = auth.uid() where id = p_seite;
  return jetzt;
end $$;

-- Fruehere Fassungen (neueste zuerst) und eine einzelne Fassung zum Zurueckholen
create or replace function public.mc_verlauf_liste(p_seite text)
returns table (id bigint, zeit timestamptz, name text) language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.mc_darf(p_seite) then raise exception 'keine_rechte' using errcode = '42501'; end if;
  return query select v.id, v.zeit, p.name from public.mc_verlauf v left join public.wl_profiles p on p.id = v.von
    where v.seite = p_seite order by v.id desc limit 20;
end $$;
create or replace function public.mc_verlauf_inhalt(p_id bigint) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.mc_verlauf;
begin
  select * into r from public.mc_verlauf where id = p_id;
  if not found or not private.mc_darf(r.seite) then raise exception 'keine_rechte' using errcode = '42501'; end if;
  return r.inhalt;
end $$;

-- Nur Skeison-Admins: Bearbeiter ansehen, per Freundescode freischalten oder entfernen
create or replace function public.mc_bearbeiter_liste(p_seite text)
returns table (user_id uuid, name text, avatar text, color text, code text, seit timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(private.wl_is_admin(), false) then raise exception 'not_admin' using errcode = '42501'; end if;
  return query select b.user_id, p.name, p.avatar, p.color, p.code, b.seit from public.mc_bearbeiter b
    join public.wl_profiles p on p.id = b.user_id where b.seite = p_seite order by p.name;
end $$;
create or replace function public.mc_bearbeiter_setzen(p_seite text, p_code text, p_an boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare u public.wl_profiles;
begin
  if not coalesce(private.wl_is_admin(), false) then raise exception 'not_admin' using errcode = '42501'; end if;
  if not exists (select 1 from public.mc_seiten where id = p_seite) then raise exception 'unbekannte_seite'; end if;
  if position('@' in p_code) > 0 then
    select p.* into u from public.wl_profiles p join auth.users a on a.id = p.id where lower(a.email) = lower(btrim(p_code));
  else
    select * into u from public.wl_profiles where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  end if;
  if not found then raise exception 'code_unbekannt'; end if;
  if p_an then
    insert into public.mc_bearbeiter (seite, user_id, von) values (p_seite, u.id, auth.uid()) on conflict do nothing;
  else
    delete from public.mc_bearbeiter where seite = p_seite and user_id = u.id;
  end if;
  return u.name;
end $$;

revoke all on function private.mc_darf(text) from public, anon, authenticated;
revoke all on function public.mc_seite_lesen(text), public.mc_meine_rechte(text), public.mc_seite_speichern(text, jsonb, timestamptz),
  public.mc_verlauf_liste(text), public.mc_verlauf_inhalt(bigint), public.mc_bearbeiter_liste(text), public.mc_bearbeiter_setzen(text, text, boolean)
  from public, anon;
grant execute on function public.mc_seite_lesen(text) to anon, authenticated;
grant execute on function public.mc_meine_rechte(text), public.mc_seite_speichern(text, jsonb, timestamptz), public.mc_verlauf_liste(text),
  public.mc_verlauf_inhalt(bigint), public.mc_bearbeiter_liste(text), public.mc_bearbeiter_setzen(text, text, boolean) to authenticated;

-- Startinhalt (Stand 15.12.2026). Nur wenn die Seite noch nicht existiert, sonst bleibt alles, was die Admins geaendert haben.
insert into public.mc_seiten (id, inhalt) values ('malochcraft-4', $json$
{
  "termine": {
    "nether": { "status": "geplant", "datum": "2026-12-16", "uhrzeit": "", "notiz": "Termin kann verlegt werden." },
    "end": { "status": "geplant", "datum": null, "uhrzeit": "", "notiz": "Gemeinsames Event, Termin folgt. Wer das End vorher betritt, wird sofort gebannt." }
  },
  "regeln": [
    { "titel": "Respektvoller Umgang", "punkte": ["Geht mit Respekt miteinander um, ernsthaft beleidigendes oder diskriminierendes Verhalten wird nicht geduldet;"] },
    { "titel": "Griefing und PvP", "punkte": ["Das stehlen von Items, Mobs oder anderen Gütern ist verboten;", "Das Töten anderer Spieler ist nur im Rahmen von Roleplay erlaubt und im Fall von Griefing strengstens verboten;"] },
    { "titel": "Cheating", "punkte": ["Das verwenden von Cheats bzw. X-Ray ist strengstens verboten;", "Es sind nur Mods erlaubt, die in mod-whitelist genannt sind, falls ihr eine andere verwenden wollt, schreibt gerne einem der Admins (Krötenboss);"] },
    { "titel": "Weiteres", "punkte": ["Bitte nicht zu weit vom Spawn entfernt bauen (maximal ca. 4500 Blöcke als Richtwert)", "Bitte die Bäume vollständig abbauen;", "Der Nether wird am Mittwoch geöffnet (Termin kann ggf. verlegt werden);", "Das End wird als gemeinsames Event betreten, wird noch terminiert, wer es vorher betritt wird sofort gebannt"] }
  ],
  "hinweise": [
    { "titel": "Nether-Öffnung am Mittwoch", "text": "Der Nether wird am Mittwoch, 16.12., geöffnet. Der Termin kann ggf. verlegt werden.", "datum": "2026-12-14", "von": "Admins", "angepinnt": true },
    { "titel": "Das End ist ein gemeinsames Event", "text": "Wir betreten das End zusammen. Der Termin wird noch festgelegt. Wer vorher reingeht, wird sofort gebannt.", "datum": "2026-12-14", "von": "Admins", "angepinnt": true },
    { "titel": "Client-Mods: nur aus der Liste", "text": "Erlaubt sind nur die Mods aus der Mod-Whitelist. Für alles andere vorher Krötenboss fragen.", "datum": "2026-12-15", "von": "Krötenboss", "angepinnt": true },
    { "titel": "Bäume bitte ganz abbauen", "text": "Keine schwebenden Baumkronen in der Landschaft. Danke!", "datum": "2026-12-13", "von": "Admins", "angepinnt": false }
  ],
  "mods": [
    { "name": "Xaero's Minimap", "text": "Minikarte am Bildschirmrand" },
    { "name": "Xaero's Worldmap", "text": "Große Weltkarte zum Aufklappen" },
    { "name": "Sodium (+ Shader Support)", "text": "Mehr FPS, mit Shader-Unterstützung" },
    { "name": "Mouse Tweaks", "text": "Schneller Items im Inventar verschieben" },
    { "name": "Distant Horizons / Bobby", "text": "Größere Sichtweite" },
    { "name": "Appleskin", "text": "Zeigt Sättigung beim Essen" },
    { "name": "Zoom Mod", "text": "Heranzoomen per Taste" },
    { "name": "Fullbright", "text": "Hellere Darstellung bei Dunkelheit" },
    { "name": "Controlling", "text": "Tastenbelegung durchsuchen" },
    { "name": "Just Enough Items", "text": "Rezepte nachschlagen (JEI)" },
    { "name": "Shader", "text": "Shaderpacks für schönere Grafik" },
    { "name": "Jade", "text": "Zeigt an, worauf ihr schaut" },
    { "name": "Litematica", "text": "Baupläne als Vorlage einblenden" }
  ],
  "modsHinweis": "Andere Mods nur nach Rückfrage bei den Admins (Krötenboss).",
  "handbuch": [
    { "titel": "Verbinden mit der Java Edition", "text": "Minecraft Java Edition in der Version des Servers starten.\nMehrspieler → Server hinzufügen.\nAls Adresse maloche-nummer-vier.g-portal.game eintragen, fertig.\nBedrock (Handy, Konsole) wird nicht unterstützt." },
    { "titel": "Spawn und Wege", "text": "Platzhalter: Wo der Spawn liegt, welche Wege es gibt und wie man zu den anderen findet." },
    { "titel": "Wo darf ich bauen?", "text": "Baut bitte nicht zu weit vom Spawn entfernt: maximal ca. 4500 Blöcke als Richtwert. Bäume vollständig abbauen.\nPlatzhalter: Karte mit Bereichen folgt." },
    { "titel": "Nether- und End-Termine", "text": "Die aktuellen Termine stehen immer auf der Startseite. Das End betreten wir als gemeinsames Event. Wer vorher reingeht, wird sofort gebannt." },
    { "titel": "Häufige Fragen", "text": "Brauche ich Mods? Nein. Ein paar Client-Mods sind erlaubt, siehe „Erlaubte Mods“.\nWer sind die Admins? Krötenboss und Team, erreichbar im Discord.\nGibt es PvP? Nur im Rahmen von Roleplay, siehe Regeln." }
  ],
  "handbuchEntwurf": true
}
$json$::jsonb) on conflict (id) do nothing;
