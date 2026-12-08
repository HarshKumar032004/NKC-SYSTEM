import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Prisma } from '@prisma/client';
import {
  getCachedPresignedUrl,
  setCachedPresignedUrl,
} from '../../common/cache/hot-lookup-cache';

/**
 * Splits a full display name into first and last name segments without losing middle names.
 */
export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstName: 'Staff', lastName: 'Member' };
  }
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '-' };
  }
  return {
    firstName: parts[0],
    lastName: parts.slice(1).join(' '),
  };
}

/**
 * Generates the next sequential branch-scoped employee code (EMP-001, EMP-002, ...)
 * guarded by a transaction-scoped PostgreSQL advisory lock.
 */
export async function allocateEmployeeCode(
  tx: Prisma.TransactionClient,
  branchId: string,
): Promise<string> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${branchId}), hashtext('employee_code'))::text`;
  const existing = await tx.employee.findMany({
    where: { branchId },
    select: { employeeCode: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const match = /^EMP-(\d+)$/i.exec(row.employeeCode || '');
    if (match) {
      const num = Number.parseInt(match[1], 10);
      if (num > maxNum) maxNum = num;
    }
  }
  return `EMP-${String(maxNum + 1).padStart(3, '0')}`;
}

/**
 * Signs an R2 storage key (`r2/...`) into a short-lived GET URL when an S3Client is configured.
 */
export async function signR2KeyUrl(
  s3Client: S3Client | undefined,
  bucketName: string,
  key?: string | null,
  expiresIn = 3600,
): Promise<string | null> {
  if (!key) return null;
  if (!key.startsWith('r2/') || !s3Client) {
    return key;
  }
  const canUseCache = expiresIn >= 1800;
  if (canUseCache) {
    const cached = getCachedPresignedUrl(s3Client, bucketName, key);
    if (cached) {
      return cached;
    }
  }
  try {
    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: key,
    });
    const signedUrl = await getSignedUrl(s3Client, command, { expiresIn });
    if (canUseCache && signedUrl) {
      setCachedPresignedUrl(s3Client, bucketName, key, signedUrl);
    }
    return signedUrl;
  } catch {
    return null;
  }
}
