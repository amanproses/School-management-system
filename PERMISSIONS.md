# Permissions

The source of truth is `school-management-backend/src/shared/rbac/catalogue.ts`, seeded into `permissions`. Role templates are in `role-templates.ts` and are cloned into a school when it is approved.

## Rules

- A user's permissions are the union of their **active** roles, read on every request.
- A user can only grant permissions they hold themselves.
- The last active School Admin cannot be deactivated or lose that role. System roles cannot be deleted.
- Platform permissions (`platform.*`) can never be attached to a school role.
- The UI hides what a user cannot do. The API decides.

## Record scope

| User | Rows visible |
|---|---|
| School Admin, Principal, Vice Principal | Whole school |
| Teacher | Students, attendance, marks and homework for assigned sections and subjects |
| Accountant | Financial records, and the student details needed for them |
| Librarian / Transport Manager | Their own module, plus student lookup |
| Parent | Linked children only |
| Student | Own record only |

Scope follows `user_type` and the broad `*.view_all` permissions, so custom roles behave predictably.
