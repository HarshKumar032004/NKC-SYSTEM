import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const users = await prisma.user.findMany({
  select: { email: true, role: true }
});
console.log('All Users:', JSON.stringify(users, null, 2));
await prisma.$disconnect();
