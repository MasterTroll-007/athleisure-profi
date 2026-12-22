# Athleisure Profi

Clients buy credits through Stripe and spend them on training slots. Trainers manage availability,
reservations and client balances. The Kotlin API enforces the rules for both React and Android.

Read the guide for each affected module. Its paths and commands are relative to that module.

- [Backend](backend/AGENTS.md) — booking, payments, authentication and PostgreSQL
- [Frontend](frontend/AGENTS.md) — React, TypeScript and Playwright
- [Android](mobile-app/AGENTS.md) — Compose, Retrofit and device testing

## Engineering judgment

- Check the working tree and preserve unrelated edits. Trace the affected path from the caller to the
  stored data. Verify assumptions against the implementation and tests.
- Fix the root cause with the smallest complete change. Question added complexity and reuse existing
  code before introducing dependencies, abstractions or configuration.
- Flag uncertainty that affects correctness. Never invent requirements, APIs or business rules.
- Keep credentials, personal data and live payment details out of prompts, logs, screenshots and commits.
  Use synthetic data for examples and tests.

## Agent collaboration

- Keep simple tasks together. Split independent work when it saves time or improves coverage.
- Give each agent a clear scope, file ownership and acceptance criteria. Agree on shared contracts first.
- Use independent review for high-risk changes such as payments or access control. Verify delegated
  results against the combined diff and test evidence.

## Local development

Run `docker compose -f docker-compose.local.yml up -d --build` from the repository root. This builds
local sources and exposes the web app on port 3000, the API on 8080 and PostgreSQL on 5433. Use
`.env.example` for configuration names and `seed.local.sql` for local fixtures.

Use the same Compose file with `down` to stop the stack. Preserve volumes unless a reset was requested.
Reserve `docker-compose.yml` for production. Never point tests at production or shared data.

## Third-party licenses

Check new or changed dependencies, copied code, SDKs, fonts, icons, images and models. For generated
assets, check the provider's terms and the rights to the source material.

1. Compare the npm lockfile or resolved Gradle graph before and after a dependency change. Include
   transitive dependencies. Verify the origin and license of each affected version against the upstream
   release and its license and `NOTICE` files. Public access alone does not grant reuse rights.
2. Prefer MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC or 0BSD when suitable. Check compatibility
   with the intended use and distribution, including browser bundles and Android packages.
3. For an SPDX `OR` expression, record the option used. For `AND`, satisfy every applicable license.
   Check any `WITH` exception.
4. Get explicit project approval before adopting GPL, LGPL, AGPL, MPL, EPL, CDDL, SSPL, Business Source
   License, commercial, source-available or non-commercial terms. If rights are missing, conflicting or
   unclear, leave the item out and suggest an alternative.
5. Preserve required license texts, copyright notices and attribution in the relevant distribution. Meet
   any source or modification disclosure obligations. Never suppress checks. A vulnerability scan does
   not establish license compliance.

Report the reason for the change, affected components and versions, SPDX IDs or license terms, sources
checked and how you met the obligations. Verify equivalent behavior when replacing a dependency.

## Code review

- Review the full diff, including generated code. Check scope, dependencies, authorization, concurrent
  requests and transaction boundaries. Look for regressions in existing flows.
- For API changes, check both clients for field names, nullability, error responses and compatibility
  with installed app versions.
- Cover failure paths. For a bug fix, add a regression test that fails on the original behavior.
  Never weaken assertions to make a test pass.
- Run the relevant module checks. Report only verified results, distinguish local runs from CI and
  explain any skipped checks.
