import { createHmac, timingSafeEqual, randomInt, randomUUID } from "node:crypto";
import { prisma } from "./db";

export function currentMonthKey(date = new Date()) {
  return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
}

function isRetryable(error) {
  return error?.code === "P2034" || error?.code === "P2002" || error?.name === "RetryAllocationError";
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeRetryError(message) {
  const error = new Error(message);
  error.name = "RetryAllocationError";
  return error;
}

export async function createEnquiry(data) {
  const lead = await prisma.lead.create({
    data: {
      customerName: data.customerName.trim(),
      mobile: data.mobile.trim(),
      city: data.city.trim(),
      serviceId: data.serviceId || null,
      description: data.description.trim()
    }
  });
  return allocateLead(lead.id);
}

export async function allocateLead(leadId) {
  let lastError;
  for (let attempt = 1; attempt <= 8; attempt++) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const lead = await tx.lead.findUnique({ where: { id: leadId }, include: { service: true } });
        if (!lead) throw new Error("Lead not found.");
        const existing = await tx.leadAssignment.count({ where: { leadId } });
        if (existing === 3) return { status: "DISTRIBUTED", leadId, alreadyAllocated: true };
        if (existing > 0) throw new Error("Allocation integrity check failed: a lead has partial assignments.");

        if (!lead.serviceId) {
          const reason = "Service type was not selected. The enquiry is saved, but the allocation service cannot be determined.";
          await tx.lead.update({ where: { id: leadId }, data: { allocationStatus: "PENDING_ALLOCATION", allocationReason: reason } });
          return { status: "PENDING_ALLOCATION", leadId, reason };
        }

        const persistedRules = await tx.allocationRule.findMany({
          where: { serviceId: lead.serviceId },
          orderBy: [{ role: "asc" }, { priority: "asc" }]
        });
        const mandatory = persistedRules.filter((item) => item.role === "MANDATORY").map((item) => item.providerId);
        const candidates = persistedRules.filter((item) => item.role === "ROTATION").map((item) => item.providerId);
        const optionalCount = 3 - mandatory.length;
        const configuredProviderIds = mandatory.concat(candidates);

        if (
          mandatory.length < 1 ||
          optionalCount < 1 ||
          candidates.length < optionalCount ||
          configuredProviderIds.length !== new Set(configuredProviderIds).size
        ) {
          const reason = "No valid persisted allocation rules exist for this service. No providers were assigned.";
          await tx.lead.update({ where: { id: leadId }, data: { allocationStatus: "PENDING_ALLOCATION", allocationReason: reason } });
          return { status: "PENDING_ALLOCATION", leadId, reason };
        }

        const allIds = configuredProviderIds;
        const providers = await tx.provider.findMany({
          where: { id: { in: allIds }, services: { some: { serviceId: lead.serviceId } } }
        });
        const providerMap = new Map(providers.map((provider) => [provider.id, provider]));
        const monthKey = currentMonthKey();
        const usageRows = await tx.monthlyUsage.findMany({ where: { providerId: { in: allIds }, monthKey } });
        const usageMap = new Map(usageRows.map((row) => [row.providerId, row.used]));
        const available = (id) => {
          const provider = providerMap.get(id);
          const quotaLimit = provider ? Math.min(provider.monthlyQuota, 10) : 0;
          return Boolean(provider && provider.active && (usageMap.get(id) || 0) < quotaLimit);
        };

        const unavailableMandatory = mandatory.filter((id) => !available(id));
        if (unavailableMandatory.length) {
          const reason = "Mandatory provider unavailable or monthly quota exhausted: " + unavailableMandatory.join(", ") + ". No providers were assigned.";
          await tx.lead.update({ where: { id: leadId }, data: { allocationStatus: "PENDING_ALLOCATION", allocationReason: reason } });
          return { status: "PENDING_ALLOCATION", leadId, reason };
        }

        const cursor = await tx.allocationCursor.upsert({
          where: { serviceId: lead.serviceId },
          create: { serviceId: lead.serviceId, nextIndex: 0 },
          update: {}
        });
        const start = cursor.nextIndex % candidates.length;
        const rotated = candidates.slice(start).concat(candidates.slice(0, start));
        const eligible = rotated.filter(available);
        if (eligible.length < optionalCount) {
          const reason = "Not enough active providers with remaining monthly quota. No providers were assigned.";
          await tx.lead.update({ where: { id: leadId }, data: { allocationStatus: "PENDING_ALLOCATION", allocationReason: reason } });
          return { status: "PENDING_ALLOCATION", leadId, reason };
        }

        const optional = eligible.slice(0, optionalCount);
        const selected = mandatory.concat(optional);
        if (selected.length !== 3 || new Set(selected).size !== 3) {
          throw new Error("Allocation rule did not produce exactly three unique providers.");
        }

        for (const providerId of selected) {
          await tx.monthlyUsage.upsert({
            where: { providerId_monthKey: { providerId, monthKey } },
            create: { providerId, monthKey, used: 0 },
            update: {}
          });
          const changed = await tx.monthlyUsage.updateMany({
            where: {
              providerId,
              monthKey,
              used: { lt: Math.min(providerMap.get(providerId).monthlyQuota, 10) }
            },
            data: { used: { increment: 1 } }
          });
          if (changed.count !== 1) throw makeRetryError("A provider quota changed during allocation. Retrying safely.");
        }

        await tx.leadAssignment.createMany({
          data: selected.map((providerId) => ({ leadId, providerId }))
        });
        const assignments = await tx.leadAssignment.findMany({ where: { leadId }, select: { id: true } });
        await tx.notificationLog.createMany({
          data: assignments.map((assignment) => ({ assignmentId: assignment.id, status: "PENDING" }))
        });

        const lastSelected = optional[optional.length - 1];
        const lastIndex = candidates.indexOf(lastSelected);
        await tx.allocationCursor.update({
          where: { serviceId: lead.serviceId },
          data: { nextIndex: (lastIndex + 1) % candidates.length }
        });
        await tx.lead.update({
          where: { id: leadId },
          data: { allocationStatus: "DISTRIBUTED", allocationReason: null }
        });
        return { status: "DISTRIBUTED", leadId, providerIds: selected };
      }, { isolationLevel: "Serializable", timeout: 15000 });

      if (result.status === "DISTRIBUTED" && !result.alreadyAllocated) {
        try {
          await retryNotificationsForLead(leadId);
        } catch (notificationError) {
          // The lead and its three assignments are already committed. Leave the notification
          // log pending so the testing panel can retry it without duplicating assignments.
          console.error("Notification retry failed after allocation:", notificationError);
        }
      }
      return result;
    } catch (error) {
      lastError = error;
      if (!isRetryable(error) || attempt === 8) break;
      await wait(30 * attempt + randomInt(0, 40));
    }
  }

  const reason = lastError?.code === "P2002"
    ? "A concurrent database constraint conflict prevented allocation. Retry this lead from the testing panel."
    : "Allocation could not be completed after safe retries: " + (lastError?.message || "Unknown database error.");
  try {
    await prisma.lead.update({
      where: { id: leadId },
      data: { allocationStatus: "PENDING_ALLOCATION", allocationReason: reason }
    });
    return { status: "PENDING_ALLOCATION", leadId, reason };
  } catch {
    throw lastError || new Error("Lead allocation failed.");
  }
}

