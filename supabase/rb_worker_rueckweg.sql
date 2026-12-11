-- Rueckweg zu rb_worker.sql: Warteschlange und Worker-Funktionen entfernen (vor rb_rueckblicke_rueckweg.sql einspielen).
drop function if exists public.rb_auftrag_status(uuid), public.rb_auftrag_fertig(uuid, jsonb, text), public.rb_auftrag_holen(),
  public.rb_worker_neustart(), public.rb_worker_puls(jsonb), public.rb_auftrag_neu(uuid, bigint, text[]), public.rb_worker_bereit(),
  private.rb_worker_da(), private.rb_auftrag_aufraeumen();
drop table if exists public.rb_auftrag, public.rb_worker;
