import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateNextStudentIdentifiersInTx,
  previewNextStudentIdentifiers,
  resolveClassAndOlympiadCode,
  resolveSessionYearCode,
} from './student-identifiers.util';

describe('Student Identifier Generators (Registration YYMMCC0001 & Roll YYYYCCOS001)', () => {
  it('resolves exact CC (06..13) and O (0/1/2) codes from batch names', () => {
    assert.deepStrictEqual(resolveClassAndOlympiadCode('Class 6'), { cc: '06', o: '0' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('7th Foundation'), { cc: '07', o: '0' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('Class 10'), { cc: '10', o: '0' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('11th JEE'), { cc: '11', o: '1' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('11th NEET'), { cc: '11', o: '1' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('12th JEE'), { cc: '12', o: '2' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('12th NEET'), { cc: '12', o: '2' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('NEET Dropper'), { cc: '13', o: '2' });
    assert.deepStrictEqual(resolveClassAndOlympiadCode('Target JEE'), { cc: '13', o: '2' });
  });

  it('resolves exact 4-digit YYYY session code', () => {
    assert.strictEqual(resolveSessionYearCode({ name: '2027-28' }), '2728');
    assert.strictEqual(resolveSessionYearCode({ name: '2026-2027' }), '2627');
  });

  it('generates 10-digit YYMMCC0001 registration and 10-digit YYYYCCOS001 roll numbers sequentially', async () => {
    const existingRows = [
      { enrollmentNumber: '2701060001', rollNumber: '2728060001' },
      { enrollmentNumber: '2701060002', rollNumber: '2728060002' },
    ];
    const mockTx: any = {
      student: {
        findMany: async ({ select }: any) =>
          select?.enrollmentNumber
            ? existingRows.map((r) => ({ enrollmentNumber: r.enrollmentNumber }))
            : existingRows.map((r) => ({ rollNumber: r.rollNumber })),
      },
    };

    const next = await generateNextStudentIdentifiersInTx(mockTx, {
      admissionDate: new Date('2027-01-15T00:00:00.000Z'),
      batchName: 'Class 6',
      session: { name: '2027-28' },
    });

    assert.strictEqual(next.enrollmentNumber, '2701060003');
    assert.strictEqual(next.enrollmentNumber.length, 10);
    assert.strictEqual(next.rollNumber, '2728060003');
    assert.strictEqual(next.rollNumber.length, 10);

    const previewJee11 = await previewNextStudentIdentifiers(
      { student: { findMany: async () => [] } },
      {
        admissionDate: new Date('2027-01-15T00:00:00.000Z'),
        batchName: '11th NEET',
        session: { name: '2027-28' },
      },
    );
    assert.strictEqual(previewJee11.enrollmentNumber, '2701110001');
    assert.strictEqual(previewJee11.rollNumber, '2728111001');

    const previewTarget = await previewNextStudentIdentifiers(
      { student: { findMany: async () => [] } },
      {
        admissionDate: new Date('2027-01-15T00:00:00.000Z'),
        batchName: 'Target JEE',
        session: { name: '2027-28' },
      },
    );
    assert.strictEqual(previewTarget.enrollmentNumber, '2701130001');
    assert.strictEqual(previewTarget.rollNumber, '2728132001');
  });
});
