-- Zusatz zu 1_feedback_bearbeitet.sql (direkt danach einspielen, vor der Seite)
-- Die Leserichtlinie auf wl_feedback ruft private.wl_is_admin() auf, sobald eine Zeile den Nutzerteil nicht erfuellt
-- (eigener Eintrag laenger als 7 Tage erledigt, Admin liest fremde Zeilen). Ohne Ausfuehrungsrecht bricht dann die
-- ganze Abfrage mit 403 "permission denied for function wl_is_admin" ab. Die Funktion verraet nur, ob man selbst Admin ist.
-- Pruefen vorher: select has_function_privilege('authenticated', 'private.wl_is_admin()', 'execute');  (true = Datei unnoetig, schadet aber nicht)
-- Rueckweg: revoke execute on function private.wl_is_admin() from authenticated;
grant execute on function private.wl_is_admin() to authenticated;
