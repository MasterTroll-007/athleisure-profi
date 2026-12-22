# Web frontend

Run commands in `frontend/`. Use `npm ci` to install locked dependencies and `npm run dev` for Vite. Its
default `/api` proxy targets the backend on port 8080.

## Changes

- Follow routes in `src/App.tsx`. Keep request and response types in `src/types/api.ts` aligned with
  backend DTOs. Use `src/services/api.ts` for authenticated requests and refresh handling.
- Use React Query for server data and Zustand for authentication and theme. After booking or cancelling,
  refresh availability, reservations and credit balances. Never deduct credits optimistically.
- Reuse the calendar hooks in `src/hooks/`. Send the selected slot ID and pricing selection. Leave final
  capacity, price and refund decisions to the backend.
- Update matching keys in `src/i18n/{cs,en,sk}.json`. Verify changed screens at phone and desktop widths,
  including loading, empty and error states where relevant.

## Verification

Run `npm run lint`, `npm test` and `npm run build` for frontend changes. For focused Vitest runs, use a
file filter such as `npm test -- src/hooks/useCalendarMutations.test.tsx`. Reuse
`src/test/renderWithProviders.tsx` and the MSW handlers in `src/test/msw/`.

Playwright resets data. Run `npm run test:e2e` only in CI against the isolated local Compose stack. Keep
the checks in `e2e/safety.ts` intact. Never set `CI=true` locally to bypass them. See
[E2E setup](../docs/e2e.md).
