import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Icon } from '@/components/ui/Icon';
import type { BatchSummary } from '@/models/batch';
import { colors, radius, shadows } from '@/theme';
import { formatCount } from '@/utils/format';

export interface BatchListItemProps {
  batch: BatchSummary;
  onPress: (batch: BatchSummary) => void;
}

export function BatchListItem({ batch, onPress }: BatchListItemProps) {
  const { tracksCapacity } = batch;
  const full = tracksCapacity && batch.cellCount >= batch.capacity;
  const fill = Math.min(1, batch.cellCount / batch.capacity);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tracksCapacity ? `${batch.name}, ${batch.cellCount} of ${batch.capacity} cells` : `${batch.name}, ${batch.cellCount} cells`}
      onPress={() => onPress(batch)}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: 14,
          backgroundColor: colors.surface,
          borderRadius: radius.xl,
          borderWidth: 1,
          borderColor: pressed ? 'rgba(253,80,0,0.4)' : colors.slate200,
          transform: [{ scale: pressed ? 0.995 : 1 }],
        },
        shadows.card,
      ]}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: radius.lg,
          backgroundColor: colors.orange50,
          borderWidth: 1,
          borderColor: colors.orange100,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon name="inventory-2" size={22} color={colors.turnoOrange} />
      </View>

      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <AppText variant="labelLg" numberOfLines={1} style={{ fontSize: 15, flexShrink: 1 }}>
            {batch.name}
          </AppText>
          <AppText variant="labelMd" color={full ? colors.emerald600 : colors.slate600}>
            {tracksCapacity ? `${formatCount(batch.cellCount)} / ${formatCount(batch.capacity)} cells` : `${formatCount(batch.cellCount)} cells`}
          </AppText>
        </View>
        {tracksCapacity ? (
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.slate100, overflow: 'hidden' }}>
            <View style={{ width: `${fill * 100}%`, height: 6, borderRadius: 3, backgroundColor: full ? colors.emerald600 : colors.turnoOrange }} />
          </View>
        ) : null}
      </View>

      <Icon name="chevron-right" size={22} color={colors.slate300} />
    </Pressable>
  );
}
