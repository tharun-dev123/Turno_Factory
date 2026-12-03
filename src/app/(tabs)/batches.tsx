import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';

import { BatchListItem } from '@/components/cells/BatchListItem';
import { FilterButton } from '@/components/cells/FilterButton';
import { FilterSheet } from '@/components/cells/FilterSheet';
import { StatCard } from '@/components/cells/StatCard';
import { AppText } from '@/components/ui/AppText';
import { BrandHeader } from '@/components/ui/BrandHeader';
import { IconButton } from '@/components/ui/IconButton';
import { SearchBar } from '@/components/ui/SearchBar';
import { LoadingState, MessageState } from '@/components/ui/StateViews';
import { TurnoLogo } from '@/components/ui/TurnoLogo';
import { useAuth } from '@/context/AuthContext';
import { useBatches } from '@/hooks/useBatches';
import type { BatchSummary } from '@/models/batch';
import { colors } from '@/theme';
import { formatCount } from '@/utils/format';

/** All Batches: the list of batches with totals. Tapping a batch opens its cells. */
export default function AllBatchesScreen() {
  const router = useRouter();
  const { canWrite } = useAuth();
  const { query, setQuery, manufacturer, setManufacturer, filtersActive, clearAll, batches, stats, state, error, refreshing, refresh, retry } = useBatches();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const searching = query.trim().length > 0 || filtersActive;

  const openBatch = (batch: BatchSummary) => router.push({ pathname: '/batch/[id]', params: { id: batch.id } });

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <BrandHeader>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <TurnoLogo height={28} />
            <IconButton icon="refresh" accessibilityLabel="Refresh batches" onPress={refresh} />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <View>
              <AppText variant="headlineMd" accessibilityRole="header" style={{ fontFamily: 'HankenGrotesk_800ExtraBold' }}>
                All Batches
              </AppText>
              <AppText variant="bodySm" color={colors.slate500}>
                Live assembly line registry
              </AppText>
            </View>
          </View>
        </View>
      </BrandHeader>

      <FlatList
        data={state === 'ready' ? batches : []}
        keyExtractor={(batch) => batch.id}
        renderItem={({ item }) => <BatchListItem batch={item} onPress={openBatch} />}
        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
        contentContainerStyle={{ padding: 16, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.turnoOrange} colors={[colors.turnoOrange]} />}
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <StatCard
                label="Total Batches"
                value={stats ? formatCount(stats.totalBatches) : '—'}
                icon="inventory-2"
                accent
              />
              <StatCard
                label="Total Cells"
                value={stats ? formatCount(stats.totalCapacity) : '—'}
                icon="battery-charging-full"
              />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <SearchBar value={query} onChangeText={setQuery} placeholder="Search Batch ID..." accessibilityLabel="Search batches" />
              </View>
              <FilterButton activeCount={filtersActive ? 1 : 0} onPress={() => setFiltersOpen(true)} />
            </View>
            <AppText variant="overline" color={colors.slate600} style={{ fontSize: 12, paddingHorizontal: 4 }}>
              Registered Batches
            </AppText>
          </View>
        }
        ListEmptyComponent={
          state === 'loading' ? (
            <LoadingState label="Loading batches..." />
          ) : state === 'error' ? (
            <MessageState
              tone="danger"
              icon="cloud-off"
              title="Could not load batches"
              message={error ?? 'Please check your connection and try again.'}
              actionLabel="Retry"
              onAction={retry}
            />
          ) : searching ? (
            <MessageState
              icon="search-off"
              title="No matching batches"
              message={
                query.trim().length > 0
                  ? `No batch matches “${query.trim()}”${filtersActive ? ' with the selected manufacturer' : ''}. Try a different batch ID.`
                  : 'No batches have cells from the selected manufacturer.'
              }
              actionLabel="Clear search and filters"
              onAction={clearAll}
            />
          ) : (
            <MessageState
              icon="inventory-2"
              title="No batches yet"
              message={canWrite ? 'Scan a battery cell to register it. Its batch will appear here.' : 'No battery cells have been registered yet.'}
              actionLabel={canWrite ? 'Scan a cell' : undefined}
              onAction={canWrite ? () => router.navigate('/(tabs)/scan') : undefined}
            />
          )
        }
      />

      <FilterSheet
        visible={filtersOpen}
        title="Filter Batches"
        showStatus={false}
        allowNotSet={false}
        filters={{ manufacturer, status: null }}
        onApply={(next) => {
          setManufacturer(next.manufacturer === 'none' ? null : next.manufacturer);
          setFiltersOpen(false);
        }}
        onReset={() => {
          setManufacturer(null);
          setFiltersOpen(false);
        }}
        onClose={() => setFiltersOpen(false)}
      />
    </View>
  );
}
