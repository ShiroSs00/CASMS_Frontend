import { Text, View } from 'react-native';
import { spacing } from '@/constants/ocevie';
import { ui } from '@/components/passenger/PassengerUI';
import { dateTime } from './passenger-model';
import type { Entitlement } from './onboard-contracts';

const inclusions: Record<string, string> = { INCLUDED: 'Đã bao gồm', UNLIMITED_INCLUDED: 'Đã bao gồm, không giới hạn theo gói', LIMITED_INCLUDED: 'Đã bao gồm theo định mức', OPTIONAL: 'Cần xác nhận mua thêm', NOT_INCLUDED: 'Không bao gồm trong gói' };
const entitlementStates: Record<string, string> = { ACTIVE: 'Đang hiệu lực', INACTIVE: 'Không còn hiệu lực' };
const operationStates: Record<string, string> = { PENDING: 'Đang chờ xác nhận', CONFIRMED: 'Đã xác nhận, chờ tham gia', REQUESTED: 'Đang chờ tiếp nhận', ACCEPTED: 'Đã tiếp nhận', IN_PROGRESS: 'Đang thực hiện', COMPLETED: 'Đã hoàn tất', CANCELLED: 'Đã hủy', REJECTED: 'Đã từ chối' };
export function EntitlementSummary({ rows }: { rows: Entitlement[] }) {
  return <>{rows.map(row => <View key={row.grantId} style={{ gap: spacing.sm }}>
    <Text style={ui.sectionTitle}>{row.benefitName}</Text>
    {!!row.sourcePackageName && <Text style={ui.body}>{row.sourcePackageName}</Text>}
    <Text style={ui.body}>{inclusions[row.inclusion] ?? 'Quyền lợi cần được kiểm tra tại quầy'}</Text>
    <Text style={ui.body}>Trạng thái: {entitlementStates[row.status] ?? 'Cần kiểm tra tại quầy'}</Text>
    <Text style={ui.body}>Được cấp: {row.grantedQuantity ?? 'Chưa có số liệu'} · Đã dùng: {row.usedQuantity ?? 'Chưa có số liệu'} · Còn lại: {row.remainingQuantity ?? 'Chưa có số liệu'}</Text>
    {!!(row.serviceUnitCode || row.usageUnit) && <Text style={ui.caption}>Đơn vị: {row.serviceUnitCode ?? row.usageUnit}</Text>}
    {(row.usageStartsAt || row.usageEndsAt) && <Text style={ui.caption}>Thời hạn: {dateTime(row.usageStartsAt)} – {dateTime(row.usageEndsAt)}</Text>}
    {row.occurrences.map(resource => <Text key={resource.resourceType + resource.resourceId} style={ui.body}>
      {resource.resourceType === 'SERVICE' ? 'Dịch vụ' : resource.resourceType === 'ACTIVITY' ? 'Hoạt động' : 'Tour'}: {resource.name}
    </Text>)}
    {!!row.registrations.length && <Text style={ui.caption}>Các lượt đăng ký và yêu cầu liên quan (số lượng theo từng thao tác):</Text>}
    {row.registrations.map(operation => <Text key={operation.operation_type + operation.operation_id} style={ui.body}>
      {operation.operation_type === 'REGISTRATION' ? 'Đăng ký' : operation.operation_type === 'SERVICE_REQUEST' ? 'Yêu cầu dịch vụ' : 'Thao tác liên quan'}
      {' · '}{operationStates[operation.status] ?? 'Cần kiểm tra trạng thái tại quầy'}{' · Số lượng '}{operation.quantity}
    </Text>)}
    <Text style={ui.caption}>{row.canRegister ? 'Hệ thống xác nhận quyền lợi đang đủ điều kiện đăng ký.' : 'Quyền lợi hiện chưa đủ điều kiện đăng ký.'}</Text>
    {row.blockers.map((blocker, index) => <Text key={blocker.code + index} style={ui.body}>{blocker.message}</Text>)}
  </View>)}</>;
}
