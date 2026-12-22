# Production deployment

A push to `main` triggers [Deploy](../.github/workflows/deploy.yml) and [CI](../.github/workflows/ci.yml)
independently. **Deploy can finish before the tests.** Check CI on the proposed change before
merging and verify both runs for the released commit.

## Server setup

Use Docker Compose on the server in `~/fitness-app`. Allow HTTP and HTTPS traffic to Nginx.
Provision the certificate and key expected by [Nginx](../nginx/nginx.conf) before starting HTTPS.
The [production stack](../docker-compose.yml) runs Certbot renewal checks every 12 hours.
After renewal, validate the Nginx configuration, reload Nginx gracefully and check the
certificate served over HTTPS.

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

1. Publish the backend and web images to Docker Hub. Trivy scans both commit tags and blocks
   deployment on high or critical findings.
2. Copy the Compose file, database initialization script, Nginx configuration and deployment
   files to the server. Set the image tag to the commit SHA.
3. Start PostgreSQL, save a custom-format dump in `backups/postgres/` and apply
   [the migrations](../deploy/schema-migrations.sql) with SQL error checking enabled.
4. Pull the images, build the backup service and start the stack. The workflow checks the API,
   web and Nginx endpoints. For diagnostics, run `docker compose ps` and
   `docker compose logs --tail=200 backend` from the application directory.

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
