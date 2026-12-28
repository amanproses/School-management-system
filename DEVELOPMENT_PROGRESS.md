# Development Progress

## Status

| Phase | State |
|---|---|
| 1 Architecture docs | Done |
| 2 Foundation | Done (backend). Frontend is scaffolded with shadcn/ui |
| 3 Database and auth | Done. 98 backend tests pass, including tenant isolation |
| 4 Design system and data grid | Next |
| 5 to 10 | Not started |

## Run it

```
cd school-management-backend
npm run db:migrate && npm run db:seed    # Super Admin comes from .env
npm run dev                              # http://localhost:4000/api/v1/health/ready
npm test                                 # uses sms_test, sms_test_2 to sms_test_4
```

## Notes for the next session

- Every route is made with `createRouter()` and must state its access. `tests/integration/routes.test.ts` fails until a new route prefix with an id adds a school A record.
- Transactions propagate by themselves. Use `inTransaction()`, not `sequelize.transaction()`.
- The connection uses READ COMMITTED so that reads after a row lock see committed data.
- `MAIL_DRIVER=log` writes mail to `school-management-backend/storage/mail`.

## Known limits

- PDF exports use DejaVu Sans, which has no Devanagari glyphs.
- ESLint 10 is newer than the range `eslint-plugin-react` declares. npm warns about it.
