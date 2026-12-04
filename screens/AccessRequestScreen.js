import { Feather } from '@expo/vector-icons';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { borderRadius, colors, shadows } from '../constants/theme';
import { createRegistrationRequest } from '../services/RegistrationService';

export default function AccessRequestScreen({ user, onSubmitted, onSignOut }) {
  const [mode, setMode] = useState('choose'); // 'choose' | 'register' | 'invite'
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [inviteMessage, setInviteMessage] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    setError('');
    setSubmitting(true);
    try {
      await createRegistrationRequest(user, { shopName, ownerName, phone });
      await onSubmitted();
    } catch (requestError) {
      setError(requestError?.message || 'Unable to send your access request. Try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckInvite = async () => {
    setInviteMessage('');
    setCheckingInvite(true);
    try {
      const allowed = await onSubmitted();
      if (!allowed) {
        setInviteMessage(
          'No pending invite found yet for this email. Ask your shop owner to invite you and try again.'
        );
      }
    } catch (checkError) {
      setInviteMessage(checkError?.message || 'Unable to check for invites right now. Try again.');
    } finally {
      setCheckingInvite(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <View style={styles.iconCircle}>
              <Feather
                name={mode === 'invite' ? 'mail' : mode === 'register' ? 'clipboard' : 'briefcase'}
                size={22}
                color={colors.primary}
              />
            </View>

            {mode === 'choose' && (
              <>
                <Text style={styles.title}>Set up your shop access</Text>
                <Text style={styles.subtitle}>
                  Signed in as {user?.email || 'Verified Google account'}. Choose how you want to continue.
                </Text>

                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setError('');
                    setMode('register');
                  }}
                  style={styles.choiceCard}
                >
                  <View style={styles.choiceIconWrap}>
                    <Feather name="shopping-bag" size={18} color={colors.primary} />
                  </View>
                  <View style={styles.choiceTextWrap}>
                    <Text style={styles.choiceTitle}>I own a shop</Text>
                    <Text style={styles.choiceSubtitle}>
                      Register your shop and request administrator approval.
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.textMuted} />
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={() => {
                    setInviteMessage('');
                    setMode('invite');
                  }}
                  style={styles.choiceCard}
                >
                  <View style={styles.choiceIconWrap}>
                    <Feather name="user-plus" size={18} color={colors.primary} />
                  </View>
                  <View style={styles.choiceTextWrap}>
                    <Text style={styles.choiceTitle}>I'm waiting for an invite</Text>
                    <Text style={styles.choiceSubtitle}>
                      Join an existing shop as staff using your Google email.
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </>
            )}

            {mode === 'invite' && (
              <>
                <Text style={styles.title}>Waiting for a shop invite</Text>
                <Text style={styles.subtitle}>
                  Share your Google email below with your shop owner so they can grant you staff access.
                </Text>

                <Text style={styles.label}>Your Google account</Text>
                <View style={[styles.input, styles.readOnlyInput]}>
                  <Text numberOfLines={1} style={styles.email}>
                    {user?.email || 'Verified Google account'}
                  </Text>
                </View>

                {!!inviteMessage && (
                  <Text accessibilityRole="alert" style={styles.infoMessage}>
                    {inviteMessage}
                  </Text>
                )}

                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={checkingInvite}
                  onPress={handleCheckInvite}
                  style={[styles.primaryButton, checkingInvite && styles.disabledButton]}
                >
                  {checkingInvite ? (
                    <ActivityIndicator color={colors.textInverse} size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Check for invite</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={checkingInvite}
                  onPress={() => {
                    setInviteMessage('');
                    setMode('choose');
                  }}
                  style={styles.textButton}
                >
                  <Text style={styles.textButtonText}>Back</Text>
                </TouchableOpacity>
              </>
            )}

            {mode === 'register' && (
              <>
                <Text style={styles.title}>Request shop access</Text>
                <Text style={styles.subtitle}>
                  Your Google account is signed in. Send your shop details for administrator approval.
                </Text>

                <Text style={styles.label}>Google account</Text>
                <View style={[styles.input, styles.readOnlyInput]}>
                  <Text numberOfLines={1} style={styles.email}>{user?.email || 'Verified Google account'}</Text>
                </View>

                <Text style={styles.label}>Shop name</Text>
                <TextInput
                  accessibilityLabel="Shop name"
                  autoCapitalize="words"
                  maxLength={120}
                  onChangeText={setShopName}
                  placeholder="Your shop name"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  value={shopName}
                />

                <Text style={styles.label}>Owner name</Text>
                <TextInput
                  accessibilityLabel="Owner name"
                  autoCapitalize="words"
                  maxLength={120}
                  onChangeText={setOwnerName}
                  placeholder="Your full name"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  value={ownerName}
                />

                <Text style={styles.label}>Phone number (optional)</Text>
                <TextInput
                  accessibilityLabel="Phone number (optional)"
                  keyboardType="phone-pad"
                  maxLength={32}
                  onChangeText={setPhone}
                  placeholder="Contact number"
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  value={phone}
                />

                {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={handleSubmit}
                  style={[styles.primaryButton, submitting && styles.disabledButton]}
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.textInverse} size="small" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Send access request</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => {
                    setError('');
                    setMode('choose');
                  }}
                  style={styles.textButton}
                >
                  <Text style={styles.textButtonText}>Back</Text>
                </TouchableOpacity>
              </>
            )}

            <Text style={styles.note}>
              Access is enabled only after shop approval or team invitation. Each approved account is limited to one device.
            </Text>
            <TouchableOpacity accessibilityRole="button" onPress={onSignOut} style={styles.textButton}>
              <Text style={styles.textButtonText}>Sign out</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderColor: colors.border,
    borderWidth: 1,
    padding: 22,
    ...shadows.floating,
  },
  iconCircle: {
    alignItems: 'center',
    alignSelf: 'center',
    backgroundColor: colors.teqpertsLight,
    borderRadius: borderRadius.full,
    height: 48,
    justifyContent: 'center',
    marginBottom: 12,
    width: 48,
  },
  title: {
    color: colors.textPrimary,
    fontSize: 21,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 20,
    marginTop: 6,
    textAlign: 'center',
  },
  choiceCard: {
    alignItems: 'center',
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: 12,
    padding: 14,
  },
  choiceIconWrap: {
    alignItems: 'center',
    backgroundColor: colors.teqpertsLight,
    borderRadius: borderRadius.md,
    height: 38,
    justifyContent: 'center',
    marginRight: 12,
    width: 38,
  },
  choiceTextWrap: {
    flex: 1,
    marginRight: 8,
  },
  choiceTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  choiceSubtitle: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    color: colors.textPrimary,
    fontSize: 14,
    height: 48,
    marginBottom: 14,
    paddingHorizontal: 13,
  },
  readOnlyInput: {
    justifyContent: 'center',
  },
  email: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  error: {
    color: colors.outOfStock,
    fontSize: 13,
    marginBottom: 12,
  },
  infoMessage: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
    textAlign: 'center',
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    height: 50,
    justifyContent: 'center',
    marginTop: 4,
    ...shadows.card,
  },
  disabledButton: {
    opacity: 0.65,
  },
  primaryButtonText: {
    color: colors.textInverse,
    fontSize: 15,
    fontWeight: '700',
  },
  note: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 14,
    textAlign: 'center',
  },
  textButton: {
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  textButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
});
