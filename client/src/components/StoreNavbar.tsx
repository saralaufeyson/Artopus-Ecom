import { useContext, useEffect, useRef } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, Search, ShoppingBag, X } from 'lucide-react';
import { AuthContext } from '../contexts/AuthContext';
import { CartContext } from '../contexts/CartContext';
import { ARTIST_ROLE_ENABLED } from '../config/features';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';

export default function StoreNavbar() {
  const auth = useContext(AuthContext);
  const cart = useContext(CartContext);
  const navigate = useNavigate();
  const location = useLocation();
  const dialog = useRef<HTMLDialogElement>(null);
  const isAdmin = auth?.user?.role === 'admin';
  const isArtist = auth?.user?.role === 'artist';
  const isStaff = isAdmin || isArtist;
  const staffLinks = isAdmin
    ? [{ to: '/admin', label: 'Admin Panel' }, { to: '/admin/returns', label: 'Returns & Grievances' }]
    : ARTIST_ROLE_ENABLED && isArtist
      ? [{ to: '/artist-dashboard', label: 'Artist Dashboard' }, { to: '/artist-earnings', label: 'Wallet' }, { to: '/artist-profile/edit', label: 'Edit profile' }] : [];
  useEffect(() => { dialog.current?.close(); }, [location.key]);
  const closeMenu = () => dialog.current?.close();
  const count = cart?.cart.reduce((total, item) => total + item.quantity, 0) || 0;
  const searchHref = `/shop${location.pathname === '/shop' ? location.search : ''}#search-artworks`;
  return <>
    <a href="#store-content" className="store-skip-link">Skip to content</a>
    <header className="store-header">
      <div className="store-container store-header-main">
        <Link to={isAdmin ? '/admin' : isArtist ? '/artist-dashboard' : '/'} className="store-wordmark" aria-label="Artopus India home"><img src="/logo.png" width="32" height="32" alt="" /><span>ARTOPUS <span>INDIA</span></span></Link>
        <nav className="store-desktop-nav" aria-label="Main navigation">{isStaff ? staffLinks.map(({ to, label }) => <NavLink key={to} to={to} end>{label}</NavLink>) : <><NavLink to="/shop" end>Shop all</NavLink><Link to="/shop?format=original">Original paintings</Link><Link to="/shop?format=print">Art prints</Link></>}</nav>
        <div className="store-header-actions">
          <div className="store-header-theme"><ThemeToggle /></div>
          {auth?.user && <div className="store-header-notifications"><NotificationBell /></div>}
          {!isStaff && <><Link className="store-icon-button" to={searchHref} aria-label="Search artworks"><Search size={21} /></Link><Link className="store-icon-button store-bag" to="/cart" aria-label={`Shopping bag${count ? `, ${count} items` : ''}`}><ShoppingBag size={21} />{count > 0 && <span>{count}</span>}</Link></>}
          <button className="store-icon-button" type="button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}><Menu size={23} /></button>
        </div>
      </div>
      {!isStaff && <nav className="store-mobile-nav" aria-label="Shop by format"><Link to="/shop">Shop all</Link><Link to="/shop?format=original">Originals</Link><Link to="/shop?format=print">Art prints</Link></nav>}
    </header>
    <dialog ref={dialog} className="store-dialog store-menu" aria-labelledby="store-menu-title" onClick={(event) => { if (event.target === event.currentTarget) closeMenu(); }}>
      <div className="store-dialog-heading"><h2 id="store-menu-title">{isAdmin ? 'Administration' : isArtist ? 'Artist workspace' : 'Explore Artopus'}</h2><button className="store-icon-button" type="button" aria-label="Close menu" onClick={closeMenu}><X /></button></div>
      <nav aria-label="Account and more">
        {isStaff ? staffLinks.map(({ to, label }) => <Link key={to} to={to} onClick={closeMenu}>{label}</Link>) : <><Link to="/" onClick={closeMenu}>Home</Link><Link to="/shop" onClick={closeMenu}>Shop all artwork</Link><Link to="/shop?format=original" onClick={closeMenu}>Original paintings</Link><Link to="/shop?format=print" onClick={closeMenu}>Art prints</Link></>}
        <Link to="/contact-us" onClick={closeMenu}>Contact & support</Link><Link to="/terms-and-conditions" onClick={closeMenu}>Terms & policies</Link>
        {!isStaff && ARTIST_ROLE_ENABLED && <Link to="/join-as-artist" onClick={closeMenu}>Sell your art</Link>}
      </nav>
      <div className="store-menu-account">
        {auth?.user ? <><div className="store-menu-user"><span>{auth.user.name || auth.user.email}</span><div className="store-menu-notifications"><NotificationBell /></div></div>{!isAdmin && <Link to="/profile" onClick={closeMenu}>My profile</Link>}<button type="button" onClick={() => { auth.logout(); closeMenu(); navigate('/login'); }}>Log out</button></> : <div className="store-menu-auth"><Link className="store-button" to="/login" onClick={closeMenu}>Log in</Link><Link className="store-text-link" to="/register" onClick={closeMenu}>Create account</Link></div>}
        <div className="store-menu-theme"><span>Appearance</span><ThemeToggle /></div>
      </div>
    </dialog>
  </>;
}
