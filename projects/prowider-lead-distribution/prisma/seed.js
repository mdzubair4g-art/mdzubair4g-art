const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();

async function main() {
  const serviceIds = ["service-1", "service-2", "service-3"];
  for (let i = 0; i < serviceIds.length; i++) {
    await prisma.service.upsert({
      where: { id: serviceIds[i] },
      create: { id: serviceIds[i], name: "Service " + (i + 1) },
      update: { name: "Service " + (i + 1) }
    });
  }

  for (let i = 1; i <= 8; i++) {
    const providerId = "provider-" + i;
    await prisma.provider.upsert({
      where: { id: providerId },
      create: { id: providerId, name: "Provider " + i, monthlyQuota: 10, active: true },
      update: { monthlyQuota: 10 }
    });
    const services = i <= 4 ? ["service-1", "service-3"] : ["service-2", "service-3"];
    for (const serviceId of services) {
      await prisma.providerService.upsert({
        where: { providerId_serviceId: { providerId, serviceId } },
        create: { providerId, serviceId },
        update: {}
      });
    }
  }


  const allocationRules = [
    ["service-1", "provider-1", "MANDATORY", 1],
    ["service-1", "provider-2", "ROTATION", 1],
    ["service-1", "provider-3", "ROTATION", 2],
    ["service-1", "provider-4", "ROTATION", 3],

    ["service-2", "provider-5", "MANDATORY", 1],
    ["service-2", "provider-6", "ROTATION", 1],
    ["service-2", "provider-7", "ROTATION", 2],
    ["service-2", "provider-8", "ROTATION", 3],

    ["service-3", "provider-1", "MANDATORY", 1],
    ["service-3", "provider-4", "MANDATORY", 2],
    ["service-3", "provider-2", "ROTATION", 1],
    ["service-3", "provider-3", "ROTATION", 2],
    ["service-3", "provider-5", "ROTATION", 3],
    ["service-3", "provider-6", "ROTATION", 4],
    ["service-3", "provider-7", "ROTATION", 5],
    ["service-3", "provider-8", "ROTATION", 6]
  ];

  for (const [serviceId, providerId, role, priority] of allocationRules) {
    await prisma.allocationRule.upsert({
      where: { serviceId_providerId: { serviceId, providerId } },
      create: { serviceId, providerId, role, priority },
      update: { role, priority }
    });
  }

  for (const serviceId of serviceIds) {
    await prisma.allocationCursor.upsert({
      where: { serviceId },
      create: { serviceId, nextIndex: 0 },
      update: {}
    });
  }

  console.log("Seed complete: 3 services, 8 providers, all service mappings, persisted allocation rules and quota 10 each.");
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });