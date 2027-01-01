export type PosSelectableOffering = {
  menuId: string | null;
  menuItems: { productId: string; enabled: boolean }[];
};

/**
 * V5.1 R01 + F02: Pure guard ensuring POS service usage is always backed by a ready
 * verified snapshot offering, requires an enabled menu product whenever menuId !== null
 * (even if menuItems is empty or all disabled — matching BE TripOperationsService & OfflineSyncService),
 * and validates quantity (1..100 integer) when a product is selected.
 */
export function getPosSelectionBlockReason(input: {
  offeringsCount: number;
  selectedOffering: PosSelectableOffering | null;
  selectedProductId: string;
  catalogReady?: boolean;
  quantityInput?: string;
}): string | null {
  if (input.catalogReady === false) {
    return 'Danh mục dịch vụ chưa sẵn sàng hoặc đã hết hạn. Hãy tải lại danh mục.';
  }
  if (input.offeringsCount === 0) {
    return 'Cần tải danh mục dịch vụ đã xác minh trước khi ghi nhận.';
  }
  if (!input.selectedOffering) {
    return 'Vui lòng chọn dịch vụ tại quầy trước khi ghi nhận.';
  }
  const requiresMenuProduct =
    typeof input.selectedOffering.menuId === 'string' && input.selectedOffering.menuId.trim().length > 0;
  const enabledMenuItems = input.selectedOffering.menuItems.filter(m => m.enabled);
  if (requiresMenuProduct) {
    if (enabledMenuItems.length === 0) {
      return 'Thực đơn hiện không có món khả dụng — cập nhật danh mục/liên hệ quản lý.';
    }
    const cleanProductId = input.selectedProductId.trim().toLowerCase();
    const matched = enabledMenuItems.some(m => m.productId.toLowerCase() === cleanProductId);
    if (!matched) {
      return 'Vui lòng chọn món hoặc sản phẩm hợp lệ thuộc dịch vụ này.';
    }
  } else if (input.selectedProductId.trim().length > 0) {
    const cleanProductId = input.selectedProductId.trim().toLowerCase();
    const matched = enabledMenuItems.some(m => m.productId.toLowerCase() === cleanProductId);
    if (!matched) {
      return 'Sản phẩm đã chọn không còn hợp lệ trong thực đơn.';
    }
  }
  if (input.selectedProductId.trim().length > 0 && input.quantityInput !== undefined) {
    const trimmed = input.quantityInput.trim();
    if (!/^[1-9]\d{0,2}$/.test(trimmed)) {
      return 'Số lượng phải là số nguyên từ 1 đến 100.';
    }
    const n = Number(trimmed);
    if (!Number.isSafeInteger(n) || n < 1 || n > 100) {
      return 'Số lượng phải là số nguyên từ 1 đến 100.';
    }
  }
  return null;
}
