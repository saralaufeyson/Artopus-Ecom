import { useContext, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MoreHorizontal, Heart, Share2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { AuthContext } from '../contexts/AuthContext';
import { useCollections } from '../contexts/CollectionsContext';
import { getOptimizedImageUrl } from '../utils/image';
import { catalogOptions, formatRupees, type CatalogFormat, type CatalogProduct } from '../utils/catalog';

interface ProductCardProps { product: CatalogProduct; format?: CatalogFormat; priority?: boolean }
export default function ProductCard({ product, format, priority = false }: ProductCardProps) {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const { wishlistIds, toggleWishlist } = useCollections();
  const [shareOpen, setShareOpen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const options = catalogOptions(product).filter((option) => !format || option.format === format);
  const available = options.filter((option) => option.available);
  const displayed = [...(available.length ? available : options)].sort((a, b) => a.price - b.price)[0];
  const href = `/product/${product._id}`;
  const shareUrl = `${window.location.origin}${href}`;
  const save = async () => {
    if (!auth?.user) {
      localStorage.setItem('redirectAfterLogin', window.location.pathname + window.location.search);
      navigate('/login'); return;
    }
    try { toast.success(await toggleWishlist(product._id) ? 'Artwork saved' : 'Artwork removed from saved items'); }
    catch { toast.error('Could not update saved artwork'); }
  };
  const share = async () => {
    if (!navigator.share) { setShareOpen((value) => !value); return; }
    try { await navigator.share({ title: product.title, url: shareUrl }); } catch { /* Native share may be dismissed. */ }
  };
  return <article className="commerce-card" data-testid="product-card" data-product-id={product._id}>
    <Link className="commerce-card-image" to={href} aria-label={`View ${product.title}`}>
      {product.imageUrl && !imageFailed ? <img src={getOptimizedImageUrl(product.imageUrl, 'f_auto,q_auto,c_limit,w_640')} alt={product.title} loading={priority ? 'eager' : 'lazy'} decoding="async" width="640" height="800" onError={() => setImageFailed(true)} /> : <span className="store-image-unavailable">Image unavailable</span>}
    </Link>
    <div className="commerce-card-body">
      <h3><Link to={href}>{product.title}</Link></h3>
      <p className="commerce-card-price">{displayed ? <>{available.length > 1 && <span>From </span>}{formatRupees(displayed.price)}</> : 'View format details'}</p>
      <p className="commerce-card-format">{displayed?.label || 'Artwork'}{available.length > 1 ? ` · ${available.length} available formats` : ''}{!available.length ? ' · Unavailable' : ''}</p>
      {product.artistName && <Link to={product.artistId ? `/artist/${product.artistId}` : href} className="commerce-card-artist">{product.artistName}</Link>}
      <div className="commerce-card-actions">
        <Link className="store-button store-button-outline" to={href}>{available.length ? 'Choose format' : 'View artwork'}</Link>
        <details className="commerce-card-menu"><summary aria-label={`More options for ${product.title}`}><MoreHorizontal size={19} /></summary><div>
          <button type="button" onClick={save}><Heart size={15} />{wishlistIds.has(product._id) ? 'Unsave artwork' : 'Save artwork'}</button>
          <button type="button" onClick={share}><Share2 size={15} />Share artwork</button>
          {shareOpen && <><button type="button" onClick={() => navigator.clipboard.writeText(shareUrl).then(() => toast.success('Link copied')).catch(() => toast.error('Could not copy link'))}>Copy link</button><a href={`mailto:?subject=${encodeURIComponent(product.title)}&body=${encodeURIComponent(shareUrl)}`}>Email</a><a href={`https://api.whatsapp.com/send?text=${encodeURIComponent(product.title + ' ' + shareUrl)}`} target="_blank" rel="noreferrer">WhatsApp</a></>}
        </div></details>
      </div>
    </div>
  </article>;
}
