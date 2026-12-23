# AWS deployment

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
