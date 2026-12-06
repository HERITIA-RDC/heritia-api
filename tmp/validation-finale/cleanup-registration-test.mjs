import 'dotenv/config';
const { prisma, disconnectPrisma } = await import('../../dist/lib/prisma.js');
const since = new Date(Date.now() - 30 * 60_000);
const users = await prisma.user.findMany({
  where: { email: { startsWith: 'test-registration-' }, createdAt: { gte: since } },
  select: { id: true, email: true },
});
for (const user of users) {
  await prisma.user.delete({ where: { id: user.id } });
  await prisma.playerRegistration.deleteMany({ where: { email: user.email } });
}
console.log(`temporary registrations removed: ${users.length}`);
await disconnectPrisma();
