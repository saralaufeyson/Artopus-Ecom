import React, { useState, useContext, useEffect } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import axios from 'axios';
import { ARTIST_ROLE_ENABLED } from '../config/features';
import { toast } from 'react-toastify';
import InventoryEditor from '../components/InventoryEditor';
 
const categoryOptions = ['Abstract', 'Landscape', 'Portrait', 'Traditional', 'Modern', 'Spiritual', 'Still Life', 'Floral', 'Other'];
const mediumOptions = ['Acrylic', 'Oil', 'Watercolor', 'Gouache', 'Mixed Media', 'Charcoal', 'Pencil', 'Ink', 'Digital', 'Other'];
const styleOptions = ['Contemporary', 'Modern', 'Traditional', 'Minimalist', 'Realistic', 'Impressionist', 'Abstract', 'Other'];

const normalizeValues = (values: unknown, lowerCase = false): string[] => {
  const source = Array.isArray(values) ? values : [];
  const seen = new Set<string>();
  return source.reduce<string[]>((result, value) => {
    const trimmed = String(value).trim();
    const normalized = lowerCase ? trimmed.toLowerCase() : trimmed.toLowerCase();
    if (trimmed && !seen.has(normalized)) {
      seen.add(normalized);
      result.push(lowerCase ? trimmed.toLowerCase() : trimmed);
    }
    return result;
  }, []);
};

const TagInput: React.FC<{ label: string; values: string[]; onChange: (values: string[]) => void; placeholder: string; lowercase?: boolean }> = ({ label, values, onChange, placeholder, lowercase = false }) => {
  const [input, setInput] = useState('');
  const addValue = () => {
    const value = input.trim();
    if (!value) return;
    onChange(normalizeValues([...values, lowercase ? value.toLowerCase() : value], lowercase));
    setInput('');
  };
  return (
    <div>
      <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">{label}</label>
      <div className="flex flex-wrap gap-2 rounded-xl border border-gray-200 dark:border-gray-700 p-2 min-h-11">
        {values.map((value) => (
          <span key={value} className="inline-flex items-center gap-1 rounded-full bg-logo-purple/10 px-2.5 py-1 text-xs font-semibold text-logo-purple">
            {value}
            <button type="button" aria-label={`Remove ${value}`} onClick={() => onChange(values.filter((item) => item !== value))}>x</button>
          </span>
        ))}
        <input className="min-w-24 flex-1 border-0 bg-transparent px-1 py-1 text-sm outline-none" value={input} placeholder={placeholder} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addValue(); } }} onBlur={addValue} />
      </div>
    </div>
  );
};


interface Metrics {
  products: number;
  orders: number;
  users: number;
  grossSales?: number;
  pageViews?: number;
  statusCounts?: Array<{ _id: string; count: number }>;
  lowStockProducts?: Array<{ _id: string; title: string; stockQuantity: number }>;
  walletTransactions?: Array<any>;
  monthlySales?: Array<{ _id: { year: number; month: number }; revenue: number; orders: number }>;
  topProducts?: Array<{ _id: string; title: string; unitsSold: number; revenue: number }>;
  topViewedProducts?: Array<{ _id: string; title: string; views: number }>;
  productViews?: Array<{ _id: string; title: string; views: number }>;
  artworkViewStats?: { total: number; today: number; last7Days: number; last30Days: number };
  savedCollections?: number;
  averageOrderValue?: number;
  conversionRate?: number;
}

interface Artist {
  _id: string;
  artistName: string;
  email: string;
  penName?: string;
  bio?: string;
  isActive: boolean;
  walletBalance?: number;
  totalWithdrawn?: number;
}

interface ArtistRequest {
  _id: string;
  artistName: string;
  penName?: string;
  email: string;
  bio: string;
  portfolioLink?: string;
  socialLinks?: {
    website?: string;
    instagram?: string;
    twitter?: string;
    facebook?: string;
  };
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
}

