import { prisma } from "../../../lib/db";
import {
  createEnquiry,
  createSubscription,
  generateTestLeads,
  getDashboardData,
  getTestingStatus,
  processPaymentWebhook,
  retryAllNotifications,
  retryPendingAllocations,
  runPaymentSimulation
} from "../../../lib/core";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function routeName(context) {
  const params = await context.params;
  return (params?.segments || []).join("/");
}

function isTestToolsAuthorized(request) {
  const configured = process.env.TEST_TOOLS_SECRET;
  const supplied = request.headers.get("x-test-tools-secret");
  return Boolean(configured && supplied && supplied === configured);
}

export async function GET(request, context) {
  const route = await routeName(context);
  try {
    if (route === "dashboard") {
      const url = new URL(request.url);
      const data = await getDashboardData({
        search: url.searchParams.get("search") || "",
        service: url.searchParams.get("service") || "",
        page: url.searchParams.get("page") || "1"
      });
      return json(data);
    }

    if (route === "test-tools") {
      if (!isTestToolsAuthorized(request)) return json({ error: "Test tools access denied." }, 403);
      return json(await getTestingStatus());
    }

    if (route === "health") {
      await prisma.$queryRawUnsafe("SELECT 1");
      return json({ ok: true, database: "connected" });
    }

    return json({ error: "API route not found." }, 404);
  } catch (error) {
    console.error("GET /api/" + route, error);
    return json({ error: error.message || "Request failed." }, 500);
  }
}

export async function POST(request, context) {
  const route = await routeName(context);

  if (route === "webhook/payment-success") {
    const rawBody = await request.text();
    const signature = request.headers.get("x-webhook-signature") || "";
    try {
      const result = await processPaymentWebhook(rawBody, signature);
      return json(result.body, result.httpStatus);
    } catch (error) {
      console.error("Payment webhook error:", error);
      return json({ ok: false, error: "Webhook processing failed." }, 500);
    }
  }

  let body;
  try { body = await request.json(); }
  catch { return json({ error: "Request body must be valid JSON." }, 400); }

  try {
    if (route === "request-service") {
      const required = ["customerName", "mobile", "city", "description"];
      for (const key of required) {
        if (typeof body[key] !== "string" || !body[key].trim()) return json({ error: key + " is required." }, 400);
      }
      if (!/^[0-9]{10}$/.test(body.mobile.trim())) return json({ error: "Enter a valid 10-digit mobile number." }, 400);
      const serviceId = typeof body.serviceId === "string" && body.serviceId.trim() ? body.serviceId.trim() : null;
      if (serviceId && !["service-1", "service-2", "service-3"].includes(serviceId)) {
        return json({ error: "Select Service 1, Service 2 or Service 3, or leave the service type empty." }, 400);
      }
      if (body.customerName.length > 100 || body.city.length > 80 || body.description.length > 2000) {
        return json({ error: "Please keep the name, city and description within the allowed length." }, 400);
      }
      try {
        const result = await createEnquiry({ ...body, serviceId });
        return json({ ok: true, ...result }, 201);
      } catch (error) {
        if (error?.code === "P2002") return json({ error: "This mobile number has already submitted an enquiry for this service." }, 409);
        throw error;
      }
    }

    if (route === "subscribe") {
      if (!body.providerId) return json({ error: "providerId is required." }, 400);
      const result = await createSubscription(body.providerId);
      return json({ ok: true, subscriptionId: result.subscription.id, paymentId: result.payment.id, status: "PENDING" }, 201);
    }

    if (route === "test-tools") {
      if (!isTestToolsAuthorized(request)) return json({ error: "Test tools access denied. Enter the configured test-tools key." }, 403);
      const action = body.action;

      if (action === "status") return json(await getTestingStatus());
      if (action === "generate-one") return json(await generateTestLeads(1));
      if (action === "generate-10") return json(await generateTestLeads(10));
      if (action === "generate-20") return json(await generateTestLeads(20));
      if (action === "simulate-success") return json(await runPaymentSimulation("succeeded"));
      if (action === "simulate-failure") return json(await runPaymentSimulation("failed"));
      if (action === "duplicate-webhook") return json(await runPaymentSimulation("succeeded", true));
      if (action === "invalid-signature") return json(await runPaymentSimulation("succeeded", false, true));
      if (action === "retry-allocations") return json({ results: await retryPendingAllocations() });
      if (action === "retry-notifications") return json({ results: await retryAllNotifications() });

      return json({ error: "Unknown test action." }, 400);
    }

    return json({ error: "API route not found." }, 404);
  } catch (error) {
    console.error("POST /api/" + route, error);
    return json({ error: error.message || "Request failed." }, 500);
  }
}