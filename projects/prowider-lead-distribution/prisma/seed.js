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

  for (const serviceId of serviceIds) {
    await prisma.allocationCursor.upsert({
      where: { serviceId },
      create: { serviceId, nextIndex: 0 },
      update: {}
    });
  }

  console.log("Seed complete: 3 services, 8 providers, quota 10 each.");
}

main()
  .catch((error) => { console.error(error); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });