import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { DetailRow, DetailSection } from '@/components/cells/DetailParts';
import { AppText } from '@/components/ui/AppText';
import { BrandHeader } from '@/components/ui/BrandHeader';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { KeyboardAvoider, KeyboardAwareScrollView, useKeyboardVisible } from '@/components/ui/KeyboardAware';
import { Pill } from '@/components/ui/Pill';
import { SelectField } from '@/components/ui/SelectField';
import { LoadingState, MessageState } from '@/components/ui/StateViews';
import { TextField } from '@/components/ui/TextField';
import { useToast } from '@/components/ui/Toast';
import { appConfig } from '@/config/appConfig';
import { useAuth } from '@/context/AuthContext';
import { useCell } from '@/hooks/useCell';
import { useCellForm, type CellFormValues } from '@/hooks/useCellForm';
import { formatBatchName } from '@/models/batch';
import { MAX_REMARKS_LENGTH, REMARKS_REQUIRED_STATUSES, VISUAL_INSPECTION_STATUSES, type CellRecord, type VisualInspectionStatus } from '@/models/cell';
import { measurementsAreArrivalValues } from '@/services/cellService';
import { colors, radius } from '@/theme';
import { formatSerial } from '@/utils/format';

function Unit({ text }: { text: string }) {
  return (
    <AppText variant="bodyMd" color={colors.slate400}>
      {text}
    </AppText>
  );
}

interface MeasurementFieldProps {
  label: string;
  unit: string;
  field: keyof CellFormValues;
  values: CellFormValues;
  errors: Record<string, string>;
  setField: <K extends keyof CellFormValues>(key: K, value: CellFormValues[K]) => void;
  /** False for a value the backend sets itself (shown, not editable). */
  editable?: boolean;
}

function MeasurementField({ label, unit, field, values, errors, setField, editable = true }: MeasurementFieldProps) {
  return (
    <View style={{ padding: 12, gap: 8, borderRadius: radius.xl, backgroundColor: colors.slate50, borderWidth: 1, borderColor: colors.slate100 }}>
      <AppText variant="bodyMd" color={colors.slate700} style={{ fontFamily: 'Manrope_600SemiBold' }}>
        {label}
      </AppText>
      <TextField
        mono
        keyboardType="decimal-pad"
        value={values[field] as string}
        onChangeText={(text) => setField(field, text as never)}
        right={<Unit text={unit} />}
        error={errors[field]}
        placeholder="Not recorded"
        editable={editable}
        accessibilityLabel={label}
        returnKeyType="done"
      />
    </View>
  );
}

