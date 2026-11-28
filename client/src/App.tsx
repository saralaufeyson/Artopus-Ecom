import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useContext, type JSX } from 'react';
import { AuthProvider, AuthContext } from './contexts/AuthContext.tsx';
import { CartProvider } from './contexts/CartContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { CollectionsProvider } from './contexts/CollectionsContext.tsx';
import { NotificationsProvider } from './contexts/NotificationsContext.tsx';
import MainLayout from './components/MainLayout';
import Home from './pages/Home';
import Shop from './pages/Shop.tsx';
import ProductDetails from './pages/ProductDetails.tsx';
import Cart from './pages/Cart.tsx';
import Checkout from './pages/Checkout.tsx';
import Returns from './pages/Returns';
import AdminReturns from './pages/AdminReturns';
import Success from './pages/Success.tsx';
import Login from './pages/Login';
import Register from './pages/Register';
import VerifyEmail from './pages/VerifyEmail';
import Profile from './pages/Profile';
import ArtistProfile from './pages/ArtistProfile.tsx';
import ArtistProfileEdit from './pages/ArtistProfileEdit.tsx';
import JoinAsArtist from './pages/JoinAsArtist.tsx';
import AdminDashboard from './pages/AdminDashboard.tsx';
import ArtistDashboard from './pages/ArtistDashboard.tsx';
import ArtistEarnings from './pages/ArtistEarnings.tsx';
import ArtistActivate from './pages/ArtistActivate.tsx';
import Policies from './pages/Policies.tsx';
import AboutUs from './pages/AboutUs.tsx';
import ContactUs from './pages/ContactUs.tsx';
import NotFound from './pages/NotFound.tsx';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { ARTIST_ROLE_ENABLED } from './config/features';

// Loading Spinner Component
const LoadingScreen = () => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
    <div className="w-12 h-12 border-4 border-logo-purple/30 border-t-logo-purple rounded-full animate-spin"></div>
    <p className="text-gray-500 dark:text-gray-400 font-medium">Authenticating...</p>
  </div>
);

// Admin Route Guard Component
const AdminRoute = ({ children }: { children: JSX.Element }) => {
  const auth = useContext(AuthContext);
  
  if (auth?.loading) return <LoadingScreen />;
  
  // If not admin, redirect to home page
  if (auth?.user?.role !== 'admin') {
    return <Navigate to="/" replace />;
  }
  
  return children;
};

const ArtistRoute = ({ children }: { children: JSX.Element }) => {
  const auth = useContext(AuthContext);

  if (!ARTIST_ROLE_ENABLED) return <Navigate to="/" replace />;
  if (auth?.loading) return <LoadingScreen />;
  if (auth?.user?.role !== 'artist') return <Navigate to="/" replace />;

  return children;
};

// Auth Required Route Guard Component
const AuthRequiredRoute = ({ children }: { children: JSX.Element }) => {
  const auth = useContext(AuthContext);
  const location = useLocation();
  
  if (auth?.loading) return <LoadingScreen />;
  
  // If not logged in, redirect to login
  if (!auth?.user) {
    localStorage.setItem('redirectAfterLogin', location.pathname);
    return <Navigate to="/login" replace />;
  }
  
  return children;
};

// Guard to prevent admins from accessing shop/home etc
const PublicRouteGuard = ({ children }: { children: JSX.Element }) => {
  const auth = useContext(AuthContext);
  
  if (auth?.loading) return <LoadingScreen />;
  
  // If admin, redirect to admin panel
  if (auth?.user?.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }
  
  return children;
};

function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationsProvider>
          <CollectionsProvider>
            <CartProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/" element={<MainLayout />}>
                  <Route index element={
                    <PublicRouteGuard>
                      <Home />
                    </PublicRouteGuard>
                  } />
                  <Route path="shop" element={
                    <PublicRouteGuard>
                      <Shop />
                    </PublicRouteGuard>
                  } />
                  <Route path="product/:id" element={
                    <PublicRouteGuard>
                      <ProductDetails />
                    </PublicRouteGuard>
                  } />
                  <Route path="artist/:id" element={
                    <PublicRouteGuard>
                      <ArtistProfile />
                    </PublicRouteGuard>
                  } />
                  <Route path="join-as-artist" element={
                    ARTIST_ROLE_ENABLED ? (
                      <PublicRouteGuard>
                        <JoinAsArtist />
                      </PublicRouteGuard>
                    ) : <Navigate to="/" replace />
                  } />
                  <Route path="artist-activate" element={ARTIST_ROLE_ENABLED ? <ArtistActivate /> : <Navigate to="/" replace />} />
                  <Route path="about-us" element={<AboutUs />} />
                  <Route path="contact-us" element={<ContactUs />} />
                  <Route path="terms-and-conditions" element={<Policies activeTab="terms" />} />
                  <Route path="privacy-policy" element={<Policies activeTab="privacy" />} />
                  <Route path="return-refund-cancellation-policy" element={<Policies activeTab="refund" />} />
                  <Route path="shipping-policy" element={<Policies activeTab="shipping" />} />
                  <Route path="cart" element={
                    <PublicRouteGuard>
                      <Cart />
                    </PublicRouteGuard>
                  } />
                  <Route path="checkout" element={
                    <PublicRouteGuard>
                      <AuthRequiredRoute>
                        <Checkout />
                      </AuthRequiredRoute>
                    </PublicRouteGuard>
                  } />
                  <Route path="order-success/:orderId" element={
                    <AuthRequiredRoute>
                      <Success />
                    </AuthRequiredRoute>
                  } />
                  <Route path="returns" element={<AuthRequiredRoute><Returns /></AuthRequiredRoute>} />
                  <Route path="returns/:orderId" element={<AuthRequiredRoute><Returns /></AuthRequiredRoute>} />
                  <Route path="admin/returns" element={<AdminRoute><AdminReturns /></AdminRoute>} />
                  <Route path="login" element={<Login />} />
                  <Route path="register" element={<Register />} />
                  <Route path="verify-email" element={<VerifyEmail />} />
                  <Route path="profile" element={
                    <AuthRequiredRoute>
                      <Profile />
                    </AuthRequiredRoute>
                  } />
                  <Route path="artist-dashboard" element={
                    <ArtistRoute>
                      <ArtistDashboard />
                    </ArtistRoute>
                  } />
                  <Route path="artist-profile/edit" element={
                    <ArtistRoute>
                      <ArtistProfileEdit />
                    </ArtistRoute>
                  } />
                  <Route path="artist-earnings" element={
                    <ArtistRoute>
                      <ArtistEarnings />
                    </ArtistRoute>
                  } />
                  
                  {/* Protected Admin Route */}
                  <Route 
                    path="admin" 
                    element={
                      <AdminRoute>
                        <AdminDashboard />
                      </AdminRoute>
                    } 
                  />
                  
                  {/* 404 Route */}
                  <Route path="*" element={<NotFound />} />
                  </Route>
                </Routes>
              </BrowserRouter>
              <ToastContainer position="bottom-right" />
            </CartProvider>
          </CollectionsProvider>
        </NotificationsProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
