# Prowider – Assignment Acceptance Tests

Run these checks against a fresh PostgreSQL database after \`npm run db:push\` and \`npm run db:seed\`. Configure the environment variables from \`.env.example\` first.

## 1. Initial data

- Confirm there are 3 services and 8 providers.
- Confirm each provider has a quota of 10 and is initially active.
- Confirm Provider 1–4 offer Services 1 and 3.
- Confirm Provider 5–8 offer Services 2 and 3.
- Confirm the AllocationRule records match the three service rules in the assignment.
- Restart the app and verify the database-backed allocation rules and cursor rows remain present.

## 2. Customer enquiries and duplicate prevention

- Submit an enquiry for Service 1. Expect \`DISTRIBUTED\` and exactly three assignments.
- Submit the same mobile number for Service 1 again. Expect HTTP 409 and no second lead.
- Submit the same mobile number for Service 2. Expect the enquiry to be accepted.
- Submit an enquiry without selecting a service type. Expect the lead to be saved as \`PENDING_ALLOCATION\` with a reason; no provider assignment should be created because there is no service rule to route it.
- Check that invalid names, mobile numbers, cities, descriptions and service values are rejected with a useful validation message.

## 3. Lead distribution

- Service 1: Provider 1 must be assigned, plus exactly two of Providers 2, 3 and 4.
- Service 2: Provider 5 must be assigned, plus exactly two of Providers 6, 7 and 8.
- Service 3: Providers 1 and 4 must be assigned, plus exactly one of Providers 2, 3, 5, 6, 7 and 8.
- Confirm every distributed lead has exactly 3 distinct assignments.
- Submit enough leads to observe the optional-provider rotation cursor moving through its eligible provider list.

## 4. Quotas and inactive providers

- Confirm no provider can receive more than 10 leads in the current month.
- Mark a mandatory provider inactive in the database and submit a lead for a service that requires that provider. Expect \`PENDING_ALLOCATION\`, a recorded reason and zero assignments.
- Restore the mandatory provider, exhaust its quota and submit another lead for the same service. Expect the same pending behaviour.
- Mark an optional provider inactive. New leads should skip that provider if the remaining eligible providers can still fill the required number of slots.
- If too few optional providers remain active and under quota, expect a pending lead and no partial assignment.

## 5. Provider dashboard and automatic updates

- Open \`/dashboard\` in one tab.
- Open \`/request-service\` in another tab and submit a lead for a service.
- Within the five-second polling interval, confirm the assigned providers' lead lists, total lead counts and remaining quotas update without refreshing the dashboard tab.
- Search by customer name, mobile, city and description.
- Filter by service and test the page controls.
- Confirm all eight providers are shown and each displayed figure comes from PostgreSQL.

## 6. Subscription and webhook

- Call \`POST /api/subscribe\` with a valid provider ID. Confirm a pending subscription and pending payment record are created.
- Run the successful-payment test. Confirm the payment becomes successful, the subscription becomes active and the provider's quota limit becomes 10 while leads already delivered this month remain counted; no provider exceeds 10 assignments in the month.
- Run the failed-payment test. Confirm the subscription does not become active.
- Run the duplicate-webhook test. Confirm the second delivery is reported as duplicate and the usage reset is not repeated.
- Run the invalid-signature test. Expect HTTP 401 and no subscription activation.
- Confirm the event payload and event ID are stored in PaymentEvent.

## 7. Simultaneous requests and consistency

- Use the testing panel to generate 10 leads simultaneously.
- Use the testing panel to generate 20 leads simultaneously.
- Confirm each successful lead has exactly 3 unique assignments.
- Confirm each provider's usage is at most 10 for the month.
- Confirm no duplicate mobile/service leads or duplicate lead/provider assignments exist.
- Confirm a request that cannot be safely allocated remains pending rather than creating partial assignments.

## 8. Notification failures and recovery

- Leave Resend settings or a provider email address unset and submit a service enquiry.
- Confirm the lead and its three assignments remain saved.
- Confirm the three notification logs show failed delivery and include an explanatory error.
- Configure Resend and provider email addresses, then use the retry action.
- Confirm successful notification logs change to \`SENT\`.
- Confirm retrying notifications does not create additional lead assignments.

## 9. Persistence

- Restart the application.
- Confirm leads, assignments, providers, services, monthly usage, allocation rules, rotation cursors, payments, webhook events and notification logs remain in PostgreSQL.
