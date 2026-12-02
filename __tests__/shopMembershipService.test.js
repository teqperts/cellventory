import {
  getDoc,
  runTransaction,
  setDoc,
} from 'firebase/firestore';

import {
  grantShopAccessByEmail,
  normalizeInviteEmail,
  resolveUserShopAccess,
  revokeShopMember,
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

  it('writes normalized email grant to shopInvites', async () => {
    getDoc.mockResolvedValueOnce({ exists: () => false });

    const grant = await grantShopAccessByEmail({
      shopId: 'owner-uid',
      shopName: 'Owner Shop',
      email: '  NewStaff@Gmail.com ',
      ownerUid: 'owner-uid',
    });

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

  it('prevents owner from revoking themselves', async () => {
    await expect(
      revokeShopMember({ shopId: 'owner-uid', targetUid: 'owner-uid', ownerUid: 'owner-uid' })
    ).rejects.toThrow('The shop owner cannot be removed.');
  });
});