export async function retryPendingAllocations() {
  const pending = await prisma.lead.findMany({
    where: { allocationStatus: "PENDING_ALLOCATION" },
    orderBy: { createdAt: "asc" },
    take: 100
  });
  const results = [];
  for (const lead of pending) {
    try { results.push(await allocateLead(lead.id)); }
    catch (error) { results.push({ leadId: lead.id, status: "ERROR", reason: error.message }); }
  }
  return results;
}

async function sendNotification(log) {
  const assignment = log.assignment;
  const email = assignment.provider.email;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.FROM_EMAIL;
  if (!email || !key || !from) {
    await prisma.notificationLog.update({
      where: { id: log.id },
      data: { status: "FAILED", attempts: { increment: 1 }, lastError: !email ? "Provider email address is not configured." : "Resend API key or FROM_EMAIL is not configured." }
    });
    return { status: "FAILED", id: log.id };
  }

  const lead = assignment.lead;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: "New lead assigned to " + assignment.provider.name,
        text: [
          "A new enquiry has been assigned to you.",
          "Customer: " + lead.customerName,
          "Mobile: " + lead.mobile,
          "City: " + lead.city,
          "Service: " + lead.service.name,
          "Requirement: " + lead.description
        ].join("\n")
      })
    });
    if (!response.ok) throw new Error("Email provider returned HTTP " + response.status);
    await prisma.notificationLog.update({
      where: { id: log.id },
      data: { status: "SENT", attempts: { increment: 1 }, lastError: null, sentAt: new Date() }
    });
    return { status: "SENT", id: log.id };
  } catch (error) {
    await prisma.notificationLog.update({
      where: { id: log.id },
      data: { status: "FAILED", attempts: { increment: 1 }, lastError: error.message.slice(0, 500) }
    });
    return { status: "FAILED", id: log.id };
  }
}