/** `latestVersion` is the newest version the app has seen. When it is ahead of `cell`, the form is out of date. */
function EditForm({ cell, latestVersion, justScanned }: { cell: CellRecord; latestVersion: number; justScanned: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardVisible = useKeyboardVisible();
  const toast = useToast();
  const { values, setField, errors, formError, dirty, saving, save } = useCellForm(cell);
  // The "Cell found" banner only confirms the scan, so it clears itself after a few seconds.
  const [showFoundBanner, setShowFoundBanner] = useState(justScanned);
  useEffect(() => {
    if (!justScanned) return;
    const timer = setTimeout(() => setShowFoundBanner(false), appConfig.scanner.messageDismissMs);
    return () => clearTimeout(timer);
  }, [justScanned]);

  const [discardOpen, setDiscardOpen] = useState(false);

  // Guard against losing unsaved changes (header back, Cancel, hardware back).
  const disablePrevention = usePreventRemove(dirty, () => setDiscardOpen(true));

  const leave = () => {
    disablePrevention();
    router.back();
  };

  const onSave = async () => {
    // Nothing was changed (for example the admin will add the details later): there is nothing to send, so do not
    // create an empty update, a new version, or an audit entry. Just return.
    if (!dirty) {
      leave();
      return;
    }
    const saved = await save();
    if (saved) {
      toast.show(`Cell ${formatSerial(saved.serialNumber)} updated`);
      leave();
    }
  };

  const confirmDiscard = () => {
    setDiscardOpen(false);
    leave();
  };

  const onCancel = () => router.back(); // prevented (and confirmed) automatically when dirty

  return (
    <KeyboardAvoider style={{ flex: 1 }}>
      <BrandHeader>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Go back" hitSlop={10} onPress={() => router.back()} style={{ padding: 4 }}>
              <Icon name="arrow-back" size={24} color={colors.slate800} />
            </Pressable>
            <AppText variant="headlineMd" accessibilityRole="header" style={{ fontSize: 19 }}>
              Edit Cell
            </AppText>
          </View>
          {dirty ? <Pill label="Unsaved Changes" tone="warning" dot /> : null}
        </View>
      </BrandHeader>

      <KeyboardAwareScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}>
        {showFoundBanner ? (
          <View
            accessibilityRole="summary"
            accessibilityLabel="Cell found. Enter the inspection details."
            testID="found-banner"
            style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 12, borderRadius: radius.lg, backgroundColor: colors.emerald50, borderWidth: 1, borderColor: colors.emerald200 }}
          >
            <Icon name="check-circle" size={22} color={colors.emerald700} />
            <View style={{ flex: 1 }}>
              <AppText variant="labelLg" color={colors.emerald700}>
                Cell found
              </AppText>
              <AppText variant="bodySm" color={colors.emerald700}>
                Check the details, enter the inspection values below, then save.
              </AppText>
            </View>
          </View>
        ) : null}

        {latestVersion > cell.version ? (
          <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: radius.lg, backgroundColor: colors.amber50, borderWidth: 1, borderColor: colors.amber200 }}>
            <Icon name="info-outline" size={18} color={colors.amber800} />
            <AppText variant="bodySm" color={colors.amber800} style={{ flex: 1 }}>
              This cell was updated by someone else. Go back and reopen it to edit the latest values, or saving will be refused.
            </AppText>
          </View>
        ) : null}

        {formError ? (
          <View accessibilityRole="alert" style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 12, borderRadius: radius.lg, backgroundColor: colors.red50, borderWidth: 1, borderColor: colors.red200 }}>
            <Icon name="error-outline" size={18} color={colors.red600} />
            <AppText variant="bodySm" color={colors.red900} style={{ flex: 1 }}>
              {formError}
            </AppText>
          </View>
        ) : null}

        {/* One card at the top with everything already known about the cell */}
        <DetailSection title="Cell Details">
          <DetailRow
            icon="qr-code-2"
            label="Battery barcode"
            below={
              <AppText variant="monoLg" numberOfLines={1} ellipsizeMode="middle" selectable>
                {cell.batteryBarcode}
              </AppText>
            }
          />
          <DetailRow icon="inventory-2" label="Batch" value={<Pill label={cell.batchId ? formatBatchName(cell.batchId) : 'Not assigned'} tone="neutral" />} />
          <DetailRow
            icon="factory"
            last
            label="Manufacturer"
            value={
              cell.manufacturer ? (
                <Pill label={cell.manufacturer} tone="neutral" />
              ) : (
                <AppText variant="bodySm" color={colors.slate400} style={{ fontFamily: 'Manrope_600SemiBold' }}>
                  Not recorded
                </AppText>
              )
            }
          />
        </DetailSection>

        <DetailSection title="Inspection Details">
          <View style={{ padding: 16, gap: 14 }}>
            <TextField
              label="Cell Local Number"
              mono
              autoCapitalize="characters"
              autoCorrect={false}
              value={values.cellLocalNumber}
              onChangeText={(text) => setField('cellLocalNumber', text)}
              placeholder="Not recorded"
              // Live: the cell number is assigned by CellOS at upload.
              editable={!measurementsAreArrivalValues}
              error={errors.cellLocalNumber}
              right={<Icon name="grid-view" size={20} color={colors.slate400} />}
            />

            <MeasurementField label="Cell Weight" unit="kg" field="cellWeightG" values={values} errors={errors} setField={setField} />
            <MeasurementField label="Cell Voltage (OCV)" unit="V" field="cellVoltageV" values={values} errors={errors} setField={setField} />
            <MeasurementField label="ACIR (1kHz)" unit="mΩ" field="acirMohm" values={values} errors={errors} setField={setField} />
          </View>
        </DetailSection>

        <DetailSection title="Visual Inspection">
          <View style={{ padding: 16, gap: 14 }}>
            <SelectField
              label="Cell Status"
              value={values.visualInspectionStatus}
              options={VISUAL_INSPECTION_STATUSES}
              allowClear={false}
              error={errors.visualInspectionStatus}
              onChange={(status) => status && setField('visualInspectionStatus', status as VisualInspectionStatus)}
            />
            <TextField
              label={REMARKS_REQUIRED_STATUSES.includes(values.visualInspectionStatus) ? 'Remarks (required)' : 'Remarks'}
              multiline
              maxLength={MAX_REMARKS_LENGTH}
              value={values.remarks}
              onChangeText={(text) => setField('remarks', text)}
              placeholder={REMARKS_REQUIRED_STATUSES.includes(values.visualInspectionStatus) ? 'Describe the issue' : 'Optional'}
              error={errors.remarks}
              accessibilityLabel="Remarks"
            />
          </View>
        </DetailSection>
      </KeyboardAwareScrollView>

      <View
        style={{
          flexDirection: 'row',
          gap: 12,
          paddingHorizontal: 16,
          paddingTop: 12,
          // The keyboard covers the system navigation bar area, so the extra inset is only needed when it is closed.
          paddingBottom: (keyboardVisible ? 0 : insets.bottom) + 12,
          backgroundColor: colors.surface,
          borderTopWidth: 1,
          borderTopColor: colors.slate200,
        }}
      >
        <Button label="Cancel" icon="close" variant="outline" onPress={onCancel} disabled={saving} style={{ flex: 1 }} testID="edit-cancel-button" />
        <Button label="Save Changes" icon="save" onPress={onSave} loading={saving} style={{ flex: 1.3 }} testID="edit-save-button" />
      </View>

      <ConfirmDialog
        visible={discardOpen}
        icon="edit-off"
        title="Discard changes?"
        message="You have unsaved changes to this cell. If you leave now they will be lost."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        onConfirm={confirmDiscard}
        onCancel={() => setDiscardOpen(false)}
      />
    </KeyboardAvoider>
  );
}

