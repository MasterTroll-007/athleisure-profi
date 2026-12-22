# Production deployment

Pull requests to `main` run [CI](../.github/workflows/ci.yml) only. On a push to `main`,
[Deploy](../.github/workflows/deploy.yml) calls the same workflow for the pushed commit.
The API, web and Playwright checks must pass before Docker images are
published. Production runs cannot overlap. A newer push can replace a pending run without
interrupting an active migration.

## Server setup

Use Docker Compose on the server in `~/fitness-app`. Allow HTTP and HTTPS traffic to Nginx.
Provision the certificate and key expected by [Nginx](../nginx/nginx.conf) before starting HTTPS.
The host needs a running cron service and `flock` for [certificate renewal](#certificate-renewal).

- Set `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `SERVER_HOST`, `SERVER_USER` and `SERVER_SSH_KEY`
  in GitHub Actions secrets. The deploy job uses the `production` environment.
- Create the server's private `.env` with `DB_PASSWORD`, `JWT_SECRET`, `MONITOR_PASSWORD` and
  the SMTP settings required for outbound mail. The workflow updates the application URLs,
  Stripe settings and `IMAGE_TAG` in this file. Keep payment simulation disabled.
- Configure `STRIPE_SECRET_KEY`, `STRIPE_PUBLISHABLE_KEY` and `STRIPE_WEBHOOK_SECRET` in GitHub
  Actions. Point Stripe at `POST /api/stripe/webhook` for `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and
  `checkout.session.expired`. See the [release checklist](release-checklist.md) before accepting payments.

## What Deploy does

1. Publish the backend and web images to Docker Hub under the commit SHA. Trivy scans both
   images by digest. Only after both scans pass without high or critical findings does the
   workflow tag those same images as `latest` and proceed to deployment.
2. Copy the Compose file, database initialization script, Nginx configuration and deployment
   files to the server. Set the image tag to the commit SHA.
3. Start PostgreSQL, save a custom-format dump in `backups/postgres/` and apply
   [the migrations](../deploy/schema-migrations.sql) with SQL error checking enabled.
4. Pull the images, build the backup service, install the renewal job and start the stack.
   The workflow checks the API, web and Nginx endpoints. For diagnostics, run
   `docker compose ps` and `docker compose logs --tail=200 backend` from the application directory.

## Certificate renewal

[The installer](../deploy/install-cert-renewal.sh) copies [the renewal script](../deploy/renew-cert.sh)
to `/root/renew-cert.sh` and schedules it at 05:17 and 17:17 server time. It stops the old
Certbot container only after the new crontab is in place.

Each run starts a one-off Certbot container from the [Compose maintenance profile](../docker-compose.yml).
It uses the shared webroot at `/var/www/certbot` to renew only the certificate for
`rezervace-pankova.online` and its `www` alias. Nginx keeps serving traffic throughout.
After a successful check, the script validates the Nginx configuration and reloads it gracefully.

Check `/var/log/certbot-renew.log` for results. Running `/root/renew-cert.sh --dry-run` uses
Let's Encrypt staging and leaves the live certificate in place. It still reloads Nginx on success.

## Database recovery

[The backup service](../deploy/db-backup.sh) writes a PostgreSQL dump every six hours by default
and removes old dumps under a seven-day retention policy. The deploy job also prunes dumps older
than seven days. Off-site copies require `DB_BACKUP_OFFSITE_RCLONE_REMOTE` and a private
`deploy/rclone/rclone.conf`. Database dumps exclude uploaded files in the `uploads_data` volume.

**Restoring a dump overwrites data.** Test the selected dump on an isolated database. Confirm
the target, recovery point and application version. Pause writes, preserve the current database
and stop Nginx, the web app and the API before recovery. Use PostgreSQL's `pg_restore` for the
custom dump and stop on the first error. Restart the application only after checking the data
and schema against the intended release. Verify service health after restarting.
