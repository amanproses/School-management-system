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
| 7b Fees and payments | **Done.** Workflow 5 passes in the browser |
| 7c Exams | **Next** (workflow 6) |
| 8, 9 | Not started |
| 10 Deployment | Skipped by decision of the owner, 2026-12-28 |

Last full check: 312 backend tests, 24 frontend unit tests, 33 browser tests (1 more is skipped on mobile by design).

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
- Platform context has no school filter. Platform code that reads tenant tables must say which rows it wants, as `within()` does in `users.service.ts`.
- Transactions propagate by themselves. Use `inTransaction()`, not `sequelize.transaction()`.
- The connection uses READ COMMITTED so that reads after a row lock see committed data.
- `MAIL_DRIVER=log` writes mail to `school-management-backend/storage/mail`. The onboarding browser test reads its activation link there.
- Forms: use `RecordForm` or `FormSheet` with field definitions, `LookupField` for long lists, and `features/records/panels.tsx` for facts, photos, documents and portal accounts.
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
- Not run yet: compiled backend (`npm start`), S3 storage, SMTP delivery, `db:rollback`.
- ESLint 10 is newer than the range `eslint-plugin-react` declares. npm warns about it.
