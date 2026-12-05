import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as SplashScreen from 'expo-splash-screen';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Image, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { auth } from './config/firebase';
import ShopInviteModal from './components/ShopInviteModal';
import { colors } from './constants/theme';
import { AppUpdateProvider } from './context/AppUpdateContext';
import { ShopProvider } from './context/ShopContext';
import { getDatabase, setCurrentActor } from './database/Helper';
import TabNavigator from './navigation/TabNavigator';
import AccessRequestScreen from './screens/AccessRequestScreen';
import CustomerDetailsScreen from './screens/CustomerDetailsScreen';
import EnquiriesWrapped from './screens/wrapped/EnquiriesWrapped';
import ItemDetailsScreen from './screens/ItemDetailsScreen';
import KeyAccessScreen from './screens/KeyAccessScreen';
import RegistrationStatusScreen from './screens/RegistrationStatusScreen';
import ReportsScreen from './screens/ReportsScreen';
import {
  clearVerifiedSession,
  DEFAULT_SESSION_CHECK_INTERVAL_MS,
  getVerifiedSessionRecord,
  verifyActiveSession,
} from './services/AuthSessionService';
import {
  checkAndRunHourlyAutoBackup,
  DEFAULT_AUTO_BACKUP_CHECK_INTERVAL_MS,
} from './services/BackupService';
import { isGoogleAuthUser } from './services/RegistrationService';
import {
  checkPendingShopInvite,
  declineShopInvite,
  resolveUserShopAccess,
} from './services/ShopMembershipService';
import { acceptShopInviteWithBackup } from './services/ShopSwitchService';
import { startShopSync, stopShopSync, syncForegroundIfDue, syncNow } from './services/SyncService';

const Stack = createNativeStackNavigator();
const FOREGROUND_REFRESH_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

SplashScreen.preventAutoHideAsync().catch(() => {});

function getRevocationAlertMessage(code) {
  switch (code) {
    case 'auth/user-disabled':
      return 'This store login has been disabled by the administrator. You have been signed out.';
    case 'auth/offline-grace-expired':
      return 'Offline usage limit (1 hour) reached. Please connect to the internet to verify your account access.';
    case 'auth/clock-tampered':
      return 'Device date/time mismatch detected. Please enable automatic network time, connect to the internet, and sign in again.';
    case 'auth/offline-unverified':
      return 'An internet connection is required to verify your store subscription. Please connect and sign in again.';
    case 'auth/device-already-bound':
      return 'This store account is registered to another device. Contact support to move the login.';
    case 'auth/device-binding-reset':
      return 'This device registration was reset. Contact support to register this device.';
    case 'auth/device-binding-failed':
    case 'auth/device-binding-storage-unavailable':
      return 'Unable to verify this device. Connect to the internet and try again, or contact support.';
    case 'auth/device-unverified-offline':
      return 'Connect to the internet to register this device before using the app offline.';
    case 'auth/registration-unverified':
    case 'auth/registration-required':
      return 'An internet connection is required to verify shop approval before using the app.';
    case 'auth/subscription-expired':
      return 'Your shop subscription has expired. Please renew your plan to continue using Cellventory.';
    default:
      return 'Your store session is no longer valid. Please sign in again.';
  }
}

function getGateErrorMessage(error) {
  if (String(error?.code || '').startsWith('registration/')) {
    return error.message;
  }
  if (String(error?.code || '').startsWith('auth/')) {
    return getRevocationAlertMessage(error.code);
  }
  return 'Unable to verify your shop access. Check your internet connection and try again.';
}

