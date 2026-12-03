import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import AllBatchesScreen from '@/app/(tabs)/batches';
import { renderScreen, testGlobals } from '@/testUtils/renderScreen';

describe('All Batches screen', () => {
  beforeEach(() => jest.clearAllMocks());

  it('shows Total Batches and Total Cells with counts', async () => {
    await renderScreen(<AllBatchesScreen />);
    expect(await screen.findByText('All Batches')).toBeTruthy();
    expect(await screen.findByText('Total Batches')).toBeTruthy();
    expect(screen.getByText('Total Cells')).toBeTruthy();
    expect(await screen.findByText('2')).toBeTruthy(); // seeded: Batch 001 and Batch 002
    expect(screen.getByText('240')).toBeTruthy(); // 2 batches x 120 cells
    expect(screen.queryByText(/\d+ registered/)).toBeNull();
  });

  it('lists batches, not cells, newest batch first, with their cell counts', async () => {
    await renderScreen(<AllBatchesScreen />);
    expect(await screen.findByLabelText('Batch 002, 6 of 120 cells')).toBeTruthy();
    expect(screen.getByLabelText('Batch 001, 14 of 120 cells')).toBeTruthy();
    expect(screen.queryByText('02KCBE516100CHG702023970')).toBeNull();
  });

  it('opens the cells of a batch when it is tapped', async () => {
    await renderScreen(<AllBatchesScreen />);
    await fireEvent.press(await screen.findByLabelText('Batch 001, 14 of 120 cells'));
    expect(testGlobals.__router.push).toHaveBeenCalledWith({ pathname: '/batch/[id]', params: { id: 'batch-001' } });
  });

  describe('search and manufacturer filter', () => {
    it('searches by batch id, shows a no-match state and keeps the totals', async () => {
      await renderScreen(<AllBatchesScreen />);
      await screen.findByLabelText('Batch 001, 14 of 120 cells');
      const search = screen.getByLabelText('Search batches');

      await fireEvent.changeText(search, '002');
      expect(await screen.findByLabelText('Batch 002, 6 of 120 cells')).toBeTruthy();
      expect(screen.queryByLabelText('Batch 001, 14 of 120 cells')).toBeNull();
      expect(screen.getByText('240')).toBeTruthy(); // Total Cells still covers every batch

      await fireEvent.changeText(search, '999');
      expect(await screen.findByText('No matching batches')).toBeTruthy();
      await fireEvent.press(screen.getByText('Clear search and filters'));
      expect(await screen.findByLabelText('Batch 001, 14 of 120 cells')).toBeTruthy();
      expect(screen.getByLabelText('Batch 002, 6 of 120 cells')).toBeTruthy();
    });

    it('filters batches by manufacturer from a sheet that has no status filter', async () => {
      await renderScreen(<AllBatchesScreen />);
      await screen.findByLabelText('Batch 002, 6 of 120 cells');
      await fireEvent.press(screen.getByTestId('open-filters'));
      await screen.findByText('Filter Batches');
      expect(screen.queryByTestId('filter-status')).toBeNull();
      await fireEvent.press(screen.getByTestId('filter-manufacturer'));
      expect(screen.queryByTestId('filter-manufacturer-none')).toBeNull(); // no "Not set" for batches
      await fireEvent.press(screen.getByTestId('filter-manufacturer-EVE 230'));
      await fireEvent.press(screen.getByTestId('filter-apply'));
      await waitFor(() => expect(screen.queryByText('Filter Batches')).toBeNull());

      expect(await screen.findByLabelText('Batch 001, 14 of 120 cells')).toBeTruthy();
      expect(screen.queryByLabelText('Batch 002, 6 of 120 cells')).toBeNull(); // no cell with a manufacturer
      expect(screen.getByLabelText('Filters, 1 active')).toBeTruthy();
    });
  });
});
