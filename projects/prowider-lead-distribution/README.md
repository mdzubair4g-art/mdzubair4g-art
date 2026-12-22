# Prowider – Lead Generation & Automatic Distribution System

A Next.js + PostgreSQL practical coding assignment implementation. The application lives in this subfolder so the repository's existing root project is not replaced.

## Features mapped to the assignment

- Public customer enquiry form at \`/request-service\` with server-side validation and a database unique constraint on \`(mobile, serviceId)\`.
- Seeds three services and eight providers with the exact service mapping from the brief; each provider starts with a monthly quota of 10.
- Automatically assigns exactly three providers according to mandatory-provider rules and persistent database-backed rotation cursors.
- Uses PostgreSQL serializable transactions, conditional quota increments, unique constraints and retries to protect simultaneous submissions.
- Keeps a lead pending with a recorded reason when a mandatory provider is inactive/out of quota or three eligible providers cannot be selected. No partial assignments are created.
- Provider dashboard at \`/dashboard\` with all providers, database-backed quota counts, search, service filter, pagination and five-second polling.
- Subscription API and signed payment webhook; event IDs are unique and repeated events do not reset quota again.
- Protected testing panel at \`/test-tools\` for one/10/20 lead generation, payment simulations, duplicate and invalid webhook tests, quota/pending views, and retry actions.
- Notification logs preserve assignments when email delivery fails. Optional Resend integration supports actual provider emails when configured.

## Technology

Next.js App Router, React, PostgreSQL, Prisma ORM. No in-memory, JSON-file or SQLite application storage.

## Local setup

1. Install Node.js 20+ and PostgreSQL.
2. Copy \`.env.example\` to \`.env\`.
3. Set \`DATABASE_URL\` to your PostgreSQL connection string.
4. Set long random values for \`PAYMENT_WEBHOOK_SECRET\` and \`TEST_TOOLS_SECRET\`. Never commit real secrets.
5. Run:

   \`\`\`bash
   npm install
   npm run db:push
   npm run db:seed
   npm run dev
   \`\`\`

6. Open \`http://localhost:3000\`.

## Pages

| URL | Purpose |
| --- | --- |
| \`/\` | Project overview |
| \`/request-service\` | Customer enquiry form |
| \`/dashboard\` | Common dashboard for all eight providers |
| \`/test-tools\` | Protected testing and recovery panel |

## API documentation

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | \`/api/dashboard\` | Dashboard data; accepts \`search\`, \`service\`, \`page\` |
| POST | \`/api/request-service\` | Validate and save enquiry, then allocate it |
| POST | \`/api/subscribe\` | Create pending subscription/payment; body: \`{ "providerId": "provider-1" }\` |
| POST | \`/api/webhook/payment-success\` | Process signed callback; header: \`x-webhook-signature\` |
| GET/POST | \`/api/test-tools\` | Protected test/status API; header: \`x-test-tools-secret\` |
| GET | \`/api/health\` | Database connectivity check |

The webhook raw JSON body must contain \`eventId\`, \`paymentId\`, and \`status\` (\`succeeded\` or \`failed\`). Its HMAC-SHA256 signature is calculated over the exact raw body with \`PAYMENT_WEBHOOK_SECRET\`. The hexadecimal digest goes in \`x-webhook-signature\` (or \`sha256=<hex>\`). Event IDs are unique; invalid signatures are rejected; failed payments do not activate a subscription.

## Testing panel actions

POST to \`/api/test-tools\` with header \`x-test-tools-secret\` and one of these JSON bodies:

- \`{"action":"generate-one"}\`
- \`{"action":"generate-10"}\`
- \`{"action":"generate-20"}\`
- \`{"action":"simulate-success"}\`
- \`{"action":"simulate-failure"}\`
- \`{"action":"duplicate-webhook"}\`
- \`{"action":"invalid-signature"}\`
- \`{"action":"retry-allocations"}\`
- \`{"action":"retry-notifications"}\`
- \`{"action":"status"}\`

The UI asks for the same key. Without the server-side secret, test actions are denied. Subscription activation only occurs after a valid signed webhook.

## Database design

- \`Service\`, \`Provider\`, \`ProviderService\`: service catalogue and provider eligibility.
- \`Lead\`: customer request, with a composite unique constraint on mobile number and service.
- \`LeadAssignment\`: provider delivery, with a unique constraint on lead/provider.
- \`MonthlyUsage\`: monthly provider usage and atomic quota checks.
- \`AllocationCursor\`: persistent next position in each optional-provider rotation.
- \`Subscription\`, \`Payment\`, \`PaymentEvent\`: subscription/payment state and webhook history.
- \`NotificationLog\`: notification status, retry attempts and recorded errors.

## Allocation and concurrency

Mandatory providers are checked first. If one is inactive or has exhausted the monthly quota, the lead remains pending and a reason is stored. Remaining providers are chosen using the persisted service rotation cursor. The cursor, all three quota reservations, the three assignments and lead status change happen in one serializable PostgreSQL transaction. Conditional atomic updates protect quota limits; transaction conflicts are retried. The transaction either commits all three assignments or none.

## Notifications

The assignment remains saved when email delivery fails. A notification log is created for each provider assignment. For real emails, configure \`RESEND_API_KEY\`, \`FROM_EMAIL\`, and provider email addresses in PostgreSQL. Without these values, failed attempts are recorded and retryable in the protected test panel. Notification retries do not create new lead assignments.

## Vercel deployment

1. Create a hosted PostgreSQL database (for example Neon or Supabase).
2. Set the Vercel project's **Root Directory** to \`projects/prowider-lead-distribution\`.
3. Add \`DATABASE_URL\`, \`PAYMENT_WEBHOOK_SECRET\`, and \`TEST_TOOLS_SECRET\` as Preview and Production environment variables. Add optional Resend variables to enable email.
4. Deploy the project.
5. Run \`npx prisma db push\` and \`node prisma/seed.js\` against the production database from a trusted local environment using the production \`DATABASE_URL\`. Never expose the database URL in browser code or commit it.
6. Verify \`/api/health\`, submit a test enquiry, and run the testing scenarios.

## Demo limitations

This is a functional practical-assignment demo, not a production multi-tenant provider portal. The supplied brief permits one shared dashboard. Provider login is not required by the brief; test tools are protected by a server-side secret. Actual email sending requires provider email addresses and Resend configuration.