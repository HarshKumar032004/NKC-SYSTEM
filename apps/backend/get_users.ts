import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const users = await prisma.user.findMany({
    where: { role: 'SUPERADMIN' },
    select: { email: true }
  });
  console.log('Superadmins:', users);
}
main().catch(console.error).finally(() => prisma.$disconnect());
