import { useEffect, useRef } from 'react';
import { useAuth } from '@/features/auth/session-store';
import { getApiUrl } from '@/lib/api';
import { onboardScopeIsCurrent } from './onboard-contracts';
import { passengerApi, usePassengerContext, usePassengerQuery, useSingleVoyage } from './passenger-hooks';
import { useVoyageSelection } from './voyage-selection';

export function useOnboardKey() {
  const { context, voyage, activationSeq } = useSingleVoyage();
  return JSON.stringify([
    getApiUrl(),
    context.owner,
    context.auth.session?.signedInAt,
    activationSeq,
    voyage?.bookingId,
    voyage?.bookingPassengerId,
    voyage?.cruiseId,
    voyage?.itineraryId,
  ]);
}

/** Active Voyage onboard context; route bookingId never overrides the active voyage. */
export function useOnboardSelection(requestedBookingId = '') {
  const single = useSingleVoyage();
  const requested = requestedBookingId.trim().toLowerCase();
  const routeMismatch = !!requested && !!single.bookingId && requested !== single.bookingId.toLowerCase();
  return {
    context: single.context,
    source: single.source,
    status: single.status,
    voyage: single.voyage,
    activationSeq: single.activationSeq,
    booking: single.booking,
    person: single.person,
    cruise: single.cruise,
    bookingId: single.bookingId,
    bookingPassengerId: single.bookingPassengerId,
    cruiseId: single.cruiseId,
    itineraryId: single.itineraryId,
    lifecycle: single.lifecycle,
    allowsActions: single.allowsActions,
    routeMismatch,
    ready: single.ready && !routeMismatch,
  };
}

export function useOnboardEntitlements(selection: ReturnType<typeof useOnboardSelection>) {
  return usePassengerQuery(
    ['entitlements', selection.bookingId, selection.bookingPassengerId, selection.cruiseId, selection.activationSeq],
    signal => passengerApi.entitlements(selection.bookingId, signal),
    'BOOKING_READ',
    !!selection.bookingId && !!selection.bookingPassengerId && !selection.routeMismatch,
  );
}

export function useAvailableCruiseBundles(selection: ReturnType<typeof useOnboardSelection>) {
  return usePassengerQuery(
    ['cruise-bundles', selection.cruiseId, selection.activationSeq],
    signal => passengerApi.availableBundles(selection.cruiseId, signal),
    'BOOKING_READ',
    !!selection.cruiseId && !selection.routeMismatch,
  );
}

export function useOnboardGuard(selection: ReturnType<typeof useOnboardSelection>) {
  const context = usePassengerContext();
  const mounted = useRef(true);
  const backend = getApiUrl();
  const owner = context.owner;
  const epoch = context.auth.session?.signedInAt;
  const activationSeq = selection.activationSeq;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  return () => {
    const current = useAuth.getState();
    const chosen = useVoyageSelection.getState().selection;
    if (
      !mounted.current
      || selection.routeMismatch
      || !onboardScopeIsCurrent(
        {
          backend,
          owner,
          epoch,
          bookingId: selection.bookingId,
          bookingPassengerId: selection.bookingPassengerId,
          ...(activationSeq > 0 ? { activationSeq } : {}),
        },
        {
          backend: getApiUrl(),
          owner: current.session?.user.id,
          epoch: current.session?.signedInAt,
          expiresAt: current.session?.expiresAt,
          authenticated: current.status === 'authenticated',
        },
        chosen,
        Date.now(),
      )
    ) {
      throw new Error('Hồ sơ hoặc phiên đã thay đổi. Hãy kiểm tra lại trước khi tiếp tục.');
    }
  };
}
