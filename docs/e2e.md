# End-to-end tests

Run Playwright only through the [CI workflow](../.github/workflows/ci.yml). Pull requests to
`main` run CI directly. On pushes to `main`, [Deploy](../.github/workflows/deploy.yml) runs
CI before publishing images. The E2E job waits for the API and web checks to pass.

## Test environment

CI builds the [local Compose stack](../docker-compose.local.yml) on an isolated runner. The
[safety checks](../frontend/e2e/safety.ts) require CI and local URLs. Keep them enabled.
[Global setup](../frontend/e2e/global-setup.ts) waits for `/api/health` and `/login` before applying
[the database reset](../test-data/e2e-reset.sql). Each test resets the fixtures again. The runner
discards its volumes at teardown.

## Coverage and failures

- [Chromium](../frontend/playwright.config.ts) runs the booking, accounting and layout suites.
  Mobile Chrome, Firefox and WebKit run focused smoke tests.
- [Payment tests](../frontend/e2e/specs/accounting-stripe.spec.ts) simulate a purchase and send
  signed webhook payloads to the local API. They do not charge a card.
- On failure, open the **Playwright E2E** job and download `playwright-artifacts` from the workflow
  run. The HTML report and test results include failure screenshots and retained videos when
  available. Playwright records a trace on the first retry.
