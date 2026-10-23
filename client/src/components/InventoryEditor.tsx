import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'react-toastify';

export type InventoryVariant = {
  _id?: string;
  category: string;
  size?: string;
  price?: number;
  dimensions?: string;
  stockQuantity?: number;
};

export type InventoryProduct = {
  _id: string;
  type: string;
  stockQuantity?: number;
  variants?: InventoryVariant[];
};

type Props = {
  product: InventoryProduct;
  onSaved?: (product: InventoryProduct) => void;
};

const InventoryEditor: React.FC<Props> = ({ product, onSaved }) => {
  const [originalStock, setOriginalStock] = useState(product.stockQuantity ?? 0);
  const [variants, setVariants] = useState<InventoryVariant[]>(product.variants || []);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setOriginalStock(product.stockQuantity ?? 0);
    setVariants(product.variants || []);
  }, [product]);

  const save = async (soldOut = false) => {
    setSaving(true);
    try {
      const response = await axios.patch(`/api/products/${product._id}/inventory`, {
        stockQuantity: product.type === 'original-artwork' ? Math.min(1, originalStock) : originalStock,
        variants,
        soldOut,
      });
      onSaved?.(response.data);
      toast.success(soldOut ? 'Artwork marked sold out' : 'Inventory updated');
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Could not update inventory');
    } finally {
      setSaving(false);
    }
  };

  const printVariants = variants.filter((variant) => variant.category === 'Print on Demand');

  return (
    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 dark:border-gray-700 dark:bg-gray-800/50">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold text-gray-900 dark:text-white">Available inventory</p>
          <p className="text-xs text-gray-500">Counts reduce automatically after payment is confirmed.</p>
        </div>
        <button type="button" onClick={() => save(true)} disabled={saving} className="rounded-lg bg-gray-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          Mark sold out
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {product.type === 'original-artwork' && (
          <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">
            Original (0 or 1)
            <input aria-label="Original stock" type="number" min="0" max="1" value={originalStock} onChange={(event) => setOriginalStock(Math.min(1, Math.max(0, Number(event.target.value))))} className="auth-input mt-1 w-full" />
          </label>
        )}
        {printVariants.map((variant) => {
          const index = variants.indexOf(variant);
          return (
            <label key={variant._id || `${variant.category}-${variant.size}-${index}`} className="text-xs font-semibold text-gray-600 dark:text-gray-300">
              {variant.size ? `${variant.size} print` : 'Print'}
              <input aria-label={`${variant.size || 'Print'} stock`} type="number" min="0" value={variant.stockQuantity ?? 0} onChange={(event) => setVariants((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, stockQuantity: Math.max(0, Number(event.target.value)) } : item))} className="auth-input mt-1 w-full" />
            </label>
          );
        })}
      </div>
      <button type="button" onClick={() => save(false)} disabled={saving} className="mt-4 rounded-xl bg-logo-purple px-4 py-2 text-xs font-bold text-white disabled:opacity-50">
        {saving ? 'Saving…' : 'Save inventory'}
      </button>
    </div>
  );
};

export default InventoryEditor;
