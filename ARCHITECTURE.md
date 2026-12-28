# Architecture

```
Browser -> Next.js :3000 -> /api/v1 rewrite -> Express :4000
        -> authenticate -> csrf -> tenant -> permission -> validate
        -> controller -> service -> Sequelize (tenant hooks) -> MySQL
```

The browser only talks to the Next.js origin, so auth cookies are first-party.

## Backend

```
src/config        validated environment, logger
src/database      connection, tenant hooks, models, migrations, seeders, cli
src/middleware    authenticate, csrf, tenant, authorize, validate, rate limit, errors
src/shared        errors, responses, grid query builder, audit, storage, mail, money, sequences
src/modules/<m>   <m>.routes / controller / service / validator
```

Controllers translate HTTP. Services hold business rules and own transactions.

### Response shape

```json
{ "success": true, "data": {}, "meta": { "page": 1, "pageSize": 25, "total": 100 } }
{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [], "requestId": "…" } }
```

## Tenant isolation

1. **Request:** `school_id` comes from the authenticated user's row, never from input.
2. **ORM:** the context is held in `AsyncLocalStorage`. Hooks on tenant models add `school_id` to reads, updates and deletes, and stamp creates. No context means the query throws. `runAsPlatform()` is the only opt-out.
3. **Database:** composite foreign keys `(school_id, x_id)` make cross-school links impossible.

Raw SQL must go through `tenantQuery()`, which requires `:schoolId` in the statement. Another school's ID returns 404.

## Authentication

- Argon2id. Access JWT for 15 minutes, rotating refresh token for 7 days, stored as SHA-256.
- Reusing a rotated refresh token revokes its whole family.
- The user row is read on every request, so deactivation, suspension and permission changes apply at once.
- CSRF: double-submit token on every state-changing request made with cookies.

## Authorization

Two independent checks: `authorizePermission()` for the action, then a record scope in the service for which rows. See `PERMISSIONS.md`.

## Data grid

A server-side grid definition lists each field's column, type, operators and permission. Requests naming anything else get 400. The same definition drives list, filter, sort and export.
