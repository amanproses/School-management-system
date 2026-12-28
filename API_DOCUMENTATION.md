# API

Base path `/api/v1`. JSON. Cookies carry authentication. State-changing requests need the `X-CSRF-Token` header, whose value is the `sms_csrf` cookie.

List endpoints accept `page`, `pageSize` (max 100), `search`, `sort=field:asc,other:desc` and `filter` (JSON, nested `and`/`or`).

| Status | Meaning |
|---|---|
| 400 | Invalid input or unknown grid field |
| 401 | Not signed in or session expired |
| 403 | Signed in without the permission, or CSRF failure |
| 404 | Not found, including records of another school |
| 409 | Conflict with current state |
| 422 | Valid request that breaks a business rule |
| 429 | Rate limited |

Endpoints are added below as each phase lands.
