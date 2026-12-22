#!/usr/bin/env bash
set -euo pipefail

renew_script=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/renew-cert.sh
test_dir=$(mktemp -d)
trap 'rm -rf -- "$test_dir"' EXIT
mkdir "$test_dir/bin" "$test_dir/app"
export APP_DIR="$test_dir/app" LOCK_FILE="$test_dir/renew.lock" CALL_LOG="$test_dir/calls"
export PATH="$test_dir/bin:$PATH"

cat >"$test_dir/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >>"$CALL_LOG"
case "$*" in
  'compose exec -T nginx nginx -t') exit "${PREFLIGHT_EXIT:-0}" ;;
  'compose run --rm --no-deps -T --entrypoint certbot certbot renew '*) exit "${RENEW_EXIT:-0}" ;;
  'compose exec -T nginx nginx -s reload') exit 0 ;;
  *) echo "Unexpected Docker command: $*" >&2; exit 99 ;;
esac
MOCK
chmod +x "$test_dir/bin/docker"

bash "$renew_script"
test "$(wc -l <"$CALL_LOG")" -eq 4
grep -q -- '--cert-name rezervace-pankova.online --webroot --webroot-path /var/www/certbot' "$CALL_LOG"
test "$(tail -n 1 "$CALL_LOG")" = 'compose exec -T nginx nginx -s reload'

: >"$CALL_LOG"
bash "$renew_script" --dry-run
grep -q -- '--dry-run' "$CALL_LOG"

: >"$CALL_LOG"
status=0
RENEW_EXIT=23 bash "$renew_script" || status=$?
test "$status" -eq 23
test "$(wc -l <"$CALL_LOG")" -eq 2
! grep -q 'reload' "$CALL_LOG"

: >"$CALL_LOG"
status=0
PREFLIGHT_EXIT=24 bash "$renew_script" || status=$?
test "$status" -eq 24
test "$(wc -l <"$CALL_LOG")" -eq 1

: >"$CALL_LOG"
(
  flock -x 8
  bash "$renew_script"
) 8>"$LOCK_FILE"
test ! -s "$CALL_LOG"

printf '%s\n' 'PASS: renewal, dry-run, renewal failure, nginx failure, concurrent run'

# Run the real installer with a fake host and let its own set -e handle a failed write.
run_installer() {
  CRON_EXIT="$1" bash -s -- "${renew_script%/deploy/*}" <<'MOCK'
builtin cd "$1" || exit 1
cd() { test "$1" = /root/fitness-app; }
install() { echo install; }
crontab() {
  if [[ $1 == -l ]]; then return 0; fi
  echo crontab
  return "$CRON_EXIT"
}
docker() { echo "$*"; }
source deploy/install-cert-renewal.sh
MOCK
}

status=0
calls=$(run_installer 25) || status=$?
test "$status" -eq 25
test "$calls" = $'install\ncrontab'
calls=$(run_installer 0)
test "$calls" = $'install\ncrontab\ncompose stop certbot'
printf '%s\n' 'PASS: stop Certbot only after crontab succeeds'
