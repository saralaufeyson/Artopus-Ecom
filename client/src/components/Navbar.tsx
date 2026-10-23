import { useContext, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { CartContext } from '../contexts/CartContext';
import ThemeToggle from './ThemeToggle';
import NotificationBell from './NotificationBell';
import { ARTIST_ROLE_ENABLED } from '../config/features';

function Navbar() {
  const auth = useContext(AuthContext);
  const cartContext = useContext(CartContext);
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const user = auth?.user;
  const cart = cartContext?.cart || [];

  const handleLogout = () => {
    auth?.logout();
    navigate('/login');
    setIsMenuOpen(false);
  };

  const toggleMenu = () => {
    setIsMenuOpen(!isMenuOpen);
  };

  const closeMenu = () => {
    setIsMenuOpen(false);
  };

  return (
    <nav className="fixed top-0 left-0 right-0 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl border-b border-gray-200 dark:border-gray-800 z-50 transition-all duration-300">
      <div className="max-w-7xl mx-auto px-4 lg:px-8 py-4 flex justify-between items-center">
        <Link to="/" className="flex items-center gap-2 group" onClick={closeMenu}>
            <img src="/logo.png" alt="Artopus India Logo" className="w-10 h-10 object-contain group-hover:scale-110 transition-transform duration-300" />
          <span className="text-xl font-bold tracking-tighter text-gray-900 dark:text-white group-hover:text-logo-purple transition-colors">
            ARTOPUS <span className="text-logo-purple">INDIA</span>
          </span>
        </Link>

        {/* Mobile controls */}
        <div className="flex lg:hidden items-center gap-4">
          {user?.role !== 'admin' && user?.role !== 'artist' && (
            <Link to="/cart" className="relative group p-2 text-gray-700 dark:text-gray-300 hover:text-logo-purple transition-colors" onClick={closeMenu}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform">
                <path d="M9 2L7 4M15 2l2 2M7 4h10l1 9H6l1-9z" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="9" cy="19" r="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="17" cy="19" r="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              {cart.length > 0 && (
                <span className="absolute top-0 right-0 bg-logo-purple text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full shadow-lg shadow-logo-purple/30">
                  {cart.reduce((total, item) => total + item.quantity, 0)}
                </span>
              )}
            </Link>
          )}

          <button
            className="flex flex-col gap-1.5 p-2 bg-transparent border-none cursor-pointer group"
            onClick={toggleMenu}
            aria-label="Toggle menu"
          >
            <span className="w-6 h-0.5 bg-gray-900 dark:bg-white group-hover:bg-logo-purple transition-all"></span>
            <span className="w-6 h-0.5 bg-gray-900 dark:bg-white group-hover:bg-logo-purple transition-all"></span>
            <span className="w-6 h-0.5 bg-gray-900 dark:bg-white group-hover:bg-logo-purple transition-all"></span>
          </button>
        </div>

        {/* Desktop menu */}
        <ul className="hidden lg:flex gap-8 list-none items-center">
          {ARTIST_ROLE_ENABLED && user?.role === 'artist' && (
            <>
              <li><Link to="/" className="nav-link">Home</Link></li>
              <li><Link to="/artist-dashboard" className="nav-link">Artist Dashboard</Link></li>
            </>
          )}

          {user?.role !== 'artist' && user?.role !== 'admin' && (
            <>
              <li><Link to="/" className="nav-link">Home</Link></li>
              <li><Link to="/shop" className="nav-link">Shop</Link></li>
              {ARTIST_ROLE_ENABLED && <li><Link to="/join-as-artist" className="nav-link">Sell Your Art</Link></li>}
            </>
          )}

          {/* Admin link - only visible if logged-in user is an admin */}
          {user?.role === 'admin' && (
            <li>
              <Link to="/admin" className="text-logo-purple font-semibold hover:text-gray-900 dark:hover:text-white transition-colors py-2 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-logo-purple animate-pulse"></span>
                Admin Panel
              </Link>
            </li>
          )}
        </ul>

        <div className="hidden lg:flex items-center gap-6">
          <ThemeToggle />
          {user && <NotificationBell />}
          {user ? (
            <div className="flex items-center gap-4">
              {user.role !== 'admin' && user.role !== 'artist' && <Link to="/profile" className="nav-link">Profile</Link>}
              {ARTIST_ROLE_ENABLED && user.role === 'artist' && <Link to="/artist-dashboard" className="nav-link">Studio</Link>}
              {ARTIST_ROLE_ENABLED && user.role === 'artist' && <Link to="/artist-earnings" className="nav-link">Wallet</Link>}
              <button
                onClick={handleLogout}
                className="text-red-600 hover:text-red-700 font-medium py-2 transition-colors"
              >
                Logout
              </button>
            </div>
          ) : (
            <Link to="/login" className="nav-link">Login</Link>
          )}

          {user?.role !== 'admin' && user?.role !== 'artist' && (
            <Link to="/cart" className="relative group p-2 text-gray-700 dark:text-gray-300 hover:text-logo-purple transition-colors">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="group-hover:scale-110 transition-transform">
                <path d="M9 2L7 4M15 2l2 2M7 4h10l1 9H6l1-9z" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="9" cy="19" r="2" strokeLinecap="round" strokeLinejoin="round"/>
                <circle cx="17" cy="19" r="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              {cart.length > 0 && (
                <span className="absolute top-0 right-0 bg-logo-purple text-white text-[10px] font-bold w-5 h-5 flex items-center justify-center rounded-full shadow-lg shadow-logo-purple/30 animate-pulse">
                  {cart.reduce((total, item) => total + item.quantity, 0)}
                </span>
              )}
            </Link>
          )}
        </div>
      </div>

      {/* Mobile menu overlay */}
      {isMenuOpen && (
        <div className="fixed inset-0 bg-gray-950/40 backdrop-blur-sm z-50 lg:hidden" onClick={closeMenu}>
          <div className="absolute top-0 left-0 right-0 max-h-[60vh] w-full bg-white/95 dark:bg-gray-900/95 backdrop-blur-md shadow-2xl flex flex-col border-b border-gray-200 dark:border-gray-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between p-6 border-b border-gray-100 dark:border-gray-800">
              <span className="font-bold text-xl text-gray-900 dark:text-white">Menu</span>
              <div className="flex items-center gap-2">
                <ThemeToggle />
                <button className="text-2xl text-gray-400 hover:text-logo-purple p-2 transition-colors" onClick={closeMenu}>×</button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto py-6 px-6 space-y-6">
              {/* Navigation Links */}
              <div className="space-y-1">
                <Link to="/" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>Home</Link>
                <Link to="/shop" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>Shop Artworks</Link>
                
                {ARTIST_ROLE_ENABLED && user?.role === 'artist' && (
                  <>
                    <Link to="/artist-dashboard" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>Artist Dashboard</Link>
                    <Link to="/artist-earnings" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>My Wallet</Link>
                  </>
                )}

                {user?.role === 'admin' && (
                  <Link to="/admin" className="block py-3 text-base font-bold text-logo-purple hover:text-logo-purple/85 transition-colors" onClick={closeMenu}>Admin Panel</Link>
                )}

                {ARTIST_ROLE_ENABLED && (!user || (user.role !== 'artist' && user.role !== 'admin')) && (
                  <Link to="/join-as-artist" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>Sell Your Art</Link>
                )}

                <Link to="/terms-and-conditions" className="block py-3 text-base font-semibold text-gray-900 dark:text-white hover:text-logo-purple transition-colors" onClick={closeMenu}>Terms & Policies</Link>
              </div>

              {/* User Actions Divider */}
              <div className="border-t border-gray-100 dark:border-gray-800 pt-6">
                {user ? (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-gray-50 dark:bg-gray-800/50">
                      <div>
                        <p className="text-xs text-gray-400 font-bold uppercase tracking-wider">Logged in as</p>
                        <p className="text-sm font-bold text-gray-900 dark:text-white truncate max-w-[160px]">{user.name || user.email}</p>
                      </div>
                      <NotificationBell />
                    </div>

                    {user.role !== 'admin' && (
                      <Link to="/profile" className="block text-center py-3 bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white font-bold rounded-xl hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors" onClick={closeMenu}>
                        My Profile
                      </Link>
                    )}

                    <button
                      onClick={handleLogout}
                      className="w-full text-center py-3 bg-red-50 dark:bg-red-950/20 text-red-600 dark:text-red-400 font-bold rounded-xl hover:bg-red-100 dark:hover:bg-red-950/40 transition-colors"
                    >
                      Logout
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <Link to="/login" className="text-center py-3 border border-logo-purple/30 text-logo-purple font-bold rounded-xl hover:bg-logo-purple/5 transition-colors" onClick={closeMenu}>
                      Login
                    </Link>
                    <Link to="/register" className="text-center py-3 bg-logo-purple text-white font-bold rounded-xl hover:bg-logo-purple/90 transition-colors" onClick={closeMenu}>
                      Register
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
}

export default Navbar;
