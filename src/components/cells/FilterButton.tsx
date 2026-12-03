import { Pressable, View } from 'react-native';

import { AppText } from '@/components/ui/AppText';
import { Icon } from '@/components/ui/Icon';
import { colors, radius, shadows } from '@/theme';

export interface FilterButtonProps {
  /** How many filters are on. Shows a badge when above zero. */
  activeCount: number;
  onPress: () => void;
}

/** Square button next to a search bar that opens the filter sheet. */
export function FilterButton({ activeCount, onPress }: FilterButtonProps) {
  return (
    <Pressable
      testID="open-filters"
      accessibilityRole="button"
      accessibilityLabel={activeCount > 0 ? `Filters, ${activeCount} active` : 'Filters'}
      onPress={onPress}
      style={({ pressed }) => [
        {
          width: 52,
          height: 52,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.xl,
          borderWidth: activeCount > 0 ? 1.5 : 1,
          borderColor: activeCount > 0 ? colors.turnoOrange : colors.slate200,
          backgroundColor: activeCount > 0 ? colors.orange50 : pressed ? colors.slate50 : colors.surface,
        },
        shadows.card,
      ]}
    >
      <Icon name="tune" size={22} color={activeCount > 0 ? colors.turnoOrange : colors.slate700} />
      {activeCount > 0 ? (
        <View
          style={{
            position: 'absolute',
            top: -6,
            right: -6,
            minWidth: 20,
            height: 20,
            paddingHorizontal: 5,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.turnoOrange,
            borderWidth: 2,
            borderColor: colors.background,
          }}
        >
          <AppText variant="labelSm" color="#FFFFFF" style={{ fontSize: 10, lineHeight: 12 }}>
            {activeCount}
          </AppText>
        </View>
      ) : null}
    </Pressable>
  );
}
