/**
 * `buyCloud`: a discount code goes to the Mac's checkout trimmed, a blank one not at all, and a plan picked while
 * signed out keeps its code through the sign-in.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CloudAccountView } from '@appubot/protocol';

const calls: { method: string; params: unknown }[] = [];

vi.mock('../../lib/native', () => ({ native: () => ({ openExternal: async () => undefined }) }));
vi.mock('../../lib/gateway', async (orig) => {
  const real = await orig<typeof import('../../lib/gateway')>();
  return {
    ...real,
    localGateway: () => ({
      call: async (method: string, params: unknown) => {
        calls.push({ method, params });
        if (method === 'cloudAccount.checkout') return { checkoutUrl: 'https://checkout.test/x', sessionId: 'cks_test' };
        return {};
      },
    }),
  };
});

import { buyCloud, useCloud } from './cloudAccount';

const checkouts = () => calls.filter((c) => c.method === 'cloudAccount.checkout').map((c) => c.params);
const signedIn = { signedIn: true } as CloudAccountView;

beforeEach(() => {
  calls.length = 0;
  useCloud.setState({ view: signedIn, busy: {} });
});

describe('buyCloud', () => {
  it('sends the code trimmed', async () => {
    await buyCloud('pro', 'monthly', undefined, '  FRIENDS20 ');
    expect(checkouts()).toEqual([{ plan: 'pro', interval: 'monthly', code: 'FRIENDS20' }]);
  });

  it('leaves a blank code out', async () => {
    await buyCloud('pro', 'yearly', undefined, '   ');
    await buyCloud('team', 'monthly', 5);
    expect(checkouts()).toEqual([{ plan: 'pro', interval: 'yearly' }, { plan: 'team', interval: 'monthly', members: 5 }]);
  });

  it('keeps the code of a plan picked while signed out', async () => {
    useCloud.setState({ view: { signedIn: false } as CloudAccountView });
    await buyCloud('starter', 'monthly', undefined, ' WELCOME ');
    expect(calls.map((c) => c.method)).toEqual(['cloudAccount.signIn']);
    useCloud.setState({ view: signedIn });
    await vi.waitFor(() => expect(checkouts()).toEqual([{ plan: 'starter', interval: 'monthly', code: 'WELCOME' }]));
  });
});
