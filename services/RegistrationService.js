import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';

import { firestore } from '../config/firebase';
import { evaluateOfflineGrace, getVerifiedSessionRecord } from './AuthSessionService';

const SHOPS_COLLECTION = 'shops';
const GOOGLE_PROVIDER_ID = 'google.com';
const VALID_REQUEST_STATUSES = new Set(['pending', 'approved', 'rejected']);
const TRANSIENT_FIRESTORE_CODES = new Set([
  'cancelled',
  'deadline-exceeded',
  'network-request-failed',
  'unavailable',
]);

function createRegistrationError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function isTransientFirestoreError(error) {
  const code = String(error?.code || '').replace(/^firestore\//, '');
  return TRANSIENT_FIRESTORE_CODES.has(code);
}

function getShopRef(uid) {
  return doc(firestore, SHOPS_COLLECTION, uid);
}

export function isGoogleAuthUser(user) {
  return Boolean(
    user?.providerData?.some((provider) => provider.providerId === GOOGLE_PROVIDER_ID)
  );
}

export async function getRegistrationRequestStatus(user, nowMs = Date.now()) {
  if (!user?.uid || !isGoogleAuthUser(user)) {
    return { status: 'google-required' };
  }

  try {
    const snapshot = await getDoc(getShopRef(user.uid));
    if (!snapshot.exists()) {
      return { status: 'not-requested' };
    }

    const data = snapshot.data();
    const resolvedStatus =
      data?.status || (data?.ownerUid === user.uid ? 'approved' : null);
    if (!VALID_REQUEST_STATUSES.has(resolvedStatus)) {
      throw createRegistrationError(
        'registration/invalid-status',
        'The access request has an invalid approval status.'
      );
    }

    return { status: resolvedStatus, request: { ...data, status: resolvedStatus } };
  } catch (error) {
    if (!isTransientFirestoreError(error)) {
      throw error;
    }

    const trustedSession = await getVerifiedSessionRecord(user.uid);
    if (trustedSession?.registrationApproved === true) {
      const grace = await evaluateOfflineGrace(user.uid, nowMs);
      if (grace.allowed) {
        return {
          status: 'approved',
          offline: true,
          remainingMs: grace.remainingMs,
        };
      }
    }

    throw error;
  }
}

export async function createRegistrationRequest(user, { shopName, ownerName, phone }) {
  if (!user?.uid || !isGoogleAuthUser(user) || !user.emailVerified || !user.email) {
    throw createRegistrationError(
      'registration/google-account-required',
      'Sign in with a verified Google account before requesting access.'
    );
  }

  const normalizedShopName = typeof shopName === 'string' ? shopName.trim() : '';
  const normalizedOwnerName = typeof ownerName === 'string' ? ownerName.trim() : '';
  const normalizedPhone = typeof phone === 'string' ? phone.trim() : '';

  if (normalizedShopName.length < 2 || normalizedShopName.length > 120) {
    throw createRegistrationError(
      'registration/invalid-shop-name',
      'Enter a shop name between 2 and 120 characters.'
    );
  }

  if (normalizedOwnerName.length < 2 || normalizedOwnerName.length > 120) {
    throw createRegistrationError(
      'registration/invalid-owner-name',
      'Enter an owner name between 2 and 120 characters.'
    );
  }

  if (normalizedPhone.length > 32) {
    throw createRegistrationError(
      'registration/invalid-phone',
      'Phone number must be 32 characters or fewer.'
    );
  }

  const shopRef = getShopRef(user.uid);

  return runTransaction(firestore, async (transaction) => {
    const existingShop = await transaction.get(shopRef);
    if (existingShop.exists()) {
      const existingStatus = existingShop.data()?.status;
      if (!VALID_REQUEST_STATUSES.has(existingStatus)) {
        throw createRegistrationError(
          'registration/invalid-status',
          'The access request has an invalid approval status.'
        );
      }
      return { status: existingStatus, existing: true };
    }

    const shopDoc = {
      name: normalizedShopName,
      ownerUid: user.uid,
      ownerName: normalizedOwnerName,
      ownerEmail: user.email.trim().toLowerCase(),
      status: 'pending',
      memberUids: [],
      invitedEmails: [],
      users: {},
      invites: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (normalizedPhone) {
      shopDoc.phone = normalizedPhone;
    }

    transaction.set(shopRef, shopDoc);
    return { status: 'pending', existing: false };
  });
}
