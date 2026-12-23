# ClearPath architecture

The Next.js App Router builds a static React and TypeScript client. The ECS image contains the exported pages and FastAPI. Serving both on one origin allows the API to use an HttpOnly cookie and keeps API credentials out of browser code. The deployed task does not run a separate Node server. CloudFront forwards requests to an Application Load Balancer and an ARM64 Fargate service.

## Code map

| Directory | Responsibility |
| --- | --- |
| frontend/app | Root layout, sign-in form, navigation and workspace |
| frontend/components | Dashboard, policy editor, intake form, review workspace and shared controls |
| frontend/hooks, lib, types | Session refresh, HTTP requests and domain contracts |
| backend/app/api | Auth, dashboard, policies, submissions and decision endpoints |
| backend/app/core | Environment, service clients and database engine |
| backend/app/models, schemas | SQLAlchemy tables and Pydantic request validation |
| backend/app/services | Version creation, metrics, initialization and private file access |
| backend/app/processing | Keyword matching, policy selection, priority, page rendering and model calls |
| backend/app/workers | Background database queue, retries of stale jobs and scan outcomes |
| backend/alembic | Non-destructive baseline and future migration history |
| knowledge_bank | Simulated internal, federal and state seed records |

## Review lifecycle

1. An authenticated user creates or chooses a campaign. Each submission points to a submitter, internal contact and immutable version. Each uploaded file has an independent UUID and digest. Private S3 stores original bytes and rendered previews in AWS.
2. The API snapshots applicable rules into a scan run. The worker claims jobs using row locks, executes deterministic rules and optionally runs live vision analysis. Unavailable coverage is visible to the reviewer.
3. Feedback and approval are bound to the version and scan. A stale decision returns HTTP 409. Requesting changes requires a reason. Published comments can refer to text offsets or an attachment. Private notes remain in the reviewer workspace.
4. A revision is a new version with a fresh scan. The previous decision and materials remain available for comparison. The reviewer queue uses launch date, risk, age and resubmission status.

## Database changes

The current baseline matches the existing RDS schema. The app still initializes empty databases at startup. For a managed migration, back up the target first, set DATABASE_URL to the intended database in a trusted environment and run the following from the repository root.

```sh
alembic -c backend/alembic.ini upgrade head
alembic -c backend/alembic.ini check
```

The baseline creates missing tables only. It refuses a destructive downgrade. For the hosted task, the POOL configuration selects the RDS settings instead of DATABASE_URL. Future schema changes should run as a pre-deployment migration.