interface User {
  _id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface ImageSlot {
  id: string;
  type: 'file' | 'url';
  file?: File;
  url?: string;
}

export const ImageSlotsManager: React.FC<{ 
  slots: ImageSlot[], 
  onChange: (slots: ImageSlot[]) => void, 
  onAddUrl: (url: string) => void, 
  onAddFile: (file: File) => void 
}> = ({ 
  slots, 
  onChange, 
  onAddUrl, 
  onAddFile 
}) => {
  const [urlInput, setUrlInput] = useState('');
  
  const handleAddUrl = () => {
    if (urlInput.trim()) {
      onAddUrl(urlInput.trim());
      setUrlInput('');
    }
  };

  const handleMove = (index: number, direction: 'up' | 'down') => {
    const nextSlots = [...slots];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    const temp = nextSlots[index];
    nextSlots[index] = nextSlots[targetIndex];
    nextSlots[targetIndex] = temp;
    onChange(nextSlots);
  };

  const handleRemove = (index: number) => {
    const nextSlots = slots.filter((_, i) => i !== index);
    onChange(nextSlots);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 items-end">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Add Image via URL</label>
          <div className="flex gap-2">
            <input 
              type="url" 
              className="admin-input flex-1" 
              placeholder="Paste Image URL (e.g. https://...)" 
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              disabled={slots.length >= 5}
            />
            <button 
              type="button" 
              onClick={handleAddUrl}
              className="admin-button shrink-0 py-2.5 px-4 bg-logo-purple text-white rounded-xl text-sm font-bold"
              disabled={slots.length >= 5 || !urlInput.trim()}
            >
              Add URL
            </button>
          </div>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Or Upload Image File</label>
          <input 
            type="file" 
            className="admin-input pt-2" 
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onAddFile(file);
                e.target.value = '';
              }
            }}
            disabled={slots.length >= 5}
          />
        </div>
      </div>
      
      {slots.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 mt-4">
          {slots.map((slot, index) => {
            const previewUrl = slot.type === 'file' && slot.file ? URL.createObjectURL(slot.file) : slot.url || '';
            return (
              <div key={slot.id} className="relative rounded-2xl border bg-gray-50 dark:bg-gray-800 p-3 flex flex-col items-center justify-between gap-3 group">
                <div className="absolute top-2 left-2 bg-logo-purple text-white text-xs font-bold rounded-full w-6 h-6 flex items-center justify-center shadow z-10">
                  {index + 1}
                </div>
                {previewUrl ? (
                  <img src={previewUrl} className="h-32 w-full object-cover rounded-xl border bg-white" alt={`Preview ${index + 1}`} />
                ) : (
                  <div className="h-32 w-full flex items-center justify-center bg-gray-200 dark:bg-gray-700 text-gray-400 rounded-xl">No Image</div>
                )}
                <div className="flex gap-2 w-full justify-between mt-2">
                  <div className="flex gap-1">
                    <button 
                      type="button" 
                      onClick={() => handleMove(index, 'up')} 
                      disabled={index === 0}
                      className="px-2 py-1 bg-gray-200 dark:bg-gray-700 text-xs font-bold rounded hover:bg-gray-300 disabled:opacity-30"
                    >
                      ▲
                    </button>
                    <button 
                      type="button" 
                      onClick={() => handleMove(index, 'down')} 
                      disabled={index === slots.length - 1}
                      className="px-2 py-1 bg-gray-200 dark:bg-gray-700 text-xs font-bold rounded hover:bg-gray-300 disabled:opacity-30"
                    >
                      ▼
                    </button>
                  </div>
                  <button 
                    type="button" 
                    onClick={() => handleRemove(index)} 
                    className="px-3 py-1 bg-red-100 dark:bg-red-900/30 text-red-650 text-xs font-bold rounded hover:bg-red-200"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-gray-500 italic mt-2">No images added yet. Add up to 5 images (at least 1 is required).</p>
      )}
    </div>
  );
};

const AdminDashboard = () => {
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const [activeTab, setActiveTab] = useState('metrics');
  const [products, setProducts] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [artistRequests, setArtistRequests] = useState<ArtistRequest[]>([]);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const productViewCounts = new Map(metrics?.productViews?.map(({ _id, views }) => [_id, views]));
  const displayProductViews = (id: string) => metrics?.productViews ? (productViewCounts.get(id) || 0).toLocaleString('en-IN') : '—';
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  const [payoutAccounts, setPayoutAccounts] = useState<any[]>([]);
  const [newProduct, setNewProduct] = useState({ 
    title: '', price: '', printPrice: '', canvasSketchPrice: '', description: '', category: '', type: 'original-artwork', stockQuantity: 1, imageUrl: '', canvasSketchImageUrl: '',
    artistId: '', artistName: '', artistEmail: '',
    medium: '', style: '', colors: [] as string[], subjects: [] as string[], moods: [] as string[], tags: [] as string[], dimensions: '', year: ''
  });
  const [newPrintStocks, setNewPrintStocks] = useState({ A5: 2, A4: 2, A3: 2 });
  const [newArtist, setNewArtist] = useState({ artistName: '', email: '', penName: '', bio: '', profileImage: '' });
  const [editingProduct, setEditingProduct] = useState<any | null>(null);
  const [, setNewProductImage] = useState<File | null>(null);
  const [newCanvasSketchImage, setNewCanvasSketchImage] = useState<File | null>(null);
  const [, setEditingProductImage] = useState<File | null>(null);
  const [editingCanvasSketchImage, setEditingCanvasSketchImage] = useState<File | null>(null);
  const [newImagesList, setNewImagesList] = useState<ImageSlot[]>([]);
  const [editingImagesList, setEditingImagesList] = useState<ImageSlot[]>([]);
  const [newAdmin, setNewAdmin] = useState({ name: '', email: '', password: '' });
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [isEditingProduct, setIsEditingProduct] = useState(false);
  const [productView, setProductView] = useState<'list' | 'grid'>('list');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [isBulkEditing, setIsBulkEditing] = useState(false);
  const [isBulkSaving, setIsBulkSaving] = useState(false);
  const [bulkProduct, setBulkProduct] = useState({ category: '', medium: '', style: '', colors: [] as string[], subjects: [] as string[], moods: [] as string[], tags: [] as string[] });
  const [payoutArtistId, setPayoutArtistId] = useState<string | null>(null);
  const [orderDrafts, setOrderDrafts] = useState<Record<string, { deliveryPartner: string; trackingNumber: string; trackingUrl: string; note: string }>>({});

  const getPreview = (file: File | null, url: string) => {
    if (file) {
      try {
        return URL.createObjectURL(file);
      } catch (err) {
        return '';
      }
    }
    return url || '';
  };

  const fetchData = async () => {
    try {
      // Individual try-catch for each request to ensure partial data still loads
      const fetchProducts = async () => {
        try {
          const res = await axios.get('/api/products/admin');
          setProducts(res.data);
        } catch (err) {
          console.error('Failed to fetch products:', err);
          toast.error('Could not load products');
        }
      };

      const fetchOrders = async () => {
        try {
          const res = await axios.get('/api/orders/admin/orders');
          setOrders(res.data);
        } catch (err) {
          console.error('Failed to fetch orders:', err);
          toast.error('Could not load orders');
        }
      };

      const fetchMetrics = async () => {
        try {
          const res = await axios.get('/api/metrics');
          setMetrics(res.data);
        } catch (err) {
          console.error('Failed to fetch metrics:', err);
        }
      };

      const fetchWithdrawals = async () => {
        try {
          const res = await axios.get('/api/admin/withdrawals');
          setWithdrawals(res.data);
        } catch (err) {
          console.error('Failed to fetch withdrawals:', err);
        }
      };

      const fetchPayoutAccounts = async () => {
        try {
          const res = await axios.get('/api/admin/payout-accounts');
          setPayoutAccounts(res.data);
        } catch (err) {
          console.error('Failed to fetch payout accounts:', err);
        }
      };

      const fetchUsers = async () => {
        try {
          const res = await axios.get('/api/admin/users');
          setUsers(res.data);
        } catch (err) {
          console.error('Failed to fetch users:', err);
          toast.error('Could not load users');
        }
      };

      const fetchArtists = async () => {
        try {
          const res = await axios.get('/api/admin/artists');
          setArtists(res.data);
        } catch (err) {
          console.error('Failed to fetch artists:', err);
          toast.error('Could not load artists');
        }
      };

      const fetchArtistRequests = async () => {
        try {
          const res = await axios.get('/api/artist-requests');
          setArtistRequests(res.data);
        } catch (err) {
          console.error('Failed to fetch artist requests:', err);
        }
      };

      await Promise.allSettled([
        fetchProducts(),
        fetchOrders(),
        fetchMetrics(),
        fetchWithdrawals(),
        fetchPayoutAccounts(),
        fetchUsers(),
        fetchArtists(),
        fetchArtistRequests()
      ]);
    } catch (err) {
      console.error('General error in fetchData:', err);
    }
  };

  useEffect(() => {
    if (user?.role === 'admin') fetchData();
  }, [user]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate images count
    if (newImagesList.length === 0) {
      return toast.error("Please add at least one product image");
    }
    if (newImagesList.length > 5) {
      return toast.error("Maximum 5 images allowed");
    }

    // Validate file sizes
    for (const slot of newImagesList) {
      if (slot.type === 'file' && slot.file && slot.file.size > 2 * 1024 * 1024) {
        return toast.error("Each product image file size must be less than 2MB");
      }
    }
    if (newCanvasSketchImage && newCanvasSketchImage.size > 2 * 1024 * 1024) {
      return toast.error("Canvas sketch image file size must be less than 2MB");
    }

    setIsAddingProduct(true);
    try {
      const formData = new FormData();
      Object.entries(newProduct).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          formData.append(key, Array.isArray(value) ? JSON.stringify(value) : value.toString());
        }
      });
      
      if (newCanvasSketchImage) {
        formData.append('canvasSketchImage', newCanvasSketchImage);
      }

      const variants: any[] = newProduct.type === 'original-artwork' ? [{
        category: 'Original', price: Number(newProduct.price), dimensions: newProduct.dimensions, stockQuantity: Math.min(1, newProduct.stockQuantity),
      }] : [];
      if (Number(newProduct.printPrice) > 0) {
        variants.push(
          { category: 'Print on Demand', size: 'A5', price: 1234.70, dimensions: '5.8 x 8.3 in', stockQuantity: newPrintStocks.A5 },
          { category: 'Print on Demand', size: 'A4', price: Number(newProduct.printPrice), dimensions: newProduct.dimensions, stockQuantity: newPrintStocks.A4 },
          { category: 'Print on Demand', size: 'A3', price: 3144.00, dimensions: '11.7 x 16.5 in', stockQuantity: newPrintStocks.A3 },
        );
      }
      formData.append('variants', JSON.stringify(variants));

      // Append images to FormData preserving order via placeholder strings
      let fileCounter = 0;
      newImagesList.forEach((slot) => {
        if (slot.type === 'file' && slot.file) {
          formData.append('images', slot.file);
          formData.append('images', `file_${fileCounter}`);
          fileCounter++;
        } else if (slot.type === 'url' && slot.url) {
          formData.append('images', slot.url);
        }
      });

      await axios.post('/api/products', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      
      toast.success('Product added successfully!');
      await fetchData(); // Refresh all data
      setNewProduct({ 
        title: '', price: '', printPrice: '', canvasSketchPrice: '', description: '', category: '', type: 'original-artwork', stockQuantity: 1,
        imageUrl: '', canvasSketchImageUrl: '',
        artistId: '', artistName: '', artistEmail: '',
        medium: '', style: '', colors: [] as string[], subjects: [] as string[], moods: [] as string[], tags: [] as string[], dimensions: '', year: ''
      });
      setNewProductImage(null);
      setNewCanvasSketchImage(null);
      setNewImagesList([]);
    } catch (err: any) {
      if (err.response?.data?.message?.includes('File too large')) {
        toast.error('Image file size must be less than 2MB');
      } else {
        toast.error('Failed to add product');
      }
    } finally {
      setIsAddingProduct(false);
    }
  };

  const handleAddArtist = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await axios.post('/api/artists', newArtist);
      toast.success('Artist profile created!');
      await fetchData();
      setNewArtist({ artistName: '', email: '', penName: '', bio: '', profileImage: '' });
    } catch (err) {
      toast.error('Failed to create artist');
    }
  };

  const handleDeleteArtist = async (id: string) => {
    if (!window.confirm('Deactivate this artist profile?')) return;
    try {
      await axios.delete(`/api/artists/${id}`);
      toast.success('Artist deactivated');
      await fetchData();
    } catch (err) {
      toast.error('Failed to deactivate artist');
    }
  };

  const handleArtistPayout = async (artist: Artist) => {
    const balance = Number(artist.walletBalance || 0);
    if (balance <= 0) {
      toast.error('This artist has no wallet balance to pay out');
      return;
    }

    if (!window.confirm(`Pay out ₹${balance.toFixed(2)} to ${artist.artistName} and reset their wallet to zero?`)) return;

    setPayoutArtistId(artist._id);
    try {
      await axios.post(`/api/admin/artists/${artist._id}/payout`);
      toast.success(`Payment Success logged for ${artist.artistName}`);
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to process artist payout');
    } finally {
      setPayoutArtistId(null);
    }
  };

  const [isFormDirty, setIsFormDirty] = useState(false);

  const handleCloseEditModal = (force = false) => {
    if (!force && isFormDirty) {
      if (!window.confirm('You have unsaved changes. Discard them?')) {
        return;
      }
    }
    setEditingProduct(null);
    setEditingProductImage(null);
    setEditingCanvasSketchImage(null);
    setEditingImagesList([]);
    setIsFormDirty(false);
  };

  useEffect(() => {
    if (!editingProduct) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseEditModal();
      }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = 'unset';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [editingProduct, isFormDirty]);

  const handleEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    if (editingImagesList.length === 0) {
      return toast.error("Please add at least one product image");
    }
    if (editingImagesList.length > 5) {
      return toast.error("Maximum 5 images allowed");
    }

    // Validate file sizes
    for (const slot of editingImagesList) {
      if (slot.type === 'file' && slot.file && slot.file.size > 2 * 1024 * 1024) {
        return toast.error("Each product image file size must be less than 2MB");
      }
    }
    if (editingCanvasSketchImage && editingCanvasSketchImage.size > 2 * 1024 * 1024) {
      return toast.error("Canvas sketch image file size must be less than 2MB");
    }

    setIsEditingProduct(true);
    try {
      const formData = new FormData();
      Object.entries(editingProduct).forEach(([key, value]) => {
        if (key !== 'images' && key !== 'imageUrl' && key !== 'variants' && key !== '_id' && key !== '__v' && key !== 'createdAt' && key !== 'updatedAt' && value !== undefined && value !== null && value !== '') {
          formData.append(key, Array.isArray(value) ? JSON.stringify(value) : value.toString());
        }
      });

      // Construct valid variants array
      const variants: any[] = [
        {
          category: 'Original',
          price: Number(editingProduct.price) || null,
          dimensions: editingProduct.dimensions || '',
          stockQuantity: editingProduct.type === 'original-artwork' ? 1 : (Number(editingProduct.stockQuantity) || 0)
        }
      ];
      if (editingProduct.printPrice && Number(editingProduct.printPrice) > 0) {
        variants.push(
          { category: 'Print on Demand', size: 'A5', price: 1234.70, dimensions: '5.8 x 8.3 in', stockQuantity: Number(editingProduct.variants?.find((v: any) => v.category === 'Print on Demand' && v.size === 'A5')?.stockQuantity ?? 2) },
          { category: 'Print on Demand', size: 'A4', price: Number(editingProduct.printPrice), dimensions: editingProduct.dimensions || '', stockQuantity: Number(editingProduct.variants?.find((v: any) => v.category === 'Print on Demand' && v.size === 'A4')?.stockQuantity ?? 2) },
          { category: 'Print on Demand', size: 'A3', price: 3144.00, dimensions: '11.7 x 16.5 in', stockQuantity: Number(editingProduct.variants?.find((v: any) => v.category === 'Print on Demand' && v.size === 'A3')?.stockQuantity ?? 2) }
        );
      } else if (editingProduct.variants && Array.isArray(editingProduct.variants)) {
        editingProduct.variants.forEach((v: any) => {
          if (v.category !== 'Original') variants.push(v);
        });
      }
      formData.append('variants', JSON.stringify(variants));

      if (editingCanvasSketchImage) {
        formData.append('canvasSketchImage', editingCanvasSketchImage);
      }

      // Append images to FormData preserving order via placeholder strings
      let fileCounter = 0;
      editingImagesList.forEach((slot) => {
        if (slot.type === 'file' && slot.file) {
          formData.append('images', slot.file);
          formData.append('images', `file_${fileCounter}`);
          fileCounter++;
        } else if (slot.type === 'url' && slot.url) {
          formData.append('images', slot.url);
        }
      });

      await axios.put(`/api/products/${editingProduct._id}`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success('Product updated successfully!');
      await fetchData();
      handleCloseEditModal(true);
    } catch (err: any) {
      if (err.response?.data?.message?.includes('File too large')) {
        toast.error('Image file size must be less than 2MB');
      } else {
        toast.error(err.response?.data?.message || 'Failed to update product');
      }
    } finally {
      setIsEditingProduct(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!window.confirm('Are you sure you want to delete this product?')) return;

    try {
      await axios.delete(`/api/products/${productId}`);
      toast.success('Product deleted successfully!');
      await fetchData();
    } catch (err) {
      toast.error('Failed to delete product');
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      await axios.post('/api/admin/users', newAdmin);
      toast.success('Admin created successfully!');
      await fetchData();
      setNewAdmin({ name: '', email: '', password: '' });
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to create admin');
    }
  };

  const handleUpdateUserRole = async (userId: string, newRole: string) => {
    try {
      await axios.put(`/api/admin/users/${userId}`, { role: newRole });
      toast.success('User role updated successfully!');
      await fetchData();
    } catch (err) {
      toast.error('Failed to update user role');
    }
  };

  const handleApproveArtist = async (requestId: string) => {
    try {
      await axios.post(`/api/artist-requests/${requestId}/approve`);
      toast.success('Artist request approved!');
      fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to approve request');
    }
  };

  const handleRejectArtist = async (requestId: string) => {
    if (!window.confirm('Are you sure you want to reject this request?')) return;
    try {
      await axios.post(`/api/artist-requests/${requestId}/reject`);
      toast.success('Artist request rejected');
      fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to reject request');
    }
  };

  const handleDeleteUser = async (userId: string) => {
    if (!window.confirm('Are you sure you want to delete this user?')) return;

    try {
      await axios.delete(`/api/admin/users/${userId}`);
      toast.success('User deleted successfully!');
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to delete user');
    }
  };

  const updateProductApproval = async (productId: string, approvalStatus: 'approved' | 'pending' | 'rejected') => {
    try {
      await axios.patch(`/api/products/${productId}/approval`, { approvalStatus });
      toast.success(`Product marked as ${approvalStatus}`);
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update approval status');
    }
  };

  const toggleProductSelection = (productId: string) => {
    setSelectedProductIds((current) => current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId]);
  };

  const toggleAllProducts = () => {
    setSelectedProductIds((current) => current.length === products.length ? [] : products.map((product) => product._id));
  };

  const handleBulkEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    const updates = Object.fromEntries(Object.entries(bulkProduct).filter(([, value]) => Array.isArray(value) ? value.length > 0 : value.trim()));
    if (!Object.keys(updates).length) {
      toast.error('Choose at least one field to update');
      return;
    }

    setIsBulkSaving(true);
    try {
      await Promise.all(selectedProductIds.map((productId) => axios.put(`/api/products/${productId}`, updates)));
      toast.success(`${selectedProductIds.length} product${selectedProductIds.length === 1 ? '' : 's'} updated`);
      setSelectedProductIds([]);
      setIsBulkEditing(false);
      setBulkProduct({ category: '', medium: '', style: '', colors: [], subjects: [], moods: [], tags: [] });
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update selected products');
    } finally {
      setIsBulkSaving(false);
    }
  };

  const updateOrderStatus = async (id: string, status: string) => {
    const actual = window.prompt('Actual event timestamp (ISO 8601, including timezone), e.g. 2026-11-18T15:30:00+05:30');
    if (!actual) return;
    try {
      await axios.patch(`/api/orders/admin/orders/${id}/status`, {
        occurredAt: actual,
        status,
        ...(orderDrafts[id] || {}),
      });
      toast.success(`Order event recorded: ${status}`);
      await fetchData();
    } catch (err) {
      toast.error('Failed to update status');
    }
  };

  const handleWithdrawalDecision = async (withdrawalId: string, action: 'approve' | 'reject') => {
    try {
      await axios.post(`/api/admin/withdrawals/${withdrawalId}/${action}`, {});
      toast.success(`Withdrawal ${action}d`);
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || `Failed to ${action} withdrawal`);
    }
  };

  const handlePayoutAccountVerification = async (artistId: string, status: 'verified' | 'failed') => {
    try {
      await axios.patch(`/api/admin/artists/${artistId}/payout-account/verification`, { status });
      toast.success(`Payout account marked ${status}`);
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Failed to update payout account verification');
    }
  };

  if (user?.role !== 'admin') return <div className="access-denied">Access Denied</div>;

  return (
    <div className="admin-dashboard">
      <div className="admin-sidebar">
        <h2 className="admin-sidebar-title">Admin Center</h2>
        <a className="admin-nav-button" href="/admin/returns">Returns & Grievances</a>
        <nav className="admin-nav">
          <button onClick={() => setActiveTab('metrics')} className={`admin-nav-button ${activeTab === 'metrics' ? 'active' : ''}`}>Summary</button>
          <button onClick={() => setActiveTab('view-products')} className={`admin-nav-button ${activeTab === 'view-products' ? 'active' : ''}`}>Products</button>
          <button onClick={() => setActiveTab('add-product')} className={`admin-nav-button ${activeTab === 'add-product' ? 'active' : ''}`}>Add Product</button>
          <button onClick={() => setActiveTab('view-artists')} className={`admin-nav-button ${activeTab === 'view-artists' ? 'active' : ''}`}>Artists</button>
          {ARTIST_ROLE_ENABLED && (
            <button onClick={() => setActiveTab('artist-requests')} className={`admin-nav-button ${activeTab === 'artist-requests' ? 'active' : ''}`}>
              Artist Requests
              {artistRequests.filter(r => r.status === 'pending').length > 0 && (
                <span className="ml-2 bg-logo-purple text-white text-[10px] px-1.5 py-0.5 rounded-full">
                  {artistRequests.filter(r => r.status === 'pending').length}
                </span>
              )}
            </button>
          )}
          {ARTIST_ROLE_ENABLED && <button onClick={() => setActiveTab('add-artist')} className={`admin-nav-button ${activeTab === 'add-artist' ? 'active' : ''}`}>Add Artist</button>}
          <button onClick={() => setActiveTab('orders')} className={`admin-nav-button ${activeTab === 'orders' ? 'active' : ''}`}>Customer Orders</button>
          <button onClick={() => setActiveTab('withdrawals')} className={`admin-nav-button ${activeTab === 'withdrawals' ? 'active' : ''}`}>Payouts</button>
          <button onClick={() => setActiveTab('admins')} className={`admin-nav-button ${activeTab === 'admins' ? 'active' : ''}`}>Admin Management</button>
        </nav>
      </div>

      <div className="admin-main">
        {activeTab === 'metrics' && metrics && (
          <div className="admin-section">
            <h3 className="admin-section-title">Store Overview</h3>
            <div className="metrics-grid">
              <div className="metric-card">
                <p className="metric-label">Total Products</p>
                <p className="metric-value">{metrics.products}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Total Orders</p>
                <p className="metric-value">{metrics.orders}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Registered Users</p>
                <p className="metric-value">{metrics.users}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Gross Sales</p>
                <p className="metric-value">₹{(metrics.grossSales || 0).toFixed(2)}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Page Views</p>
                <p className="metric-value">{metrics.pageViews || 0}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Avg Order Value</p>
                <p className="metric-value">₹{(metrics.averageOrderValue || 0).toFixed(2)}</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Conversion Rate</p>
                <p className="metric-value">{metrics.conversionRate || 0}%</p>
              </div>
              <div className="metric-card">
                <p className="metric-label">Saved Collections</p>
                <p className="metric-value">{metrics.savedCollections || 0}</p>
              </div>
            </div>

            <section className="mt-8" aria-labelledby="artwork-views-title">
              <h4 id="artwork-views-title" className="admin-sub-title mb-2">Artwork Views</h4>
              <p className="mb-4 text-sm text-gray-500">Recorded artwork page views, including repeat visits. Today uses India time (IST); other periods are rolling. These are not unique visitors.</p>
              <div className="metrics-grid">
                {([
                  ['All time', metrics.artworkViewStats?.total],
                  ['Today (IST)', metrics.artworkViewStats?.today],
                  ['Past 7 days', metrics.artworkViewStats?.last7Days],
                  ['Past 30 days', metrics.artworkViewStats?.last30Days],
                ] as const).map(([label, count]) => (
                  <div key={label} className="metric-card">
                    <p className="metric-label">{label}</p>
                    <p className="metric-value">{count?.toLocaleString('en-IN') ?? '—'}</p>
                  </div>
                ))}
              </div>
              {!metrics.artworkViewStats && <p role="status" className="mt-2 text-sm text-gray-500">Artwork view statistics are unavailable.</p>}
            </section>

            <div className="grid lg:grid-cols-2 gap-8 mt-8">
              <div className="p-6 rounded-2xl bg-gray-50 dark:bg-gray-800">
                <h4 className="admin-sub-title mb-4">Sales Trend</h4>
                <div className="space-y-3">
                  {(metrics.monthlySales || []).slice(-6).map((entry) => (
                    <div key={`${entry._id.year}-${entry._id.month}`} className="flex items-center justify-between">
                      <span>{entry._id.month}/{entry._id.year}</span>
                      <span className="font-bold">₹{entry.revenue.toFixed(2)} · {entry.orders} orders</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="p-6 rounded-2xl bg-gray-50 dark:bg-gray-800">
                <h4 className="admin-sub-title mb-4">Low Stock Alerts</h4>
                <div className="space-y-3">
                  {(metrics.lowStockProducts || []).map((product) => (
                    <div key={product._id} className="flex items-center justify-between">
                      <span>{product.title}</span>
                      <span className="font-bold">{product.stockQuantity} left</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-8 mt-8">
              <div className="p-6 rounded-2xl bg-gray-50 dark:bg-gray-800">
                <h4 className="admin-sub-title mb-4">Top Selling Products</h4>
                <div className="space-y-3">
                  {(metrics.topProducts || []).map((product) => (
                    <div key={product._id} className="flex items-center justify-between">
                      <span>{product.title}</span>
                      <span className="font-bold">{product.unitsSold} sold · ₹{product.revenue.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="p-6 rounded-2xl bg-gray-50 dark:bg-gray-800">
                <h4 className="admin-sub-title mb-4">Most Viewed Products</h4>
                <div className="space-y-3">
                  {(metrics.topViewedProducts || []).map((product) => (
                    <div key={product._id} className="flex items-center justify-between gap-3">
                      <span>{product.title}</span>
                      <span className="font-bold whitespace-nowrap">{product.views.toLocaleString('en-IN')} views</span>
                    </div>
                  ))}
                  {metrics.topViewedProducts?.length === 0 && <p className="text-sm text-gray-500">No artwork views recorded yet.</p>}
                </div>
              </div>
            </div>

            <div className="mt-8 p-6 rounded-2xl bg-gray-50 dark:bg-gray-800">
              <h4 className="admin-sub-title mb-4">Financial History</h4>
              <div className="space-y-3">
                {(metrics.walletTransactions || []).map((entry) => (
                  <div key={entry._id} className="flex items-center justify-between gap-4 border-b border-gray-200 dark:border-gray-700 pb-3">
                    <div>
                      <p className="font-bold capitalize">{entry.type.replace(/_/g, ' ')}</p>
                      <p className="text-sm text-gray-500">{entry.artist?.artistName || 'Artist'} {entry.order?._id ? `· Order ${entry.order._id.slice(-6).toUpperCase()}` : ''}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold">₹{entry.amount.toFixed(2)}</p>
                      <p className="text-sm text-gray-500">{entry.status}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'view-products' && (
          <div className="admin-section">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
              <h3 className="admin-section-title mb-0">Product Inventory</h3>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setProductView('list')} className={`rounded-lg px-3 py-2 text-sm font-bold ${productView === 'list' ? 'bg-logo-purple text-white' : 'border border-gray-200 dark:border-gray-700'}`}>List</button>
                <button type="button" onClick={() => setProductView('grid')} className={`rounded-lg px-3 py-2 text-sm font-bold ${productView === 'grid' ? 'bg-logo-purple text-white' : 'border border-gray-200 dark:border-gray-700'}`}>Grid</button>
              </div>
            </div>
            <p className="mb-4 text-sm text-gray-500">Views are all-time recorded artwork page visits, including repeat visits.{!metrics?.productViews && ' View counts are unavailable.'}</p>
            <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-900/50 p-3">
              <label className="inline-flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={products.length > 0 && selectedProductIds.length === products.length} onChange={toggleAllProducts} className="h-4 w-4 accent-logo-purple" />
                Select all
              </label>
              <span className="text-sm text-gray-500">{selectedProductIds.length} selected</span>
              <button type="button" disabled={!selectedProductIds.length} onClick={() => setIsBulkEditing(true)} className="rounded-lg bg-logo-purple px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">Edit selected</button>
              {selectedProductIds.length > 0 && <button type="button" onClick={() => setSelectedProductIds([])} className="text-sm font-semibold text-gray-500 hover:text-logo-purple">Clear selection</button>}
            </div>
            {productView === 'list' ? <div className="inventory-table-container">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th aria-label="Select products"><input type="checkbox" checked={products.length > 0 && selectedProductIds.length === products.length} onChange={toggleAllProducts} className="h-4 w-4 accent-logo-purple" /></th>
                    <th>Item Title</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Stock</th>
                    <th>Views</th>
                    <th>Price</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map(p => (
                    <tr key={p._id}>
                      <td><input type="checkbox" checked={selectedProductIds.includes(p._id)} onChange={() => toggleProductSelection(p._id)} className="h-4 w-4 accent-logo-purple" aria-label={`Select ${p.title}`} /></td>
                      <td>{p.title}</td>
                      <td className="capitalize">{p.type.replace('-', ' ')}</td>
                      <td>
                        <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                          p.approvalStatus === 'approved'
                            ? 'bg-green-100 text-green-700'
                            : p.approvalStatus === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-yellow-100 text-yellow-700'
                        }`}>
                          {p.approvalStatus || 'approved'}
                        </span>
                      </td>
                      <td>{p.stockQuantity}</td>
                      <td>{displayProductViews(p._id)}</td>
                      <td>₹{p.price}</td>
                      <td>
                        <button 
                          onClick={() => {
                            setIsFormDirty(false);
                            setEditingProduct({ ...p, colors: normalizeValues(p.colors), subjects: normalizeValues(p.subjects), moods: normalizeValues(p.moods), tags: normalizeValues(p.tags, true) });
                            const initialImages: ImageSlot[] = (p.images && p.images.length > 0 ? p.images : [p.imageUrl]).filter(Boolean).map((imgUrl: string, idx: number) => ({
                              id: `existing_${idx}_${Date.now()}`,
                              type: 'url',
                              url: imgUrl
                            }));
                            setEditingImagesList(initialImages);
                          }} 
                          className="action-btn edit-btn mr-2 cursor-pointer"
                        >
                          Edit
                        </button>
                        <button 
                          onClick={() => handleDeleteProduct(p._id)} 
                          className="action-btn delete-btn cursor-pointer"
                        >
                          Delete
                        </button>
                        {p.approvalStatus !== 'approved' && (
                          <button
                            onClick={() => updateProductApproval(p._id, 'approved')}
                            className="action-btn edit-btn ml-2 cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {p.approvalStatus !== 'rejected' && (
                          <button
                            onClick={() => updateProductApproval(p._id, 'rejected')}
                            className="action-btn delete-btn ml-2 cursor-pointer"
                          >
                            Reject
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div> : <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((p) => (
                <article key={p._id} className={`overflow-hidden rounded-2xl border bg-white dark:bg-gray-900 ${selectedProductIds.includes(p._id) ? 'border-logo-purple ring-2 ring-logo-purple/20' : 'border-gray-100 dark:border-gray-800'}`}>
                  <div className="relative aspect-[4/3] bg-gray-100 dark:bg-gray-800">
                    {p.imageUrl ? <img src={p.imageUrl} alt={p.title} className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-gray-400">No image</div>}
                    <label className="absolute left-3 top-3 rounded-lg bg-white/90 p-2 shadow-sm dark:bg-gray-900/90">
                      <input type="checkbox" checked={selectedProductIds.includes(p._id)} onChange={() => toggleProductSelection(p._id)} className="h-4 w-4 accent-logo-purple" aria-label={`Select ${p.title}`} />
                    </label>
                  </div>
                  <div className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3"><div><h4 className="font-bold">{p.title}</h4><p className="text-xs capitalize text-gray-500">{p.type.replace('-', ' ')}</p></div><span className="text-sm font-bold">₹{p.price}</span></div>
                    <div className="flex items-center justify-between text-xs text-gray-500"><span>Stock: {p.stockQuantity}</span><span className="capitalize">{p.approvalStatus || 'approved'}</span></div>
                    <p className="text-sm text-gray-500">Views: {displayProductViews(p._id)}</p>
                    <div className="flex flex-wrap gap-2"><button type="button" onClick={() => { setIsFormDirty(false); setEditingProduct({ ...p, colors: normalizeValues(p.colors), subjects: normalizeValues(p.subjects), moods: normalizeValues(p.moods, true), tags: normalizeValues(p.tags, true) }); const initialImages: ImageSlot[] = (p.images && p.images.length > 0 ? p.images : [p.imageUrl]).filter(Boolean).map((imgUrl: string, idx: number) => ({ id: `existing_${idx}_${Date.now()}`, type: 'url', url: imgUrl })); setEditingImagesList(initialImages); }} className="action-btn edit-btn">Edit</button><button type="button" onClick={() => handleDeleteProduct(p._id)} className="action-btn delete-btn">Delete</button></div>
                  </div>
                </article>
              ))}
            </div>}

            {isBulkEditing && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !isBulkSaving && setIsBulkEditing(false)}>
              <form onSubmit={handleBulkEdit} onClick={(event) => event.stopPropagation()} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl dark:bg-gray-900">
                <h3 className="mb-1 text-xl font-black">Edit selected products</h3>
                <p className="mb-5 text-sm text-gray-500">Only filled fields will be applied to {selectedProductIds.length} selected product{selectedProductIds.length === 1 ? '' : 's'}.</p>
                <div className="space-y-4">
                  <select className="form-select w-full" value={bulkProduct.category} onChange={(event) => setBulkProduct({ ...bulkProduct, category: event.target.value })}><option value="">Leave category unchanged</option>{categoryOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select>
                  <select className="form-select w-full" value={bulkProduct.medium} onChange={(event) => setBulkProduct({ ...bulkProduct, medium: event.target.value })}><option value="">Leave medium unchanged</option>{mediumOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select>
                  <select className="form-select w-full" value={bulkProduct.style} onChange={(event) => setBulkProduct({ ...bulkProduct, style: event.target.value })}><option value="">Leave style unchanged</option>{styleOptions.map((value) => <option key={value} value={value}>{value}</option>)}</select>
                  <TagInput label="Replace colors" values={bulkProduct.colors} onChange={(colors) => setBulkProduct({ ...bulkProduct, colors })} placeholder="Leave colors unchanged" />
                  <TagInput label="Replace subjects" values={bulkProduct.subjects} onChange={(subjects) => setBulkProduct({ ...bulkProduct, subjects })} placeholder="Leave subjects unchanged" />
                  <TagInput label="Replace moods" values={bulkProduct.moods} onChange={(moods) => setBulkProduct({ ...bulkProduct, moods })} placeholder="Leave moods unchanged" />
                  <TagInput label="Replace tags" values={bulkProduct.tags} lowercase onChange={(tags) => setBulkProduct({ ...bulkProduct, tags })} placeholder="Leave tags unchanged" />
                </div>
                <div className="mt-6 flex justify-end gap-3"><button type="button" disabled={isBulkSaving} onClick={() => setIsBulkEditing(false)} className="rounded-lg border px-4 py-2 text-sm font-bold">Cancel</button><button type="submit" disabled={isBulkSaving} className="rounded-lg bg-logo-purple px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{isBulkSaving ? 'Saving...' : 'Apply changes'}</button></div>
              </form>
            </div>}

            {/* Edit Artwork Modal */}
            {editingProduct && (
              <div 
                className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
                onClick={() => handleCloseEditModal()}
              >
                <div 
                  className="relative bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-3xl shadow-2xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className="flex items-center justify-between p-6 border-b border-gray-100 dark:border-gray-800 bg-white dark:bg-gray-900 sticky top-0 z-10">
                    <div>
                      <h2 className="text-2xl font-black text-gray-900 dark:text-white">Edit Artwork</h2>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate max-w-md">{editingProduct.title}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCloseEditModal()}
                      className="w-9 h-9 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 hover:text-gray-900 dark:hover:text-white flex items-center justify-center font-bold text-lg transition-colors cursor-pointer"
                      aria-label="Close modal"
                    >
                      ✕
                    </button>
                  </div>

                  {/* Modal Body */}
                  <form onSubmit={handleEditProduct} className="flex flex-col flex-1 overflow-hidden">
                    <div className="p-6 md:p-8 space-y-6 overflow-y-auto max-h-[calc(90vh-140px)]">
                      <div className="grid gap-6 md:grid-cols-2">
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Select Artist</label>
                          <select 
                            className="form-select w-full"
                            value={editingProduct.artistId || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              const selected = artists.find(a => a._id === e.target.value);
                              setEditingProduct({ 
                                ...editingProduct, 
                                artistId: e.target.value,
                                artistName: selected?.artistName || '',
                                artistEmail: selected?.email || ''
                              });
                            }} 
                            required
                          >
                            <option value="">Select Artist</option>
                            {artists.map(a => (
                              <option key={a._id} value={a._id}>{a.artistName}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Artwork Title</label>
                          <input 
                            type="text" 
                            className="admin-input w-full"
                            placeholder="Artwork Title" 
                            value={editingProduct.title || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, title: e.target.value });
                            }} 
                            required 
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Description</label>
                        <textarea 
                          className="admin-input w-full min-h-[90px] pt-3"
                          placeholder="Describe the artwork..." 
                          value={editingProduct.description || ''} 
                          onChange={(e) => {
                            setIsFormDirty(true);
                            setEditingProduct({ ...editingProduct, description: e.target.value });
                          }} 
                          required 
                          rows={3}
                        />
                      </div>

                      <div className="grid gap-6 md:grid-cols-3">
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Original Price (₹)</label>
                          <input 
                            type="number" 
                            className="admin-input w-full"
                            placeholder="Original Price" 
                            value={editingProduct.price || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, price: e.target.value });
                            }} 
                            required 
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Print Price (₹)</label>
                          <input 
                            type="number" 
                            className="admin-input w-full"
                            placeholder="Print Price" 
                            value={editingProduct.printPrice || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, printPrice: e.target.value });
                            }} 
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Canvas Sketch Price (₹)</label>
                          <input 
                            type="number" 
                            className="admin-input w-full"
                            placeholder="Canvas Sketch Price" 
                            value={editingProduct.canvasSketchPrice || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, canvasSketchPrice: e.target.value });
                            }} 
                          />
                        </div>
                      </div>

                      <div className="grid gap-6 md:grid-cols-3">
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Category</label>
                          <select
                            className="form-select w-full"
                            value={editingProduct.category || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, category: e.target.value });
                            }} 
                            required 
                            >
                            <option value="">Select Category</option>
                            {[...new Set([...categoryOptions, editingProduct.category].filter(Boolean))].map((value) => <option key={value} value={value}>{value}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Product Type</label>
                          <select 
                            className="form-select w-full"
                            value={editingProduct.type || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, type: e.target.value });
                            }} 
                            required
                          >
                            <option value="">Select Type</option>
                            <option value="original-artwork">Original Artwork</option>
                            <option value="merchandise">Merchandise</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Stock Quantity</label>
                          <input 
                            type="number" 
                            className="admin-input w-full"
                            placeholder="Stock Quantity" 
                            value={editingProduct.stockQuantity ?? 0} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, stockQuantity: parseInt(e.target.value) || 0 });
                            }} 
                          />
                        </div>
                      </div>

                      <InventoryEditor
                        product={editingProduct}
                        onSaved={(saved) => {
                          const next = { ...editingProduct, ...saved };
                          setEditingProduct(next);
                          setProducts((current) => current.map((item) => item._id === next._id ? next : item));
                        }}
                      />

                      <div className="border-t dark:border-gray-800 pt-6">
                        <label className="block text-sm font-bold text-gray-900 dark:text-white mb-2">Product Images (Original/Print) - Up to 5 Images</label>
                        <ImageSlotsManager 
                          slots={editingImagesList}
                          onChange={(slots) => {
                            setIsFormDirty(true);
                            setEditingImagesList(slots);
                          }}
                          onAddUrl={(url) => {
                            setIsFormDirty(true);
                            setEditingImagesList([...editingImagesList, { id: `editing_url_${Date.now()}`, type: 'url', url }]);
                          }}
                          onAddFile={(file) => {
                            setIsFormDirty(true);
                            setEditingImagesList([...editingImagesList, { id: `editing_file_${Date.now()}`, type: 'file', file }]);
                          }}
                        />
                      </div>

                      <div className="border-t dark:border-gray-800 pt-6">
                        <label className="block text-sm font-bold text-gray-900 dark:text-white mb-2">Canvas Sketch Image</label>
                        <input 
                          type="file" 
                          className="admin-input w-full pt-2"
                          accept="image/*"
                          onChange={(e) => {
                            setIsFormDirty(true);
                            setEditingCanvasSketchImage(e.target.files?.[0] || null);
                          }} 
                        />
                        <input 
                          type="url" 
                          className="admin-input w-full mt-2"
                          placeholder="Or Canvas Sketch Image URL" 
                          value={editingProduct.canvasSketchImageUrl || ''} 
                          onChange={(e) => {
                            setIsFormDirty(true);
                            setEditingProduct({ ...editingProduct, canvasSketchImageUrl: e.target.value });
                          }} 
                        />
                        {getPreview(editingCanvasSketchImage, editingProduct.canvasSketchImageUrl || '') && (
                          <div className="mt-3">
                            <p className="text-xs text-gray-500 mb-1">Preview:</p>
                            <img src={getPreview(editingCanvasSketchImage, editingProduct.canvasSketchImageUrl || '')} className="h-24 w-auto rounded-xl object-cover border" alt="Canvas Sketch Preview" />
                          </div>
                        )}
                      </div>

                      <div className="grid gap-6 md:grid-cols-3 border-t dark:border-gray-800 pt-6">
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Medium</label>
                            <select
                            className="form-select w-full"
                            value={editingProduct.medium || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, medium: e.target.value });
                            }} 
                            >
                            <option value="">Select Medium</option>
                            {[...new Set([...mediumOptions, editingProduct.medium].filter(Boolean))].map((value) => <option key={value} value={value}>{value}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Style</label>
                          <select className="form-select w-full" value={editingProduct.style || ''} onChange={(e) => { setIsFormDirty(true); setEditingProduct({ ...editingProduct, style: e.target.value }); }}>
                            <option value="">Select Style</option>
                            {[...new Set([...styleOptions, editingProduct.style].filter(Boolean))].map((value) => <option key={value} value={value}>{value}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Dimensions</label>
                          <input 
                            type="text" 
                            className="admin-input w-full"
                            placeholder='Dimensions (e.g. 24" x 36")' 
                            value={editingProduct.dimensions || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, dimensions: e.target.value });
                            }} 
                          />
                        </div>
                        <div>
                          <label className="block text-sm font-semibold mb-1 text-gray-700 dark:text-gray-300">Year</label>
                          <input 
                            type="text" 
                            className="admin-input w-full"
                            placeholder="Year (e.g. 2024)" 
                            value={editingProduct.year || ''} 
                            onChange={(e) => {
                              setIsFormDirty(true);
                              setEditingProduct({ ...editingProduct, year: e.target.value });
                            }} 
                          />
                        </div>
                      </div>
                      <div className="grid gap-6 md:grid-cols-3">
                        <TagInput label="Colors" values={editingProduct.colors || []} onChange={(colors) => { setIsFormDirty(true); setEditingProduct({ ...editingProduct, colors }); }} placeholder="Add a color" />
                        <TagInput label="Subjects" values={editingProduct.subjects || []} onChange={(subjects) => { setIsFormDirty(true); setEditingProduct({ ...editingProduct, subjects }); }} placeholder="Add a subject" />
                        <TagInput label="Moods" values={editingProduct.moods || []} onChange={(moods) => { setIsFormDirty(true); setEditingProduct({ ...editingProduct, moods }); }} placeholder="Add a mood" />
                      </div>
                      <TagInput label="Search Tags" values={editingProduct.tags || []} lowercase onChange={(tags) => { setIsFormDirty(true); setEditingProduct({ ...editingProduct, tags }); }} placeholder="Enter a tag" />
                    </div>

                    {/* Modal Footer */}
                    <div className="p-6 border-t border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-950 flex items-center justify-end gap-3 shrink-0">
                      <button 
                        type="button" 
                        onClick={() => handleCloseEditModal()} 
                        className="rounded-2xl bg-gray-200 dark:bg-gray-800 px-6 py-3 font-bold text-gray-700 dark:text-gray-300 transition hover:opacity-90 cursor-pointer text-sm"
                      >
                        Cancel
                      </button>
                      <button 
                        type="submit" 
                        className="rounded-2xl bg-logo-purple px-6 py-3 font-bold text-white transition hover:opacity-90 disabled:opacity-50 cursor-pointer text-sm"
                        disabled={isEditingProduct}
                      >
                        {isEditingProduct ? 'Saving...' : 'Save Changes'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'add-product' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Create New Product</h3>
            <form onSubmit={handleAddProduct} className="product-form">
              <div className="form-row">
                <select 
                  className="form-select"
                  value={newProduct.artistId} 
                  onChange={(e) => {
                    const selected = artists.find(a => a._id === e.target.value);
                    setNewProduct({ 
                      ...newProduct, 
                      artistId: e.target.value,
                      artistName: selected?.artistName || '',
                      artistEmail: selected?.email || ''
                    });
                  }} 
                  required
                >
                  <option value="">Select Artist</option>
                  {artists.map(a => (
                    <option key={a._id} value={a._id}>{a.artistName}</option>
                  ))}
                </select>
                <input type="text" className="admin-input" placeholder="Title" value={newProduct.title} onChange={(e) => setNewProduct({ ...newProduct, title: e.target.value })} required />
              </div>
              <div className="form-row">
                <input type="number" className="admin-input" placeholder="Price (Original)" value={newProduct.price} onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })} required />
                <input type="number" className="admin-input" placeholder="Print Price" value={newProduct.printPrice} onChange={(e) => setNewProduct({ ...newProduct, printPrice: e.target.value })} />
                <input type="number" className="admin-input" placeholder="Canvas Sketch Price" value={newProduct.canvasSketchPrice} onChange={(e) => setNewProduct({ ...newProduct, canvasSketchPrice: e.target.value })} />
                <select className="form-select" value={newProduct.category} onChange={(e) => setNewProduct({ ...newProduct, category: e.target.value })} required>
                  <option value="">Select Category</option>
                  {categoryOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
              <textarea className="admin-input" placeholder="Description" value={newProduct.description} onChange={(e) => setNewProduct({ ...newProduct, description: e.target.value })} required rows={4} />
              <select className="form-select" value={newProduct.type} onChange={(e) => setNewProduct({ ...newProduct, type: e.target.value })} required>
                <option value="">Select Type</option>
                <option value="original-artwork">Original Artwork</option>
                <option value="merchandise">Merchandise</option>
              </select>
              <div className="grid gap-3 sm:grid-cols-4">
                {newProduct.type === 'original-artwork' && (
                  <label className="text-xs font-semibold text-gray-600 dark:text-gray-300">Original available (0 or 1)
                    <input type="number" min="0" max="1" className="admin-input mt-1 w-full" value={newProduct.stockQuantity} onChange={(e) => setNewProduct({ ...newProduct, stockQuantity: Math.min(1, Math.max(0, Number(e.target.value))) })} />
                  </label>
                )}
                {Number(newProduct.printPrice) > 0 && (['A5', 'A4', 'A3'] as const).map((size) => (
                  <label key={size} className="text-xs font-semibold text-gray-600 dark:text-gray-300">{size} print copies
                    <input type="number" min="0" className="admin-input mt-1 w-full" value={newPrintStocks[size]} onChange={(e) => setNewPrintStocks({ ...newPrintStocks, [size]: Math.max(0, Number(e.target.value)) })} />
                  </label>
                ))}
              </div>
              
              <div className="form-row border-b pb-4 mb-4">
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-750 dark:text-gray-250 mb-2">Product Images (Original/Print) - Up to 5 Images</label>
                  <ImageSlotsManager 
                    slots={newImagesList}
                    onChange={(slots) => setNewImagesList(slots)}
                    onAddUrl={(url) => setNewImagesList([...newImagesList, { id: `new_url_${Date.now()}`, type: 'url', url }])}
                    onAddFile={(file) => setNewImagesList([...newImagesList, { id: `new_file_${Date.now()}`, type: 'file', file }])}
                  />
                </div>
              </div>
              <div className="form-row border-b pb-4 mb-4">
                <div className="flex-1">
                  <label className="block text-sm font-semibold text-gray-700 dark:text-gray-300 mb-1">Canvas Sketch Image</label>
                  <input 
                    type="file" 
                    className="admin-input pt-2"
                    accept="image/*"
                    onChange={(e) => setNewCanvasSketchImage(e.target.files?.[0] || null)} 
                  />
                  <input 
                    type="url" 
                    className="admin-input mt-2"
                    placeholder="Or Canvas Sketch Image URL" 
                    value={newProduct.canvasSketchImageUrl} 
                    onChange={(e) => setNewProduct({ ...newProduct, canvasSketchImageUrl: e.target.value })} 
                  />
                  {getPreview(newCanvasSketchImage, newProduct.canvasSketchImageUrl) && (
                    <div className="mt-2 text-xs text-gray-500">
                      <p className="mb-1">Preview:</p>
                      <img src={getPreview(newCanvasSketchImage, newProduct.canvasSketchImageUrl)} className="h-24 w-auto rounded-xl object-cover border" alt="Canvas Sketch Preview" />
                    </div>
                  )}
                </div>
              </div>
              <div className="form-row">
                <select className="form-select" value={newProduct.medium} onChange={(e) => setNewProduct({ ...newProduct, medium: e.target.value })}>
                  <option value="">Select Medium</option>
                  {mediumOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                <select className="form-select" value={newProduct.style} onChange={(e) => setNewProduct({ ...newProduct, style: e.target.value })}>
                  <option value="">Select Style</option>
                  {styleOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
                <input 
                  type="text" 
                  className="admin-input"
                  placeholder='Dimensions (e.g. 24" x 36")' 
                  value={newProduct.dimensions} 
                  onChange={(e) => setNewProduct({ ...newProduct, dimensions: e.target.value })} 
                />
                <input 
                  type="text" 
                  className="admin-input"
                  placeholder="Year" 
                  value={newProduct.year} 
                  onChange={(e) => setNewProduct({ ...newProduct, year: e.target.value })} 
                />
              </div>
              <div className="grid gap-6 md:grid-cols-3">
                <TagInput label="Colors" values={newProduct.colors} onChange={(colors) => setNewProduct({ ...newProduct, colors })} placeholder="Add a color" />
                <TagInput label="Subjects" values={newProduct.subjects} onChange={(subjects) => setNewProduct({ ...newProduct, subjects })} placeholder="Add a subject" />
                <TagInput label="Moods" values={newProduct.moods} onChange={(moods) => setNewProduct({ ...newProduct, moods })} placeholder="Add a mood" />
              </div>
              <TagInput label="Search Tags" values={newProduct.tags} lowercase onChange={(tags) => setNewProduct({ ...newProduct, tags })} placeholder="Enter a tag" />
              
              <button type="submit" className="admin-button" disabled={isAddingProduct}>
                {isAddingProduct ? 'Uploading...' : 'Create Product Listing'}
              </button>
            </form>
          </div>
        )}

        {activeTab === 'view-artists' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Artist Management</h3>
            <div className="inventory-table-container">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th>Artist Name</th>
                    <th>Email</th>
                    <th>Pen Name</th>
                    <th>Wallet Balance</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {artists.map(a => (
                    <tr key={a._id} style={{ opacity: a.isActive ? 1 : 0.5 }}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span>{a.artistName}</span>
                          {a.isActive && (
                            <button
                              onClick={() => handleArtistPayout(a)}
                              className="action-btn edit-btn"
                              disabled={payoutArtistId === a._id || Number(a.walletBalance || 0) <= 0}
                            >
                              {payoutArtistId === a._id ? 'Paying...' : 'Payout'}
                            </button>
                          )}
                        </div>
                      </td>
                      <td>{a.email}</td>
                      <td>{a.penName || '-'}</td>
                      <td>₹{Number(a.walletBalance || 0).toFixed(2)}</td>
                      <td>
                        {a.isActive ? (
                          <button onClick={() => handleDeleteArtist(a._id)} className="action-btn delete-btn">Deactivate</button>
                        ) : (
                          <span className="text-gray-400 font-bold">Inactive</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'artist-requests' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Artist Application Requests</h3>
            <div className="space-y-6">
              {artistRequests.length === 0 ? (
                <p className="text-gray-500 italic">No artist requests found.</p>
              ) : (
                artistRequests.map(req => (
                  <div key={req._id} className={`p-6 bg-white dark:bg-gray-800 rounded-2xl border-2 ${req.status === 'pending' ? 'border-logo-purple/20' : 'border-gray-100 dark:border-gray-700 opacity-75'}`}>
                    <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
                      <div>
                        <h4 className="text-xl font-bold text-gray-900 dark:text-white">{req.artistName} {req.penName && <span className="text-sm font-normal text-gray-500">({req.penName})</span>}</h4>
                        <p className="text-logo-purple font-medium">{req.email}</p>
                        <p className="text-sm text-gray-500">Applied on: {new Date(req.createdAt).toLocaleDateString()}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-3 py-1 rounded-full text-xs font-bold uppercase ${
                          req.status === 'pending' ? 'bg-yellow-100 text-yellow-700' : 
                          req.status === 'approved' ? 'bg-green-100 text-green-700' : 
                          'bg-red-100 text-red-700'
                        }`}>
                          {req.status}
                        </span>
                      </div>
                    </div>
                    
                    <div className="mb-4">
                      <p className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">Bio:</p>
                      <p className="text-gray-600 dark:text-gray-400 text-sm whitespace-pre-wrap">{req.bio}</p>
                    </div>

                    {req.portfolioLink && (
                      <div className="mb-4">
                        <p className="text-sm font-bold text-gray-700 dark:text-gray-300 mb-1">Portfolio:</p>
                        <a href={req.portfolioLink} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline text-sm break-all">{req.portfolioLink}</a>
                      </div>
                    )}

                    {req.socialLinks && Object.values(req.socialLinks).some(v => !!v) && (
                      <div className="mb-6 flex flex-wrap gap-4">
                        {req.socialLinks.instagram && <span className="text-xs bg-pink-50 text-pink-600 px-2 py-1 rounded">IG: {req.socialLinks.instagram}</span>}
                        {req.socialLinks.website && <a href={req.socialLinks.website} target="_blank" className="text-xs bg-blue-50 text-blue-600 px-2 py-1 rounded">Website</a>}
                      </div>
                    )}

                    {req.status === 'pending' && (
                      <div className="flex gap-3 pt-4 border-t border-gray-100 dark:border-gray-700">
                        <button 
                          onClick={() => handleApproveArtist(req._id)}
                          className="bg-green-600 hover:bg-green-700 text-white px-6 py-2 rounded-lg font-bold transition-colors"
                        >
                          Approve & Create Profile
                        </button>
                        <button 
                          onClick={() => handleRejectArtist(req._id)}
                          className="bg-red-50 hover:bg-red-100 text-red-600 px-6 py-2 rounded-lg font-bold transition-colors"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'add-artist' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Create New Artist Profile</h3>
            <form onSubmit={handleAddArtist} className="product-form">
              <div className="form-row">
                <input type="text" className="admin-input" placeholder="Artist Real Name" value={newArtist.artistName} onChange={(e) => setNewArtist({ ...newArtist, artistName: e.target.value })} required />
                <input type="email" className="admin-input" placeholder="Artist Email" value={newArtist.email} onChange={(e) => setNewArtist({ ...newArtist, email: e.target.value })} required />
              </div>
              <div className="form-row">
                <input type="text" className="admin-input" placeholder="Pen Name / Brand Name" value={newArtist.penName} onChange={(e) => setNewArtist({ ...newArtist, penName: e.target.value })} />
                <input type="url" className="admin-input" placeholder="Profile Image URL" value={newArtist.profileImage} onChange={(e) => setNewArtist({ ...newArtist, profileImage: e.target.value })} />
              </div>
              <textarea className="admin-input" placeholder="Artist Bio" value={newArtist.bio} onChange={(e) => setNewArtist({ ...newArtist, bio: e.target.value })} rows={4} />
              <button type="submit" className="admin-button">Create Artist Profile</button>
            </form>
          </div>
        )}

        {activeTab === 'orders' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Fulfillment Queue</h3>
            <div className="orders-list">
              {orders.map(order => (
                <div key={order._id} className="order-card p-8 bg-gray-50 dark:bg-gray-800/50 rounded-[2rem] border-2 border-gray-100 dark:border-gray-700 mb-6">
                  <div className="order-info">
                    <p className="order-id text-xl font-black text-logo-purple mb-2">Order #{order._id.slice(-6).toUpperCase()}</p>
                    <p className="order-customer font-bold text-gray-900 dark:text-white">Customer: {order.customer?.name} ({order.customer?.email})</p>
                    <p className="order-items text-gray-600 dark:text-gray-400 mt-2">Items: {order.items.map((it: any) => `${it.quantity}x ${it.title}`).join(', ')}</p>
                    <p className="order-address text-gray-600 dark:text-gray-400">Address: {Object.values(order.shippingAddress).join(', ')}</p>
                  </div>
                  <div className="order-actions mt-6 flex flex-wrap items-center justify-between gap-4 pt-6 border-t border-gray-100 dark:border-gray-700">
                    <div className="grid md:grid-cols-3 gap-3 flex-1">
                      <input
                        className="admin-input"
                        placeholder="Delivery partner"
                        value={orderDrafts[order._id]?.deliveryPartner || order.deliveryPartner || ''}
                        onChange={(e) => setOrderDrafts({
                          ...orderDrafts,
                          [order._id]: { ...(orderDrafts[order._id] || { deliveryPartner: '', trackingNumber: '', trackingUrl: '', note: '' }), deliveryPartner: e.target.value },
                        })}
                      />
                      <input
                        className="admin-input"
                        placeholder="Tracking number"
                        value={orderDrafts[order._id]?.trackingNumber || order.trackingNumber || ''}
                        onChange={(e) => setOrderDrafts({
                          ...orderDrafts,
                          [order._id]: { ...(orderDrafts[order._id] || { deliveryPartner: '', trackingNumber: '', trackingUrl: '', note: '' }), trackingNumber: e.target.value },
                        })}
                      />
                      <input
                        className="admin-input"
                        placeholder="Tracking URL"
                        value={orderDrafts[order._id]?.trackingUrl || order.trackingUrl || ''}
                        onChange={(e) => setOrderDrafts({
                          ...orderDrafts,
                          [order._id]: { ...(orderDrafts[order._id] || { deliveryPartner: '', trackingNumber: '', trackingUrl: '', note: '' }), trackingUrl: e.target.value },
                        })}
                      />
                    </div>
                    <p className="order-total text-2xl font-black text-gray-900 dark:text-white">₹{order.totalAmount.toFixed(2)}</p>
                    <select 
                      value={order.status} 
                      onChange={(e) => updateOrderStatus(order._id, e.target.value)} 
                      className="form-select max-w-[200px]"
                    >
                      <option value="succeeded" disabled>Paid (Processing)</option>
                      <option value="production_started">Production started (custom)</option><option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'withdrawals' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Artist Payout Workflow</h3>
            <div className="mb-8 space-y-3">
              <h4 className="font-bold text-gray-900 dark:text-white">Payout Accounts</h4>
              {payoutAccounts.map((entry) => (
                <div key={entry._id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-100 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
                  <div><p className="font-bold">{entry.artistName}</p><p className="text-sm text-gray-500">{entry.payoutAccount.maskedAccountNumber} · {entry.payoutAccount.bankName} · {entry.payoutAccount.verificationStatus}</p></div>
                  {entry.payoutAccount.verificationStatus === 'pending' && <div className="flex gap-2"><button className="admin-button" onClick={() => handlePayoutAccountVerification(entry._id, 'verified')}>Verify</button><button className="admin-button cancel-btn" onClick={() => handlePayoutAccountVerification(entry._id, 'failed')}>Fail</button></div>}
                </div>
              ))}
              {payoutAccounts.length === 0 && <p className="text-sm text-gray-500">No payout accounts configured.</p>}
            </div>
            <div className="space-y-4">
              {withdrawals.map((withdrawal) => (
                <div key={withdrawal._id} className="p-6 rounded-3xl bg-gray-50 dark:bg-gray-800 border border-gray-100 dark:border-gray-700 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <p className="font-black text-lg">{withdrawal.artist?.artistName || 'Artist'}</p>
                    <p className="text-sm text-gray-500">₹{withdrawal.amount.toFixed(2)} · {withdrawal.status}</p>
                    <p className="text-sm text-gray-500">{withdrawal.note || 'No note provided'}</p>
                    <p className="text-sm text-gray-500">Wallet balance: ₹{withdrawal.artist?.walletBalance?.toFixed?.(2) || '0.00'}</p>
                    {withdrawal.artist?.payoutAccount && (
                      <div className="mt-2 p-3 rounded-2xl bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800 text-xs text-gray-600 dark:text-gray-400 space-y-1">
                        <p className="font-bold text-gray-700 dark:text-gray-300">Payout Account: {withdrawal.artist.payoutAccount.maskedAccountNumber}</p>
                        <p><strong>Holder:</strong> {withdrawal.artist.payoutAccount.accountHolderName}</p>
                        <p><strong>Bank:</strong> {withdrawal.artist.payoutAccount.bankName}</p>
                        <p><strong>IFSC:</strong> {withdrawal.artist.payoutAccount.ifscCode}</p>
                        <p><strong>Verification:</strong> {withdrawal.artist.payoutAccount.verificationStatus}</p>
                        {withdrawal.artist.payoutAccount.verificationStatus === 'pending' && <div className="flex gap-2 pt-2"><button className="admin-button" onClick={() => handlePayoutAccountVerification(withdrawal.artist._id, 'verified')}>Verify account</button><button className="admin-button cancel-btn" onClick={() => handlePayoutAccountVerification(withdrawal.artist._id, 'failed')}>Fail verification</button></div>}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-3">
                    {withdrawal.status === 'pending' ? (
                      <>
                        <button className="admin-button" onClick={() => handleWithdrawalDecision(withdrawal._id, 'approve')}>Approve payout</button>
                        <button className="admin-button cancel-btn" onClick={() => handleWithdrawalDecision(withdrawal._id, 'reject')}>Reject & refund</button>
                      </>
                    ) : (
                      <span className={`px-4 py-2 rounded-full text-xs font-bold uppercase ${
                        withdrawal.status === 'completed' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                      }`}>
                        {withdrawal.status}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'admins' && (
          <div className="admin-section">
            <h3 className="admin-section-title">Admin Management</h3>
            
            <div className="users-table-container mb-12">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Joined</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(user => (
                    <tr key={user._id}>
                      <td>{user.name}</td>
                      <td>{user.email}</td>
                      <td>
                        <select 
                          value={user.role} 
                          onChange={(e) => handleUpdateUserRole(user._id, e.target.value)}
                          className="form-select py-2 px-4"
                        >
                          <option value="customer">Customer</option>
                          {(ARTIST_ROLE_ENABLED || user.role === 'artist') && (
                            <option value="artist" disabled={!ARTIST_ROLE_ENABLED}>
                              Artist{ARTIST_ROLE_ENABLED ? '' : ' (temporarily disabled)'}
                            </option>
                          )}
                          <option value="admin">Admin</option>
                        </select>
                      </td>
                      <td>{new Date(user.createdAt).toLocaleDateString()}</td>
                      <td>
                        <button 
                          onClick={() => handleDeleteUser(user._id)} 
                          className="action-btn delete-btn"
                          disabled={user.role === 'admin' && users.filter(u => u.role === 'admin').length <= 1}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h4 className="admin-sub-title text-xl font-bold mb-6">Add New Admin</h4>
            <form onSubmit={handleAddAdmin} className="product-form">
              <div className="form-row">
                <input 
                  type="text" 
                  className="admin-input"
                  placeholder="Full Name" 
                  value={newAdmin.name} 
                  onChange={(e) => setNewAdmin({ ...newAdmin, name: e.target.value })} 
                  required 
                />
                <input 
                  type="email" 
                  className="admin-input"
                  placeholder="Email Address" 
                  value={newAdmin.email} 
                  onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })} 
                  required 
                />
              </div>
              <input 
                type="password" 
                className="admin-input"
                placeholder="Password" 
                value={newAdmin.password} 
                onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })} 
                required 
              />
              <button type="submit" className="admin-button">Create Admin Account</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminDashboard;
