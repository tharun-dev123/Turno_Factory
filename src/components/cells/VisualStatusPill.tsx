import { Pill, type PillTone } from '@/components/ui/Pill';
import type { VisualInspectionStatus } from '@/models/cell';

/** Status -> pill tone (also used for the status counts on All Batches). */
export const VISUAL_STATUS_TONE: Record<VisualInspectionStatus, PillTone> = {
  Pending: 'neutral',
  Review: 'warning',
  Accepted: 'success',
  Rejected: 'danger',
};

/** Coloured label for a visual inspection status. */
export function VisualStatusPill({ status, size }: { status: VisualInspectionStatus; size?: 'sm' | 'md' }) {
  return <Pill label={status} tone={VISUAL_STATUS_TONE[status]} dot size={size} />;
}
