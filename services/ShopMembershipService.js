import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';

import { firestore } from '../config/firebase';
import { evaluateOfflineGrace, getVerifiedSessionRecord } from './AuthSessionService';
import { getRegistrationRequestStatus, isGoogleAuthUser } from './RegistrationService';

const USER_MEMBERSHIPS_COLLECTION = 'userMemberships';
const SHOP_INVITES_COLLECTION = 'shopInvites';
const SHOPS_COLLECTION = 'shops';

const TRANSIENT_FIRESTORE_CODES = new Set([
  'cancelled',
  'deadline-exceeded',
  'network-request-failed',
  'unavailable',
]);

function createMembershipError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function isTransientFirestoreError(error) {
  const code = String(error?.code || '').replace(/^firestore\//, '');
  return TRANSIENT_FIRESTORE_CODES.has(code);
}

function isPermissionDeniedError(error) {
  const code = String(error?.code || '').replace(/^firestore\//, '');
  return code === 'permission-denied';
}

export function normalizeInviteEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function claimPendingEmailInvite(user, normalizedEmail) {
  const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
  const membershipRef = doc(firestore, USER_MEMBERSHIPS_COLLECTION, user.uid);

  return runTransaction(firestore, async (transaction) => {
    const existingMembership = await transaction.get(membershipRef);
    if (existingMembership.exists()) {
      const data = existingMembership.data();
      if (data?.status === 'revoked') {
        return { status: 'revoked', membership: data };
      }
      if (data?.status === 'active') {
        return {
          status: 'approved',
          shopId: data.shopId,
          shopName: data.shopName,
          role: data.role || 'staff',
          membership: data,
        };
      }
    }

    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) {
      return null;
    }

    const invite = inviteSnap.data();
    if (invite?.status !== 'pending' || !invite?.shopId) {
      return null;
    }

    const shopId = invite.shopId;
    const shopName = invite.shopName || 'Cellventory Store';
    const memberRef = doc(firestore, SHOPS_COLLECTION, shopId, 'members', user.uid);

    transaction.update(inviteRef, {
      status: 'accepted',
      acceptedBy: user.uid,
      acceptedAt: serverTimestamp(),
    });

    const memberPayload = {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName?.trim() || normalizedEmail,
      role: 'staff',
      status: 'active',
      joinedAt: serverTimestamp(),
      addedBy: invite.addedBy || null,
    };
    transaction.set(memberRef, memberPayload);

    const membershipPayload = {
      shopId,
      shopName,
      role: 'staff',
      status: 'active',
      email: normalizedEmail,
      joinedAt: serverTimestamp(),
    };
    transaction.set(membershipRef, membershipPayload);

    return {
      status: 'approved',
      shopId,
      shopName,
      role: 'staff',
      membership: membershipPayload,
    };
  });
}

async function bootstrapApprovedOwnerShop(user, request) {
  const shopId = user.uid;
  const shopName = request?.shopName?.trim() || 'Cellventory Store';
  const normalizedEmail = normalizeInviteEmail(user.email || request?.email || '');

  const shopRef = doc(firestore, SHOPS_COLLECTION, shopId);
  const memberRef = doc(firestore, SHOPS_COLLECTION, shopId, 'members', user.uid);
  const membershipRef = doc(firestore, USER_MEMBERSHIPS_COLLECTION, user.uid);

  return runTransaction(firestore, async (transaction) => {
    const existingMembership = await transaction.get(membershipRef);
    if (existingMembership.exists()) {
      const data = existingMembership.data();
      if (data?.status === 'revoked') {
        return { status: 'revoked', membership: data };
      }
      return {
        status: 'approved',
        shopId: data.shopId,
        shopName: data.shopName || shopName,
        role: data.role || 'owner',
        membership: data,
        request,
      };
    }

    const existingShop = await transaction.get(shopRef);
    if (!existingShop.exists()) {
      transaction.set(shopRef, {
        name: shopName,
        ownerUid: user.uid,
        ownerEmail: normalizedEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    transaction.set(memberRef, {
      uid: user.uid,
      email: normalizedEmail,
      displayName: request?.ownerName?.trim() || user.displayName?.trim() || normalizedEmail,
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      addedBy: user.uid,
    });

    const membershipPayload = {
      shopId,
      shopName,
      role: 'owner',
      status: 'active',
      email: normalizedEmail,
      joinedAt: serverTimestamp(),
    };
    transaction.set(membershipRef, membershipPayload);

    return {
      status: 'approved',
      shopId,
      shopName,
      role: 'owner',
      membership: membershipPayload,
      request,
    };
  });
}

/**
 * Resolves the signed-in user's shop access:
 * 1. Active or revoked `userMemberships/{uid}`
 * 2. Pending email grant in `shopInvites/{normalizedEmail}` (auto-links as staff)
 * 3. Approved `registrationRequests/{uid}` (auto-bootstraps as owner)
 */
export async function resolveUserShopAccess(user, nowMs = Date.now()) {
  if (!user?.uid || !isGoogleAuthUser(user)) {
    return { status: 'google-required' };
  }

  try {
    const membershipRef = doc(firestore, USER_MEMBERSHIPS_COLLECTION, user.uid);
    const membershipSnap = await getDoc(membershipRef);

    if (membershipSnap.exists()) {
      const data = membershipSnap.data();
      if (data?.status === 'revoked') {
        return { status: 'revoked', membership: data };
      }
      if (data?.status === 'active' && data?.shopId) {
        return {
          status: 'approved',
          shopId: data.shopId,
          shopName: data.shopName || 'Cellventory Store',
          role: data.role === 'owner' ? 'owner' : 'staff',
          membership: data,
        };
      }
    }

    const normalizedEmail = normalizeInviteEmail(user.email);
    if (user.emailVerified && normalizedEmail) {
      const claimed = await claimPendingEmailInvite(user, normalizedEmail);
      if (claimed) {
        return claimed;
      }
    }

    const registration = await getRegistrationRequestStatus(user, nowMs);
    if (registration.status !== 'approved') {
      return registration;
    }

    if (registration.offline) {
      const trustedSession = await getVerifiedSessionRecord(user.uid);
      return {
        status: 'approved',
        offline: true,
        remainingMs: registration.remainingMs,
        shopId: trustedSession?.shopId || user.uid,
        shopName: trustedSession?.shopName || null,
        role: trustedSession?.role || 'owner',
      };
    }

    return await bootstrapApprovedOwnerShop(user, registration.request);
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
          shopId: trustedSession.shopId || user.uid,
          shopName: trustedSession.shopName || null,
          role: trustedSession.role || 'owner',
        };
      }
    }

    throw error;
  }
}

/**
 * Grants a staff user access to a shop by their Google email address.
 */
export async function grantShopAccessByEmail({ shopId, shopName, email, ownerUid }) {
  if (!shopId || !ownerUid) {
    throw createMembershipError('membership/invalid-shop', 'Shop details are missing.');
  }

  const normalizedEmail = normalizeInviteEmail(email);
  if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
    throw createMembershipError('membership/invalid-email', 'Enter a valid Google email address.');
  }

  const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
  const payload = {
    shopId,
    shopName: shopName || 'Cellventory Store',
    email: normalizedEmail,
    role: 'staff',
    status: 'pending',
    addedBy: ownerUid,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(inviteRef, payload);
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      throw error;
    }

    const membershipSnap = await getDoc(doc(firestore, USER_MEMBERSHIPS_COLLECTION, ownerUid));
    const membership = membershipSnap.exists() ? membershipSnap.data() : null;
    const isActiveOwner =
      membership?.status === 'active' &&
      membership?.role === 'owner' &&
      membership?.shopId === shopId;

    if (isActiveOwner) {
      throw createMembershipError(
        'membership/invite-conflict',
        'This email already has a pending access grant for another shop.'
      );
    }

    throw createMembershipError(
      'membership/owner-required',
      'Only the shop owner can grant access.'
    );
  }

  return { ...payload, id: normalizedEmail };
}

