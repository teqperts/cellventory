import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';

import { firestore } from '../config/firebase';
import { evaluateOfflineGrace, getVerifiedSessionRecord } from './AuthSessionService';
import { getRegistrationRequestStatus, isGoogleAuthUser } from './RegistrationService';
import {
  buildInitialTrialSubscription,
  canAddStaffSeat,
  evaluateSubscription,
} from './SubscriptionService';

const SHOPS_COLLECTION = 'shops';

const TRANSIENT_FIRESTORE_CODES = new Set([
  'aborted',
  'cancelled',
  'deadline-exceeded',
  'failed-precondition',
  'network-request-failed',
  'resource-exhausted',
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

export function normalizeInviteEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function addUnique(list, value) {
  const arr = Array.isArray(list) ? list : [];
  return arr.includes(value) ? arr : [...arr, value];
}

function removeValue(list, value) {
  return Array.isArray(list) ? list.filter((item) => item !== value) : [];
}

async function findShopByMemberUid(uid) {
  const q = query(
    collection(firestore, SHOPS_COLLECTION),
    where('memberUids', 'array-contains', uid)
  );
  const snapshot = await getDocs(q);
  if (snapshot.empty) return null;

  // Prefer an active approved shop if multiple ever exist
  const docs = snapshot.docs.map((d) => ({ id: d.id, data: d.data() }));
  const activeDoc = docs.find(
    ({ data }) =>
      data?.status === 'approved' && data?.users?.[uid]?.status === 'active'
  );
  return activeDoc || docs[0];
}

async function findPendingInviteShop(normalizedEmail, excludeShopId = null) {
  const q = query(
    collection(firestore, SHOPS_COLLECTION),
    where('invitedEmails', 'array-contains', normalizedEmail)
  );
  const snapshot = await getDocs(q);
  for (const d of snapshot.docs) {
    if (excludeShopId && d.id === excludeShopId) continue;
    const data = d.data();
    const invite = data?.invites?.[normalizedEmail];
    if (data?.status === 'approved' && invite?.status === 'pending') {
      return { id: d.id, data, invite };
    }
  }
  return null;
}

async function claimPendingEmailInvite(user, normalizedEmail) {
  const match = await findPendingInviteShop(normalizedEmail);
  if (!match) return null;

  const shopRef = doc(firestore, SHOPS_COLLECTION, match.id);

  return runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) {
      return null;
    }

    const shopData = shopSnap.data();
    const existingMember = shopData?.users?.[user.uid];
    if (existingMember?.status === 'revoked') {
      return { status: 'revoked', membership: existingMember };
    }
    if (existingMember?.status === 'active' && (shopData?.memberUids || []).includes(user.uid)) {
      return {
        status: 'approved',
        shopId: shopSnap.id,
        shopName: shopData?.name || 'Cellventory Store',
        role: existingMember.role === 'owner' ? 'owner' : 'staff',
        membership: existingMember,
      };
    }

    const invite = shopData?.invites?.[normalizedEmail];
    if (shopData?.status !== 'approved' || invite?.status !== 'pending') {
      return null;
    }

    const shopName = shopData?.name || 'Cellventory Store';
    const memberPayload = {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName?.trim() || normalizedEmail,
      role: 'staff',
      status: 'active',
      joinedAt: serverTimestamp(),
      addedBy: invite.addedBy || null,
    };

    const nextUsers = {
      ...(shopData?.users || {}),
      [user.uid]: memberPayload,
    };
    const nextInvites = {
      ...(shopData?.invites || {}),
      [normalizedEmail]: {
        ...invite,
        status: 'accepted',
        acceptedBy: user.uid,
        acceptedAt: serverTimestamp(),
      },
    };

    transaction.update(shopRef, {
      users: nextUsers,
      invites: nextInvites,
      memberUids: addUnique(shopData?.memberUids, user.uid),
      invitedEmails: removeValue(shopData?.invitedEmails, normalizedEmail),
      updatedAt: serverTimestamp(),
    });

    return {
      status: 'approved',
      shopId: shopSnap.id,
      shopName,
      role: 'staff',
      membership: memberPayload,
    };
  });
}

