#!/usr/bin/env bash
set -euo pipefail

cd /root/fitness-app
current_cron=$(mktemp)
new_cron=$(mktemp)
cron_error=$(mktemp)
trap 'rm -f -- "$current_cron" "$new_cron" "$cron_error"' EXIT

if ! LC_ALL=C crontab -l >"$current_cron" 2>"$cron_error"; then
  if ! grep -q '^no crontab for ' "$cron_error"; then
    cat "$cron_error" >&2
    exit 1
  fi
fi

# Replace only this application's legacy job; keep backups and all other cron entries.
awk '!/^[^#]*[[:space:]]\/root\/renew-cert\.sh([[:space:]]|$)/' "$current_cron" >"$new_cron"
printf '%s\n' '17 5,17 * * * /root/renew-cert.sh >> /var/log/certbot-renew.log 2>&1' >>"$new_cron"

bash -n deploy/renew-cert.sh
install -m 0755 deploy/renew-cert.sh /root/renew-cert.sh
crontab "$new_cron"
docker compose stop certbot
