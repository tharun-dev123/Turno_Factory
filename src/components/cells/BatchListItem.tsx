import { Pressable, View } from 'react-native';

import { VISUAL_STATUS_TONE } from '@/components/cells/VisualStatusPill';
import { AppText } from '@/components/ui/AppText';
import { Icon } from '@/components/ui/Icon';
import { pillDotColor } from '@/components/ui/Pill';
import type { BatchSummary } from '@/models/batch';
import type { VisualInspectionStatus } from '@/models/cell';
import { colors, radius, shadows } from '@/theme';
import { formatCount } from '@/utils/format';

export interface BatchListItemProps {
  batch: BatchSummary;
  onPress: (batch: BatchSummary) => void;
}

/** Order of the status counts on a batch row. */
const STATUS_ORDER: readonly VisualInspectionStatus[] = ['Accepted', 'Rejected', 'Review', 'Pending'];

/** `Accepted 25, Rejected 3, Review 12, Pending 280` (for screen readers). */
function statusSummary(batch: BatchSummary): string {
  return STATUS_ORDER.map((status) => `${status} ${batch.statusCounts[status]}`).join(', ');
}

export function BatchListItem({ batch, onPress }: BatchListItemProps) {
  const { tracksCapacity } = batch;
  const full = tracksCapacity && batch.cellCount >= batch.capacity;
  const fill = Math.min(1, batch.cellCount / batch.capacity);
  const cells = tracksCapacity ? `${batch.cellCount} of ${batch.capacity} cells` : `${batch.cellCount} cells`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${batch.name}, ${cells}. ${statusSummary(batch)}`}
      onPress={() => onPress(batch)}
      style={({ pressed }) => [
        {
          gap: 10,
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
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
      </View>

      {/* All four statuses on one line, across the card; the text shrinks a little if the counts get long. */}
      <AppText
        variant="labelMd"
        color={colors.slate600}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        testID={`batch-status-${batch.id}`}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {STATUS_ORDER.map((status, index) => (
          <AppText key={status} variant="labelMd" color={colors.slate600}>
            {index > 0 ? '   ' : ''}
            <AppText variant="labelMd" color={pillDotColor(VISUAL_STATUS_TONE[status])}>
              ●
            </AppText>
            {` ${status} `}
            <AppText variant="labelMd" color={colors.text} style={{ fontFamily: 'Manrope_700Bold' }}>
              {formatCount(batch.statusCounts[status])}
            </AppText>
          </AppText>
        ))}
      </AppText>
    </Pressable>
  );
}
