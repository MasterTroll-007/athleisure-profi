# Backend

Work in `backend/`. Use the Gradle wrapper with JDK 17. On Windows, use `.\gradlew.bat` in place of
`./gradlew`.

## Contracts and data

- Start in `src/main/kotlin/com/fitness/`. Keep HTTP mapping in controllers, validation at the DTO
  boundary, business rules in services and persistence in repositories. Follow `GlobalExceptionHandler`
  for errors.
- Check `SecurityConfig` and the authenticated principal. Verify resource ownership and trainer scope
  even on admin routes. Test an unauthorized or cross-trainer request when changing access rules.
- For schema changes, check both `../init.sql` and `../deploy/schema-migrations.sql`. Production
  validates the schema. Local Hibernate updates can hide missing migrations.

## Bookings and payments

- Book by `slotId`. Use `ReservationBookingRules` for lead times in `Europe/Prague` and
  `ReservationPolicyService` for pricing and refunds. Clients must have enough credits to book.
  Admin bookings may take a client's balance below zero.
- Keep capacity checks, reservation changes, balance updates and `CreditTransaction` entries consistent
  in one transaction. Preserve row locks and lock ordering. Test the final available place, insufficient
  credits and cancellation refunds when touching these paths.
- Verify Stripe signatures on the raw webhook body. In `StripeService`, check settlement and lock the
  payment before crediting it. Repeated delivery must produce one purchase entry. A late failure or
  expiry must not undo a completed payment.

## Verification

Run `./gradlew bootRun` for standalone development and `./gradlew test` for the backend suite. Use
`./gradlew test --tests 'com.fitness.service.ReservationServiceIT'` for booking changes. Tests extending
`IntegrationTestBase` can skip without Docker. Check the test report for skips before claiming PostgreSQL
coverage.

For webhook changes, also check the invalid signature and duplicate delivery cases in
[the Stripe Playwright suite](../frontend/e2e/specs/accounting-stripe.spec.ts) in CI.
