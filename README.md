# ClearPath Financial

ClearPath brings marketing submissions, compliance reviews and approvals into one workspace. Marketing teams and affiliates submit campaign materials. Reviewers check claims against simulated policies, request revisions and approve a specific version.

[Open the hosted application](https://dg2t58ye1bfgj.cloudfront.net)

**Use fictional data only.** The sample policies illustrate a review process and do not represent legal advice.

## Notes and Logic

![Handwritten ClearPath planning notes covering submission intake, compliance screening and the review dashboard](ClearPathNotesAndLogic.png)

## User flow

![Submitters send a version for screening. Evaluators inspect findings, request a revision, approve the version or escalate to a manager.](docs/journey.svg)

## Frontend and backend functions

![React components call FastAPI routes for authentication, submission, review and policy management. A background worker screens each version.](docs/functions.svg)

## AWS architecture

![CloudFront sends traffic through an Application Load Balancer to ECS on Fargate. The application uses Cognito, RDS, S3, Secrets Manager, IAM, CloudWatch and optional OpenAI analysis.](docs/cloud.svg)

## Requirements

Choose one local setup. Both options work without an AWS account or an OpenAI key.

* **Docker Compose** requires Docker Desktop or Docker Engine with the Compose plugin. Start Docker and make sure port 8000 is available. The containers include PostgreSQL, Python and Node.js.
* **Native development** requires Python 3.11 or 3.12, the virtualenv command, Node.js 22 and npm. Make sure port 8137 is available. This option uses SQLite. The optional frontend development server uses port 3000.

The commands below use Bash or Zsh. Install Git to clone the repository, or download and extract the source from GitHub.

## Set Up

### 1. Open the project

If you already have the project, open a terminal in the folder containing the Dockerfile and README. Otherwise, run these commands.

```sh
git clone https://github.com/defnotkevin/PromptArmorClearPath.git
cd PromptArmorClearPath
```

For the simplest local demo, leave `.env` absent. If you already have one, keep it private. A configured `COGNITO_CLIENT_ID` enables Cognito and replaces the local account selector with a password prompt.

### 2. Start the application

#### Option A · Docker Compose

Run both commands from the project root. The first build downloads the application dependencies.

```sh
docker compose build
docker compose up
```

Open [ClearPath on port 8000](http://127.0.0.1:8000) once the API reports that startup is complete. Compose starts PostgreSQL and the application. The application creates its tables and loads sample records on the first run.

Press **Ctrl C** to stop the services. Run `docker compose up` to restart them. Run `docker compose build` again after changing application code or dependencies. Named volumes preserve the database and uploaded files.

#### Option B · Native development

Use a supported Python installation for your virtual environment. From the project root, install Python dependencies, build the Next.js frontend and start FastAPI.

```sh
virtualenv .venv
source .venv/bin/activate
xargs pip install < requirements.txt
cd frontend
npm ci
npm run build
cd ..
UVICORN_PORT=8137 uvicorn backend.app.main:app
```

Open [ClearPath on port 8137](http://127.0.0.1:8137). FastAPI serves the frontend from `frontend/out`. The local database is `clearpath.db` and uploaded files are stored in `.deploy/uploads`.

For automatic frontend updates, keep FastAPI running and open another terminal in the project root.

```sh
cd frontend
npm run dev
```

Open [Next.js on port 3000](http://localhost:3000). The development server forwards API requests to port 8137. After changing the production frontend, run `npm run build` in `frontend` and restart FastAPI from the project root.

### 3. Verify the installation

Open the health endpoint for [Docker](http://127.0.0.1:8000/health) or [native development](http://127.0.0.1:8137/health). With local demo accounts enabled, the expected response is

```json
{"ok":true,"local":true}
```

When Cognito is enabled, `local` is `false`. Use the credentials provided privately for the hosted demo. Keep passwordless local mode accessible only on your computer.

### 4. Sign in and review a campaign

1. Select **Reviewer** and sign in as `reviewer`. Open **Summer rate drop** and inspect the highlighted claims. Expand the policy evidence and select text to add a comment.
2. Choose **Changes requested**, explain the issue and preview the feedback. Confirm the decision. Internal notes stay private.
3. Sign out. Select **Submitter** and sign in as `marketing`. Open **Revisions**, choose the campaign and select **Create revision**. Edit the copy, respond to the reviewer and submit the new version.
4. Return as `reviewer`. Open **Resubmissions** and expand **Changes since v1**. Verify the copy and files, explain any dismissals and approve the revised version when appropriate. The version selector retains the earlier review.
5. To explore the other roles, use `affiliate` in the Submitter portal to see only that account’s submissions. Use `manager` in the Reviewer portal to edit policies and keywords in **Knowledge bank**. Rescan an open request to apply the changes.

The hosted workspace is shared. If someone has already reviewed the sample, create a new campaign as `marketing` and submit copy containing “guaranteed approval” or “zero fees”.

### Optional configuration

See [.env.example](.env.example) for the supported settings. To enable optional services, copy this file only if you do not already have a root `.env`.

```sh
cp .env.example .env
```

* **OpenAI**. Set `OPENAI_API_KEY` in `.env` and select **Use live AI** on a submission or rescan. Live analysis sends copy and rendered pages to OpenAI and may incur charges. Leave it off to use keyword checks and inspect files manually.
* **Cognito**. Set `COGNITO_CLIENT_ID` and `AWS_DEFAULT_REGION` for a compatible user pool. The authenticated username must match a provisioned application user. Local storage remains local.
* **Restart**. After editing `.env`, restart FastAPI or run `docker compose down` followed by `docker compose up`. Keep credentials out of Git and frontend code. The hosted service reads secrets from AWS Secrets Manager.

## Screening and approvals

The worker selects policies by product, launch date, channel and jurisdiction. It snapshots the selected rules for each scan. The knowledge bank contains simulated internal and federal policies and examples for all 50 states and Washington, DC.

The queue gives up to 40 points for launch proximity, 30 for risk, 20 for time waiting and 10 for a resubmission. Submitters cannot override the priority. Reviewers can search, filter, resize and reorder columns, and save views in their browser.

The application accepts PNG, JPEG and PDF files. Each submission supports up to five files, 8 MB per file, eight pages per PDF and twelve pages total. Keep the entire request under 20 MB. Select files again when resuming a saved draft.

Live analysis uses direct vision on rendered pages. The model can request one policy lookup and cannot approve submissions or change records. Reviewers verify visual evidence and explain dismissals. An incomplete scan requires manual confirmation before approval.

## Project resources

* [Frontend](frontend/) and [backend](backend/app/)
* [Tests](backend/tests/) and [database migrations](backend/alembic/)
* [Knowledge bank](knowledge_bank/) and [assumptions](docs/assumptions.md)
* [Architecture](docs/architecture.md), [security](docs/security.md) and [AWS deployment](docs/aws.md)

The demonstration uses sample data and shared accounts. Analytics include sample decisions. Before handling real customer data, review the security limitations, replace simulated rules with approved sources and validate the service under load.
