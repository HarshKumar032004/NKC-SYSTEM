import { describe, it } from 'node:test';
import assert from 'node:assert';
import { WhatsAppProvider, maskPhoneNumber } from './whatsapp.provider';

describe('WhatsAppProvider — Simulation & Normalization Truthfulness', () => {
  const mockConfig = {
    get: (_key: string) => null,
  } as any;

  it('declares isSimulated = true explicitly', () => {
    const provider = new WhatsAppProvider(mockConfig);
    assert.strictEqual(provider.isSimulated, true, 'WhatsAppProvider must explicitly declare isSimulated: true');
  });

  it('masks recipient phone numbers safely in log helper', () => {
    assert.strictEqual(maskPhoneNumber('+919876543210'), '+91******3210');
    assert.strictEqual(maskPhoneNumber('9876543210'), '987***3210');
    assert.strictEqual(maskPhoneNumber('+14155552671'), '+14*****2671');
    assert.strictEqual(maskPhoneNumber('123'), '****');
    assert.strictEqual(maskPhoneNumber(''), '****');
  });

  it('dispatches successfully in simulated mode for valid Indian 10-digit phone', async () => {
    const provider = new WhatsAppProvider(mockConfig);
    const result = await provider.send({
      to: '9876543210',
      body: 'Test fee reminder message',
    });
    assert.strictEqual(result, true);
  });

  it('dispatches successfully in simulated mode for canonical +91 Indian phone', async () => {
    const provider = new WhatsAppProvider(mockConfig);
    const result = await provider.send({
      to: '+919876543210',
      body: 'Test fee reminder message',
    });
    assert.strictEqual(result, true);
  });

  it('dispatches successfully in simulated mode for valid international E.164 phone', async () => {
    const provider = new WhatsAppProvider(mockConfig);
    const result = await provider.send({
      to: '+14155552671',
      body: 'Test international message',
    });
    assert.strictEqual(result, true);
  });

  it('rejects invalid or malformed phone numbers without dispatching and returns false', async () => {
    const provider = new WhatsAppProvider(mockConfig);
    const result = await provider.send({
      to: 'invalid-phone-string',
      body: 'Test message',
    });
    assert.strictEqual(result, false, 'Invalid phone number format must return false');
  });
});
