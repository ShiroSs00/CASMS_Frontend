import type { PersistedOfflineSessionBundle } from './offline-session-api';
import type { SnapshotOffering } from './offline-snapshot-verifier';
import type { JournalRecord } from './transaction-journal';

export type OfflinePassengerCheckinOverlayState =
  | 'NOT_CHECKED_IN'
  | 'SAVED_ON_DEVICE'
  | 'SERVER_CONFIRMED'
  | 'NEEDS_REVIEW';

export type OfflinePassengerRowViewModel = {
  bookingPassengerId: string;
  /** Initials only from verified snapshot — NEVER fabricated full names, booking codes, or cabins. */
  displayInitials: string;
  snapshotCheckinStatus: string;
  effectiveCheckinState: OfflinePassengerCheckinOverlayState;
  checkinStateLabel: string;
  pendingCheckinLocalTxId: string | null;
  eligibleCruiseOfferingIds: string[];
};

export type OfflineOperationalViewModel = {
  cruiseId: string;
  cruiseCode: string;
  shipId: string;
  shipAreaId: string | null;
  posPlacementId: string | null;
  snapshotVersion: number;
  captureValidUntil: string;
  uploadValidUntil: string;
  verifiedAtMs: number;
  passengers: OfflinePassengerRowViewModel[];
  offerings: SnapshotOffering[];
};

function labelForOverlayState(state: OfflinePassengerCheckinOverlayState): string {
  switch (state) {
    case 'NOT_CHECKED_IN':
      return 'Chưa check-in';
    case 'SAVED_ON_DEVICE':
      return 'Đã lưu check-in trên thiết bị (chờ đồng bộ)';
    case 'SERVER_CONFIRMED':
      return 'Đã xác nhận trên máy chủ';
    case 'NEEDS_REVIEW':
      return 'Cần đối soát';
  }
}

/**
 * MOB07-R03: Derives the complete offline operational workspace view-model strictly from a
 * verified persisted snapshot bundle overlaid with durable journal records.
 * - Never fabricates passenger full names, booking codes, or cabins not present in the snapshot.
 * - Clearly separates local pending check-in from server-confirmed check-in.
 */
export function buildOfflineOperationalViewModel(
  bundle: PersistedOfflineSessionBundle,
  journalRecords: JournalRecord[],
): OfflineOperationalViewModel {
  const checkinByPaxId = new Map<string, JournalRecord>();
  for (const rec of journalRecords) {
    if (rec.operationKind !== 'OFFLINE_CHECK_IN' && rec.operationKind !== 'ONLINE_CHECK_IN') continue;
    if (rec.cruiseId.toLowerCase() !== bundle.session.cruiseId.toLowerCase()) continue;
    const paxId =
      typeof rec.payload?.bookingPassengerId === 'string'
        ? rec.payload.bookingPassengerId.toLowerCase()
        : ((rec.payload?.envelope as { bookingPassengerId?: string } | undefined)?.bookingPassengerId ?? '').toLowerCase();
    if (!paxId) continue;
    const prev = checkinByPaxId.get(paxId);
    if (!prev || rec.updatedAtMs >= prev.updatedAtMs) {
      checkinByPaxId.set(paxId, rec);
    }
  }

  const passengers: OfflinePassengerRowViewModel[] = bundle.snapshot.payload.passengers.map(pax => {
    const snapChecked = pax.checkinStatus.trim().toUpperCase() === 'CHECKED_IN';
    const localRec = checkinByPaxId.get(pax.bookingPassengerId.toLowerCase()) ?? null;

    let effective: OfflinePassengerCheckinOverlayState = 'NOT_CHECKED_IN';
    let pendingTxId: string | null = null;

    if (snapChecked || (localRec && localRec.state === 'CONFIRMED' && localRec.serverReceived)) {
      effective = 'SERVER_CONFIRMED';
    } else if (localRec && (localRec.state === 'NEEDS_REVIEW' || localRec.state === 'UNCERTAIN' || localRec.state === 'RECONCILIATION_REQUIRED')) {
      effective = 'NEEDS_REVIEW';
      pendingTxId = localRec.localTxId;
    } else if (localRec && (localRec.state === 'READY' || localRec.state === 'SENDING')) {
      effective = 'SAVED_ON_DEVICE';
      pendingTxId = localRec.localTxId;
    }

    return {
      bookingPassengerId: pax.bookingPassengerId,
      displayInitials: pax.displayInitials,
      snapshotCheckinStatus: pax.checkinStatus,
      effectiveCheckinState: effective,
      checkinStateLabel: labelForOverlayState(effective),
      pendingCheckinLocalTxId: pendingTxId,
      eligibleCruiseOfferingIds: pax.eligibleCruiseOfferingIds,
    };
  });

  return {
    cruiseId: bundle.session.cruiseId,
    cruiseCode: bundle.snapshot.payload.cruiseCode,
    shipId: bundle.snapshot.metadata.shipId,
    shipAreaId: bundle.snapshot.payload.shipAreaId,
    posPlacementId: bundle.snapshot.metadata.posPlacementId,
    snapshotVersion: bundle.session.snapshotVersion,
    captureValidUntil: bundle.session.captureValidUntil,
    uploadValidUntil: bundle.session.uploadValidUntil,
    verifiedAtMs: bundle.snapshot.verifiedAtMs,
    passengers,
    offerings: bundle.snapshot.payload.offerings,
  };
}
