import { describe, expect, it } from 'vitest';

import { toPublicPrices } from './prices';

describe('toPublicPrices', () => {
  const row = {
    currency: 'QAR',
    yearly_price: 3588,
    extra_number_price: '588.00',
    ai_included_credits: 300,
    ai_trial_credits: 300,
    agent_topups: [{ credits: 300, price: 25 }],
    payment_instructions: 'Bank account 123',
    contact_whatsapp: '97400000000',
  };

  it('never passes payment details on to the public page', () => {
    expect(JSON.stringify(toPublicPrices(row, []))).not.toContain(
      'Bank account'
    );
  });

  it('has no monthly price until one is saved', () => {
    expect(toPublicPrices(row, []).monthly).toBeNull();
    expect(toPublicPrices({ ...row, monthly_price: 350 }, []).monthly).toBe(
      350
    );
  });

  it('offers 3 free days unless the owner chose otherwise', () => {
    expect(toPublicPrices(row, []).trialDays).toBe(3);
    expect(toPublicPrices({ ...row, trial_days: 0 }, []).trialDays).toBe(0);
  });

  it('reads prices sent as text, and treats an unset price as none', () => {
    expect(toPublicPrices(row, []).extraNumber).toBe(588);
    expect(
      toPublicPrices({ ...row, yearly_price: null }, []).yearly
    ).toBeNull();
  });
});
