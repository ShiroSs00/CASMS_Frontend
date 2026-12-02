import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { CardReadError, createCardReader } from './card-reader';

export type NfcHardwareStatus = 'ready' | 'disabled' | 'unsupported' | 'unavailable';

export async function readNfcHardwareStatus(): Promise<NfcHardwareStatus> {
  if (Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient') {
    return 'unavailable';
  }
  let native: typeof import('react-native-nfc-manager');
  try {
    native = await import('react-native-nfc-manager');
  } catch {
    return 'unavailable';
  }
  const { default: manager } = native;
  try {
    const supported = await manager.isSupported();
    if (!supported) return 'unsupported';
    const enabled = await manager.isEnabled();
    return enabled ? 'ready' : 'disabled';
  } catch {
    return 'unavailable';
  }
}

export const cardReader = createCardReader(async () => {
  if (Platform.OS === 'web' || Constants.executionEnvironment === 'storeClient') {
    throw new CardReadError('unavailable');
  }
  let native: typeof import('react-native-nfc-manager');
  try {
    native = await import('react-native-nfc-manager');
  } catch {
    throw new CardReadError('unavailable');
  }
  const { default: manager, NfcTech, NfcError } = native;
  return {
    supported: () => manager.isSupported(),
    enabled: () => manager.isEnabled(),
    start: () => manager.start(),
    request: async () => {
      try {
        return await manager.requestTechnology(
          Platform.OS === 'ios'
            ? [NfcTech.MifareIOS, NfcTech.IsoDep, NfcTech.Iso15693IOS]
            : [NfcTech.NfcA, NfcTech.NfcB, NfcTech.IsoDep, NfcTech.NfcV],
          { alertMessage: 'Giữ thẻ hành khách gần vùng đọc NFC.' },
        );
      } catch (error) {
        if (error instanceof NfcError.UserCancel) throw new CardReadError('cancelled');
        if (error instanceof NfcError.RadioDisabled) throw new CardReadError('disabled');
        throw new CardReadError('read');
      }
    },
    tag: () => manager.getTag({ readNdef: false }),
    cancel: () => manager.cancelTechnologyRequest({ throwOnError: false }),
  };
});

export function cardReadMessage(error: unknown) {
  if (error instanceof CardReadError) {
    return {
      unavailable: 'NFC cần bản ứng dụng hỗ trợ đọc thẻ. Trình duyệt và Expo Go không hỗ trợ.',
      unsupported: 'Thiết bị này không hỗ trợ đọc thẻ NFC.',
      disabled: 'NFC đang tắt. Bật NFC trong Cài đặt thiết bị rồi thử lại.',
      cancelled: 'Đã hủy thao tác đọc thẻ.',
      busy: 'Đang kết thúc phiên đọc trước. Vui lòng thử lại sau giây lát.',
      invalid: 'Không đọc được mã thẻ phù hợp. Vui lòng dùng thẻ hành khách hợp lệ tại quầy.',
      read: 'Không đọc được thẻ. Giữ một thẻ sát vùng đọc NFC rồi thử lại.',
    }[error.reason];
  }
  return 'Không khởi tạo được đầu đọc NFC. Kiểm tra thiết bị rồi thử lại.';
}
