export type CatalogFormat = 'original' | 'print';
export interface CatalogVariant { category: string; size?: string; price?: number; stockQuantity?: number }
export interface CatalogProduct {
  _id: string; title: string; price: number; imageUrl: string; type: string;
  stockQuantity?: number; inventoryStatus?: string; category?: string;
  artistName?: string; artistId?: string; variants?: CatalogVariant[];
  outlineSketchPrice?: number; coloringPrice?: number; canvasSketchPrice?: number;
}
export interface CatalogOption { key: string; label: string; price: number; available: boolean; format?: CatalogFormat }
const validPrice = (price: unknown): price is number => typeof price === 'number' && Number.isFinite(price) && price >= 0;
export const formatRupees = (price: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(price);

// Display only: expose formats supported by the existing product purchase panel.
// The backend remains authoritative for prices, stock, reservations and payment amounts.
export function catalogOptions(product: CatalogProduct): CatalogOption[] {
  const sold = product.inventoryStatus === 'sold';
  const topStock = !sold && Number(product.stockQuantity || 0) > 0;
  const isArtwork = product.type === 'original-artwork';
  const originalAvailable = topStock && (!isArtwork || product.inventoryStatus !== 'reserved');
  const options: CatalogOption[] = [];
  const add = (option: CatalogOption) => { if (validPrice(option.price)) options.push(option); };
  if (product.variants?.length) {
    for (const variant of product.variants) {
      if (variant.category === 'Original') add({ key: 'painting', label: isArtwork ? 'Original painting' : 'Standard', price: variant.price || product.price, available: originalAvailable && Number(variant.stockQuantity || 0) > 0, format: isArtwork ? 'original' : undefined });
      if (variant.category === 'Print on Demand' && validPrice(variant.price)) add({ key: variant.size ? `print-${variant.size.toLowerCase()}` : 'print', label: variant.size ? `${variant.size.toUpperCase()} print` : 'Art print', price: variant.price, available: !sold && Number(variant.stockQuantity || 0) > 0, format: 'print' });
    }
    if (product.canvasSketchPrice && product.canvasSketchPrice > 0) add({ key: 'canvas-sketch', label: 'Canvas sketch', price: product.canvasSketchPrice, available: topStock });
  } else {
    add({ key: 'painting', label: isArtwork ? 'Original painting' : 'Standard', price: product.price, available: originalAvailable, format: isArtwork ? 'original' : undefined });
    if (product.outlineSketchPrice && product.outlineSketchPrice > 0) add({ key: 'outline-sketch', label: 'Outline sketch', price: product.outlineSketchPrice, available: topStock });
    if (product.coloringPrice && product.coloringPrice > 0) add({ key: 'colored-version', label: 'Colored version', price: product.coloringPrice, available: topStock });
  }
  return options;
}
export function availableCatalogOptions(product: CatalogProduct, format?: CatalogFormat) {
  return catalogOptions(product).filter((option) => option.available && (!format || option.format === format));
}
export function unpackProducts(payload: unknown): CatalogProduct[] {
  const data = Array.isArray(payload) ? payload : (payload && typeof payload === 'object' && 'data' in payload ? payload.data : []);
  return Array.isArray(data) ? data : [];
}
