import { SetMetadata } from '@nestjs/common';
import { AuditAction } from '@prisma/client';

export const AUDIT_META_KEY = 'audit_metadata';

export interface AuditMetadata {
  action: AuditAction;
  entity: string;
}

export const Audit = (action: AuditAction, entity: string) =>
  SetMetadata(AUDIT_META_KEY, { action, entity });
