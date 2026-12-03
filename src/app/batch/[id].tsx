import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';

import { CellListItem } from '@/components/cells/CellListItem';
import { FilterButton } from '@/components/cells/FilterButton';
import { FilterSheet } from '@/components/cells/FilterSheet';
import { AppText } from '@/components/ui/AppText';
import { BrandHeader } from '@/components/ui/BrandHeader';
import { Icon } from '@/components/ui/Icon';
import { IconButton } from '@/components/ui/IconButton';
import { KeyboardAvoider } from '@/components/ui/KeyboardAware';
import { SearchBar } from '@/components/ui/SearchBar';
import { LoadingState, MessageState } from '@/components/ui/StateViews';
import { useAuth } from '@/context/AuthContext';
import { useCells } from '@/hooks/useCells';
import { formatBatchName } from '@/models/batch';
import type { CellRecord } from '@/models/cell';
import { colors } from '@/theme';
import { formatCount } from '@/utils/format';

/** Cells in one batch (opened from All Batches). */
export default function BatchScreen() {
  const router = useRouter();
  const { canWrite } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();
  const batchId = String(id);
  const { query, setQuery, manufacturer, setManufacturer, status: statusFilter, setStatus, filtersActive, clearAll, cells, total, state, error, refreshing, refresh, retry } = useCells(batchId);

  const openCell = (cell: CellRecord) => router.push({ pathname: '/cell/[id]', params: { id: cell.id } });
  const searching = query.trim().length > 0 || filtersActive;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = (manufacturer !== null ? 1 : 0) + (statusFilter !== null ? 1 : 0);

  return (
    <KeyboardAvoider style={{ flex: 1, backgroundColor: colors.background }}>
      <BrandHeader>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10} onPress={() => router.back()} style={{ padding: 4 }}>
                <Icon name="arrow-back" size={24} color={colors.slate800} />
              </Pressable>
              <View style={{ flexShrink: 1 }}>
                <AppText variant="headlineMd" accessibilityRole="header" numberOfLines={1} style={{ fontSize: 19 }}>
                  {formatBatchName(batchId)}
                </AppText>
                <AppText variant="bodySm" color={colors.slate500}>
                  {state === 'ready' ? `${formatCount(total)} ${total === 1 ? 'cell' : 'cells'}` : ' '}
                </AppText>
              </View>
            </View>
            <IconButton icon="refresh" accessibilityLabel="Refresh cells" onPress={refresh} />
          </View>
        </View>
      </BrandHeader>

      <FlatList
        data={state === 'ready' ? cells : []}
        keyExtractor={(cell) => cell.id}
        renderItem={({ item }) => <CellListItem cell={item} onPress={openCell} />}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.turnoOrange} colors={[colors.turnoOrange]} />}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <SearchBar value={query} onChangeText={setQuery} placeholder="Search Cell ID or Serial No..." />
              </View>
              <FilterButton activeCount={activeFilterCount} onPress={() => setFiltersOpen(true)} />
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
              <AppText variant="overline" color={colors.slate600} style={{ fontSize: 12 }}>
                Cells in this batch
              </AppText>
            </View>
          </View>
        }
        ListEmptyComponent={
          state === 'loading' ? (
            <LoadingState label="Loading cells..." />
          ) : state === 'error' ? (
            <MessageState
              tone="danger"
              icon="cloud-off"
              title="Could not load cells"
              message={error ?? 'Please check your connection and try again.'}
              actionLabel="Retry"
              onAction={retry}
            />
          ) : searching ? (
            <MessageState
              icon="search-off"
              title="No matching cells"
              message={
                query.trim().length > 0
                  ? `Nothing matches “${query.trim()}”${filtersActive ? ' with the selected filters' : ''}. Try a different barcode or serial number.`
                  : 'No cells match the selected filters.'
              }
              actionLabel="Clear search and filters"
              onAction={clearAll}
            />
          ) : (
            <MessageState
              icon="inventory-2"
              title="No cells in this batch"
              message={canWrite ? 'Scan a battery cell to register it. It will appear in the newest batch.' : 'This batch has no cells yet.'}
              actionLabel={canWrite ? 'Scan a cell' : undefined}
              onAction={canWrite ? () => router.navigate('/(tabs)/scan') : undefined}
            />
          )
        }
      />

      <FilterSheet
        visible={filtersOpen}
        filters={{ manufacturer, status: statusFilter }}
        onApply={(next) => {
          setManufacturer(next.manufacturer);
          setStatus(next.status);
          setFiltersOpen(false);
        }}
        onReset={() => {
          setManufacturer(null);
          setStatus(null);
          setFiltersOpen(false);
        }}
        onClose={() => setFiltersOpen(false)}
      />
    </KeyboardAvoider>
  );
}
