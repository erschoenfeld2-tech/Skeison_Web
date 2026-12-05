#!/usr/bin/env bash
# Backup des Tiny (hosting/README.md, Phase 6). Laeuft als Aufgabe \Skeison\Backup (alle 2 Stunden, als skeison)
# und sichert hoechstens einmal am Tag mit restic auf den rest-server auf tiny-lab (ueber Tailscale, nur anhaengen).
#   backup.sh            sichern, wenn der letzte Erfolg aelter als 20 Stunden ist
#   backup.sh --jetzt    sofort sichern
#   backup.sh --pruefen  restic check (Struktur des Backups pruefen)
# Gesichert wird nur, was sich nicht aus dem Repo neu bauen laesst (unter 2 MB). Zugang und Kennwort stehen in
# geheim\backup.env (nur skeison und Administratoren), nie in Logs. Ist tiny-lab aus, endet der Lauf mit Code 2 und
# es wird beim naechsten Mal wieder versucht; der Waechter meldet erst nach Tagen ohne Erfolg.
set -uo pipefail
W=${SKEISON_WURZEL:-/c/srv/skeison}
LOGS="$W/logs"
RESTIC=${SKEISON_RESTIC:-"/c/Program Files/restic/restic.exe"}
ZULETZT="$LOGS/backup-zuletzt.txt"
modus=${1:-}

log() { printf '%s [%s] backup: %s\n' "$(date '+%F %T')" "$(whoami)" "$*" >> "$LOGS/backup.log"; }
if [ -f "$LOGS/backup.log" ] && [ "$(stat -c %s "$LOGS/backup.log")" -gt 5242880 ]; then mv -f "$LOGS/backup.log" "$LOGS/backup.log.1"; fi

# Einstellungen sicher lesen (keine Ausfuehrung von Inhalten, nur NAME=wert)
envdatei="$W/geheim/backup.env"
[ -r "$envdatei" ] || { log "geheim\\backup.env fehlt oder nicht lesbar"; exit 1; }
while IFS= read -r z || [ -n "$z" ]; do
  z=${z%$'\r'}
  [[ $z =~ ^(RESTIC_REPOSITORY|RESTIC_PASSWORD|RESTIC_REST_USERNAME|RESTIC_REST_PASSWORD)=(.*)$ ]] || continue
  v=${BASH_REMATCH[2]}; v=${v#\"}; v=${v%\"}
  export "${BASH_REMATCH[1]}=$v"
done < "$envdatei"
for n in RESTIC_REPOSITORY RESTIC_PASSWORD; do [ -n "${!n:-}" ] || { log "$n ist in geheim\\backup.env nicht gesetzt"; exit 1; }; done
export RESTIC_CACHE_DIR; RESTIC_CACHE_DIR=$(cygpath -w "$W/cache/restic")
[ -x "$RESTIC" ] || { log "restic fehlt ($RESTIC), hosting/windows/85-backup.ps1"; exit 1; }

if [ "$modus" = --pruefen ]; then
  if aus=$("$RESTIC" check --no-lock -q 2>&1); then log "check: ok"; echo "check: ok"; exit 0
  else log "check: FEHLER"; printf '%s\n' "$aus" >> "$LOGS/backup.log"; echo "$aus"; exit 1; fi
fi

if [ "$modus" != --jetzt ] && [ -f "$ZULETZT" ]; then
  alter=$(( $(date +%s) - $(date -r "$ZULETZT" +%s) ))
  [ "$alter" -lt 72000 ] && exit 0   # heute schon gesichert
fi

# Ziel erreichbar? (Ziel aus ist kein Fehler, sondern "spaeter nochmal"). Erst ein kurzer Verbindungstest,
# sonst versucht restic minutenlang neu.
if [[ $RESTIC_REPOSITORY =~ ^rest:https?://([^/:]+):([0-9]+)/ ]]; then
  if ! timeout 5 bash -c ": > /dev/tcp/${BASH_REMATCH[1]}/${BASH_REMATCH[2]}" 2> /dev/null; then
    log "Ziel nicht erreichbar (tiny-lab aus?), naechster Versuch spaeter"; exit 2
  fi
fi
if ! aus=$(timeout 120 "$RESTIC" cat config --no-lock -q 2>&1); then
  if grep -qiE 'connect|timeout|no such host|unreachable|refused' <<< "$aus"; then
    log "Ziel nicht erreichbar (tiny-lab aus?), naechster Versuch spaeter"; exit 2
  elif grep -qiE 'does not exist|not found|404|config file' <<< "$aus"; then
    log "Backup-Ziel ist leer, lege es an (restic init)"
    "$RESTIC" init -q >> "$LOGS/backup.log" 2>&1 || { log "restic init fehlgeschlagen"; exit 1; }
  else
    log "Zugriff fehlgeschlagen:"; printf '%s\n' "$aus" | grep -v -i password >> "$LOGS/backup.log"; exit 1
  fi
fi

# Was gesichert wird (Windows-Pfade fuer restic)
quellen=()
for p in caddy cache logs geheim/.env cloudflared; do   # geheim\waechter.env darf skeison nicht lesen (Ping-Adresse neu holen)
  [ -e "$W/$p" ] && quellen+=("$(cygpath -w "$W/$p")")
done
start=$(date +%s)
if aus=$("$RESTIC" backup --host tiny-backup --tag skeison --exclude-caches \
    --exclude "$(cygpath -w "$W/cache/restic")" --exclude '*.png' -q --json "${quellen[@]}" 2>&1); then
  snap=$(grep -o '"snapshot_id":"[0-9a-f]*"' <<< "$aus" | tail -1 | cut -d'"' -f4)
  groesse=$(grep -o '"total_bytes_processed":[0-9]*' <<< "$aus" | tail -1 | cut -d: -f2)
  printf 'zeit=%s\nsnapshot=%s\nbytes=%s\n' "$(date -Iseconds)" "${snap:0:8}" "${groesse:-?}" > "$ZULETZT.neu" && mv -f "$ZULETZT.neu" "$ZULETZT"
  log "ok: Snapshot ${snap:0:8}, ${groesse:-?} Bytes, $(( $(date +%s) - start )) s"
  # Woechentlich (sonntags) die Struktur pruefen
  if [ "$(date +%u)" = 7 ]; then "$RESTIC" check --no-lock -q >> "$LOGS/backup.log" 2>&1 && log "check: ok" || log "check: FEHLER"; fi
  exit 0
else
  log "FEHLER beim Sichern:"; printf '%s\n' "$aus" | grep -v '"message_type":"status"' | grep -v -i password | tail -20 >> "$LOGS/backup.log"
  exit 1
fi
