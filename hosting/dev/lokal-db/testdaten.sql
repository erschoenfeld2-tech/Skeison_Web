-- Testdaten fuer die lokale Supabase (NUR lokal, nie auf dem echten Projekt).
-- Wird von lokal-db.ps1 VOR freunde_bekannte_v2.sql eingespielt, damit die Uebernahme des alten Bestands
-- (wl_trust, gp_known) mitgeprueft wird. Alle Konten: Passwort "lokal-test-1", E-Mail <name>@skeison.test.
--
-- Zustaende aus Sicht von Eric (alt -> erwartet nach v2):
--   Anna  Freundschaft bestaetigt, kein wl_trust          -> accepted friend
--   Ben   bestaetigt, Eric fuehrt Ben als Bekannt         -> accepted known
--   Cara  offene Anfrage Cara->Eric + gp_known bestaetigt -> accepted known, upgrade_requested_by Cara
--   Dora  offene Anfrage Dora->Eric                       -> pending friend (eingehend)
--   Emil  offene Anfrage Eric->Emil                       -> pending friend (ausgehend)
--   Finn  nur Gaming-Bekannt (gp_known bestaetigt)        -> accepted known
--   Gina  Gaming-Bekanntschaftsanfrage Gina->Eric offen   -> pending known (eingehend)
--   Hugo  hat Eric entfernt (wl_unfriended), keine Verbindung
--   Anna und Ben sind befreundet (Freunde von Freunden).

do $$
declare
  u record;
begin
  for u in select * from (values
    ('00000000-0000-4000-8000-000000000001'::uuid, 'eric', 'Eric', '😎'),
    ('00000000-0000-4000-8000-000000000002'::uuid, 'anna', 'Anna', '🦊'),
    ('00000000-0000-4000-8000-000000000003'::uuid, 'ben',  'Ben',  '🐻'),
    ('00000000-0000-4000-8000-000000000004'::uuid, 'cara', 'Cara', '🐱'),
    ('00000000-0000-4000-8000-000000000005'::uuid, 'dora', 'Dora', '🐸'),
    ('00000000-0000-4000-8000-000000000006'::uuid, 'emil', 'Emil', '🐼'),
    ('00000000-0000-4000-8000-000000000007'::uuid, 'finn', 'Finn', '🐧'),
    ('00000000-0000-4000-8000-000000000008'::uuid, 'gina', 'Gina', '🦉'),
    ('00000000-0000-4000-8000-000000000009'::uuid, 'hugo', 'Hugo', '🐢')
  ) v(id, mail, name, av) loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.mail || '@skeison.test',
      extensions.crypt('lokal-test-1', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}', jsonb_build_object('name', u.name), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), u.id, u.id::text,
      jsonb_build_object('sub', u.id::text, 'email', u.mail || '@skeison.test', 'email_verified', true), 'email', now(), now(), now());
    -- Profil legt der Trigger wl_on_signup an; Emoji setzen, Gaming-Profil anlegen
    update public.wl_profiles set avatar = u.av where id = u.id;
    insert into public.gp_profiles (id) values (u.id);
  end loop;
end $$;

-- Wunschliste-Verbindungen (alter Stand: ohne level)
insert into public.wl_friendships (requester, addressee, status) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'accepted'),  -- Eric-Anna
  ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'accepted'),  -- Ben-Eric
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'pending'),   -- Cara->Eric
  ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'pending'),   -- Dora->Eric
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'pending'),   -- Eric->Emil
  ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'accepted');  -- Anna-Ben

-- Alte Stufe je Richtung: Eric fuehrt Ben als Bekannt
insert into public.wl_trust (owner, person, level) values
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'known');

-- Alte Gaming-Bekannte
insert into public.gp_known (requester, addressee, status) values
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'accepted'),  -- Cara-Eric
  ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000007', 'accepted'),  -- Eric-Finn
  ('00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000001', 'pending');   -- Gina->Eric

-- Hugo hat Eric entfernt
insert into public.wl_unfriended (owner, person) values
  ('00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001');

-- Eine Liste von Eric fuer alle Freunde, Groessen im privaten Profil
insert into public.wl_lists (id, owner, title, visibility) values
  ('00000000-0000-4000-8000-0000000000a1', '00000000-0000-4000-8000-000000000001', 'Geburtstag', 'friends');
insert into public.wl_profile_sizes (profile, label, value) values
  ('00000000-0000-4000-8000-000000000001', 'Schuhe', '43');
