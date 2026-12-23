# Authentication and secrets

## Sign-in and authorization

The hosted API calls Amazon Cognito InitiateAuth with USER_PASSWORD_AUTH using a public app client. Account creation is restricted to administrators. A successful authentication result is required before issuing a signed four-hour session cookie with HttpOnly, Secure on AWS and SameSite Strict. The request body and Cognito tokens should never be logged.

Cognito authenticates identities. The application resolves the username to a provisioned database user and checks that user's stored role against the portal selection. The reviewer portal accepts reviewer and manager accounts. The submitter portal accepts marketing and affiliate accounts. Each API request checks the session and loads server-side identity data. Portal selections cannot grant roles. Only managers may change policies. Submitters may only retrieve their own submissions and attachments.

Local development supports an optional COGNITO_CLIENT_ID for Cognito authentication without cloud storage. Without an app client or hosted pool, demo identities are passwordless. Bind local mode to loopback only. Clearing a local session requires a fresh sign-in.

## Key handling

The AWS deployment uses a stack-specific Secrets Manager secret containing OPENAI_API_KEY, DB_PASSWORD and SESSION_SECRET. ECS uses the execution role to inject individual values at task startup. The task role has no Secrets Manager read policy. No OpenAI credential belongs in frontend environment variables, source control, build arguments or image layers.

The existing deployment helper reads a local ignored .env or OPENAI_API_KEY. The CloudFormation parameter uses NoEcho. Change the value with the following command from the authenticated stack environment. It waits for the update and forces new tasks to read the secret.

```sh
python deploy.py key
```

Rotate any exposed key immediately. Production hardening should separate secrets by rotation schedule, provision them independently of stack parameters and scope each service to its own secret. See [AWS ECS secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html).

## Content boundaries

Only a zero-argument policy lookup is exposed to the model. The backend controls which policies it can read. It validates tool calls, known policy IDs, page labels and quoted copy before saving recommendations. A person must approve. Visual evidence still needs human verification. Use synthetic data exclusively.

The deployment requires further hardening before real financial data is accepted. Priorities include encrypted origin transport, malware quarantine, sandboxed document parsing, MFA and revocation, Cognito subject binding, and independent audit retention. TLS protects the browser-to-CloudFront connection. The current CloudFront-to-load-balancer hop uses HTTP with an origin header.
