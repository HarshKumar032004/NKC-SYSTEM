import { z } from 'zod';

export const TriggerExportSchema = z.object({
  type: z.enum(['students', 'leads', 'feeInvoices'], {
    message: "Export type must be one of 'students', 'leads', or 'feeInvoices'",
  }),
});

export type TriggerExportDto = z.infer<typeof TriggerExportSchema>;