async function bootstrapApprovedOwnerShop(user, request) {
  const shopId = user.uid;
  const shopName = request?.name?.trim() || request?.shopName?.trim() || 'Cellventory Store';
  const normalizedEmail = normalizeInviteEmail(user.email || request?.ownerEmail || '');
  const shopRef = doc(firestore, SHOPS_COLLECTION, shopId);

  return runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    const shopData = shopSnap.exists() ? shopSnap.data() : {};
    const existingMember = shopData?.users?.[user.uid];

    if (existingMember?.status === 'revoked') {
      return { status: 'revoked', membership: existingMember };
    }
    if (existingMember?.status === 'active' && (shopData?.memberUids || []).includes(user.uid)) {
      let resolvedSubscription = shopData?.subscription;
      if (!resolvedSubscription) {
        resolvedSubscription = buildInitialTrialSubscription();
        transaction.update(shopRef, {
          subscription: resolvedSubscription,
          updatedAt: serverTimestamp(),
        });
      }
      const subscription = evaluateSubscription(resolvedSubscription);
      return {
        status: subscription.isActive ? 'approved' : 'subscription-expired',
        shopId,
        shopName: shopData?.name || shopName,
        role: existingMember.role || 'owner',
        membership: existingMember,
        request,
        subscription,
      };
    }

    const memberPayload = {
      uid: user.uid,
      email: normalizedEmail,
      displayName: request?.ownerName?.trim() || user.displayName?.trim() || normalizedEmail,
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      addedBy: user.uid,
    };

    const nextUsers = {
      ...(shopData?.users || {}),
      [user.uid]: memberPayload,
    };

    const initialTrial = shopData?.subscription || buildInitialTrialSubscription();
    const updatePayload = {
      users: nextUsers,
      memberUids: addUnique(shopData?.memberUids, user.uid),
      updatedAt: serverTimestamp(),
    };
    if (!shopData?.subscription) {
      updatePayload.subscription = initialTrial;
    }

    transaction.update(shopRef, updatePayload);

    const subscription = evaluateSubscription(initialTrial);
    return {
      status: subscription.isActive ? 'approved' : 'subscription-expired',
      shopId,
      shopName: shopData?.name || shopName,
      role: 'owner',
      membership: memberPayload,
      request,
      subscription,
    };
  });
}

/**
 * Resolves the signed-in user's shop access:
 * 1. Active or revoked membership in `shops` (`memberUids` array-contains `uid`)
 * 2. Pending email invite in `shops` (`invitedEmails` array-contains `email`) — auto-links as staff without creating `shops/{uid}`
 * 3. Approved `shops/{uid}` registration — auto-bootstraps owner inside `shops/{uid}`
 */
export async function resolveUserShopAccess(user, nowMs = Date.now()) {
  if (!user?.uid || !isGoogleAuthUser(user)) {
    return { status: 'google-required' };
  }

  try {
    const memberShop = await findShopByMemberUid(user.uid);
    if (memberShop) {
      const { id: shopId, data } = memberShop;
      const member = data?.users?.[user.uid];
      if (member?.status === 'revoked') {
        return { status: 'revoked', membership: member };
      }
      if (member?.status === 'active' && data?.status === 'approved') {
        if (!data?.subscription && member.role === 'owner') {
          return await bootstrapApprovedOwnerShop(user, data);
        }
        const subscription = evaluateSubscription(data?.subscription, nowMs);
        return {
          status: subscription.isActive ? 'approved' : 'subscription-expired',
          shopId,
          shopName: data?.name || 'Cellventory Store',
          role: member.role === 'owner' ? 'owner' : 'staff',
          membership: member,
          subscription,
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

  const existingOtherShop = await findPendingInviteShop(normalizedEmail, shopId);
  if (existingOtherShop) {
    throw createMembershipError(
      'membership/invite-conflict',
      'This email already has a pending access grant for another shop.'
    );
  }

  const shopRef = doc(firestore, SHOPS_COLLECTION, shopId);
  const invitePayload = {
    email: normalizedEmail,
    role: 'staff',
    status: 'pending',
    addedBy: ownerUid,
    createdAt: serverTimestamp(),
  };

  await runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) {
      throw createMembershipError('membership/invalid-shop', 'Shop details are missing.');
    }
    const shopData = shopSnap.data();
    const caller = shopData?.users?.[ownerUid];
    if (caller && (caller.role !== 'owner' || caller.status !== 'active')) {
      throw createMembershipError('membership/owner-required', 'Only the shop owner can grant access.');
    }
    const alreadyInvited = Boolean(
      shopData?.invites?.[normalizedEmail]?.status === 'pending'
    );
    if (!alreadyInvited && !canAddStaffSeat(shopData)) {
      throw createMembershipError(
        'membership/seat-limit-reached',
        'Staff seat limit reached for your current plan. Upgrade your plan or remove an existing member to invite more staff.'
      );
    }
    const nextInvites = {
      ...(shopData?.invites || {}),
      [normalizedEmail]: invitePayload,
    };

    transaction.update(shopRef, {
      invites: nextInvites,
      invitedEmails: addUnique(shopData?.invitedEmails, normalizedEmail),
      updatedAt: serverTimestamp(),
    });
  });

  return {
    ...invitePayload,
    id: normalizedEmail,
    shopId,
    shopName: shopName || 'Cellventory Store',
  };
}

/**
 * Lists all members (active and revoked) of the shop.
 */
export async function listShopMembers(shopId) {
  if (!shopId) return [];
  const shopSnap = await getDoc(doc(firestore, SHOPS_COLLECTION, shopId));
  if (!shopSnap.exists()) return [];
  const users = shopSnap.data()?.users || {};
  return Object.entries(users).map(([uid, member]) => ({ id: uid, ...member }));
}

/**
 * Lists pending email access grants for the shop.
 */
export async function listShopInvites(shopId) {
  if (!shopId) return [];
  const shopSnap = await getDoc(doc(firestore, SHOPS_COLLECTION, shopId));
  if (!shopSnap.exists()) return [];
  const invites = shopSnap.data()?.invites || {};
  return Object.entries(invites)
    .map(([email, invite]) => ({ id: email, ...invite }))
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

  const shopRef = doc(firestore, SHOPS_COLLECTION, shopId);

  await runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) return;
    const shopData = shopSnap.data();
    const existingMember = shopData?.users?.[targetUid];
    if (!existingMember) return;

    const nextUsers = {
      ...(shopData?.users || {}),
      [targetUid]: {
        ...existingMember,
        status: 'revoked',
        revokedAt: serverTimestamp(),
        revokedBy: ownerUid,
      },
    };

    transaction.update(shopRef, {
      users: nextUsers,
      updatedAt: serverTimestamp(),
    });
  });
}

