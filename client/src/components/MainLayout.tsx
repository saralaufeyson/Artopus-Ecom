import { Outlet, useLocation } from 'react-router-dom';
import { useContext } from 'react';
import { AuthContext } from '../contexts/AuthContext';
import Navbar from './Navbar';
import Footer from './Footer';
import '../styles/storefront.css';
import '../styles/app.css';

function pageKind(path: string) {
  if (path === '/' || path === '/shop') return 'catalog';
  if (path === '/admin') return 'admin';
  if (path.startsWith('/admin/')) return 'admin-detail';
  if (path.startsWith('/artist-') || path.startsWith('/join-as-artist')) return 'studio';
  if (path.startsWith('/product/')) return 'product';
  if (path === '/profile') return 'account';
  if (['/login', '/register', '/verify-email'].includes(path)) return 'auth';
  if (['/terms-and-conditions', '/privacy-policy', '/return-refund-cancellation-policy', '/shipping-policy'].includes(path)) return 'policy';
  if (path.startsWith('/returns')) return 'returns';
  if (path.startsWith('/order-success')) return 'order';
  if (path === '/checkout') return 'checkout';
  if (path === '/cart') return 'cart';
  return 'content';
}
export default function MainLayout() {
  const auth = useContext(AuthContext);
  const { pathname } = useLocation();
  const staff = auth?.user?.role === 'admin' || auth?.user?.role === 'artist';
  return <div className="store-shell app-shell flex flex-col min-h-screen" data-audience={staff ? 'staff' : 'buyer'}>
    <Navbar />
    <main id="store-content" className="flex-1 w-full"><div className="app-content" data-page={staff && pathname === '/' ? 'studio' : pageKind(pathname)}><Outlet /></div></main>
    <Footer />
  </div>;
}
