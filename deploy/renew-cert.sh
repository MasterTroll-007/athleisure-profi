#!/usr/bin/env bash
set -euo pipefail

cd "${APP_DIR:-/root/fitness-app}"
exec 9>"${LOCK_FILE:-/var/lock/fitness-certbot-renew.lock}"
flock -n 9 || exit 0

docker compose exec -T nginx nginx -t
docker compose run --rm --no-deps -T --entrypoint certbot certbot renew \
  --non-interactive \
  --cert-name rezervace-pankova.online \
  --webroot --webroot-path /var/www/certbot \
  --no-random-sleep-on-renew \
  "$@"

# A graceful reload keeps existing connections and also retries a previously failed reload.
docker compose exec -T nginx nginx -t
docker compose exec -T nginx nginx -s reload