export default function App() {
  const [user, setUser] = useState(null);
  const [gate, setGate] = useState({ status: 'signed-out' });
  const [loaded, setLoaded] = useState(false);
  const [syncState, setSyncState] = useState({ status: 'idle', lastSyncedAt: null });
  const [remoteDataVersion, setRemoteDataVersion] = useState(0);
  const [pendingInvite, setPendingInvite] = useState(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteProgress, setInviteProgress] = useState('');
  const [inviteError, setInviteError] = useState('');
  const activeUidRef = useRef(null);
  const authStateVersionRef = useRef(0);
  const lastForegroundRefreshAtRef = useRef(0);

  const runSessionVerification = useCallback(
    (forceDeviceCheck = false, shopMeta = {}) => {
      return verifyActiveSession(auth, {
        onRevoked: (code) => {
          Alert.alert('Session Ended', getRevocationAlertMessage(code));
        },
        forceDeviceCheck,
        registrationApproved: true,
        shopId: shopMeta.shopId || gate.shopId || null,
        shopName: shopMeta.shopName || gate.shopName || null,
        role: shopMeta.role || gate.role || null,
        subscriptionExpiresAtMs:
          shopMeta.subscriptionExpiresAtMs ?? gate.subscription?.expiresAtMs ?? null,
      });
    },
    [gate.shopId, gate.shopName, gate.role, gate.subscription]
  );

  const refreshAuthGate = useCallback(async (firebaseUser = auth.currentUser, { forceRefresh = false } = {}) => {
    if (!firebaseUser) return false;
    const currentVersion = ++authStateVersionRef.current;
    activeUidRef.current = firebaseUser.uid;

    if (!isGoogleAuthUser(firebaseUser)) {
      stopShopSync();
      setCurrentActor('local');
      setUser(null);
      setGate({ status: 'signed-out' });
      setLoaded(true);
      await signOut(auth).catch((error) => {
        console.warn('Unable to sign out a non-Google account:', error?.message || error);
      });
      return false;
    }

    try {
      let access = null;
      let usedCachedAccess = false;
      if (!forceRefresh) {
        const cached = await getVerifiedSessionRecord(firebaseUser.uid);
        const nowMs = Date.now();
        const withinDailyWindow =
          cached?.registrationApproved === true &&
          Boolean(cached.shopId) &&
          Number.isFinite(cached.lastVerifiedAt) &&
          nowMs - cached.lastVerifiedAt < FOREGROUND_REFRESH_COOLDOWN_MS &&
          (!Number.isFinite(cached.subscriptionExpiresAtMs) || nowMs <= cached.subscriptionExpiresAtMs);
        if (withinDailyWindow) {
          usedCachedAccess = true;
          access = {
            status: 'approved',
            shopId: cached.shopId,
            shopName: cached.shopName || 'Cellventory Store',
            role: cached.role || 'owner',
            subscription: Number.isFinite(cached.subscriptionExpiresAtMs)
              ? { isActive: true, expiresAtMs: cached.subscriptionExpiresAtMs }
              : null,
          };
        }
      }

      if (!access) {
        access = await resolveUserShopAccess(firebaseUser);
      }
      if (currentVersion !== authStateVersionRef.current) return false;

      if (access.status !== 'approved') {
        stopShopSync();
        setCurrentActor('local');
        setPendingInvite(null);
        setUser(null);
        setGate({ ...access, user: firebaseUser });
        setLoaded(true);
        return false;
      }

      const verification = await runSessionVerification(forceRefresh, {
        shopId: access.shopId,
        shopName: access.shopName,
        role: access.role,
        subscriptionExpiresAtMs: access.subscription?.expiresAtMs ?? null,
      });
      if (currentVersion !== authStateVersionRef.current) return false;

      const sessionAllowed =
        auth.currentUser?.uid === firebaseUser.uid &&
        ['valid', 'offline-grace'].includes(verification.status);

      if (sessionAllowed) {
        lastForegroundRefreshAtRef.current = Date.now();
        setCurrentActor(firebaseUser.email || firebaseUser.uid);
        startShopSync({
          shopId: access.shopId,
          onRemoteUpdate: () => setRemoteDataVersion((prev) => prev + 1),
          onStatusChange: (next) =>
            setSyncState({ status: next.status, lastSyncedAt: next.lastSyncedAt }),
        }).catch((err) => console.warn('Shop sync start warning:', err?.message || err));
      } else {
        stopShopSync();
        setCurrentActor('local');
      }

      setUser(sessionAllowed ? firebaseUser : null);
      setGate(
        sessionAllowed
          ? {
              status: 'approved',
              user: firebaseUser,
              shopId: access.shopId,
              shopName: access.shopName,
              role: access.role,
              request: access.request,
              subscription: access.subscription || null,
            }
          : {
              status: 'error',
              user: firebaseUser,
              errorMessage: getRevocationAlertMessage(verification.code),
            }
      );
      setLoaded(true);

      if (sessionAllowed && verification.status === 'valid') {
        checkAndRunHourlyAutoBackup(access.shopId).catch((error) =>
          console.warn('Auto backup check error:', error?.message || error)
        );
        if (!usedCachedAccess) {
          checkPendingShopInvite(firebaseUser, access.shopId)
            .then((invite) => {
              if (currentVersion === authStateVersionRef.current) {
                setPendingInvite(invite);
              }
            })
            .catch((error) => console.warn('Pending invite check error:', error?.message || error));
        }
      } else {
        setPendingInvite(null);
      }
      return sessionAllowed;
    } catch (error) {
      if (currentVersion !== authStateVersionRef.current) return false;
      stopShopSync();
      setUser(null);
      setGate({
        status: 'error',
        user: firebaseUser,
        errorMessage: getGateErrorMessage(error),
      });
      setLoaded(true);
      console.warn('Shop access verification failed:', error?.message || error);
      return false;
    }
  }, [runSessionVerification]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
    } catch (error) {
      console.error('Sign-out failed:', error?.message || error);
      Alert.alert('Sign-out failed', 'Please try again.');
    }
  }, []);

  const handleAcceptInvite = useCallback(async () => {
    if (!pendingInvite || !auth.currentUser || inviteBusy) return;
    setInviteBusy(true);
    setInviteError('');
    setInviteProgress('');
    try {
      await acceptShopInviteWithBackup({
        user: auth.currentUser,
        currentShopId: gate.shopId,
        invite: pendingInvite,
        onProgress: setInviteProgress,
      });
      setPendingInvite(null);
      setRemoteDataVersion((prev) => prev + 1);
      await refreshAuthGate(auth.currentUser, { forceRefresh: true });
    } catch (error) {
      setInviteError(
        error?.message || 'Backup failed. Your current shop data was not changed.'
      );
    } finally {
      setInviteBusy(false);
      setInviteProgress('');
    }
  }, [pendingInvite, inviteBusy, gate.shopId, refreshAuthGate]);

  const handleDeclineInvite = useCallback(async () => {
    if (!pendingInvite || !auth.currentUser || inviteBusy) return;
    setInviteBusy(true);
    setInviteError('');
    try {
      await declineShopInvite(auth.currentUser);
      setPendingInvite(null);
    } catch (error) {
      setInviteError(error?.message || 'Unable to decline invitation right now.');
    } finally {
      setInviteBusy(false);
    }
  }, [pendingInvite, inviteBusy]);

  useEffect(() => {
    getDatabase().catch((error) => console.error('DB Init Error:', error));

    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        refreshAuthGate(firebaseUser);
        return;
      }

      authStateVersionRef.current += 1;
      lastForegroundRefreshAtRef.current = 0;
      stopShopSync();
      setCurrentActor('local');
      setSyncState({ status: 'idle', lastSyncedAt: null });
      setPendingInvite(null);
      setInviteError('');
      setUser(null);
      setGate({ status: 'signed-out' });
      setLoaded(true);
      if (activeUidRef.current) {
        const previousUid = activeUidRef.current;
        activeUidRef.current = null;
        clearVerifiedSession(previousUid).catch(() => {});
      }
    });

    return unsubscribe;
  }, [refreshAuthGate]);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' || !auth.currentUser) return;
      if (user) {
        syncForegroundIfDue().catch(() => {});
      }
      const elapsed = Date.now() - lastForegroundRefreshAtRef.current;
      if (user && elapsed < FOREGROUND_REFRESH_COOLDOWN_MS) {
        return;
      }
      refreshAuthGate(auth.currentUser);
    });
    return () => appStateSubscription.remove();
  }, [refreshAuthGate, user]);

  useEffect(() => {
    if (!user) return undefined;

    const sessionTimer = setInterval(() => {
      if (AppState.currentState === 'active') {
        runSessionVerification();
      }
    }, DEFAULT_SESSION_CHECK_INTERVAL_MS);

    const registrationTimer = setInterval(() => {
      if (AppState.currentState === 'active' && auth.currentUser) {
        refreshAuthGate(auth.currentUser);
      }
    }, DEFAULT_AUTO_BACKUP_CHECK_INTERVAL_MS);

    return () => {
      clearInterval(sessionTimer);
      clearInterval(registrationTimer);
    };
  }, [user, runSessionVerification, refreshAuthGate]);

  if (!loaded) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <Image
          source={require('./assets/splash.png')}
          style={{ width: '100%', height: '100%' }}
          resizeMode="cover"
        />
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: '62%',
            alignItems: 'center',
          }}
        >
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </View>
    );
  }

  let content = <KeyAccessScreen />;
  if (user) {
    content = (
      <NavigationContainer>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="MainTabs" component={TabNavigator} options={{ animation: 'fade' }} />
          <Stack.Screen name="ItemDetailsScreen" component={ItemDetailsScreen} />
          <Stack.Screen name="CustomerDetailsScreen" component={CustomerDetailsScreen} />
          <Stack.Screen name="CustomerDetails" component={CustomerDetailsScreen} />
          <Stack.Screen name="EnquiriesScreen" component={EnquiriesWrapped} />
          <Stack.Screen name="ReportsScreen" component={ReportsScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    );
  } else if (gate.status === 'not-requested') {
    content = (
      <AccessRequestScreen
        user={gate.user}
        onSubmitted={() => refreshAuthGate(auth.currentUser, { forceRefresh: true })}
        onSignOut={handleSignOut}
      />
    );
  } else if (
    ['pending', 'rejected', 'revoked', 'subscription-expired', 'error'].includes(gate.status)
  ) {
    content = (
      <RegistrationStatusScreen
        email={gate.user?.email}
        status={gate.status}
        shopName={gate.shopName}
        role={gate.role}
        subscription={gate.subscription}
        errorMessage={gate.errorMessage}
        onRefresh={() => refreshAuthGate(auth.currentUser, { forceRefresh: true })}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <ShopProvider
        registeredShopName={gate.shopName || gate.request?.shopName}
        shopId={gate.shopId}
        userRole={gate.role}
        subscription={gate.subscription}
        syncStatus={syncState.status}
        lastSyncedAt={syncState.lastSyncedAt}
        onSyncNow={syncNow}
        externalDataVersion={remoteDataVersion}
      >
        <AppUpdateProvider>
          {content}
          <ShopInviteModal
            visible={Boolean(user && pendingInvite)}
            invite={pendingInvite}
            currentShopName={gate.shopName}
            busy={inviteBusy}
            progressText={inviteProgress}
            error={inviteError}
            onAccept={handleAcceptInvite}
            onDecline={handleDeclineInvite}
          />
        </AppUpdateProvider>
      </ShopProvider>
    </SafeAreaProvider>
  );
}
