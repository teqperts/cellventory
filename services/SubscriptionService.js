import { serverTimestamp, Timestamp } from 'firebase/firestore';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_TRIAL_DAYS = 14;
export const DEFAULT_TRIAL_STAFF_SEATS = 1;
export const DEFAULT_PAID_STAFF_SEATS = 2;
export const EXPIRING_SOON_DAYS = 3;

const PLAN_LABELS = {
  trial: '14-Day Free Trial',
  monthly: 'Pro Monthly',
  annual: 'Pro Annual',
};

/**
 * Converts a Firestore Timestamp, plain {seconds, nanoseconds} object, Date, or epoch ms to milliseconds.
 */
export function toMillis(value) {
  if (value == null) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value?.toMillis === 'function') {
    const ms = value.toMillis();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value?.seconds === 'number') {
    const ns = typeof value.nanoseconds === 'number' ? value.nanoseconds : 0;
    return value.seconds * 1000 + Math.floor(ns / 1e6);
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Builds the initial 14-day free trial payload for a newly bootstrapped shop.
 */
export function buildInitialTrialSubscription(nowMs = Date.now()) {
  const trialEndMs = nowMs + DEFAULT_TRIAL_DAYS * DAY_MS;
  const trialEndsAt =
    typeof Timestamp?.fromMillis === 'function'
      ? Timestamp.fromMillis(trialEndMs)
      : new Date(trialEndMs);

  return {
    plan: 'trial',
    status: 'trialing',
    trialStartsAt: serverTimestamp(),
    trialEndsAt,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    maxStaffSeats: DEFAULT_TRIAL_STAFF_SEATS,
    updatedAt: serverTimestamp(),
  };
}

/**
 * Evaluates a shop's subscription object at `nowMs` and returns normalized entitlement details.
 */
export function evaluateSubscription(subscription, nowMs = Date.now()) {
  if (!subscription || typeof subscription !== 'object') {
    return {
      isActive: false,
      status: 'missing',
      plan: null,
      expiresAtMs: null,
      daysRemaining: 0,
      isExpiringSoon: false,
      maxStaffSeats: DEFAULT_TRIAL_STAFF_SEATS,
    };
  }

  const rawStatus = subscription.status || 'expired';
  const plan = subscription.plan || (rawStatus === 'trialing' ? 'trial' : 'monthly');
  const maxStaffSeats =
    typeof subscription.maxStaffSeats === 'number' && subscription.maxStaffSeats >= 0
      ? Math.floor(subscription.maxStaffSeats)
      : plan === 'trial'
        ? DEFAULT_TRIAL_STAFF_SEATS
        : DEFAULT_PAID_STAFF_SEATS;

  const expiresAtMs =
    rawStatus === 'trialing'
      ? toMillis(subscription.trialEndsAt)
      : rawStatus === 'active'
        ? toMillis(subscription.currentPeriodEnd)
        : toMillis(subscription.currentPeriodEnd) ?? toMillis(subscription.trialEndsAt);

  const hasValidWindow =
    (rawStatus === 'trialing' || rawStatus === 'active') &&
    Number.isFinite(expiresAtMs) &&
    nowMs <= expiresAtMs;

  const resolvedStatus =
    rawStatus === 'cancelled'
      ? 'cancelled'
      : hasValidWindow
        ? rawStatus
        : 'expired';

  const daysRemaining = hasValidWindow
    ? Math.max(0, Math.ceil((expiresAtMs - nowMs) / DAY_MS))
    : 0;

  return {
    isActive: hasValidWindow,
    status: resolvedStatus,
    plan,
    expiresAtMs,
    daysRemaining,
    isExpiringSoon: hasValidWindow && daysRemaining <= EXPIRING_SOON_DAYS,
    maxStaffSeats,
  };
}

/**
 * Counts staff seats currently occupied by active staff members plus pending invites.
 * The shop owner does not consume a staff seat.
 */
export function countUsedStaffSeats(shopData) {
  const users = shopData?.users && typeof shopData.users === 'object' ? shopData.users : {};
  const invites = shopData?.invites && typeof shopData.invites === 'object' ? shopData.invites : {};

  const activeStaffCount = Object.values(users).filter(
    (member) => member?.status === 'active' && member?.role !== 'owner'
  ).length;

  const pendingInviteCount = Object.values(invites).filter(
    (invite) => invite?.status === 'pending'
  ).length;

  return activeStaffCount + pendingInviteCount;
}

/**
 * Returns true if the shop has at least one available staff seat under its subscription.
 */
export function canAddStaffSeat(shopData) {
  const maxStaffSeats =
    typeof shopData?.subscription?.maxStaffSeats === 'number' &&
    shopData.subscription.maxStaffSeats >= 0
      ? Math.floor(shopData.subscription.maxStaffSeats)
      : DEFAULT_TRIAL_STAFF_SEATS;

  return countUsedStaffSeats(shopData) < maxStaffSeats;
}

export function getPlanLabel(plan) {
  return PLAN_LABELS[plan] || 'Cellventory Plan';
}
