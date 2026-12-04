#!/usr/bin/env node
/**
 * Admin CLI to inspect and maintain Cellventory shop subscriptions in Firestore.
 *
 * Prerequisites:
 *   npm install --no-save firebase-admin   (or install globally / in a tools dir)
 *   export GOOGLE_APPLICATION_CREDENTIALS="/path/to/serviceAccountKey.json"
 *
 * Usage:
 *   node scripts/manage-subscription.js status <shopId>
 *   node scripts/manage-subscription.js activate <shopId> --plan monthly|annual [--seats 2] [--note "UPI Ref"]
 *   node scripts/manage-subscription.js extend <shopId> --days 14
 *   node scripts/manage-subscription.js seed-trials [--days 14] [--seats 1]
 *   node scripts/manage-subscription.js list-expiring [--days 7]
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

function getFirestoreAdmin() {
  let admin;
  try {
    admin = require('firebase-admin');
  } catch (err) {
    console.error('Missing dependency: run `npm install --no-save firebase-admin` first.');
    process.exit(1);
  }

  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
    });
  }
  return { admin, db: admin.firestore() };
}

function toDateStr(ts) {
  if (!ts) return 'N/A';
  const date = typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
  return Number.isNaN(date.getTime()) ? 'N/A' : date.toISOString();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const [command, shopId] = args._;

  if (!command) {
    console.log('Usage: node scripts/manage-subscription.js <status|activate|extend|seed-trials|list-expiring> [shopId] [options]');
    process.exit(1);
  }

  const { admin, db } = getFirestoreAdmin();
  const { Timestamp, FieldValue } = admin.firestore;

  if (command === 'status') {
    if (!shopId) throw new Error('shopId is required for status');
    const snap = await db.collection('shops').doc(shopId).get();
    if (!snap.exists) throw new Error(`Shop ${shopId} not found`);
    const data = snap.data();
    console.log(JSON.stringify({
      shopId,
      name: data.name,
      status: data.status,
      ownerEmail: data.ownerEmail,
      subscription: data.subscription || null,
      activeMembers: Object.values(data.users || {}).filter((u) => u.status === 'active').length,
      pendingInvites: Object.values(data.invites || {}).filter((i) => i.status === 'pending').length,
    }, null, 2));
    return;
  }

  if (command === 'activate') {
    if (!shopId) throw new Error('shopId is required for activate');
    const plan = args.plan === 'annual' ? 'annual' : 'monthly';
    const durationDays = plan === 'annual' ? 365 : 30;
    const seats = Number.isFinite(Number(args.seats)) ? Math.max(0, Math.floor(Number(args.seats))) : 2;
    const nowMs = Date.now();
    const startTs = Timestamp.fromMillis(nowMs);
    const endTs = Timestamp.fromMillis(nowMs + durationDays * DAY_MS);

    await db.collection('shops').doc(shopId).set(
      {
        status: 'approved',
        subscription: {
          plan,
          status: 'active',
          currentPeriodStart: startTs,
          currentPeriodEnd: endTs,
          maxStaffSeats: seats,
          ...(args.note ? { notes: String(args.note) } : {}),
          updatedAt: FieldValue.serverTimestamp(),
        },
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    console.log(`Activated ${plan} plan for shop ${shopId} (${seats} staff seats) until ${toDateStr(endTs)}`);
    return;
  }

  if (command === 'extend') {
    if (!shopId) throw new Error('shopId is required for extend');
    const days = Number(args.days || 14);
    const snap = await db.collection('shops').doc(shopId).get();
    if (!snap.exists) throw new Error(`Shop ${shopId} not found`);
    const sub = snap.data()?.subscription || {};
    const isTrial = sub.status === 'trialing' || sub.plan === 'trial';
    const field = isTrial ? 'trialEndsAt' : 'currentPeriodEnd';
    const currentMs = sub[field]?.toMillis ? sub[field].toMillis() : Date.now();
    const baseMs = Math.max(Date.now(), currentMs);
    const nextEnd = Timestamp.fromMillis(baseMs + days * DAY_MS);

    await db.collection('shops').doc(shopId).update({
      [`subscription.${field}`]: nextEnd,
      'subscription.status': isTrial ? 'trialing' : 'active',
      'subscription.updatedAt': FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    console.log(`Extended ${field} for shop ${shopId} by ${days} days to ${toDateStr(nextEnd)}`);
    return;
  }

  if (command === 'seed-trials') {
    const days = Number(args.days || 14);
    const seats = Number.isFinite(Number(args.seats)) ? Math.max(0, Math.floor(Number(args.seats))) : 1;
    const snap = await db.collection('shops').where('status', '==', 'approved').get();
    const nowMs = Date.now();
    let updated = 0;

    for (const docSnap of snap.docs) {
      if (!docSnap.data().subscription) {
        await docSnap.ref.update({
          subscription: {
            plan: 'trial',
            status: 'trialing',
            trialStartsAt: Timestamp.fromMillis(nowMs),
            trialEndsAt: Timestamp.fromMillis(nowMs + days * DAY_MS),
            currentPeriodStart: null,
            currentPeriodEnd: null,
            maxStaffSeats: seats,
            updatedAt: FieldValue.serverTimestamp(),
          },
          updatedAt: FieldValue.serverTimestamp(),
        });
        updated += 1;
      }
    }
    console.log(`Seeded ${days}-day trial on ${updated} approved shop(s).`);
    return;
  }

  if (command === 'list-expiring') {
    const days = Number(args.days || 7);
    const cutoffMs = Date.now() + days * DAY_MS;
    const snap = await db.collection('shops').where('status', '==', 'approved').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data();
      const sub = data.subscription;
      if (!sub) {
        console.log(`[NO SUBSCRIPTION] ${docSnap.id} (${data.name})`);
        continue;
      }
      const endTs = sub.status === 'trialing' ? sub.trialEndsAt : sub.currentPeriodEnd;
      const endMs = endTs?.toMillis ? endTs.toMillis() : null;
      if (endMs && endMs <= cutoffMs) {
        console.log(`[${sub.status.toUpperCase()} - ${sub.plan}] ${docSnap.id} (${data.name}) -> ${toDateStr(endTs)}`);
      }
    }
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
