# Project Plan

A multi-tenant School Management SaaS. Schools register, are approved, and run their operations in isolation from each other.

## Decisions

| Topic | Decision |
|---|---|
| Tenancy | Shared database and schema, `school_id` on every tenant row |
| ORM | Sequelize 6 (stable). Prisma is not used. Schema changes only through Umzug migrations, never `sync()` |
| Payments | Razorpay with INR, plus cash, cheque and bank transfer |
| TypeScript | Pinned to 6.0. `typescript-eslint` and `eslint-config-next` do not support 7 yet |
| UI primitives | shadcn/ui (Base UI flavour), Tailwind 4 |
| SMS / WhatsApp | Provider interface only, no provider connected and no button shown |

## Roadmap

| # | Phase | Exit check |
|---|---|---|
| 1 | Architecture docs | Schema covers every workflow |
| 2 | Foundation | Both apps start, health check reaches MySQL |
| 3 | Database and auth | Tenant isolation suite passes |
| 4 | Design system and data grid | Grid runs on real Users and Roles endpoints |
| 5 | School onboarding | Workflow 1 |
| 6 | Core school management | Workflows 2 and 3 |
| 7a | Attendance, timetable, homework | Workflow 4 |
| 7b | Fees | Workflow 5 and concurrent payments |
| 7c | Examinations | Workflow 6 |
| 8 | Library, transport, notifications, reports, portals | Workflows 7 and 8 |
| 9 | Test and optimize | Full suite passes |
| 10 | Deployment | Production builds run locally |

A module is done only when its migration, API, validation, permissions, tenant isolation, UI states and tests all work. Status lives in `DEVELOPMENT_PROGRESS.md`.
