import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function run() {
  const branch = await prisma.branch.findFirst();
  if (!branch) return;
  const branchId = branch.id;

  const students = await prisma.student.findMany({
    where: { branchId },
    take: 2,
    orderBy: [
      { createdAt: 'desc' },
      { id: 'asc' }
    ]
  });

  if (students.length < 1) return console.log('Not enough students');

  const cursorId = students[0].id;
  
  try {
    const nextStudents = await prisma.student.findMany({
      where: { branchId },
      take: 2,
      skip: 1,
      cursor: { id: cursorId },
      orderBy: [
        { createdAt: 'desc' },
        { id: 'asc' }
      ]
    });
    console.log('Success!', nextStudents.map(s => s.id));
  } catch (err) {
    console.error('Failed:', err.message);
  } finally {
    await prisma.$disconnect();
  }
}
run();
