# Athleisure Profi

A booking system for personal training. Trainers publish available slots and manage client balances.
Clients buy credits through Stripe Checkout, book sessions and get credits back when the cancellation
policy allows it.

The [React and TypeScript web app](frontend/) and [Android app built with Jetpack Compose](mobile-app/)
share a [Kotlin and Spring Boot API](backend/) backed by PostgreSQL. The API decides whether a slot
still has room, what a booking costs and how much to refund.

## Run locally

Install Docker with Compose. In the repository root, create a private `.env` with two entries,
`DB_PASSWORD` and `JWT_SECRET`. Generate a separate random value for each, for example with
`openssl rand -hex 32`. Keep the same database password while reusing the database volume.

```sh
docker compose -f docker-compose.local.yml up -d --build
```

Open [the web app](http://localhost:3000) or check [API health](http://localhost:8080/api/health).
PostgreSQL listens on `localhost:5433`. On first startup, [the local seed](seed.local.sql) loads
sample data. Local Compose enables simulated payments by default. Leave live Stripe keys out.

Stop the stack and keep the data with `docker compose -f docker-compose.local.yml down`.

## Checks

| Component | Working directory | Command |
| --- | --- | --- |
| API · JDK 17 and Docker | [backend](backend/) | `./gradlew test` |
| Web · Node.js 20 | [frontend](frontend/) | `npm ci && npm run lint && npm test && npm run build` |
| Android · JDK 17 and Android SDK | [mobile-app](mobile-app/) | `./gradlew :app:testDebugUnitTest :app:assembleDebug` |

On Windows, use `.\gradlew.bat` for Gradle. Check the API test report for skipped integration tests
if Docker is unavailable. [Playwright runs in CI](docs/e2e.md) because it resets the database.

## AI-assisted development

[AGENTS.md](AGENTS.md) defines review and licensing rules for the API, web and Android.
[CLAUDE.md](CLAUDE.md) imports the same instructions. Give the agent a business rule and a
failing example, then review the diff and the test assertions together.

**One payment should credit the client once.** Stripe can deliver the same event twice. A test
that only checks for HTTP 200 would pass even if the second delivery doubled the credits.
[StripeService](backend/src/main/kotlin/com/fitness/service/StripeService.kt) locks the payment
and checks its status. The [webhook test](frontend/e2e/specs/accounting-stripe.spec.ts#L140-L210)
verifies that an invalid signature leaves the balance unchanged, then sends the same valid event
twice and checks for one balance increase and one purchase entry.

See the [release checklist](docs/release-checklist.md) and [deployment guide](docs/deployment.md)
for production prerequisites, migrations and backups.
