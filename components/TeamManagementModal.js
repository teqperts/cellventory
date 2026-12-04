import { Feather } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { auth } from '../config/firebase';
import { borderRadius, colors, shadows } from '../constants/theme';
import { useShop } from '../context/ShopContext';
import {
  grantShopAccessByEmail,
  listShopInvites,
  listShopMembers,
  revokeShopInvite,
  revokeShopMember,
} from '../services/ShopMembershipService';

export default function TeamManagementModal({ visible, onClose }) {
  const { shopId, shopName, subscription } = useShop();
  const [emailInput, setEmailInput] = useState('');
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadTeam = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    setError('');
    try {
      const [memberList, inviteList] = await Promise.all([
        listShopMembers(shopId),
        listShopInvites(shopId),
      ]);
      setMembers(memberList.filter((m) => m.status === 'active'));
      setInvites(inviteList);
    } catch (err) {
      setError(err?.message || 'Unable to load team members.');
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    if (visible) {
      loadTeam();
    }
  }, [visible, loadTeam]);

  const handleGrantAccess = async () => {
    setError('');
    setSubmitting(true);
    try {
      const currentUid = auth.currentUser?.uid;
      await grantShopAccessByEmail({
        shopId,
        shopName,
        email: emailInput,
        ownerUid: currentUid,
      });
      setEmailInput('');
      await loadTeam();
      Alert.alert(
        'Access Granted',
        'When this user signs in with Google using this email ID, they will automatically connect to your shop.'
      );
    } catch (err) {
      setError(err?.message || 'Unable to grant access.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevokeMember = (member) => {
    Alert.alert(
      'Remove Team Member',
      `Remove ${member.email} from ${shopName}? They will no longer be able to access shop data.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await revokeShopMember({
                shopId,
                targetUid: member.uid,
                ownerUid: auth.currentUser?.uid,
              });
              await loadTeam();
            } catch (err) {
              Alert.alert('Error', err?.message || 'Could not remove team member.');
            }
          },
        },
      ]
    );
  };

  const handleRevokeInvite = (invite) => {
    Alert.alert(
      'Cancel Access Grant',
      `Cancel pending access for ${invite.email}?`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Cancel Grant',
          style: 'destructive',
          onPress: async () => {
            try {
              await revokeShopInvite({ shopId, email: invite.email });
              await loadTeam();
            } catch (err) {
              Alert.alert('Error', err?.message || 'Could not cancel access grant.');
            }
          },
        },
      ]
    );
  };

  const activeStaffCount = members.filter((m) => m.role !== 'owner').length;
  const usedSeats = activeStaffCount + invites.length;
  const maxStaffSeats = subscription?.maxStaffSeats ?? 1;
  const seatLimitReached = usedSeats >= maxStaffSeats;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.modalCard}>
              <View style={styles.headerRow}>
                <View style={styles.titleArea}>
                  <Text style={styles.modalTitle}>Manage Shop Team</Text>
                  <Text style={styles.modalSub}>
                    Staff seats: {usedSeats} / {maxStaffSeats} used
                  </Text>
                </View>
                <TouchableOpacity style={styles.closeBtn} onPress={onClose} accessibilityLabel="Close">
                  <Feather name="x" size={18} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} style={styles.scrollArea}>
                <View style={styles.inviteBox}>
                  <Text style={styles.sectionLabel}>ADD STAFF BY EMAIL</Text>
                  <TextInput
                    style={styles.input}
                    value={emailInput}
                    onChangeText={setEmailInput}
                    placeholder="staff.member@gmail.com"
                    placeholderTextColor={colors.textMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoCorrect={false}
                  />
                  {!!error && <Text style={styles.errorText}>{error}</Text>}
                  <TouchableOpacity
                    style={[styles.grantBtn, (submitting || seatLimitReached) && styles.btnDisabled]}
                    onPress={handleGrantAccess}
                    disabled={submitting || seatLimitReached}
                    activeOpacity={0.8}
                  >
                    {submitting ? (
                      <ActivityIndicator size="small" color={colors.textInverse} />
                    ) : (
                      <>
                        <Feather name="user-plus" size={14} color={colors.textInverse} style={{ marginRight: 6 }} />
                        <Text style={styles.grantBtnText}>
                          {seatLimitReached ? 'Staff Seat Limit Reached' : 'Grant Shop Access'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {loading ? (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 16 }} />
                ) : (
                  <>
                    <Text style={styles.sectionLabel}>ACTIVE MEMBERS ({members.length})</Text>
                    <View style={styles.listCard}>
                      {members.map((member, index) => {
                        const isOwnerRow = member.role === 'owner';
                        return (
                          <View key={member.uid || member.id}>
                            {index > 0 && <View style={styles.rowDivider} />}
                            <View style={styles.memberRow}>
                              <View style={styles.memberInfo}>
                                <Text style={styles.memberName} numberOfLines={1}>
                                  {member.displayName || member.email}
                                </Text>
                                <Text style={styles.memberEmail} numberOfLines={1}>
                                  {member.email}
                                </Text>
                              </View>
                              <View style={[styles.rolePill, isOwnerRow ? styles.ownerPill : styles.staffPill]}>
                                <Text style={[styles.rolePillText, isOwnerRow ? styles.ownerPillText : styles.staffPillText]}>
                                  {isOwnerRow ? 'Owner' : 'Staff'}
                                </Text>
                              </View>
                              {!isOwnerRow && (
                                <TouchableOpacity
                                  style={styles.removeBtn}
                                  onPress={() => handleRevokeMember(member)}
                                  accessibilityLabel={`Remove ${member.email}`}
                                >
                                  <Feather name="trash-2" size={14} color={colors.outOfStock} />
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        );
                      })}
                    </View>

                    {invites.length > 0 && (
                      <>
                        <Text style={styles.sectionLabel}>PENDING EMAIL GRANTS ({invites.length})</Text>
                        <View style={styles.listCard}>
                          {invites.map((invite, index) => (
                            <View key={invite.email || invite.id}>
                              {index > 0 && <View style={styles.rowDivider} />}
                              <View style={styles.memberRow}>
                                <View style={styles.memberInfo}>
                                  <Text style={styles.memberName} numberOfLines={1}>
                                    {invite.email}
                                  </Text>
                                  <Text style={styles.memberEmail}>Waiting for Google sign-in</Text>
                                </View>
                                <TouchableOpacity
                                  style={styles.removeBtn}
                                  onPress={() => handleRevokeInvite(invite)}
                                  accessibilityLabel={`Cancel grant for ${invite.email}`}
                                >
                                  <Feather name="x-circle" size={15} color={colors.outOfStock} />
                                </TouchableOpacity>
                              </View>
                            </View>
                          ))}
                        </View>
                      </>
                    )}
                  </>
                )}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.floating,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 14,
  },
  titleArea: {
    flex: 1,
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.primary,
  },
  modalSub: {
    fontSize: 11.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollArea: {
    flexGrow: 0,
  },
  inviteBox: {
    backgroundColor: colors.surfaceSubtle,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    padding: 12,
    marginBottom: 14,
  },
  sectionLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 12,
    height: 40,
    fontSize: 13.5,
    color: colors.textPrimary,
    marginBottom: 8,
  },
  errorText: {
    color: colors.outOfStock,
    fontSize: 11.5,
    marginBottom: 8,
  },
  grantBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    height: 38,
    borderRadius: borderRadius.sm,
    ...shadows.card,
  },
  grantBtnText: {
    color: colors.textInverse,
    fontSize: 13,
    fontWeight: '700',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  listCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: borderRadius.md,
    overflow: 'hidden',
    marginBottom: 14,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  memberInfo: {
    flex: 1,
    minWidth: 0,
  },
  memberName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  memberEmail: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 1,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
    borderWidth: 1,
  },
  ownerPill: {
    backgroundColor: colors.inStockBg,
    borderColor: colors.borderStrong,
  },
  staffPill: {
    backgroundColor: colors.surfaceSubtle,
    borderColor: colors.border,
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  ownerPillText: {
    color: colors.inStock,
  },
  staffPillText: {
    color: colors.textSecondary,
  },
  removeBtn: {
    padding: 6,
  },
  rowDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
});
