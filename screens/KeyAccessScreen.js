import { Feather } from '@expo/vector-icons';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { auth } from '../config/firebase';
import { getAppUpdateInfo } from '../constants/appVersion';
import { borderRadius } from '../constants/theme';

const CANVAS_BG = '#141821';
const CARD_BG = '#1B202B';
const CARD_BORDER = 'rgba(226, 232, 240, 0.12)';
const ICON_BORDER = 'rgba(226, 232, 240, 0.16)';
// Public Web OAuth client ID from google-services.json; avoids relying on @string/default_web_client_id in older APKs.
const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '124675222673-vmr4hcqee77ufjqe5ag8vpgi33cnpssr.apps.googleusercontent.com';

function AndroidGoogleSignInButton() {
  const [firebaseLoading, setFirebaseLoading] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [error, setError] = useState('');
  const {
    GoogleOneTapSignIn,
    useGoogleSignInFromButton,
  } = require('react-native-nitro-google-signin');

  useEffect(() => {
    try {
      GoogleOneTapSignIn.configure({
        webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || DEFAULT_GOOGLE_WEB_CLIENT_ID,
      });
      setConfigured(true);
    } catch (configurationError) {
      setError(
        configurationError?.message ||
          'Google sign-in is not configured for this app build.'
      );
    }
  }, [GoogleOneTapSignIn]);

  const handleSignInSuccess = async (data) => {
    setError('');
    setFirebaseLoading(true);
    try {
      if (!data?.idToken) {
        throw new Error(
          'Google did not return an ID token. Check the OAuth client configuration.'
        );
      }
      await signInWithCredential(auth, GoogleAuthProvider.credential(data.idToken));
    } catch (signInError) {
      setError(
        signInError?.code === 'auth/network-request-failed'
          ? 'Unable to reach Google or Firebase. Check your internet connection and try again.'
          : signInError?.message || 'Google sign-in failed. Please try again.'
      );
    } finally {
      setFirebaseLoading(false);
    }
  };

  const handleSignInError = (signInError) => {
    setError(signInError?.message || 'Google sign-in failed. Please try again.');
  };

  const { loading, onPress } = useGoogleSignInFromButton({
    behavior: 'credentialManager',
    onSuccess: handleSignInSuccess,
    onError: handleSignInError,
  });

  const isBusy = loading || firebaseLoading;

  return (
    <>
      {!!error && (
        <View accessibilityRole="alert" style={styles.errorBanner}>
          <Feather
            name="alert-circle"
            size={15}
            color="#FCA5A5"
            style={{ marginTop: 1 }}
          />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Sign in with Google"
        activeOpacity={0.85}
        disabled={!configured || isBusy}
        onPress={onPress}
        style={[
          styles.googlePillButton,
          (!configured || isBusy) && styles.googlePillButtonDisabled,
        ]}
      >
        {isBusy ? (
          <View style={styles.googleButtonInner}>
            <ActivityIndicator size="small" color={CANVAS_BG} />
            <Text style={styles.googleButtonText}>Signing in...</Text>
          </View>
        ) : (
          <View style={styles.googleButtonInner}>
            <Image
              source={require('../assets/google-g-icon.png')}
              style={styles.googleIcon}
              resizeMode="contain"
            />
            <Text style={styles.googleButtonText}>Continue with Google</Text>
          </View>
        )}
      </TouchableOpacity>
    </>
  );
}

export default function KeyAccessScreen() {
  const appInfo = getAppUpdateInfo();

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar
        translucent={false}
        backgroundColor={CANVAS_BG}
        barStyle="light-content"
      />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.container}>
          <View style={styles.mainContent}>
            {/* Centered Brand Identity */}
            <View style={styles.brandHeader}>
              <View style={styles.iconFrame}>
                <Image
                  source={require('../assets/icon.png')}
                  style={styles.appIcon}
                  resizeMode="cover"
                  accessibilityLabel="Cellventory app icon"
                />
              </View>
              <Text style={styles.brandWordmark}>cellventory</Text>
              <Text style={styles.tagline}>Smart inventory & repair ops</Text>
            </View>

            {/* Clean Sign-In Card */}
            <View style={styles.signInCard}>
              <Text style={styles.signInTitle}>Sign in</Text>
              <Text style={styles.signInSubtitle}>
                Continue with Google to access your shop.
              </Text>

              <View style={styles.ctaBox}>
                {Platform.OS === 'android' ? (
                  <AndroidGoogleSignInButton />
                ) : (
                  <View style={styles.platformNotice}>
                    <Feather name="info" size={16} color="#94A3B8" />
                    <Text style={styles.platformNoticeText}>
                      Google sign-in is currently available on Android only.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          {/* Minimal Footer */}
          <View style={styles.footer}>
            <Text style={styles.footerText}>
              {appInfo.versionLabel} • teqperts
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: CANVAS_BG,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 20,
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: 400,
    alignSelf: 'center',
    justifyContent: 'space-between',
  },
  mainContent: {
    flex: 1,
    justifyContent: 'center',
  },
  brandHeader: {
    alignItems: 'center',
    marginBottom: 32,
  },
  iconFrame: {
    width: 84,
    height: 84,
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: ICON_BORDER,
    backgroundColor: CARD_BG,
    marginBottom: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 8,
  },
  appIcon: {
    width: '100%',
    height: '100%',
  },
  brandWordmark: {
    color: '#F8FAFC',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
    lineHeight: 32,
  },
  tagline: {
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '500',
    marginTop: 6,
  },
  signInCard: {
    backgroundColor: CARD_BG,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    padding: 22,
  },
  signInTitle: {
    color: '#F8FAFC',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  signInSubtitle: {
    color: '#94A3B8',
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 4,
  },
  ctaBox: {
    marginTop: 18,
    width: '100%',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(248, 113, 113, 0.35)',
    borderRadius: borderRadius.md,
    padding: 10,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    color: '#FCA5A5',
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
  },
  googlePillButton: {
    width: '100%',
    height: 50,
    borderRadius: borderRadius.full,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  googlePillButtonDisabled: {
    opacity: 0.72,
  },
  googleButtonInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleIcon: {
    width: 20,
    height: 20,
  },
  googleButtonText: {
    color: CANVAS_BG,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  platformNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    borderWidth: 1,
    borderColor: 'rgba(226, 232, 240, 0.1)',
    borderRadius: borderRadius.md,
    padding: 13,
  },
  platformNoticeText: {
    flex: 1,
    color: '#CBD5E1',
    fontSize: 13,
    lineHeight: 18,
  },
  footer: {
    alignItems: 'center',
    paddingTop: 16,
  },
  footerText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '500',
  },
});
