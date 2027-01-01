export type PosSelectableOffering = {
  menuItems: { productId: string; enabled: boolean }[];
};

/**
 * V5.0 F02: Pure guard ensuring POS service usage is always backed by a verified
 * snapshot offering and (when enabled menu items exist) a valid enabled menu product.
 */
export function getPosSelectionBlockReason(input: {
  offeringsCount: number;
  selectedOffering: PosSelectableOffering | null;
  selectedProductId: string;
}): string | null {
  if (input.offeringsCount === 0) {
    return 'Cần tải danh mục dịch vụ đã xác minh trước khi ghi nhận.';
  }
  if (!input.selectedOffering) {
    return 'Vui lòng chọn dịch vụ tại quầy trước khi ghi nhận.';
  }
  const enabledMenuItems = input.selectedOffering.menuItems.filter(m => m.enabled);
  if (enabledMenuItems.length > 0) {
    const cleanProductId = input.selectedProductId.trim().toLowerCase();
    const matched = enabledMenuItems.some(m => m.productId.toLowerCase() === cleanProductId);
    if (!matched) {
      return 'Vui lòng chọn món hoặc sản phẩm hợp lệ thuộc dịch vụ này.';
    }
  }
  return null;
}
