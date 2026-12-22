import { useLocalSearchParams } from 'expo-router';
import { VerifiedPassengerGuard } from '@/features/auth/VerifiedPassengerGuard';
import { CleanCoreBookingDetailScreen } from '@/features/passenger-clean-core/PassengerCleanCoreScreens';
export default function PassengerBookingDetailRoute() {
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const normalized = Array.isArray(bookingId) ? bookingId[0] : bookingId;
  return (
    <VerifiedPassengerGuard>
      <CleanCoreBookingDetailScreen bookingId={normalized} />
    </VerifiedPassengerGuard>
  );
}
