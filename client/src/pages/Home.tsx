import { useState, useEffect, useContext } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import ProductCard from '../components/ProductCard';
import { AuthContext } from '../contexts/AuthContext';
import { availableCatalogOptions, formatRupees, unpackProducts, type CatalogProduct } from '../utils/catalog';
import { getOptimizedImageUrl } from '../utils/image';

export default function Home() {
  const auth = useContext(AuthContext);
  const user = auth?.user;
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  useEffect(() => {
    if (user?.role === 'artist' || user?.role === 'admin') return;
    const controller = new AbortController();
    axios.get('/api/products', { params: { inStock: 'true', sort: 'newest', limit: 8 }, signal: controller.signal })
      .then((response) => { if (!controller.signal.aborted) { setProducts(unpackProducts(response.data).filter((product) => availableCatalogOptions(product).length)); setError(false); } })
      .catch(() => { if (!controller.signal.aborted) setError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [user?.role, revision]);
  if (user?.role === 'artist') {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950 py-20 relative overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full opacity-35 dark:opacity-45 pointer-events-none">
          <div className="absolute top-[-10%] left-[-15%] w-[60%] h-[65%] bg-gradient-to-br from-indigo-300 via-purple-300 to-rose-300 rounded-full blur-[140px]"></div>
          <div className="absolute bottom-[-10%] right-[-15%] w-[60%] h-[65%] bg-gradient-to-br from-emerald-300 via-teal-300 to-cyan-300 rounded-full blur-[140px]"></div>
        </div>

        <div className="max-w-5xl mx-auto px-6 relative z-10 text-center">
          <span className="text-sm font-bold uppercase tracking-[0.2em] text-logo-purple mb-4 block">Artopus Artist Studio</span>
          <h1 className="text-5xl md:text-7xl font-black text-gray-900 dark:text-white mb-8 tracking-tighter leading-tight">
            Welcome Back, <span className="text-transparent bg-clip-text bg-gradient-to-r from-logo-purple via-indigo-500 to-purple-500">{user.name}</span>!
          </h1>
          <p className="text-lg md:text-xl text-gray-700 dark:text-gray-300 max-w-3xl mx-auto mb-12 leading-relaxed">
            This is your workspace hub. Manage your creations, configure multi-image galleries for variant prints (A5, A4, A3), fulfill orders, and monitor your wallet payouts all in one unified control panel.
          </p>

          <div className="flex flex-col sm:flex-row justify-center gap-4 max-w-lg mx-auto mb-16">
            <Link to="/artist-dashboard" className="py-4 px-8 bg-logo-purple hover:bg-logo-purple/90 text-white font-bold rounded-2xl shadow-xl transition-all w-full sm:w-auto">
              Go to Artist Dashboard
            </Link>
            <Link to="/artist-dashboard" className="py-4 px-8 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 text-gray-800 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-805 font-bold rounded-2xl transition-all w-full sm:w-auto">
              Manage Listings
            </Link>
          </div>

          <div className="grid gap-6 md:grid-cols-3 max-w-4xl mx-auto">
            <div className="p-6 rounded-3xl border border-gray-100 dark:border-gray-800 bg-white/70 dark:bg-gray-900/70 backdrop-blur shadow-sm text-left">
              <div className="w-10 h-10 rounded-xl bg-purple-100 dark:bg-purple-950 flex items-center justify-center text-logo-purple mb-4">🎨</div>
              <h3 className="font-bold text-gray-900 dark:text-white mb-1.5">Configure Prints</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Offer original artworks alongside A5, A4, and A3 size variants with individual pricing models.</p>
            </div>
            <div className="p-6 rounded-3xl border border-gray-100 dark:border-gray-800 bg-white/70 dark:bg-gray-900/70 backdrop-blur shadow-sm text-left">
              <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center text-indigo-650 mb-4">🖼️</div>
              <h3 className="font-bold text-gray-900 dark:text-white mb-1.5">Multi-Image Previews</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Upload up to 5 images for each listing with drag-free reordering, deletion, and gallery previews.</p>
            </div>
            <div className="p-6 rounded-3xl border border-gray-100 dark:border-gray-800 bg-white/70 dark:bg-gray-900/70 backdrop-blur shadow-sm text-left">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center text-emerald-650 mb-4">💰</div>
              <h3 className="font-bold text-gray-900 dark:text-white mb-1.5">Direct Payouts</h3>
              <p className="text-sm text-gray-500 dark:text-gray-400">Monitor earnings directly from payments and request instant admin withdrawals inside your wallet.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const hero = products.find((product) => product.imageUrl);
  const heroOption = hero ? availableCatalogOptions(hero)[0] : null;
  return <div className="store-page store-home">
    <section className="store-hero store-container" aria-label="Shop artwork">
      <div className="store-hero-copy"><p className="store-eyebrow">Original paintings & art prints</p><h1>Art to call<br className="store-desktop-break" /> your own.</h1><p className="store-hero-description">Find an artwork you want to live with. Explore original paintings and prints in the format that suits you.</p><div className="store-hero-actions"><Link className="store-button" to="/shop?format=original">Shop originals</Link><Link className="store-button store-button-outline" to="/shop?format=print">Shop art prints</Link></div></div>
      <div className="store-hero-art">{hero && !heroImageFailed ? <><Link to={`/product/${hero._id}`} aria-label={`View ${hero.title}`}><img src={getOptimizedImageUrl(hero.imageUrl, 'f_auto,q_auto,c_limit,w_1200')} width="1200" height="900" fetchPriority="high" alt={hero.title} onError={() => setHeroImageFailed(true)} /></Link><div className="store-hero-caption"><Link to={`/product/${hero._id}`}>{hero.title} ↗</Link><span>{heroOption?.label}{heroOption ? ` · ${formatRupees(heroOption.price)}` : ''}</span></div></> : <div className="store-hero-placeholder">{loading ? 'Loading the collection…' : error ? 'Explore the collection' : 'New artwork will appear here when available.'}</div>}</div>
    </section>
    <section className="store-section store-container store-first-products" aria-labelledby="available-art-heading"><div className="store-section-heading"><h2 id="available-art-heading">Find your next piece</h2><Link to="/shop" className="store-text-link">Shop all <span aria-hidden="true">↗</span></Link></div><p className="store-service-note">₹99 shipping per order · India only, subject to serviceability</p>
      {loading ? <div className="store-product-grid" aria-label="Loading artworks">{[1,2,3,4].map((value) => <div key={value} className="store-card-skeleton" />)}</div> : error ? <div className="store-empty" role="alert"><p>We couldn’t load the collection.</p><button className="store-button store-button-outline" onClick={() => { setLoading(true); setRevision((value) => value + 1); }}>Try again</button></div> : products.length ? <div className="store-product-grid">{products.map((product, index) => <ProductCard key={product._id} product={product} priority={index < 2} />)}</div> : <div className="store-empty"><p>No available artworks are listed right now.</p><Link className="store-text-link" to="/shop">Browse the catalog</Link></div>}
    </section>
    <section className="store-section store-container store-formats" aria-labelledby="formats-heading"><div><p className="store-eyebrow">Choose your format</p><h2 id="formats-heading">An original. Or a print<br /> of the piece you love.</h2></div><div><Link to="/shop?format=original"><h3>Original paintings <span aria-hidden="true">↗</span></h3><p>The original artwork. View the artist’s materials, dimensions and available options.</p></Link><Link to="/shop?format=print"><h3>Art prints <span aria-hidden="true">↗</span></h3><p>A reproduction of an artwork. Explore the print sizes offered for each piece.</p></Link></div></section>
    <section className="store-academy"><div className="store-container"><div><p className="store-eyebrow">Artopus Academy</p><h2>Make time to make art.</h2></div><a className="store-text-link" href="https://learn.artopusindia.com" target="_blank" rel="noopener noreferrer">Explore the academy <span aria-hidden="true">↗</span><span className="sr-only"> (opens in a new tab)</span></a></div></section>
  </div>;
}
