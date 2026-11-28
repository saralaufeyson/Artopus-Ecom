import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import ProductCard from '../components/ProductCard';
import { unpackProducts, type CatalogFormat, type CatalogProduct } from '../utils/catalog';

interface Pagination { total: number; page: number; limit: number; pages: number }
interface Facets { categories: string[]; artists: { value: string; label: string }[]; mediums: string[]; styles: string[]; colors: string[]; subjects: string[]; moods: string[]; sizes: string[]; availability: string[] }
const emptyFacets: Facets = { categories: [], artists: [], mediums: [], styles: [], colors: [], subjects: [], moods: [], sizes: [], availability: [] };
const filterGroups = [
  ['category', 'categories', 'Category'], ['artist', 'artists', 'Artist'], ['medium', 'mediums', 'Medium'],
  ['style', 'styles', 'Style'], ['color', 'colors', 'Color'], ['subject', 'subjects', 'Subject'],
  ['mood', 'moods', 'Mood'], ['size', 'sizes', 'Size'], ['availability', 'availability', 'Availability'],
] as const;
const list = (params: URLSearchParams, key: string) => params.get(key)?.split(',').filter(Boolean) || [];
function toggleValue(params: URLSearchParams, key: string, value: string) {
  const selected = list(params, key);
  const next = selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
  if (next.length) params.set(key, next.join(',')); else params.delete(key);
}
function FilterFields({ facets, params, change }: { facets: Facets; params: URLSearchParams; change: (edit: (next: URLSearchParams) => void) => void }) {
  return <>
    {filterGroups.map(([key, facet, title]) => {
      const values = facet === 'artists' ? facets.artists : facets[facet].map((value) => ({ value, label: value === 'sold-out' ? 'Sold out' : value === 'available' ? 'Available' : value }));
      if (!values.length) return null;
      const selected = list(params, key);
      return <details className="store-filter-group" key={key} open={key === 'category' || selected.length > 0}><summary>{title}{selected.length > 0 && <span>{selected.length}</span>}</summary><div>{values.map((item) => <label key={item.value}><input type="checkbox" checked={selected.includes(item.value)} onChange={() => change((next) => toggleValue(next, key, item.value))} /><span>{item.label}</span></label>)}</div></details>;
    })}
    <details className="store-filter-group" open={Boolean(params.get('minPrice') || params.get('maxPrice'))}><summary>Listing price</summary><div><p className="store-filter-help">Filters the listing price. Individual formats may have different prices.</p><div className="store-price-inputs">{[['minPrice', 'Minimum price', 'Min ₹'], ['maxPrice', 'Maximum price', 'Max ₹']].map(([key, label, placeholder]) => <input key={key} aria-label={label} type="number" min="0" placeholder={placeholder} value={params.get(key) || ''} onChange={(event) => change((next) => { if (event.target.value) next.set(key, event.target.value); else next.delete(key); })} />)}</div></div></details>
  </>;
}

