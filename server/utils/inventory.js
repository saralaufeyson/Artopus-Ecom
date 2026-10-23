export const DEFAULT_PRINT_STOCK = 2;

export function isOriginalOption(buyerOption) {
  return !buyerOption || ['original', 'painting'].includes(buyerOption);
}

export function getPrintSize(buyerOption) {
  if (!buyerOption?.startsWith('print-')) return null;
  return buyerOption.slice('print-'.length).toUpperCase();
}

export function getVariantForOption(product, buyerOption) {
  if (isOriginalOption(buyerOption)) {
    return product.variants?.find((variant) => variant.category === 'Original') || null;
  }
  if (buyerOption === 'print' || buyerOption?.startsWith('print-')) {
    const size = getPrintSize(buyerOption);
    return product.variants?.find((variant) => variant.category === 'Print on Demand'
      && (!size || String(variant.size || '').toUpperCase() === size)) || null;
  }
  return null;
}

export function getAvailableStock(product, buyerOption) {
  const variant = getVariantForOption(product, buyerOption);
  return variant ? Number(variant.stockQuantity || 0) : Number(product.stockQuantity || 0);
}

export function hasAnyStock(product) {
  return Number(product.stockQuantity || 0) > 0
    || Boolean(product.variants?.some((variant) => Number(variant.stockQuantity || 0) > 0));
}

export function normalizeInventory(type, stockQuantity, variants = []) {
  const normalizedVariants = variants.map((variant) => ({
    ...(variant.toObject ? variant.toObject() : variant),
    stockQuantity: Number.isFinite(Number(variant.stockQuantity))
      ? Math.max(0, Math.trunc(Number(variant.stockQuantity)))
      : (variant.category === 'Print on Demand' ? DEFAULT_PRINT_STOCK : 0),
  }));
  const originalVariant = normalizedVariants.find((variant) => variant.category === 'Original');
  const hasExplicitStock = stockQuantity !== undefined
    && stockQuantity !== null
    && stockQuantity !== ''
    && Number.isFinite(Number(stockQuantity));
  let normalizedStock = hasExplicitStock
    ? Math.max(0, Math.trunc(Number(stockQuantity))) : 0;
  if (type === 'original-artwork') {
    normalizedStock = hasExplicitStock
      ? Math.min(1, normalizedStock)
      : Math.min(1, Number(originalVariant?.stockQuantity || 0));
    if (originalVariant) originalVariant.stockQuantity = normalizedStock;
  }
  return {
    stockQuantity: normalizedStock,
    variants: normalizedVariants,
    inventoryStatus: normalizedStock > 0 || normalizedVariants.some((variant) => variant.stockQuantity > 0)
      ? 'available' : 'sold',
  };
}