export async function retryNotificationsForLead(leadId) {
  const logs = await prisma.notificationLog.findMany({
    where: { assignment: { leadId }, status: { in: ["PENDING", "FAILED"] } },
    include: { assignment: { include: { provider: true, lead: { include: { service: true } } } } }
  });
  const results = [];
  for (const log of logs) results.push(await sendNotification(log));
  return results;
}

export async function retryAllNotifications() {
  const logs = await prisma.notificationLog.findMany({
    where: { status: { in: ["PENDING", "FAILED"] } },
    include: { assignment: { include: { provider: true, lead: { include: { service: true } } } } },
    orderBy: { updatedAt: "asc" },
    take: 100
  });
  const results = [];
  for (const log of logs) results.push(await sendNotification(log));
  return results;
}

export async function createSubscription(providerId) {
  const provider = await prisma.provider.findUnique({ where: { id: providerId } });
  if (!provider) throw new Error("Provider not found.");
  const subscription = await prisma.subscription.create({ data: { providerId, status: "PENDING" } });
  const payment = await prisma.payment.create({
    data: { providerId, subscriptionId: subscription.id, amountPaise: 0, currency: "INR", status: "PENDING" }
  });
  return { subscription, payment };
}

export function signWebhookBody(rawBody) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) throw new Error("PAYMENT_WEBHOOK_SECRET is not configured.");
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

function validSignature(rawBody, signature) {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const supplied = String(signature).replace(/^sha256=/i, "").trim();
  const expected = signWebhookBody(rawBody);
  if (!/^[a-f0-9]{64}$/i.test(supplied)) return false;
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(supplied, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function processPaymentWebhook(rawBody, signature) {
  if (!validSignature(rawBody, signature)) return { httpStatus: 401, body: { ok: false, error: "Invalid webhook signature." } };

  let payload;
  try { payload = JSON.parse(rawBody); }
  catch { return { httpStatus: 400, body: { ok: false, error: "Webhook body must be valid JSON." } }; }

  if (!payload.eventId || !payload.paymentId || !["succeeded", "failed"].includes(payload.status)) {
    return { httpStatus: 400, body: { ok: false, error: "eventId, paymentId and a succeeded/failed status are required." } };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      const previous = await tx.paymentEvent.findUnique({ where: { eventId: payload.eventId } });
      if (previous) return { duplicate: true };
      const payment = await tx.payment.findUnique({ where: { id: payload.paymentId }, include: { subscription: true } });
      if (!payment) throw new Error("Payment not found.");
      await tx.paymentEvent.create({
        data: {
          eventId: payload.eventId,
          paymentId: payment.id,
          eventType: payload.status,
          payload
        }
      });
      if (payload.status === "succeeded") {
        await tx.payment.update({ where: { id: payment.id }, data: { status: "SUCCEEDED" } });
        await tx.subscription.update({ where: { id: payment.subscriptionId }, data: { status: "ACTIVE" } });
        await tx.provider.update({ where: { id: payment.providerId }, data: { monthlyQuota: 10 } });
        const monthKey = currentMonthKey();
        await tx.monthlyUsage.upsert({
          where: { providerId_monthKey: { providerId: payment.providerId, monthKey } },
          create: { providerId: payment.providerId, monthKey, used: 0 },
          update: { used: 0 }
        });
      } else {
        await tx.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
        await tx.subscription.update({ where: { id: payment.subscriptionId }, data: { status: "FAILED" } });
      }
      return { duplicate: false, paymentId: payment.id, status: payload.status };
    }, { isolationLevel: "Serializable", timeout: 10000 });
    return { httpStatus: 200, body: { ok: true, ...result } };
  } catch (error) {
    if (error?.code === "P2002" || error?.code === "P2034") {
      const previous = await prisma.paymentEvent.findUnique({ where: { eventId: payload.eventId } });
      if (previous) return { httpStatus: 200, body: { ok: true, duplicate: true } };
    }
    if (error.message === "Payment not found.") return { httpStatus: 404, body: { ok: false, error: error.message } };
    throw error;
  }
}