export default function Shop() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const [result, setResult] = useState<{ key: string; products: CatalogProduct[]; pagination: Pagination; error: boolean } | null>(null);
  const [facets, setFacets] = useState<Facets>(emptyFacets);
  const [facetsError, setFacetsError] = useState(false);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(new URLSearchParams());
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const query = params.toString();
  const requestKey = `${query}|${revision}`;
  const loading = result?.key !== requestKey;
  const products = result?.products || [];
  const pagination = result?.pagination || { total: 0, page: 1, limit: 12, pages: 1 };
  const error = result?.error || false;
  const format: CatalogFormat | undefined = params.get('format') === 'original' ? 'original' : params.get('format') === 'print' ? 'print' : undefined;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const change = (edit: (next: URLSearchParams) => void, replace = false) => {
    // Merge with the browser's latest URL: router renders can lag rapid field edits.
    const next = new URLSearchParams(window.location.search);
    edit(next); next.delete('page'); setParams(next, { replace });
  };

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/products/facets', { signal: controller.signal }).then((response) => { if (!controller.signal.aborted) setFacets({ ...emptyFacets, ...response.data }); }).catch(() => { if (!controller.signal.aborted) setFacetsError(true); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const requestParams = new URLSearchParams(query);
      requestParams.set('limit', '12');
      axios.get('/api/products', { params: requestParams, signal: controller.signal }).then((response) => {
        if (controller.signal.aborted) return;
        const data = unpackProducts(response.data);
        setResult({ key: requestKey, products: data, pagination: response.data.pagination || { total: data.length, page: 1, limit: 12, pages: 1 }, error: false });
      }).catch(() => { if (!controller.signal.aborted) setResult({ key: requestKey, products: [], pagination: { total: 0, page: 1, limit: 12, pages: 1 }, error: true }); });
    }, 200);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, requestKey]);
  useEffect(() => { if (location.hash === '#search-artworks') searchInput.current?.focus(); }, [location.hash]);
  const activeFilters = filterGroups.flatMap(([key, facet]) => list(params, key).map((value) => ({ key, value, label: facet === 'artists' ? facets.artists.find((artist) => artist.value === value)?.label || value : value === 'sold-out' ? 'Sold out' : value })));
  const hasFilters = activeFilters.length > 0 || Boolean(params.get('minPrice') || params.get('maxPrice') || params.get('q') || format);
  const tabHref = (value?: CatalogFormat) => { const next = new URLSearchParams(params); next.delete('page'); if (value) next.set('format', value); else next.delete('format'); return `/shop${next.size ? `?${next}` : ''}`; };
  const openFilters = () => { setDraft(new URLSearchParams(params)); dialog.current?.showModal(); };
  const clear = () => setParams(new URLSearchParams());
  return <div className="store-page store-shop store-container">
    <div className="store-shop-heading"><div><p className="store-eyebrow">The collection</p><h1>Find your next artwork</h1></div><label className="store-search"><Search size={18} aria-hidden="true" /><input id="search-artworks" ref={searchInput} aria-label="Search artworks" placeholder="Search artworks, artists…" value={params.get('q') || ''} onChange={(event) => change((next) => { if (event.target.value) next.set('q', event.target.value); else next.delete('q'); }, true)} />{params.get('q') && <button className="store-icon-button" type="button" aria-label="Clear search" onClick={() => change((next) => next.delete('q'))}><X size={17} /></button>}</label></div>
    <div className="store-shop-tabs" aria-label="Artwork format"><Link aria-current={!format ? 'page' : undefined} to={tabHref()}>All artwork</Link><Link aria-current={format === 'original' ? 'page' : undefined} to={tabHref('original')}>Original paintings</Link><Link aria-current={format === 'print' ? 'page' : undefined} to={tabHref('print')}>Art prints</Link></div>
    <p className="store-service-note">₹99 shipping per order · India only, subject to serviceability</p>
    <div className="store-shop-layout"><aside className="store-filters" aria-label="Catalog filters"><div className="store-filter-heading"><h2>Filter by</h2>{hasFilters && <button type="button" onClick={clear}>Clear all</button>}</div>{facetsError ? <p role="alert">Filters couldn’t load. <button className="store-text-link" onClick={() => window.location.reload()}>Try again</button></p> : <FilterFields facets={facets} params={params} change={change} />}</aside>
      <div className="store-shop-results" aria-busy={loading}>
        <div className="store-results-toolbar"><p role="status">{loading ? 'Updating catalog…' : error ? 'Catalog unavailable' : `${pagination.total} artwork${pagination.total === 1 ? '' : 's'}`}</p><div><button className="store-button store-button-outline store-filter-trigger" type="button" onClick={openFilters}><SlidersHorizontal size={16} />Filters{activeFilters.length ? ` (${activeFilters.length})` : ''}</button><label className="store-sort"><span className="sr-only">Sort artworks</span><select aria-label="Sort artworks" value={params.get('sort') || 'newest'} onChange={(event) => change((next) => next.set('sort', event.target.value))}><option value="newest">Newest</option><option value="price_asc">Listing price: low to high</option><option value="price_desc">Listing price: high to low</option><option value="title_asc">Title</option></select></label></div></div>
        {(activeFilters.length > 0 || params.get('minPrice') || params.get('maxPrice')) && <div className="store-filter-chips">{activeFilters.map(({ key, value, label }) => <button type="button" key={`${key}-${value}`} aria-label={`Remove ${label} filter`} onClick={() => change((next) => toggleValue(next, key, value))}>{label}<X size={13} /></button>)}{(params.get('minPrice') || params.get('maxPrice')) && <button type="button" onClick={() => change((next) => { next.delete('minPrice'); next.delete('maxPrice'); })}>Listing price: {params.get('minPrice') || '0'} – {params.get('maxPrice') || 'Any'}<X size={13} /></button>}</div>}
        {loading ? <div className="store-product-grid store-shop-grid" aria-label="Loading artworks">{[1,2,3,4,5,6].map((value) => <div key={value} className="store-card-skeleton" />)}</div> : error ? <div className="store-empty" role="alert"><h2>We couldn’t load the collection.</h2><p>Your filters are saved. Try again in a moment.</p><button className="store-button" onClick={() => { setRevision((value) => value + 1); }}>Try again</button></div> : products.length ? <><div className="store-product-grid store-shop-grid">{products.map((product, index) => <ProductCard key={product._id} product={product} format={format} priority={index < 4} />)}</div>{pagination.pages > 1 && <nav className="store-pagination" aria-label="Catalog pages"><button className="store-button store-button-outline" disabled={page <= 1} onClick={() => setParams((current) => { const next = new URLSearchParams(current); next.set('page', String(page - 1)); return next; })}>Previous</button><span>Page {pagination.page} of {pagination.pages}</span><button className="store-button store-button-outline" disabled={page >= pagination.pages} onClick={() => setParams((current) => { const next = new URLSearchParams(current); next.set('page', String(page + 1)); return next; })}>Next</button></nav>}</> : <div className="store-empty"><Search aria-hidden="true" size={30} /><h2>No artworks found</h2><p>Try a different search or remove a filter.</p>{hasFilters && <button className="store-button store-button-outline" onClick={clear}>Clear all</button>}</div>}
      </div>
    </div>
    <dialog className="store-dialog store-filter-dialog" ref={dialog} aria-labelledby="filters-title" onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}><div className="store-dialog-heading"><h2 id="filters-title">Filters</h2><button className="store-icon-button" type="button" aria-label="Close filters" onClick={() => dialog.current?.close()}><X /></button></div><div className="store-filter-dialog-body">{facetsError ? <p role="alert">Filters couldn’t load. Please refresh to try again.</p> : <FilterFields facets={facets} params={draft} change={(edit) => setDraft((current) => { const next = new URLSearchParams(current); edit(next); return next; })} />}</div><div className="store-dialog-actions"><button className="store-button store-button-outline" onClick={() => setDraft((current) => { const next = new URLSearchParams(current); filterGroups.forEach(([key]) => next.delete(key)); next.delete('minPrice'); next.delete('maxPrice'); return next; })}>Clear filters</button><button className="store-button" onClick={() => { const next = new URLSearchParams(draft); next.delete('page'); setParams(next); dialog.current?.close(); }}>Apply filters</button></div></dialog>
  </div>;
}
