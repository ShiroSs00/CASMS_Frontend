// Presentation of design measurements/counts only; no currency, ID or source-value conversion.
const numbers = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 20 })
export const designNumber = (value: number) => numbers.format(value)
