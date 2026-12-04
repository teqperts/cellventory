import {
  buildInitialTrialSubscription,
  canAddStaffSeat,
  countUsedStaffSeats,
  DAY_MS,
  evaluateSubscription,
  getPlanLabel,
  toMillis,
} from '../services/SubscriptionService';

jest.mock('firebase/firestore', () => ({
  serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
  Timestamp: {
    fromMillis: jest.fn((ms) => ({ toMillis: () => ms })),
  },
}));

describe('SubscriptionService', () => {
  const now = 1_700_000_000_000;

  it('converts timestamps, dates, numbers, and seconds objects to milliseconds', () => {
    expect(toMillis(now)).toBe(now);
    expect(toMillis(new Date(now))).toBe(now);
    expect(toMillis({ toMillis: () => now })).toBe(now);
    expect(toMillis({ seconds: 1700000000, nanoseconds: 500000000 })).toBe(1_700_000_000_500);
    expect(toMillis(null)).toBeNull();
  });

  it('builds a 14-day initial trial subscription with 1 staff seat', () => {
    const trial = buildInitialTrialSubscription(now);
    expect(trial.plan).toBe('trial');
    expect(trial.status).toBe('trialing');
    expect(trial.maxStaffSeats).toBe(1);
    expect(trial.trialEndsAt.toMillis()).toBe(now + 14 * DAY_MS);
  });

  it('evaluates active trialing and paid subscriptions including expiringSoon threshold', () => {
    const activeTrial = evaluateSubscription(
      {
        plan: 'trial',
        status: 'trialing',
        trialEndsAt: now + 10 * DAY_MS,
        maxStaffSeats: 1,
      },
      now
    );
    expect(activeTrial).toMatchObject({
      isActive: true,
      status: 'trialing',
      plan: 'trial',
      daysRemaining: 10,
      isExpiringSoon: false,
      maxStaffSeats: 1,
    });

    const expiringMonthly = evaluateSubscription(
      {
        plan: 'monthly',
        status: 'active',
        currentPeriodEnd: now + 2 * DAY_MS,
        maxStaffSeats: 2,
      },
      now
    );
    expect(expiringMonthly).toMatchObject({
      isActive: true,
      status: 'active',
      plan: 'monthly',
      daysRemaining: 2,
      isExpiringSoon: true,
      maxStaffSeats: 2,
    });
  });

  it('marks past-due subscriptions as expired and missing as missing', () => {
    expect(evaluateSubscription(null, now)).toMatchObject({
      isActive: false,
      status: 'missing',
    });

    const expired = evaluateSubscription(
      {
        plan: 'annual',
        status: 'active',
        currentPeriodEnd: now - 1000,
        maxStaffSeats: 2,
      },
      now
    );
    expect(expired).toMatchObject({
      isActive: false,
      status: 'expired',
      daysRemaining: 0,
      isExpiringSoon: false,
    });
  });

  it('counts active staff and pending invites against maxStaffSeats (excluding owner)', () => {
    const shopData = {
      users: {
        owner1: { role: 'owner', status: 'active' },
        staff1: { role: 'staff', status: 'active' },
        staff2: { role: 'staff', status: 'revoked' },
      },
      invites: {
        'a@example.com': { status: 'pending' },
        'b@example.com': { status: 'accepted' },
      },
      subscription: { maxStaffSeats: 2 },
    };

    expect(countUsedStaffSeats(shopData)).toBe(2);
    expect(canAddStaffSeat(shopData)).toBe(false);
    expect(canAddStaffSeat({ ...shopData, subscription: { maxStaffSeats: 3 } })).toBe(true);
  });

  it('formats plan labels', () => {
    expect(getPlanLabel('trial')).toBe('14-Day Free Trial');
    expect(getPlanLabel('monthly')).toBe('Pro Monthly');
    expect(getPlanLabel('annual')).toBe('Pro Annual');
  });
});
