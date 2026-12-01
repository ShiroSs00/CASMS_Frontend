import { useMemo } from 'react';
import { useSelectedItinerary } from '@/features/itinerary/itinerary-api';
import { passengerApi, usePassengerQuery } from '@/features/passenger-actions/passenger-hooks';
import { filterVoyageNotifications } from './notification-contracts';

/** Shared Active Voyage notification inbox and unread count for both tab badge and Notifications screen. */
export function useVoyageNotifications() {
  const trip = useSelectedItinerary();
  const inbox = usePassengerQuery(['notifications'], passengerApi.notifications, 'NOTIFICATION_READ');
  const bookingPassengerId = trip.voyageStatus === 'ready' ? trip.voyage?.bookingPassengerId : undefined;

  const scopedRows = useMemo(
    () => (trip.voyageStatus === 'ready' && !inbox.error
      ? filterVoyageNotifications(inbox.data ?? [], bookingPassengerId)
      : []),
    [trip.voyageStatus, inbox.error, inbox.data, bookingPassengerId],
  );

  const unreadRows = useMemo(() => scopedRows.filter(item => !item.readAt), [scopedRows]);
  const unreadCount = trip.voyageStatus === 'ready' && inbox.isSuccess && !inbox.error
    ? unreadRows.length
    : null;

  return {
    trip,
    inbox,
    scopedRows,
    unreadRows,
    unreadCount,
  };
}
