# Release checklist

## Before accepting live payments

The [terms](../frontend/src/pages/TermsOfService.tsx) and [privacy notice](../frontend/src/pages/PrivacyPolicy.tsx)
still contain draft text. Resolve the placeholders in the [translations](../frontend/src/i18n/)
and check the links from registration in Czech, English and Slovak.

- Confirm the trainer's role as service provider, seller and data controller. Confirm the
  technical operator's access and responsibilities.
- Collect the provider's legal name, business ID (IČO), tax ID (DIČ) if applicable, public
  address, support and privacy contacts, and optional phone number.
- Agree on VAT and invoicing, withdrawal rights, complaint handling and deadlines. Specify
  refund thresholds and exceptions for no-shows, illness and trainer cancellations. Compare
  the published rules with [the refund logic](../backend/src/main/kotlin/com/fitness/service/ReservationPolicyService.kt).
- Have the provider and appropriate legal and accounting advisers review the final wording,
  including the handling of personal data and health-related training notes.

## Before releasing an affected change

- **Database** — Check both a clean [initial schema](../init.sql) and an upgrade using
  [the production migrations](../deploy/schema-migrations.sql). Compare columns, constraints
  and indexes for reservations, client notes and purchased plans.
- **Bookings and credits** — Verify the final available place, cancellation refunds and
  concurrent balance changes. Check that [repeated payment events](e2e.md) produce one purchase.
- **Clients** — Check the API contract on the web and Android. The [CI workflow](../.github/workflows/ci.yml)
  covers the API and web. Run the [Android checks](../mobile-app/AGENTS.md#verification) separately.

The [April 2026 review](https://github.com/MasterTroll-007/athleisure-profi/blob/820cecd1bd59c16a59c5a508b6903cfd182163c8/REVIEW-DEFERRED.md)
is a historical snapshot. Recheck individual findings against the current code before treating them
as open or resolved. For example, [Deploy](../.github/workflows/deploy.yml) now runs both Trivy scans.
