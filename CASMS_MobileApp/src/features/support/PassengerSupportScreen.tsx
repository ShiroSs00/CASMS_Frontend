import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerButton } from '@/components/passenger/PassengerButton';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { ActionRow, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { appEntryTokens as entry, brand, lightTheme, spacing, statusColors } from '@/constants/ocevie';
import { useAuth } from '@/features/auth/session-store';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';

const onboardQuestions = [
  {
    id: 'voyage',
    title: 'Tôi xem thông tin chuyến đi và cabin ở đâu?',
    answer: 'Mở Trang chủ hoặc mục Khám phá tàu để xem thông tin tàu, cabin, boong tàu và hải trình của chuyến đi hiện tại.',
  },
  {
    id: 'time',
    title: 'Giờ tập trung và hạn có mặt trên tàu xem ở đâu?',
    answer: 'Vào Lịch trình, chọn ngày rồi mở thông tin điểm dừng hoặc tour. Các mốc giờ hiển thị theo giờ thiết bị và có giờ tàu/cảng tham chiếu trong chi tiết. Thông báo trực tiếp của thủy thủ đoàn luôn cần được tuân thủ.',
  },
  {
    id: 'connection',
    title: 'Tôi phải làm gì khi mất kết nối?',
    answer: 'Kiểm tra Wi-Fi hoặc kết nối dữ liệu rồi kéo xuống để tải lại. Dữ liệu cũ có thể chưa phản ánh thay đổi mới nhất. Hãy hỏi nhân sự trên tàu trước khi rời tàu hoặc tham gia hoạt động.',
  },
  {
    id: 'services',
    title: 'Làm sao để gửi và theo dõi yêu cầu dịch vụ?',
    answer: 'Vào Dịch vụ trên tàu, chọn dịch vụ và gửi yêu cầu. Bạn có thể theo dõi trạng thái xử lý trong mục Yêu cầu của tôi; đội ngũ trên tàu sẽ xác nhận khả năng phục vụ.',
  },
];

export function PassengerSupportScreen({ recovery = false }: { recovery?: boolean }) {
  const nav = usePassengerNavigation();
  const { topic } = useLocalSearchParams<{ topic?: string }>();
  const [expanded, setExpanded] = useState<string | null>(null);
  const authenticated = useAuth(state => state.status === 'authenticated');
  const preLoginMode = recovery || !authenticated;

  if (preLoginMode) {
    return (
      <PassengerScaffold detail title="Hỗ trợ đăng nhập">
        <ScrollView contentContainerStyle={ui.content} bounces={false}>
          <View style={styles.intro}>
            <Text style={styles.title} accessibilityRole="header">
              {recovery ? 'Khôi phục quyền truy cập' : 'Cần hỗ trợ đăng nhập?'}
            </Text>
            <Text style={ui.body}>
              Tài khoản hành khách được cấp gắn với chuyến đi của bạn. Nếu quên mật khẩu hoặc chưa thể đăng nhập, vui lòng liên hệ đơn vị đã cấp tài khoản để được hỗ trợ đặt lại.
            </Text>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Trước khi liên hệ</Text>
            <View style={styles.checklist}>
              <Text style={ui.body}>• Chuẩn bị tên đăng nhập và thông tin chuyến đi của bạn.</Text>
              <Text style={ui.body}>• Kiểm tra lại kết nối mạng trên thiết bị nếu thấy báo lỗi kết nối.</Text>
              <Text style={ui.body}>• Không chia sẻ mật khẩu hoặc mã xác thực cho người khác.</Text>
            </View>
          </View>

          <View style={ui.card}>
            <Text style={ui.sectionTitle}>Nếu bạn đã có mặt trên tàu</Text>
            <Text style={ui.body}>
              Vui lòng đến quầy lễ tân hoặc gặp nhân sự phục vụ hành khách gần nhất để được hỗ trợ trực tiếp.
            </Text>
          </View>

          <View style={[styles.safety, topic === 'safety' && styles.focusSafety]}>
            <MaterialIcon name="error" color={statusColors.error.foreground} size={24} />
            <View style={styles.safetyBody}>
              <Text style={styles.safetyTitle}>Tình huống khẩn cấp</Text>
              <Text style={ui.body}>
                Báo ngay cho nhân sự gần nhất hoặc đến quầy lễ tân. Không chờ phản hồi trong ứng dụng khi có tình huống khẩn cấp.
              </Text>
            </View>
          </View>

          <View style={styles.backAction}>
            <PassengerButton label="Quay lại đăng nhập" onPress={() => { nav.replaceScreen('/login'); }} />
          </View>
        </ScrollView>
      </PassengerScaffold>
    );
  }

  return (
    <PassengerScaffold detail title="Hỗ trợ hành khách">
      <ScrollView contentContainerStyle={ui.content}>
        <View style={[styles.safety, topic === 'safety' && styles.focusSafety]}>
          <MaterialIcon name="error" color={statusColors.error.foreground} size={26} />
          <View style={styles.safetyBody}>
            <Text style={styles.safetyTitle}>An toàn trên tàu & tình huống khẩn cấp</Text>
            <Text style={ui.body}>
              Báo ngay cho nhân sự trên tàu gần nhất hoặc đến quầy lễ tân. Tuân theo chỉ dẫn của thủy thủ đoàn và hướng dẫn an toàn tại cabin.
            </Text>
            <Text style={ui.caption}>Không chờ phản hồi trong ứng dụng khi có tình huống khẩn cấp.</Text>
          </View>
        </View>

        <View style={styles.section}>
          <SectionHeading title="Hỗ trợ theo chủ đề" />
          <View style={ui.actionList}>
            <ActionRow
              title="Chuyến đi, tàu & cabin"
              icon="directions_boat"
              onPress={() => { nav.openDetail('/cruise'); }}
            />
            <ActionRow
              title="Xem yêu cầu dịch vụ của tôi"
              icon="room_service"
              onPress={() => { nav.openDetail({ pathname: '/passenger-services', params: { tab: 'requests' } }); }}
            />
            <ActionRow
              title="Thẻ hành khách & nhận thẻ"
              icon="qr_code_2"
              onPress={() => { nav.openDetail('/passenger-qr'); }}
            />
            <ActionRow
              title="Thông báo của tôi"
              icon="notifications"
              onPress={() => { nav.openTab('/notifications'); }}
            />
          </View>
        </View>

        <View style={ui.card}>
          <Text style={ui.sectionTitle}>Quầy dịch vụ hành khách</Text>
          <Text style={ui.body}>
            Hỗ trợ thủ tục lên tàu, thẻ hành khách, lịch trình, dịch vụ và đối soát chi tiêu trong chuyến đi. Vui lòng liên hệ trực tiếp nhân sự tại quầy khi cần trợ giúp.
          </Text>
        </View>

        <View style={styles.faq}>
          <SectionHeading title="Câu hỏi thường gặp" />
          {onboardQuestions.map(item => (
            <View key={item.id} style={styles.question}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: expanded === item.id }}
                onPress={() => setExpanded(value => (value === item.id ? null : item.id))}
                style={styles.questionButton}>
                <Text style={styles.questionTitle}>{item.title}</Text>
                <MaterialIcon name={expanded === item.id ? 'expand_less' : 'expand_more'} color={brand.teal} size={20} />
              </Pressable>
              {expanded === item.id && <Text style={styles.answer}>{item.answer}</Text>}
            </View>
          ))}
        </View>
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  intro: { gap: 8 },
  title: { ...entry.typography.title, fontSize: 22, lineHeight: 30, color: entry.text.onLight },
  checklist: { gap: 8 },
  backAction: { marginTop: 4 },
  section: { gap: spacing.sm },
  safety: {
    flexDirection: 'row',
    gap: 12,
    padding: 18,
    borderRadius: 18,
    backgroundColor: statusColors.error.background,
    borderWidth: 1,
    borderColor: statusColors.error.background,
  },
  focusSafety: { borderColor: statusColors.error.foreground },
  safetyBody: { flex: 1, gap: 6 },
  safetyTitle: { color: statusColors.error.foreground, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  faq: { gap: 10 },
  question: {
    backgroundColor: lightTheme.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: lightTheme.divider,
  },
  questionButton: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    padding: 18,
    minHeight: 60,
  },
  questionTitle: { flex: 1, color: brand.navy, fontSize: 14, lineHeight: 22, fontWeight: '600' },
  answer: { paddingHorizontal: 18, paddingBottom: 18, color: lightTheme.textSecondary, fontSize: 14, lineHeight: 23 },
});
