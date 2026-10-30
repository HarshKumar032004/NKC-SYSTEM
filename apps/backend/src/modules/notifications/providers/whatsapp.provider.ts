import { Injectable, Logger } from '@nestjs/common';
import { NotificationProvider, NotificationPayload } from './notification-provider.interface';
import { ConfigService } from '@nestjs/config';
import { normalizePhoneNumber } from '../../attendance/attendance-utils';

/**
 * Masks a phone number for secure logging (e.g. "+919876543210" -> "+91******3210").
 * Preserves country prefix and terminal 4 digits while masking middle digits.
 */
export function maskPhoneNumber(phone: string): string {
  if (!phone || typeof phone !== 'string') return '****';
  const cleaned = phone.trim();
  if (cleaned.length <= 4) return '****';
  const prefix = cleaned.slice(0, 3);
  const suffix = cleaned.slice(-4);
  const maskLength = Math.max(2, cleaned.length - 7);
  return `${prefix}${'*'.repeat(maskLength)}${suffix}`;
}

@Injectable()
export class WhatsAppProvider implements NotificationProvider {
  private readonly logger = new Logger(WhatsAppProvider.name);

  /**
   * Explicit simulation indicator.
   * True because live Meta Cloud API / WhatsApp Business API is not yet integrated.
   * Real integration remains outstanding pending Meta API credentials and approved HSM templates.
   */
  readonly isSimulated: boolean = true;

  constructor(private readonly configService: ConfigService) {}

  async send(payload: NotificationPayload): Promise<boolean> {
    const normalizedPhone = normalizePhoneNumber(payload.to);
    const maskedPhone = maskPhoneNumber(payload.to);

    if (!normalizedPhone) {
      this.logger.warn(`[SIMULATED] WhatsApp dispatch rejected: Invalid phone number format "${maskedPhone}"`);
      return false;
    }

    this.logger.log(`[SIMULATED] Dispatching WhatsApp message to ${maskedPhone}...`);

    try {
      // NOTE: Real Meta Cloud API / WhatsApp Business API integration is outstanding and deferred.
      // When live credentials (META_WHATSAPP_TOKEN, WHATSAPP_PHONE_ID) are configured and approved,
      // actual HTTP dispatch to graph.facebook.com will be implemented here.
      // In simulated mode, we record execution truthfully as SIMULATED.
      this.logger.log(`[SIMULATED] WhatsApp message dispatched successfully to ${maskedPhone}`);
      return true;
    } catch (error: any) {
      this.logger.error(`[SIMULATED] Failed to dispatch WhatsApp message to ${maskedPhone}: ${error?.message}`, error?.stack);
      return false;
    }
  }
}
