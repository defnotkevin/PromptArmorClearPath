# ClearPath · Marketing compliance

[Open the AWS demo](https://dg2t58ye1bfgj.cloudfront.net) · [Source](https://github.com/defnotkevin/PromptArmorClearPath)

ClearPath is a fictional lender. This take-home replaces an email and spreadsheet review queue with one versioned workspace shared by marketing, affiliates and compliance. All policies, people and sample campaigns are fictional. Use **synthetic material only**.

## Three-minute walkthrough

Use the credentials provided privately for the hosted demo. Select **Reviewer** for reviewer or manager, and **Submitter** for marketing or affiliate. No OpenAI account is required.

1. Sign in as **reviewer**. Open **Summer rate drop**. Compare the highlighted claims with CP-101 and CP-102. Expand the evidence, edit a suggested revision and accept it. Select text in the copy and click **Comment** to add an anchored note.
2. Choose **Changes requested**, enter an explanation, and preview the submitter's feedback. Internal notes remain private. Confirm the decision.
3. Sign out and sign in as **marketing**. Open **Revisions**, select the same campaign and choose **Create revision**. Replace the unsupported claims, respond to the reviewer, and resubmit. Keep **Use live AI** off for deterministic copy screening.
4. Return as **reviewer**, open **Resubmissions**, and expand **Changes since v1**. Check the files and copy manually, explain any dismissed findings, and approve the revised version. The version selector preserves the earlier copy and review.
5. As **manager**, edit a policy or its pipe-separated keyword list in **Knowledge bank**. Run a new scan on an open request to apply the edits. Past scans retain their original policy snapshot. The **affiliate** account sees only its own submissions.

The queue supports search, filters, saved views, column selection, drag ordering and resizing. The plus in the table header adds columns. Click a metric to filter the queue. Preferences are per user and browser. The hosted workspace is shared, so sample cases may already have been reviewed. Create a fresh submission if needed.

## Project layout

- [Next.js and TypeScript frontend](frontend/) with React components for both portals
- [FastAPI backend](backend/app/) with [tests](backend/tests/) and [Alembic](backend/alembic/)
- [Simulated knowledge bank](knowledge_bank/)
- [Architecture](docs/architecture.md) · [Security](docs/security.md) · [Assumptions](docs/assumptions.md)

## Local setup

For a containerized app with PostgreSQL, run `docker compose up --build` and open [localhost:8000](http://127.0.0.1:8000). Compose reads optional values from an ignored root .env. See [.env.example](.env.example). Keep local services bound to loopback.

For a native installation use Python 3.11 or 3.12 and Node 22. Run from the repository root.

```sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest discover -s backend/tests -v
npm --prefix frontend ci
npm --prefix frontend run build
uvicorn backend.app.main:app --host 127.0.0.1 --port 8137
```

Open [localhost:8137](http://127.0.0.1:8137). This serves the built Next.js export and API together. During UI development run `npm --prefix frontend run dev` in a second terminal and use port 3000. The development server proxies /api to port 8137. Local mode defaults to SQLite and browser demo accounts. Set COGNITO_CLIENT_ID and AWS_DEFAULT_REGION in .env before starting the API to authenticate against the configured user pool. This does not connect a local process to hosted RDS or S3.

## Screening

The default path runs case-insensitive phrase checks against marketing copy. PDF pages and images get previews and require manual inspection in this mode. Configure OPENAI_API_KEY in an ignored .env file or the process environment, restart, and enable **Use live AI** on an individual submission or rescan. For local Docker use `--env-file .env`. The default model is gpt-4.1-mini. A live scan makes two model requests and may incur API charges.

- The worker selects active rules by product, launch date, channel and jurisdiction. The demo includes generic simulated rules for each state and DC. They do not represent actual legal coverage.
- PDFium renders PDF pages to images. The vision model sees normalized image pixels and copy directly. No OCR pipeline, URL crawling or landing-page processing is used. Supported formats are PNG, JPEG and PDF. Limits include 8 MB per file, 5 files, 8 pages per PDF, 12 pages total and a 20 MB request budget.
- Tool access is limited to one zero-argument lookup of the selected policy snapshot. Unknown tools or parameters fail closed. There is no model-accessible write, file, shell, approval or network tool. The second request returns structured findings. The server checks codes, source labels and verbatim copy quotes. Reviewers must verify visual quotes. Suspect citations or unreadable content mark the analysis incomplete.
- Keywords can flag negations and benign copy. Reviewers can dismiss false positives with reasons. A missing key or failed scan keeps keyword results and requires manual confirmation before approval. A reviewer must explain every formal decision. Only people can approve.
- Priority uses 40 points for launch proximity over 21 days, 30 for risk, 20 for waiting up to 72 hours and 10 for a resubmission. The score is a transparent scheduling heuristic. Submitters have no priority override. Open work sorts before closed work by default.

## Architecture and operations

FastAPI serves the UI and authenticated API from one container. PostgreSQL holds linked UUID records for users, campaigns, submissions, versions, attachments, runs, reviews, drafts, policies and audit events. Versioned payloads and nested findings are JSON. The worker claims queued scans with row locks and recovers stale jobs. Each decision references a version and run. Server-side checks guard assignments, stale decisions, file access and visibility. The application exposes no edit endpoint for published versions or audit events.

CloudFront → Application Load Balancer → ECS Fargate (ARM64) → private RDS PostgreSQL and private S3. Cognito verifies hosted users. Secrets Manager supplies runtime secrets. ECR stores images and CloudWatch stores application logs. The deployment uses a dedicated VPC and CloudFormation in us-east-1. The ALB requires a CloudFront origin header.

For a **new** deployment, choose an authenticated AWS profile with permission to create these services. This creates billable resources. Set a unique STACK environment variable for a separate instance.

```sh
export AWS_PROFILE=your-profile AWS_DEFAULT_REGION=us-east-1
aws sts get-caller-identity
python deploy.py create
aws cloudformation wait stack-create-complete --stack-name clearpath-review
python deploy.py users
docker build --platform linux/arm64 -t clearpath .
python deploy.py publish
aws cloudformation wait stack-update-complete --stack-name clearpath-review
python deploy.py status
```

For an existing stack, use only the build and publish steps. Replace the stack name in waiter commands if overridden. Generated passwords are written once to .deploy/accounts.txt. Keep this file private. After adding a new API key to .env, use `python deploy.py key` to update the secret and roll the running service.

**Cost control** · End the demo by exporting any data needed, emptying only the stack's Files bucket, then deleting its CloudFormation stack. Review retained RDS snapshots and Secrets Manager recovery periods. Deletion removes application data.

## Limits and production follow-up

This is a demonstration with four preset identities and simulated policies. Names, emails and organization types come from the selected identity. Files must be selected again when resuming an intake draft. Comments attach to an exact version or a whole file. Revision responses are version-level. Activity is in-app only. Analytics include seed data and do not establish a measured improvement over Excel.

Before handling customer data, add malware quarantine and isolated document parsing, TLS on the CloudFront-to-origin hop (currently HTTP), restricted database roles, a migration deployment gate, stronger session revocation and explicit AI budgets. Enforce audit retention independently of the app database. Replace sample policies with legal-team approved sources and run accuracy and load tests. The current worker shares one service with the API and uploads are not automatically purged after abandoned requests.

