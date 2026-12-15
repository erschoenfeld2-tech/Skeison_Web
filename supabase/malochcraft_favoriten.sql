-- Malochcraft 4: Favoriten der Seite "Alle Statistiken" im Skeison-Konto (zusaetzlich zum Speicher im Geraet).
-- Jede Person sieht und aendert nur die eigenen. Ohne diese Datei speichert die Seite Favoriten nur im Geraet.
-- Reihenfolge: unabhaengig (nach malochcraft_stats.sql empfohlen). Additiv, mehrfach ausfuehrbar. Rueckweg: malochcraft_favoriten_rueckweg.sql.

create table if not exists public.mc_favoriten (
  user_id uuid not null references auth.users (id) on delete cascade,
  seite text not null check (seite ~ '^[a-z0-9-]{2,40}$'),
  stat_key text not null check (length(stat_key) between 3 and 200 and stat_key ~ '^[a-z0-9_.:/-]+\|[a-z0-9_.:/-]+$'),
  angelegt timestamptz not null default now(),
  primary key (user_id, seite, stat_key)
);
alter table public.mc_favoriten enable row level security;
revoke all on public.mc_favoriten from anon, authenticated;
-- RLS zusaetzlich zu den RPCs: falls die Tabelle je direkt freigegeben wird, bleibt es bei "nur eigene"
drop policy if exists mc_favoriten_eigene on public.mc_favoriten;
create policy mc_favoriten_eigene on public.mc_favoriten for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Neueste zuerst (so stehen sie auch auf der Seite)
create or replace function public.mc_favoriten_lesen(p_seite text) returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(stat_key order by angelegt desc), '{}') from public.mc_favoriten where user_id = auth.uid() and seite = p_seite;
$$;

create or replace function public.mc_favorit_setzen(p_seite text, p_stat text, p_an boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'nicht_angemeldet' using errcode = '42501'; end if;
  if p_an then
    if (select count(*) from public.mc_favoriten where user_id = auth.uid() and seite = p_seite) >= 300 then raise exception 'zu_viele'; end if;
    insert into public.mc_favoriten (user_id, seite, stat_key) values (auth.uid(), p_seite, p_stat) on conflict do nothing;
  else
    delete from public.mc_favoriten where user_id = auth.uid() and seite = p_seite and stat_key = p_stat;
  end if;
end $$;

revoke all on function public.mc_favoriten_lesen(text), public.mc_favorit_setzen(text, text, boolean) from public;
grant execute on function public.mc_favoriten_lesen(text), public.mc_favorit_setzen(text, text, boolean) to authenticated;
