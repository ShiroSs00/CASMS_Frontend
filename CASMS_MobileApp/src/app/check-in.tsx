import { DeferredFeatureScreen } from '@/features/auth/VerifiedPassengerGuard';
export default function CheckInRoute() {
  return (
    <DeferredFeatureScreen
      title="Trạng thái check-in"
      description="Thủ tục check-in được nhân viên vận hành thực hiện tại cảng. Bạn có thể xem trạng thái check-in hiện tại trên màn hình Trang chủ."
    />
  );
}