/**
 * Lists all members (active and revoked) of the shop.
 */
export async function listShopMembers(shopId) {
  if (!shopId) return [];
  const membersCol = collection(firestore, SHOPS_COLLECTION, shopId, 'members');
  const snapshot = await getDocs(membersCol);
  return snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/**
 * Lists pending email access grants for the shop.
 */
export async function listShopInvites(shopId) {
  if (!shopId) return [];
  const q = query(
    collection(firestore, SHOP_INVITES_COLLECTION),
    where('shopId', '==', shopId)
  );
  const snapshot = await getDocs(q);
  return snapshot.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((inv) => inv.status === 'pending');
}

/**
 * Revokes an active staff member's access to the shop.
 */
export async function revokeShopMember({ shopId, targetUid, ownerUid }) {
  if (!shopId || !targetUid) {
    throw createMembershipError('membership/invalid-member', 'Member details are required.');
  }
  if (targetUid === ownerUid) {
    throw createMembershipError('membership/cannot-revoke-owner', 'The shop owner cannot be removed.');
  }

  const memberRef = doc(firestore, SHOPS_COLLECTION, shopId, 'members', targetUid);
  const membershipRef = doc(firestore, USER_MEMBERSHIPS_COLLECTION, targetUid);

  await runTransaction(firestore, async (transaction) => {
    transaction.update(memberRef, {
      status: 'revoked',
      revokedAt: serverTimestamp(),
      revokedBy: ownerUid,
    });
    transaction.update(membershipRef, {
      status: 'revoked',
      revokedAt: serverTimestamp(),
    });
  });
}

/**
 * Removes a pending email access grant.
 */
export async function revokeShopInvite({ shopId, email }) {
  const normalizedEmail = normalizeInviteEmail(email);
  if (!shopId || !normalizedEmail) return;
  const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
  await deleteDoc(inviteRef);
}

/**
 * Checks if a verified Google user has a pending invite to a different shop.
 */
export async function checkPendingShopInvite(user, currentShopId = null) {
  if (!user?.uid || !isGoogleAuthUser(user) || !user.emailVerified) {
    return null;
  }

  const normalizedEmail = normalizeInviteEmail(user.email);
  if (!normalizedEmail) {
    return null;
  }

  try {
    const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return null;
    }

    const invite = inviteSnap.data();
    if (invite?.status !== 'pending' || !invite?.shopId) {
      return null;
    }
    if (currentShopId && invite.shopId === currentShopId) {
      return null;
    }

    return {
      id: normalizedEmail,
      shopId: invite.shopId,
      shopName: invite.shopName || 'Cellventory Store',
      email: normalizedEmail,
      addedBy: invite.addedBy || null,
    };
  } catch (error) {
    if (isTransientFirestoreError(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Marks a pending shop invitation as declined in Firestore.
 */
export async function declineShopInvite(user) {
  if (!user?.uid || !isGoogleAuthUser(user) || !user.emailVerified) {
    return;
  }

  const normalizedEmail = normalizeInviteEmail(user.email);
  if (!normalizedEmail) {
    return;
  }

  const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
  await runTransaction(firestore, async (transaction) => {
    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) {
      return;
    }
    const invite = inviteSnap.data();
    if (invite?.status !== 'pending') {
      return;
    }
    transaction.update(inviteRef, {
      status: 'declined',
      declinedBy: user.uid,
      declinedAt: serverTimestamp(),
    });
  });
}

/**
 * Atomically accepts a pending shop invite and switches an existing user's membership
 * to the invited shop as staff.
 */
export async function switchShopViaInvite(user, targetShopId = null) {
  if (!user?.uid || !isGoogleAuthUser(user) || !user.emailVerified) {
    throw createMembershipError(
      'membership/google-account-required',
      'Sign in with a verified Google account to accept this invitation.'
    );
  }

  const normalizedEmail = normalizeInviteEmail(user.email);
  if (!normalizedEmail) {
    throw createMembershipError('membership/invalid-email', 'A verified email is required.');
  }

  const inviteRef = doc(firestore, SHOP_INVITES_COLLECTION, normalizedEmail);
  const membershipRef = doc(firestore, USER_MEMBERSHIPS_COLLECTION, user.uid);

  return runTransaction(firestore, async (transaction) => {
    const inviteSnap = await transaction.get(inviteRef);
    if (!inviteSnap.exists()) {
      throw createMembershipError(
        'membership/invite-not-found',
        'This shop invitation is no longer available.'
      );
    }

    const invite = inviteSnap.data();
    if (invite?.status !== 'pending' || !invite?.shopId) {
      throw createMembershipError(
        'membership/invite-not-pending',
        'This shop invitation has already been used or cancelled.'
      );
    }

    if (targetShopId && invite.shopId !== targetShopId) {
      throw createMembershipError(
        'membership/invite-mismatch',
        'This invitation has changed. Please refresh and try again.'
      );
    }

    const shopId = invite.shopId;
    const shopName = invite.shopName || 'Cellventory Store';
    const memberRef = doc(firestore, SHOPS_COLLECTION, shopId, 'members', user.uid);

    transaction.update(inviteRef, {
      status: 'accepted',
      acceptedBy: user.uid,
      acceptedAt: serverTimestamp(),
    });

    transaction.set(
      memberRef,
      {
        uid: user.uid,
        email: normalizedEmail,
        displayName: user.displayName?.trim() || normalizedEmail,
        role: 'staff',
        status: 'active',
        joinedAt: serverTimestamp(),
        addedBy: invite.addedBy || null,
      },
      { merge: true }
    );

    const membershipPayload = {
      shopId,
      shopName,
      role: 'staff',
      status: 'active',
      email: normalizedEmail,
      joinedAt: serverTimestamp(),
    };
    transaction.set(membershipRef, membershipPayload);

    return {
      status: 'approved',
      shopId,
      shopName,
      role: 'staff',
      membership: membershipPayload,
    };
  });
}
