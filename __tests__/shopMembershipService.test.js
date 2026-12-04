import {
  getDocs,
  runTransaction,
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
import { evaluateOfflineGrace, getVerifiedSessionRecord } from '../services/AuthSessionService';

jest.mock('../config/firebase', () => ({
  firestore: { name: 'mock-firestore' },
  auth: {},
}));

jest.mock('firebase/firestore', () => ({
  collection: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  doc: jest.fn((...parts) => ({ path: parts.slice(1).join('/') })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn((...args) => ({ args })),
  where: jest.fn((...args) => ({ args })),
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

function makeQuerySnap(docs = []) {
  return {
    empty: docs.length === 0,
    docs: docs.map((d) => ({
      id: d.id,
      data: () => d.data,
    })),
  };
}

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

  it('returns active membership when shops/{shopId}.users[uid] is active', async () => {
    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'shop-123',
          data: {
            name: 'Teqperts Mobile',
            status: 'approved',
            memberUids: ['staff-uid'],
            users: {
              'staff-uid': { role: 'staff', status: 'active' },
            },
            subscription: {
              plan: 'trial',
              status: 'trialing',
              trialEndsAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
              maxStaffSeats: 1,
            },
          },
        },
      ])
    );

    const result = await resolveUserShopAccess(staffUser);
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'shop-123',
      shopName: 'Teqperts Mobile',
      role: 'staff',
    });
  });

  it('returns revoked when shops/{shopId}.users[uid] has status revoked', async () => {
    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'shop-123',
          data: {
            name: 'Teqperts Mobile',
            status: 'approved',
            memberUids: ['staff-uid'],
            users: {
              'staff-uid': { role: 'staff', status: 'revoked' },
            },
          },
        },
      ])
    );

    const result = await resolveUserShopAccess(staffUser);
    expect(result.status).toBe('revoked');
  });

  it('returns subscription-expired when the shop subscription has expired', async () => {
    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'shop-123',
          data: {
            name: 'Teqperts Mobile',
            status: 'approved',
            memberUids: ['staff-uid'],
            users: {
              'staff-uid': { role: 'staff', status: 'active' },
            },
            subscription: {
              plan: 'trial',
              status: 'trialing',
              trialEndsAt: Date.now() - 1000,
              maxStaffSeats: 1,
            },
          },
        },
      ])
    );

    const result = await resolveUserShopAccess(staffUser);
    expect(result.status).toBe('subscription-expired');
  });

  it('automatically claims a pending email grant on Google sign-in as staff without creating shops/{uid}', async () => {
    getDocs
      .mockResolvedValueOnce(makeQuerySnap([])) // memberUids query
      .mockResolvedValueOnce(
        makeQuerySnap([
          {
            id: 'owner-uid',
            data: {
              name: 'Teqperts Mobile',
              status: 'approved',
              memberUids: ['owner-uid'],
              invitedEmails: ['staff.user@gmail.com'],
              users: {},
              invites: {
                'staff.user@gmail.com': {
                  email: 'staff.user@gmail.com',
                  status: 'pending',
                  addedBy: 'owner-uid',
                },
              },
            },
          },
        ])
      );

    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        id: 'owner-uid',
        data: () => ({
          name: 'Teqperts Mobile',
          status: 'approved',
          memberUids: ['owner-uid'],
          invitedEmails: ['staff.user@gmail.com'],
          users: {},
          invites: {
            'staff.user@gmail.com': {
              email: 'staff.user@gmail.com',
              status: 'pending',
              addedBy: 'owner-uid',
            },
          },
        }),
      }),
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
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shops/owner-uid' },
      expect.objectContaining({
        memberUids: ['owner-uid', 'staff-uid'],
        invitedEmails: [],
      })
    );
    expect(getRegistrationRequestStatus).not.toHaveBeenCalled();
  });

  it('bootstraps an approved registration request as shop owner inside shops/{uid}', async () => {
    getDocs
      .mockResolvedValueOnce(makeQuerySnap([])) // memberUids query
      .mockResolvedValueOnce(makeQuerySnap([])); // invitedEmails query
    getRegistrationRequestStatus.mockResolvedValueOnce({
      status: 'approved',
      request: { name: 'Owner Shop', ownerName: 'Owner', status: 'approved' },
    });

    const ownerUser = { ...staffUser, uid: 'owner-uid', email: 'owner@gmail.com' };
    const bootstrapTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          name: 'Owner Shop',
          status: 'approved',
          memberUids: [],
          users: {},
        }),
      }),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(bootstrapTx));

    const result = await resolveUserShopAccess(ownerUser);
    expect(result).toMatchObject({
      status: 'approved',
      shopId: 'owner-uid',
      shopName: 'Owner Shop',
      role: 'owner',
    });
    expect(bootstrapTx.update).toHaveBeenCalledWith(
      { path: 'shops/owner-uid' },
      expect.objectContaining({
        memberUids: ['owner-uid'],
      })
    );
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

  it('writes normalized email grant into shops/{shopId}.invites and invitedEmails', async () => {
    getDocs.mockResolvedValueOnce(makeQuerySnap([]));
    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          users: { 'owner-uid': { role: 'owner', status: 'active' } },
          invites: {},
          invitedEmails: [],
        }),
      }),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

    const grant = await grantShopAccessByEmail({
      shopId: 'owner-uid',
      shopName: 'Owner Shop',
      email: '  NewStaff@Gmail.com ',
      ownerUid: 'owner-uid',
    });

    expect(grant.email).toBe('newstaff@gmail.com');
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shops/owner-uid' },
      expect.objectContaining({
        invitedEmails: ['newstaff@gmail.com'],
        invites: expect.objectContaining({
          'newstaff@gmail.com': expect.objectContaining({
            email: 'newstaff@gmail.com',
            role: 'staff',
            status: 'pending',
          }),
        }),
      })
    );
  });

  it('rejects grant when email already has a pending invite for another shop', async () => {
    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'other-shop',
          data: {
            status: 'approved',
            invites: { 'taken@gmail.com': { status: 'pending' } },
          },
        },
      ])
    );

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

  it('rejects grant with owner-required when caller is not active shop owner', async () => {
    getDocs.mockResolvedValueOnce(makeQuerySnap([]));
    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          users: { 'staff-uid': { role: 'staff', status: 'active' } },
        }),
      }),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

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

    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'shop-b',
          data: {
            name: 'Shop B',
            status: 'approved',
            invites: {
              'ownera@gmail.com': { status: 'pending', addedBy: 'owner-b' },
            },
          },
        },
      ])
    );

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

    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'owner-a',
          data: {
            name: 'Shop A',
            status: 'approved',
            invites: {
              'ownera@gmail.com': { status: 'pending' },
            },
          },
        },
      ])
    );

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

    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'shop-b',
          data: {
            status: 'approved',
            invites: { 'ownera@gmail.com': { status: 'pending' } },
          },
        },
      ])
    );

    const mockTx = {
      get: jest.fn().mockResolvedValueOnce({
        exists: () => true,
        data: () => ({
          status: 'approved',
          invitedEmails: ['ownera@gmail.com'],
          invites: { 'ownera@gmail.com': { status: 'pending' } },
        }),
      }),
      update: jest.fn(),
    };
    runTransaction.mockImplementationOnce(async (_db, fn) => fn(mockTx));

    await declineShopInvite(user);
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shops/shop-b' },
      expect.objectContaining({
        invitedEmails: [],
        invites: expect.objectContaining({
          'ownera@gmail.com': expect.objectContaining({
            status: 'declined',
            declinedBy: 'owner-a',
          }),
        }),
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

    getDocs.mockResolvedValueOnce(
      makeQuerySnap([
        {
          id: 'owner-a',
          data: {
            name: 'Shop A',
            status: 'approved',
            memberUids: ['owner-a'],
            users: { 'owner-a': { role: 'owner', status: 'active' } },
          },
        },
      ])
    );

    const mockTx = {
      get: jest
        .fn()
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            name: 'Shop B',
            status: 'approved',
            memberUids: ['owner-b'],
            invitedEmails: ['ownera@gmail.com'],
            users: {},
            invites: {
              'ownera@gmail.com': { status: 'pending', addedBy: 'owner-b' },
            },
          }),
        })
        .mockResolvedValueOnce({
          exists: () => true,
          data: () => ({
            memberUids: ['owner-a'],
          }),
        }),
      update: jest.fn(),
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
      { path: 'shops/owner-a' },
      expect.objectContaining({ memberUids: [] })
    );
    expect(mockTx.update).toHaveBeenCalledWith(
      { path: 'shops/shop-b' },
      expect.objectContaining({
        memberUids: ['owner-b', 'owner-a'],
        invitedEmails: [],
      })
    );
  });

  it('falls back to offline grace when Firestore throws resource-exhausted', async () => {
    const user = {
      uid: 'owner-a',
      email: 'ownera@gmail.com',
      emailVerified: true,
      providerData: [{ providerId: 'google.com' }],
    };
    getDocs.mockRejectedValueOnce({ code: 'resource-exhausted' });
    getVerifiedSessionRecord.mockResolvedValueOnce({
      registrationApproved: true,
      shopId: 'owner-a',
      shopName: 'Shop A',
      role: 'owner',
    });
    evaluateOfflineGrace.mockResolvedValueOnce({ allowed: true, remainingMs: 1800000 });

    const result = await resolveUserShopAccess(user, 1000);
    expect(result).toEqual({
      status: 'approved',
      offline: true,
      remainingMs: 1800000,
      shopId: 'owner-a',
      shopName: 'Shop A',
      role: 'owner',
    });
  });
});
