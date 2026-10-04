import { PrismaClient, ExamStatus } from '@prisma/client';

const prisma = new PrismaClient();

async function runTest() {
  console.log('--- Running ExamResult Data Integrity Test ---');
  
  const branch = await prisma.branch.create({
    data: {
      name: 'Test Branch Exams',
      code: `T${Date.now()}`,
      address: '123 Test St',
      contactPhone: '1234567890',
    }
  });
  const branchId = branch.id;

  const course = await prisma.course.create({
    data: { name: 'Test Course', code: `TC-${Date.now()}`, semester: 1, branchId }
  });

  const batch = await prisma.batch.create({
    data: { name: 'Test Batch', startDate: new Date(), endDate: new Date(), courseId: course.id, branchId }
  });
  const batchId = batch.id;

  const student = await prisma.student.create({
    data: {
      firstName: 'John',
      lastName: 'Doe',
      gender: 'MALE',
      dob: new Date(),
      status: 'ENROLLED',
      enrollmentNumber: `E-${Date.now()}`,
      branchId,
    }
  });
  const studentId = student.id;

  const examA = (await prisma.exam.create({
    data: {
      name: 'Exam A',
      batchId,
      branchId,
      examDate: new Date(),
      totalMarks: 100,
      status: ExamStatus.PUBLISHED,
      subjects: {
        create: [{ name: 'Math', maxMarks: 100, passingMarks: 40 }]
      }
    },
    include: { subjects: true }
  })) as any;
  const examIdA = examA.id;
  const subjectAId = examA.subjects[0].id;

  const examB = (await prisma.exam.create({
    data: {
      name: 'Exam B',
      batchId,
      branchId,
      examDate: new Date(),
      totalMarks: 100,
      status: ExamStatus.PUBLISHED,
      subjects: {
        create: [{ name: 'Math', maxMarks: 100, passingMarks: 40 }]
      }
    },
    include: { subjects: true }
  })) as any;
  const examIdB = examB.id;
  const subjectBId = examB.subjects[0].id;

  try {
    await prisma.examResult.upsert({
      where: {
        examId_studentId_subjectId: {
          examId: examIdA,
          studentId: studentId,
          subjectId: subjectAId,
        }
      },
      update: { marksObtained: 80, remarks: 'Good' },
      create: { examId: examIdA, studentId: studentId, subjectId: subjectAId, marksObtained: 80, remarks: 'Good' }
    });

    let results = await prisma.examResult.findMany({ where: { studentId } });
    if (results.length !== 1) throw new Error('Expected 1 result after Exam A');
    console.log('✅ Condition 1 passed: Same student + same subject + Exam A creates one result');

    await prisma.examResult.upsert({
      where: {
        examId_studentId_subjectId: {
          examId: examIdA,
          studentId: studentId,
          subjectId: subjectAId,
        }
      },
      update: { marksObtained: 85, remarks: 'Very Good' },
      create: { examId: examIdA, studentId: studentId, subjectId: subjectAId, marksObtained: 85, remarks: 'Very Good' }
    });

    results = await prisma.examResult.findMany({ where: { studentId } });
    if (results.length !== 1 || results[0].marksObtained !== 85) throw new Error('Expected 1 result updated to 85');
    console.log('✅ Condition 2 passed: Updating Exam A updates rather than creating another result');

    await prisma.examResult.upsert({
      where: {
        examId_studentId_subjectId: {
          examId: examIdB,
          studentId: studentId,
          subjectId: subjectBId,
        }
      },
      update: { marksObtained: 90, remarks: 'Excellent' },
      create: { examId: examIdB, studentId: studentId, subjectId: subjectBId, marksObtained: 90, remarks: 'Excellent' }
    });

    results = await prisma.examResult.findMany({ where: { studentId } });
    if (results.length !== 2) throw new Error('Expected 2 results after Exam B');
    console.log('✅ Condition 3 passed: Same student + same subject + Exam B creates a separate result');

    const resultA = results.find(r => r.examId === examIdA);
    const resultB = results.find(r => r.examId === examIdB);

    if (resultA?.marksObtained !== 85) throw new Error('Exam A result was overwritten!');
    if (resultB?.marksObtained !== 90) throw new Error('Exam B result is missing or wrong!');
    
    console.log('✅ Condition 4 passed: Exam A\'s result is never overwritten by Exam B');
    console.log('🎉 All ExamResult data-integrity tests passed successfully!');

  } finally {
    await prisma.examResult.deleteMany({ where: { studentId } });
    await prisma.examSubject.deleteMany({ where: { OR: [{ examId: examIdA }, { examId: examIdB }] } });
    await prisma.exam.deleteMany({ where: { OR: [{ id: examIdA }, { id: examIdB }] } });
    await prisma.student.deleteMany({ where: { id: studentId } });
    await prisma.batch.deleteMany({ where: { id: batchId } });
    await prisma.course.deleteMany({ where: { branchId } });
    await prisma.branch.deleteMany({ where: { id: branchId } });
    await prisma.$disconnect();
  }
}

runTest().catch(console.error);