export async function getDashboardData(params) {
  const search = (params.search || "").trim();
  const serviceId = params.service || "";
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = 5;
  const leadFilter = {};
  if (serviceId) leadFilter.serviceId = serviceId;
  if (search) {
    leadFilter.OR = [
      { customerName: { contains: search, mode: "insensitive" } },
      { mobile: { contains: search } },
      { city: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } }
    ];
  }
  const assignmentWhere = Object.keys(leadFilter).length ? { lead: leadFilter } : {};
  const monthKey = currentMonthKey();

  const providers = await prisma.provider.findMany({
    orderBy: { id: "asc" },
    include: {
      services: { include: { service: true } },
      _count: { select: { assignments: true } },
      assignments: {
        where: assignmentWhere,
        include: { lead: { include: { service: true } } },
        orderBy: { assignedAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize
      },
      usage: { where: { monthKey }, take: 1 }
    }
  });

  const result = await Promise.all(providers.map(async (provider) => {
    const filteredCount = await prisma.leadAssignment.count({ where: { providerId: provider.id, ...assignmentWhere } });
    const used = provider.usage[0]?.used || 0;
    const monthlyQuota = Math.min(provider.monthlyQuota, 10);
    return {
      id: provider.id,
      name: provider.name,
      active: provider.active,
      services: provider.services.map((row) => row.service.name),
      monthlyQuota,
      totalLeadsReceived: provider._count.assignments,
      monthlyUsed: used,
      remainingQuota: Math.max(0, monthlyQuota - used),
      filteredCount,
      page,
      pageSize,
      leads: provider.assignments.map((assignment) => ({
        id: assignment.id,
        customerName: assignment.lead.customerName,
        mobile: assignment.lead.mobile,
        city: assignment.lead.city,
        service: assignment.lead.service?.name || "Not selected",
        description: assignment.lead.description,
        dateReceived: assignment.assignedAt
      }))
    };
  }));

  return { providers: result, page, pageSize, monthKey };
}

export async function getTestingStatus() {
  const monthKey = currentMonthKey();
  const providers = await prisma.provider.findMany({
    orderBy: { id: "asc" },
    include: { usage: { where: { monthKey }, take: 1 }, subscriptions: { orderBy: { createdAt: "desc" }, take: 1 } }
  });
  const pending = await prisma.lead.findMany({
    where: { allocationStatus: "PENDING_ALLOCATION" },
    orderBy: { createdAt: "asc" },
    take: 50,
    include: { service: true }
  });
  const notifications = await prisma.notificationLog.findMany({
    where: { status: { in: ["PENDING", "FAILED"] } },
    orderBy: { updatedAt: "desc" },
    take: 50,
    include: { assignment: { include: { provider: true, lead: true } } }
  });
  return {
    providers: providers.map((provider) => ({
      id: provider.id,
      name: provider.name,
      active: provider.active,
      quota: Math.min(provider.monthlyQuota, 10),
      used: provider.usage[0]?.used || 0,
      remaining: Math.max(0, Math.min(provider.monthlyQuota, 10) - (provider.usage[0]?.used || 0)),
      subscriptionStatus: provider.subscriptions[0]?.status || "NONE"
    })),
    pending: pending.map((lead) => ({
      id: lead.id, customerName: lead.customerName, mobile: lead.mobile,
      service: lead.service?.name || "Not selected", reason: lead.allocationReason, createdAt: lead.createdAt
    })),
    notifications: notifications.map((log) => ({
      id: log.id, status: log.status, attempts: log.attempts, error: log.lastError,
      provider: log.assignment.provider.name, customer: log.assignment.lead.customerName
    }))
  };
}

function generateTestLead(index) {
  const serviceNumber = randomInt(1, 4);
  const mobile = String(randomInt(6000000000, 9999999999));
  return {
    customerName: "Test Customer " + index,
    mobile,
    city: ["Bengaluru", "Ballari", "Mysuru", "Hyderabad"][randomInt(0, 4)],
    serviceId: "service-" + serviceNumber,
    description: "Automated testing enquiry " + randomUUID()
  };
}

export async function generateTestLeads(count) {
  const results = await Promise.all(Array.from({ length: count }, (_, i) =>
    createEnquiry(generateTestLead(i + 1)).catch((error) => ({ status: "ERROR", error: error.message }))
  ));
  return {
    requested: count,
    distributed: results.filter((item) => item.status === "DISTRIBUTED").length,
    pending: results.filter((item) => item.status === "PENDING_ALLOCATION").length,
    failed: results.filter((item) => item.status === "ERROR").length,
    results
  };
}

export async function runPaymentSimulation(status, duplicate = false, invalidSignature = false) {
  const providerId = "provider-1";
  const { subscription, payment } = await createSubscription(providerId);
  const payload = {
    eventId: "evt_" + randomUUID(),
    paymentId: payment.id,
    status
  };
  const rawBody = JSON.stringify(payload);
  const signature = invalidSignature ? "invalid-signature" : signWebhookBody(rawBody);
  const first = await processPaymentWebhook(rawBody, signature);
  let second = null;
  if (duplicate) second = await processPaymentWebhook(rawBody, signature);
  return { subscriptionId: subscription.id, paymentId: payment.id, first: first.body, second: second?.body || null };
}