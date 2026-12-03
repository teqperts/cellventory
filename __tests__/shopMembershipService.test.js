import {
  getDoc,
  runTransaction,
  setDoc,
} from 'firebase/firestore';

import {
  checkPendingShopInvite,
  declineShopInvite,
  grantShopAccessByEmail,
  normalizeInviteEmail,
  resolveUserShopAccess,
  revokeShopMember,
  switchShopViaInvite,
} from '../services/ShopMembershipService';
import { getRegistrationRequestStatus } from '../services/RegistrationService';

jest.mock('../config/firebase', () => ({
  firestore: { name: 'mock-firestore' },
  auth: {},
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  setDoc: jest.fn().mockResolvedValue(undefined),
  deleteDoc: jest.fn().mockResolvedValue(undefined),
  runTransaction: jest.fn(),
  serverTimestamp: jest.fn(() => 'SERVER_TIMESTAMP'),
}));

jest.mock('../services/RegistrationService', () => ({
  isGoogleAuthUser: jest.fn((u) => Boolean(u?.uid)),
  getRegistrationRequestStatus: jest.fn(),
}));

jest.mock('../services/AuthSessionService', () => ({
  evaluateOfflineGrace: jest.fn(),
  getVerifiedSessionRecord: jest.fn(),
}));

describe('ShopMembershipService', () => {
  const staffUser = {
    uid: 'staff-uid',
    email: 'Staff.User@Gmail.com',
    displayName: 'Staff User',
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes invite emails to lowercase trimmed strings', () => {
    expect(normalizeInviteEmail('  Staff.User@Gmail.COM  ')).toBe('staff.user@gmail.com');
  });

  it('returns active membership when userMemberships/{uid} is active', async () => {
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'shop-123',
        shopName: 'Teqperts Mobile',
        role: 'staff',
        status: 'active',
      }),
    });

    const result = await resolveUserShopAccess(staffUser);
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'shop-123',
      shopName: 'Teqperts Mobile',
      role: 'staff',
    });
  });

  it('returns revoked when userMemberships/{uid} has status revoked', async () => {
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'shop-123',
        status: 'revoked',
      }),
    });

    const result = await resolveUserShopAccess(staffUser);
    expect(result.status).toBe('revoked');
  });

  it('automatically claims a pending email grant on Google sign-in as staff', async () => {
    getDoc.mockResolvedValueOnce({ exists: () => false });

    const mockTx = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ exists: () => false }) // userMemberships/{uid}
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            shopId: 'owner-uid',
            shopName: 'Teqperts Mobile',
            email: 'staff.user@gmail.com',
            status: 'pending',
            addedBy: 'owner-uid',
          }),
        }),
      set: jest.fn(),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

    const result = await resolveUserShopAccess(staffUser);
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'owner-uid',
      shopName: 'Teqperts Mobile',
      role: 'staff',
    });
    expect(mockTx.update).toHaveBeenCalled();
    expect(mockTx.set).toHaveBeenCalledTimes(2);
  });

  it('bootstraps an approved registration request as shop owner', async () => {
    getDoc.mockResolvedValueOnce({ exists: () => false });
    getRegistrationRequestStatus.mockResolvedValueOnce({
      status: 'approved',
      request: { shopName: 'Owner Shop', ownerName: 'Owner' },
    });

    const ownerUser = { ...staffUser, uid: 'owner-uid', email: 'owner@gmail.com' };
    const mockTx = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ exists: () => false }) // userMemberships/{uid}
        .mockResolvedValueOnce({ exists: () => false }), // shopInvites/{email}
      set: jest.fn(),
      update: jest.fn(),
    };
    const bootstrapTx = {
      get: jest
        .fn()
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({ exists: () => false }),
      set: jest.fn(),
    };
    runTransaction
      .mockImplementationOnce(async (_db, fn) => fn(mockTx))
      .mockImplementationOnce(async (_db, fn) => fn(bootstrapTx));

    const result = await resolveUserShopAccess(ownerUser);
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'owner-uid',
      shopName: 'Owner Shop',
      role: 'owner',
    });
    expect(bootstrapTx.set).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid email when granting shop access', async () => {
    await expect(
      grantShopAccessByEmail({
        shopId: 'owner-uid',
        shopName: 'Owner Shop',
        email: 'not-an-email',
        ownerUid: 'owner-uid',
      })
    ).rejects.toThrow('Enter a valid Google email address.');
  });

  it('writes normalized email grant to shopInvites without pre-reading invite doc', async () => {
    const grant = await grantShopAccessByEmail({
      shopId: 'owner-uid',
      shopName: 'Owner Shop',
      email: '  NewStaff@Gmail.com ',
      ownerUid: 'owner-uid',
    });

    expect(getDoc).not.toHaveBeenCalled();
    expect(grant.email).toBe('newstaff@gmail.com');
    expect(setDoc).toHaveBeenCalledWith(
      { path: 'shopInvites/newstaff@gmail.com' },
      expect.objectContaining({
        shopId: 'owner-uid',
        email: 'newstaff@gmail.com',
        role: 'staff',
        status: 'pending',
      })
    );
  });

  it('maps permission-denied on setDoc to invite-conflict when caller is active shop owner', async () => {
    setDoc.mockRejectedValueOnce({ code: 'permission-denied' });
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'owner-uid',
        role: 'owner',
        status: 'active',
      }),
    });

    await expect(
      grantShopAccessByEmail({
        shopId: 'owner-uid',
        shopName: 'Owner Shop',
        email: 'taken@gmail.com',
        ownerUid: 'owner-uid',
      })
    ).rejects.toMatchObject({
      code: 'membership/invite-conflict',
      message: 'This email already has a pending access grant for another shop.',
    });
  });

  it('maps permission-denied on setDoc to owner-required when caller is not active shop owner', async () => {
    setDoc.mockRejectedValueOnce({ code: 'firestore/permission-denied' });
    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'owner-uid',
        role: 'staff',
        status: 'active',
      }),
    });

    await expect(
      grantShopAccessByEmail({
        shopId: 'owner-uid',
        shopName: 'Owner Shop',
        email: 'newstaff@gmail.com',
        ownerUid: 'staff-uid',
      })
    ).rejects.toMatchObject({
      code: 'membership/owner-required',
      message: 'Only the shop owner can grant access.',
    });
  });

  it('prevents owner from revoking themselves', async () => {
    await expect(
      revokeShopMember({ shopId: 'owner-uid', targetUid: 'owner-uid', ownerUid: 'owner-uid' })
    ).rejects.toThrow('The shop owner cannot be removed.');
  });

  it('detects a pending invite to a different shop for an active user', async () => {
    const user = {
      uid: 'owner-a',
      email: 'OwnerA@gmail.com',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    };

    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'shop-b',
        shopName: 'Shop B',
        status: 'pending',
        addedBy: 'owner-b',
      }),
    });

    const invite = await checkPendingShopInvite(user, 'owner-a');
    expect(invite).toEqual({
      id: 'ownera@gmail.com',
      shopId: 'shop-b',
      shopName: 'Shop B',
      email: 'ownera@gmail.com',
      addedBy: 'owner-b',
    });
  });

  it('ignores pending invite if it is for the current shop', async () => {
    const user = {
      uid: 'owner-a',
      email: 'ownera@gmail.com',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    };

    getDoc.mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        shopId: 'owner-a',
        shopName: 'Shop A',
        status: 'pending',
      }),
    });

    const invite = await checkPendingShopInvite(user, 'owner-a');
    expect(invite).toBeNull();
  });

  it('marks a pending invite as declined in Firestore', async () => {
    const user = {
      uid: 'owner-a',
      email: 'ownera@gmail.com',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    };

    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ shopId: 'shop-b', status: 'pending' }),
      }),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

    await declineShopInvite(user);
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shopInvites/ownera@gmail.com' },
      expect.objectContaining({
        status: 'declined',
        declinedBy: 'owner-a',
      })
    );
  });

  it('switches an existing user membership via pending invite in a transaction', async () => {
    const user = {
      uid: 'owner-a',
      email: 'ownera@gmail.com',
      emailVerified: true,
      displayName: 'Owner A',
      providerData: [{ providerId: 'google.com' }],
    };

    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          shopId: 'shop-b',
          shopName: 'Shop B',
          status: 'pending',
          addedBy: 'owner-b',
        }),
      }),
      update: jest.fn(),
      set: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

    const result = await switchShopViaInvite(user, 'shop-b');
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'shop-b',
      shopName: 'Shop B',
      role: 'staff',
    });
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shopInvites/ownera@gmail.com' },
      expect.objectContaining({ status: 'accepted', acceptedBy: 'owner-a' })
    );
    expect(mockTx.set).toHaveBeenCalledWith(
      { path: 'shops/shop-b/members/owner-a' },
      expect.objectContaining({ role: 'staff', status: 'active' }),
      { merge: true }
    );
    expect(mockTx.set).toHaveBeenCalledWith(
      { path: 'userMemberships/owner-a' },
      expect.objectContaining({ shopId: 'shop-b', role: 'staff', status: 'active' })
    );
  });
});
