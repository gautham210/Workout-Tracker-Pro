import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';

/** Pulsing placeholder blocks shown while real data loads. */
export default function MetricSkeleton({ rows = 3, height = 72 }: { rows?: number; height?: number }) {
  const [opacity] = useState(() => new Animated.Value(0.55));

  useEffect(() => {
    let active = true;
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduce) => {
        if (!active || reduce) return;
        loop = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0.5, duration: 700, useNativeDriver: true }),
          ]),
        );
        loop.start();
      })
      .catch(() => undefined);
    return () => {
      active = false;
      loop?.stop();
    };
  }, [opacity]);

  return (
    <View accessibilityLabel="Loading" accessibilityLiveRegion="polite">
      {Array.from({ length: rows }).map((_, i) => (
        <Animated.View key={i} style={[styles.block, { height, opacity }]} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ block: { borderRadius: 20, backgroundColor: '#e3e9f2', marginBottom: 12 } });
