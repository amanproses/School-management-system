# Development Progress

## Status

| Phase | State |
|---|---|
| 1 Architecture docs | Done |
| 2 Foundation | Done |
| 3 Database and auth | Done |
| 4 Design system and data grid | Done |
| 5 Onboarding | Done. Workflow 1 passes in the browser on desktop and mobile |
| 6 Core school | Done. Workflows 2 and 3 pass in the browser on desktop and mobile |
| 7a Attendance, timetable, homework | Done. Workflow 4 passes in the browser on desktop and mobile |
| 7b Fees and payments | Done. Workflow 5 passes in the browser |
| 7c Exams | Done. Workflow 6 passes in the browser on desktop and mobile |
| 8 Library, transport, announcements, notifications, reports | Done. Workflows 7 and 8 pass in the browser on desktop and mobile |
| 9 Test and optimize | Done. Production builds, lint, typecheck, unit, integration and E2E suites pass |
| 10 Deployment | Skipped by decision of the owner, 2026-12-28 |
| 11 AI assistant | In progress. Route runner and read-only tools done. Not connected to an AI service, no endpoint, no screen yet |

Last full check: 415 backend tests (12 files), 24 frontend unit tests (3 files), 39 Playwright browser tests passed (1 more skipped on mobile by design), backend compiled build and frontend production build (`66/66` routes) pass with zero lint or type errors. API docs refreshed (`349` endpoints).

## Run it

```
cd school-management-backend
npm run db:migrate && npm run db:seed && npm run db:seed:demo   # Super Admin and DEMO_PASSWORD come from .env
npm run dev                    # http://localhost:4000/api/v1/health/ready
npm test                       # uses sms_test, sms_test_2 to sms_test_4
npm run docs:api               # refreshes the endpoint list in API_DOCUMENTATION.md

cd school-management-frontend
npm run dev                    # http://localhost:3000
npm test
npx playwright test            # both servers must run. E2E_URL changes the address
```

Demo accounts: `<role>@greenfield.test` and `<role>@riverside.test`, for example `school.admin@greenfield.test`. The password is `DEMO_PASSWORD`.

## Notes for the next session

- Every route is made with `createRouter()` and must state its access. `tests/integration/routes.test.ts` fails until a new route prefix with an id adds a school A record.
- Simple records use `crudRoutes()` in the API and a `Resource` with `ResourcePage` in the interface.
- Assistant tools are in `modules/assistant`. They read through `callRoute()` and `summarizeRoute()`, which apply the access check, validation and record scope of the real route. `datasets.ts` lists every field the assistant may read, so a new column stays hidden until it is added there.
- Platform context has no school filter. Platform code that reads tenant tables must say which rows it wants, as `within()` does in `users.service.ts`.
- Transactions propagate by themselves. Use `inTransaction()`, not `sequelize.transaction()`.
- The connection uses READ COMMITTED so that reads after a row lock see committed data.
- `MAIL_DRIVER=log` writes mail to `school-management-backend/storage/mail`. The onboarding browser test reads its activation link there.
- Forms: use `RecordForm` or `FormModal` with field definitions (a hand-built form goes in `Modal` from `components/ui/modal.tsx` and calls `useModalForm`, which guards unsaved input), `LookupField` for long lists, and `features/records/panels.tsx` for facts, photos, documents and portal accounts.
- Look and feel ("Exercise book"): ink blue and pencil marigold, Lexend headings, Geist text. Each part of the school has its own colour. `navigation.ts` gives every menu group an `area`, `AppShell` sets `data-area` on the body, and `bg-area`, `text-area` and `text-area-contrast` follow it. Do not write colours into pages.
- `components/visual/` holds the shared figures: `StatRow`/`Stat`, `Meter`, `MeterList`, `Ring`, `SplitBar`, `DateLeaf`, `Stages`, `PersonMark`, `ThingMark`, `CountUp`. Grid columns take `mark: "person"` or `mark: "thing"`. The Three.js desk (`SchoolArt`) loads only on wide screens, after the page.
- Entrances use the CSS classes `stagger` and `fade-rows`. GSAP is for counting figures and the greeting. All of it stops under reduced motion.
- `StatusPicker` and the day sheet in `features/staff/staff-attendance.tsx` are the pattern for student attendance.
- The demo seeder adds classes, staff and students once to each demo school that has no session yet.
- Use `embedded` for a data grid that shares a page with another, or they share URL state.
- `API_ORIGIN` is fixed when the frontend is built.
- Next keeps the previous page hidden in the DOM. Browser tests should use `getByRole`, which ignores hidden elements.

## Known limits

- Plan limits for students and staff are enforced. Subscription end dates are not yet.
- Razorpay uses one set of keys from `.env`, so online money of every school goes to one account. Live checkout was not tried, because no test keys are set. Signatures, webhooks and refunds are tested with locally signed data.
- "Today" is the UTC date. Between 00:00 and 05:30 in India it is still the previous day.
- Browser tests leave their schools, roles and users in the development database.
- PDF exports use DejaVu Sans, which has no Devanagari glyphs.
- Not run yet: S3 storage, SMTP delivery, `db:rollback`.
- Compiled backend (`npm run build`) and production frontend (`npm run build` / `npm start`) both verified locally.
- ESLint 10 is newer than the range `eslint-plugin-react` declares. npm warns about it.
