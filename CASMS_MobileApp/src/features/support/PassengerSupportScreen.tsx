import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MaterialIcon } from '@/components/passenger/MaterialIcon';
import { PassengerScaffold } from '@/components/passenger/PassengerScaffold';
import { StatusBanner } from '@/components/passenger/StatusBanner';
import { ActionRow, SectionHeading, ui } from '@/components/passenger/PassengerUI';
import { BentoCard, PrimaryButton, space, typography, useThemeTokens } from '@/design-system';
import { useAuth } from '@/features/auth/session-store';
import { usePassengerNavigation } from '@/hooks/use-passenger-navigation';

const onboardQuestions = [
  {
    id: 'voyage',
    title: 'Tôi xem thông tin chuyến đi và cabin ở đâu?',
    answer: 'Mở Trang chủ hoặc Bản đồ tàu để xem thông tin tàu, cabin, tầng boong và lịch trình chuyến đi.',
  },
  {
    id: 'time',
    title: 'Giờ tập trung và hạn lên tàu xem ở đâu?',
    answer: 'Vào Lịch trình để xem giờ dự kiến và thực tế từng cảng. Luôn tuân thủ thông báo trực tiếp từ thủy thủ đoàn.',
  },
  {
    id: 'connection',
    title: 'Tôi phải làm gì khi mất kết nối?',
    answer: 'Kiểm tra Wi-Fi/4G rồi kéo xuống để tải lại. Khi ngoại tuyến, bạn vẫn có thể mở dữ liệu chuyến đi đã lưu tạm.',
  },
  {
    id: 'services',
    title: 'Tôi xem quyền lợi dịch vụ và hoạt động ở đâu?',
    answer: 'Vào mục Dịch vụ để xem các gói quyền lợi, khung giờ tổ chức và lịch sử sử dụng đã ghi nhận.',
  },
];

export function PassengerSupportScreen({ recovery = false }: { recovery?: boolean }) {
  const nav = usePassengerNavigation();
  const { colors } = useThemeTokens();
  const [expanded, setExpanded] = useState<string | null>(null);
  const authenticated = useAuth(state => state.status === 'authenticated');
  const preLoginMode = recovery || !authenticated;

  if (preLoginMode) {
    return (
      <PassengerScaffold detail title="Hỗ trợ đăng nhập">
        <ScrollView contentContainerStyle={ui.content} bounces={false}>
          <View style={styles.intro}>
            <Text style={[typography.h1, { color: colors.textPrimary }]} accessibilityRole="header">
              {recovery ? 'Khôi phục quyền truy cập' : 'Cần hỗ trợ đăng nhập?'}
            </Text>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Liên hệ đơn vị cấp tài khoản hoặc quầy lễ tân trên tàu để được hỗ trợ đặt lại mật khẩu.
            </Text>
          </View>

          <BentoCard variant="glass" density="spacious">
            <Text style={[typography.h3, { color: colors.textPrimary }]}>Trước khi liên hệ</Text>
            <View style={styles.checklist}>
              <Text style={[typography.body, { color: colors.textSecondary }]}>• Chuẩn bị tên đăng nhập và mã đặt chỗ.</Text>
              <Text style={[typography.body, { color: colors.textSecondary }]}>• Kiểm tra lại kết nối mạng trên thiết bị.</Text>
              <Text style={[typography.body, { color: colors.textSecondary }]}>• Không chia sẻ mật khẩu cho người khác.</Text>
            </View>
          </BentoCard>

          <BentoCard variant="glass" density="spacious">
            <Text style={[typography.h3, { color: colors.textPrimary }]}>Nếu bạn đã có mặt trên tàu</Text>
            <Text style={[typography.body, { color: colors.textSecondary }]}>
              Đến quầy lễ tân hoặc gặp nhân sự phục vụ hành khách gần nhất để được hỗ trợ trực tiếp.
            </Text>
          </BentoCard>

          <StatusBanner
            tone="error"
            title="Tình huống khẩn cấp"
            message="Báo ngay cho nhân sự gần nhất hoặc quầy lễ tân. Không chờ phản hồi qua ứng dụng."
          />

          <PrimaryButton label="Quay lại đăng nhập" onPress={() => { nav.replaceScreen('/login'); }} />
        </ScrollView>
      </PassengerScaffold>
    );
  }

  return (
    <PassengerScaffold detail title="Hỗ trợ hành khách">
      <ScrollView contentContainerStyle={ui.content}>
        <StatusBanner
          tone="error"
          title="An toàn & tình huống khẩn cấp"
          message="Báo ngay cho thủy thủ đoàn gần nhất hoặc quầy lễ tân. Không chờ phản hồi qua ứng dụng."
        />

        <View style={styles.section}>
          <SectionHeading title="Hỗ trợ nhanh" />
          <BentoCard variant="glass" density="compact" style={styles.listCard}>
            <ActionRow
              title="Bản đồ tàu & cabin"
              icon="directions_boat"
              onPress={() => { nav.openDetail('/ship-explorer'); }}
            />
            <ActionRow
              title="Dịch vụ & quyền lợi"
              icon="room_service"
              onPress={() => { nav.openDetail('/passenger-services'); }}
            />
            <ActionRow
              title="Thẻ hành khách QR"
              icon="qr_code_2"
              onPress={() => { nav.openDetail('/passenger-qr'); }}
            />
          </BentoCard>
        </View>

        <View style={styles.faq}>
          <SectionHeading title="Câu hỏi thường gặp" />
          {onboardQuestions.map(item => (
            <BentoCard key={item.id} variant="glass" density="compact" style={styles.faqCard}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: expanded === item.id }}
                hitSlop={4}
                onPress={() => setExpanded(value => (value === item.id ? null : item.id))}
                style={styles.questionButton}>
                <Text style={[typography.bodyStrong, { color: colors.textPrimary, flex: 1 }]}>{item.title}</Text>
                <MaterialIcon
                  name={expanded === item.id ? 'expand_less' : 'expand_more'}
                  color={colors.accent}
                  size={20}
                />
              </Pressable>
              {expanded === item.id && (
                <Text style={[typography.body, styles.answer, { color: colors.textSecondary }]}>{item.answer}</Text>
              )}
            </BentoCard>
          ))}
        </View>
      </ScrollView>
    </PassengerScaffold>
  );
}

const styles = StyleSheet.create({
  intro: { gap: space.xs },
  checklist: { gap: space.xs },
  section: { gap: space.xs },
  listCard: { padding: 0, gap: 0 },
  faq: { gap: space.sm },
  faqCard: { padding: 0, gap: 0 },
  questionButton: {
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'center',
    padding: space.md,
    minHeight: 54,
  },
  answer: {
    paddingHorizontal: space.md,
    paddingBottom: space.md,
  },
});