/** 05 - Edit Cell */
export default function EditCellScreen() {
  const { id, scanned } = useLocalSearchParams<{ id: string; scanned?: string }>();
  const router = useRouter();
  const { status, canWrite } = useAuth();
  // Open instantly from the last known copy; the latest copy loads in the background.
  const { cell, state, error, retry } = useCell(id, { showKnownFirst: true });

  // The form is built once, from the first copy it sees. A later background refresh must never replace it:
  // that would change the fields under the user's fingers and the version their save is checked against.
  const [formCell, setFormCell] = useState<CellRecord | null>(null);
  if (cell && (formCell === null || formCell.id !== cell.id)) setFormCell(cell);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      {status === 'loading' ? (
        <LoadingState label="Loading..." />
      ) : !canWrite ? (
        <MessageState icon="lock-outline" title="Read-only access" message="Your account can view cells but cannot edit them." actionLabel="Back" onAction={() => router.back()} />
      ) : state === 'loading' ? (
        <LoadingState label="Loading cell..." />
      ) : state === 'not_found' ? (
        <MessageState icon="search-off" title="Cell not found" message="It may have been deleted." actionLabel="Back" onAction={() => router.back()} />
      ) : state === 'error' || !cell || !formCell ? (
        <MessageState tone="danger" icon="cloud-off" title="Could not load this cell" message={error ?? undefined} actionLabel="Retry" onAction={retry} />
      ) : (
        <EditForm key={formCell.id} cell={formCell} latestVersion={cell.version} justScanned={scanned === '1'} />
      )}
    </View>
  );
}
