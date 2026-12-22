# Prowider – Lead Generation & Automatic Distribution System

This is the full-stack implementation of the supplied **Full Stack Developer – Practical Coding Assignment**. The application is kept in this folder so the existing files at the root of the GitHub profile repository are not replaced.

## Technology requirements

- Frontend: Next.js (React).
- Backend: Next.js API routes.
- Database: PostgreSQL.
- ORM: Prisma.
- Deployment: Vercel.

Application data is stored in PostgreSQL. The application does not use in-memory arrays, JSON files or SQLite as its database.

## Assignment requirements implemented

### Initial setup – services and providers

The seed script creates the three services and eight providers. Every provider has a monthly lead quota of 10.

| Provider | Services offered |
| --- | --- |
| Provider 1 | Service 1 and Service 3 |
| Provider 2 | Service 1 and Service 3 |
| Provider 3 | Service 1 and Service 3 |
| Provider 4 | Service 1 and Service 3 |
| Provider 5 | Service 2 and Service 3 |
| Provider 6 | Service 2 and Service 3 |
| Provider 7 | Service 2 and Service 3 |
| Provider 8 | Service 2 and Service 3 |

### Feature 1 – customer enquiry form

Page: \`/request-service\`

The form contains Customer Name, Mobile Number, City, Service Type and Description of the Requirement.

The PDF says customers must be able to submit without selecting a service and also specifies a Service Type field. To honor both instructions, Service Type is optional. When a customer selects Service 1, Service 2 or Service 3, allocation starts immediately. When no service is selected, the enquiry is still saved and the allocation process records it as \`PENDING_ALLOCATION\` with the reason that a service type is required to determine routing.

A database unique constraint on \`(mobile, serviceId)\` prevents the same mobile number from creating another enquiry for the same selected service. The same mobile number can submit enquiries for different services. The unique constraint is enforced by PostgreSQL, not only by frontend validation.

### Feature 2 – automatic lead distribution

The allocation rules are stored in PostgreSQL in \`AllocationRule\`; they are not only hard-coded in the application. The seed script saves these exact rules:

| Service | Mandatory providers | Rotating providers selected |
| --- | --- | --- |
| Service 1 | Provider 1 | Two from Providers 2, 3 and 4 |
| Service 2 | Provider 5 | Two from Providers 6, 7 and 8 |
| Service 3 | Providers 1 and 4 | One from Providers 2, 3, 5, 6, 7 and 8 |

The allocator uses a database-backed \`AllocationCursor\` for persistent rotation. The cursor survives application restarts.

Each completed lead has exactly three distinct \`LeadAssignment\` records. A unique constraint on \`(leadId, providerId)\` prevents the same provider from receiving the same lead twice.

Quota usage is stored per provider and calendar month in \`MonthlyUsage\`. Quota reservations use conditional atomic database updates and enforce a hard maximum of 10 leads per provider per month. Inactive providers are excluded. If a mandatory provider is inactive or has no quota remaining, or there are not enough eligible rotating providers, the lead remains pending and the reason is saved. The assignment transaction creates all three assignments and reserves all three quota slots together, or commits none of them.

### Feature 3 – provider dashboard

Page: \`/dashboard\`

The common dashboard displays all eight providers. Each provider section shows provider name, services offered, monthly quota, total leads received, remaining quota and the received lead list. Each lead displays customer name, mobile number, city, service type, description and date received.

Search, service filtering and pagination are included. Dashboard figures and lead details are read from PostgreSQL.

### Feature 4 – automatic dashboard updates

The dashboard polls the database-backed dashboard API every five seconds. New assignments update the relevant provider's lead list, total lead count and remaining monthly quota without requiring a browser refresh.

### Feature 5 – subscription and payment webhook simulation

The application provides:

- \`POST /api/subscribe\`
- \`POST /api/webhook/payment-success\`
- \`/test-tools\` payment simulations

A subscription request creates a pending subscription and a pending payment record. A signed successful webhook activates the subscription, marks the payment successful and restores the provider's monthly quota limit to 10. Previously delivered leads remain counted in the current month so a successful webhook cannot allow more than 10 monthly assignments. A failed webhook marks the payment and subscription failed.

The webhook signature is HMAC-SHA256 over the exact raw request body using \`PAYMENT_WEBHOOK_SECRET\`. The endpoint compares signatures safely. Each payment event ID is stored under a database unique constraint in \`PaymentEvent\`. Duplicate events return a duplicate result and do not reset quota again. Payment event payloads and processing history remain in the database.

The frontend cannot activate a subscription. Only a valid server-side webhook can do so.

### Feature 6 – database reliability and simultaneous requests

PostgreSQL constraints and transactions protect against simultaneous requests:

- Unique \`(mobile, serviceId)\` on leads.
- Unique \`(leadId, providerId)\` on assignments.
- Composite primary key \`(providerId, monthKey)\` on monthly usage.
- Conditional atomic quota increments.
- Serializable allocation transactions with retry handling.
- Persistent cursor updates inside the same transaction as quota reservations and assignments.

The test panel can submit 10 or 20 independent leads concurrently. The output reports distributed, pending and failed results. When the mandatory rules cannot be satisfied, the lead is kept pending rather than partly assigned or routed to an incorrect provider.

### Feature 7 – error handling and recovery

Each provider assignment has a \`NotificationLog\`. A notification failure is recorded with its status, attempt count and last error. The customer lead and its provider assignments remain saved even if email delivery fails. The testing panel provides a retry action. Retrying notifications changes only the notification log and does not create lead assignments again.

To send real email, configure \`RESEND_API_KEY\`, \`FROM_EMAIL\` and provider email addresses in the database. Without those optional email settings, delivery is recorded as failed and remains available for retry testing.

### Feature 8 – testing panel

Page: \`/test-tools\`

The protected panel includes:

- Generate one test lead.
- Generate 10 leads simultaneously.
- Generate 20 leads simultaneously.
- Simulate successful payment.
- Simulate failed payment.
- Trigger duplicate webhook events.
- Test invalid webhook signatures.
- View provider quotas.
- View pending lead allocations.
- Retry failed allocations or notifications.

The panel displays the result returned from each operation. Both the page actions and status API require the server-side \`TEST_TOOLS_SECRET\`. Ordinary visitors without this secret cannot use the test panel or activate subscriptions.

## Pages

| URL | Purpose |
| --- | --- |
| \`/\` | Project overview |
| \`/request-service\` | Public customer enquiry form |
| \`/dashboard\` | Shared dashboard for all eight providers |
| \`/test-tools\` | Protected testing and recovery panel |

## API documentation

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | \`/api/health\` | Check PostgreSQL connectivity |
| GET | \`/api/dashboard\` | Read dashboard data; accepts \`search\`, \`service\` and \`page\` |
| POST | \`/api/request-service\` | Validate and save an enquiry, then initiate allocation |
| POST | \`/api/subscribe\` | Create a pending subscription and payment; body: \`{"providerId":"provider-1"}\` |
| POST | \`/api/webhook/payment-success\` | Process a signed payment callback; header: \`x-webhook-signature\` |
| GET | \`/api/test-tools\` | Read protected test status; header: \`x-test-tools-secret\` |
| POST | \`/api/test-tools\` | Run protected test action; header: \`x-test-tools-secret\` |

### Webhook payload example

\`\`\`json
{
  "eventId": "event-unique-id",
  "paymentId": "payment-id-returned-by-subscribe",
  "status": "succeeded"
}
\`\`\`

Send the HMAC-SHA256 digest of the exact raw JSON body in \`x-webhook-signature\`. The shared key is \`PAYMENT_WEBHOOK_SECRET\`. The failed-payment status is \`"failed"\`.

### Test-tools action bodies

POST to \`/api/test-tools\` with \`x-test-tools-secret\` and one of these JSON bodies:

\`\`\`json
{"action":"generate-one"}
{"action":"generate-10"}
{"action":"generate-20"}
{"action":"simulate-success"}
{"action":"simulate-failure"}
{"action":"duplicate-webhook"}
{"action":"invalid-signature"}
{"action":"retry-allocations"}
{"action":"retry-notifications"}
{"action":"status"}
\`\`\`

## Database design

| Model | Purpose |
| --- | --- |
| \`Service\` | The three service types |
| \`Provider\` | Eight providers, active status and monthly quota |
| \`ProviderService\` | Provider-to-service mapping |
| \`AllocationRule\` | Persistent mandatory and rotation provider rules |
| \`AllocationCursor\` | Persistent rotation position per service |
| \`Lead\` | Customer enquiries and pending/distributed status |
| \`LeadAssignment\` | The three provider assignments for each distributed lead |
| \`MonthlyUsage\` | Monthly quota usage for each provider |
| \`Subscription\` | Provider subscription status |
| \`Payment\` | Pending, successful or failed payment record |
| \`PaymentEvent\` | Unique webhook event and payload history |
| \`NotificationLog\` | Notification status, retry attempts and errors |

## Local setup

1. Install Node.js 20 or 22 and PostgreSQL.
2. Open this project folder in the terminal.
3. Copy \`.env.example\` to \`.env\`.
4. Set \`DATABASE_URL\` to your PostgreSQL connection string.
5. Set strong private values for \`PAYMENT_WEBHOOK_SECRET\` and \`TEST_TOOLS_SECRET\`. Do not commit real secrets.
6. Install dependencies and set up the database:

   \`\`\`bash
   npm install
   npm run db:push
   npm run db:seed
   \`\`\`

7. Start the app:

   \`\`\`bash
   npm run dev
   \`\`\`

8. Open \`http://localhost:3000\`.

## Deployment details

The project is Vercel-compatible. To deploy from the GitHub repository, configure the Vercel project Root Directory as \`projects/prowider-lead-distribution\`.

Configure these environment variables for the deployment environment:

- \`DATABASE_URL\`
- \`PAYMENT_WEBHOOK_SECRET\`
- \`TEST_TOOLS_SECRET\`

Optional email variables:

- \`RESEND_API_KEY\`
- \`FROM_EMAIL\`

After the first deployment, create the PostgreSQL schema and seed the data by running \`npx prisma db push\` followed by \`node prisma/seed.js\` from this project folder against the deployment database. Verify \`/api/health\`, submit a test enquiry, open the dashboard in another tab and verify its automatic update.

## Demo scope

This implementation is the mini-version requested by the assignment. The brief permits all eight providers to be displayed in one common dashboard, so separate provider login is not added. Payment is simulated through signed webhook calls rather than a live payment gateway.

## Live demo status (22 December 2026)

- Live application: https://prowider-lead-distribution-mdzubair4g-art.vercel.app
- Customer enquiry page: https://prowider-lead-distribution-mdzubair4g-art.vercel.app/request-service
- Provider dashboard: https://prowider-lead-distribution-mdzubair4g-art.vercel.app/dashboard
- Health endpoint: https://prowider-lead-distribution-mdzubair4g-art.vercel.app/api/health
- The Production deployment is marked READY by Vercel.
- The live health endpoint returned HTTP 200 with PostgreSQL connected.
- The live dashboard API returned all 8 seeded providers. A database check confirmed 3 services, 8 providers, 16 provider-service mappings, 16 allocation rules and 3 allocation cursors.

The assignment's end-to-end POST/concurrency/payment acceptance suite has not been run against the live deployment in this session. Email delivery also requires real provider email addresses plus Resend configuration. Do not interpret a READY build or health check as proof that every acceptance test has passed.