/**
 * Removes a pending email access grant.
 */
export async function revokeShopInvite({ shopId, email }) {
  const normalizedEmail = normalizeInviteEmail(email);
  if (!shopId || !normalizedEmail) return;

  const shopRef = doc(firestore, SHOPS_COLLECTION, shopId);

  await runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) return;
    const shopData = shopSnap.data();
    const nextInvites = { ...(shopData?.invites || {}) };
    delete nextInvites[normalizedEmail];

    transaction.update(shopRef, {
      invites: nextInvites,
      invitedEmails: removeValue(shopData?.invitedEmails, normalizedEmail),
      updatedAt: serverTimestamp(),
    });
  });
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
    const match = await findPendingInviteShop(normalizedEmail, currentShopId);
    if (!match) return null;

    return {
      id: normalizedEmail,
      shopId: match.id,
      shopName: match.data?.name || 'Cellventory Store',
      email: normalizedEmail,
      addedBy: match.invite?.addedBy || null,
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

  const match = await findPendingInviteShop(normalizedEmail);
  if (!match) return;

  const shopRef = doc(firestore, SHOPS_COLLECTION, match.id);
  await runTransaction(firestore, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) return;
    const shopData = shopSnap.data();
    const invite = shopData?.invites?.[normalizedEmail];
    if (invite?.status !== 'pending') return;

    const nextInvites = {
      ...(shopData?.invites || {}),
      [normalizedEmail]: {
        ...invite,
        status: 'declined',
        declinedBy: user.uid,
        declinedAt: serverTimestamp(),
      },
    };

    transaction.update(shopRef, {
      invites: nextInvites,
      invitedEmails: removeValue(shopData?.invitedEmails, normalizedEmail),
      updatedAt: serverTimestamp(),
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

  let resolvedTargetShopId = targetShopId;
  if (!resolvedTargetShopId) {
    const match = await findPendingInviteShop(normalizedEmail);
    if (!match) {
      throw createMembershipError(
        'membership/invite-not-found',
        'This shop invitation is no longer available.'
      );
    }
    resolvedTargetShopId = match.id;
  }

  const previousShop = await findShopByMemberUid(user.uid);
  const targetShopRef = doc(firestore, SHOPS_COLLECTION, resolvedTargetShopId);

  return runTransaction(firestore, async (transaction) => {
    const targetSnap = await transaction.get(targetShopRef);
    if (!targetSnap.exists()) {
      throw createMembershipError(
        'membership/invite-not-found',
        'This shop invitation is no longer available.'
      );
    }

    const targetData = targetSnap.data();
    const invite = targetData?.invites?.[normalizedEmail];
    if (invite?.status !== 'pending' || targetData?.status !== 'approved') {
      throw createMembershipError(
        'membership/invite-not-pending',
        'This shop invitation has already been used or cancelled.'
      );
    }

    if (previousShop && previousShop.id !== resolvedTargetShopId) {
      const prevShopRef = doc(firestore, SHOPS_COLLECTION, previousShop.id);
      const prevSnap = await transaction.get(prevShopRef);
      if (prevSnap.exists()) {
        const prevData = prevSnap.data();
        transaction.update(prevShopRef, {
          memberUids: removeValue(prevData?.memberUids, user.uid),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const shopName = targetData?.name || 'Cellventory Store';
    const memberPayload = {
      uid: user.uid,
      email: normalizedEmail,
      displayName: user.displayName?.trim() || normalizedEmail,
      role: 'staff',
      status: 'active',
      joinedAt: serverTimestamp(),
      addedBy: invite.addedBy || null,
    };

    const nextUsers = {
      ...(targetData?.users || {}),
      [user.uid]: memberPayload,
    };
    const nextInvites = {
      ...(targetData?.invites || {}),
      [normalizedEmail]: {
        ...invite,
        status: 'accepted',
        acceptedBy: user.uid,
        acceptedAt: serverTimestamp(),
      },
    };

    transaction.update(targetShopRef, {
      users: nextUsers,
      invites: nextInvites,
      memberUids: addUnique(targetData?.memberUids, user.uid),
      invitedEmails: removeValue(targetData?.invitedEmails, normalizedEmail),
      updatedAt: serverTimestamp(),
    });

    return {
      status: 'approved',
      shopId: resolvedTargetShopId,
      shopName,
      role: 'staff',
      membership: memberPayload,
    };
  });
}
