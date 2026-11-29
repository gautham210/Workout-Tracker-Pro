import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { LogOut } from 'lucide-react-native';
import { useAuth } from '../lib/AuthContext';
import { COLORS } from '../lib/analyticsHooks';

/** Sign-out with the unsynced-workout safeguard: never silently discards data that has not reached the server. */
export default function MetricSignOut() {
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);

  const run = async (discardUnsynced: boolean) => {
    setBusy(true);
    try {
      const result = await signOut(discardUnsynced ? { discardUnsynced: true } : undefined);
      if (!result.ok) {
        const parts: string[] = [];
        if (result.unsynced > 0) {
          parts.push(`${result.unsynced} pending change${result.unsynced === 1 ? '' : 's'} could not sync right now.`);
        }
        if (result.activeDraft) {
          parts.push('An unfinished active workout is open on this device.');
        }
        Alert.alert(
          'Local workout data will be lost',
          `${parts.join(' ')} Signing out and discarding will permanently delete local data for this account.`,
          [
            { text: 'Stay signed in', style: 'cancel' },
            { text: 'Sign out and discard', style: 'destructive', onPress: () => { run(true); } },
          ],
        );
      }
    } catch (e) {
      Alert.alert('Sign out failed', e instanceof Error ? e.message : 'Please try again.');
    } finally { setBusy(false); }
  };

  const confirm = () => Alert.alert('Sign out?', 'Your unsynced workouts will be uploaded first if possible.', [
    { text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { run(false); } },
  ]);

  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel="Sign out" disabled={busy} onPress={confirm} style={[styles.btn, busy && { opacity: 0.6 }]}>
      {busy ? <ActivityIndicator color={COLORS.red} /> : <><LogOut color={COLORS.red} size={18} /><Text style={styles.text}>Sign out</Text></>}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, minHeight: 50, borderRadius: 16, borderWidth: 1, borderColor: '#f0c4c0', backgroundColor: COLORS.redSoft },
  text: { color: COLORS.red, fontSize: 15, fontWeight: '800' },
});
