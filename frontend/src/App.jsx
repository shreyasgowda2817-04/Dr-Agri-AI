import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { ToastContainer, toast } from 'react-toastify';
import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  restoreSession,
  fetchUser,
  logout,
  setTokenFromOAuth,
  tokenRefreshedFromInterceptor,
  syncAuthFromStorage,
  setUser,
} from './store/slices/authSlice';
import { clearCart } from './store/slices/cartSlice';
import { syncPendingOnboardingForUser, getPendingOnboardingSync } from './utils/onboardingSync';
import 'react-toastify/dist/ReactToastify.css';
import DashboardLayout from './components/layout/DashboardLayout';
import AdminLayout from './components/layout/AdminLayout';
import DeliveryLayout from './components/layout/DeliveryLayout';
import SellerLayout from './components/layout/SellerLayout';
import AuthLayout from './components/layout/AuthLayout';
import ProtectedRoute from './components/layout/ProtectedRoute';
import RoleRoute from './components/layout/RoleRoute';
import { lazy, Suspense } from 'react';
import ChatbotWidget from './components/chat/ChatbotWidget';
import { useTranslation } from 'react-i18next';
import { normalizeAppUiLang, applyDocumentLanguage } from './utils/languageUtils';


// Lazy loaded pages for performance
const Home = lazy(() => import('./pages/Home'));
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/ResetPassword'));
const TrackOrder = lazy(() => import('./pages/TrackOrder'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Scan = lazy(() => import('./pages/Scan'));
const OwnerReport = lazy(() => import('./pages/OwnerReport'));
const MoreHub = lazy(() => import('./pages/MoreHub'));
const DemoScan = lazy(() => import('./pages/DemoScan'));
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'));
const TermsOfService = lazy(() => import('./pages/TermsOfService'));
const Finance = lazy(() => import('./pages/Finance'));
const Agronomy = lazy(() => import('./pages/Agronomy'));
const Marketplace = lazy(() => import('./pages/Marketplace'));
const ProductDetailsPage = lazy(() => import('./pages/marketplace/ProductDetailsPage'));
const SellerStorefrontPage = lazy(() => import('./pages/marketplace/SellerStorefrontPage'));
const ShoppingCartPage = lazy(() => import('./pages/marketplace/ShoppingCartPage'));
const CheckoutPage = lazy(() => import('./pages/marketplace/CheckoutPage'));
const MyOrdersPage = lazy(() => import('./pages/marketplace/MyOrdersPage'));
const Consultation = lazy(() => import('./pages/Consultation'));
const Settings = lazy(() => import('./pages/Settings'));
const Admin = lazy(() => import('./pages/Admin'));
const OrderTracking = lazy(() => import('./pages/OrderTracking'));
const CropManager = lazy(() => import('./pages/CropManager'));
const OrderSuccess = lazy(() => import('./pages/OrderSuccess'));
const Support = lazy(() => import('./pages/Support'));
const ExpertDashboard = lazy(() => import('./pages/ExpertDashboard'));
const Deliveries = lazy(() => import('./pages/Deliveries'));
const SellerPortal = lazy(() => import('./pages/marketplace/SellerPortal'));
const AdvertiserDashboard = lazy(() => import('./pages/AdvertiserDashboard'));
const SoilLab = lazy(() => import('./pages/SoilLab'));
const CommunityHub = lazy(() => import('./pages/CommunityHub'));

const PageLoader = () => (
  <div className="flex h-[80vh] items-center justify-center">
    <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-green-500"></div>
  </div>
);

const Inventory = lazy(() => import('./pages/Inventory'));
const DroneRecovery = lazy(() => import('./pages/DroneRecovery'));
const MLOpsDashboard = lazy(() => import('./pages/MLOpsDashboard'));
const CommodityPrices = lazy(() => import('./pages/CommodityPrices'));
const EnterpriseB2B = lazy(() => import('./pages/EnterpriseB2B'));
const CMS = lazy(() => import('./pages/CMS'));
const PublicSchemes = lazy(() => import('./pages/PublicSchemes'));
const PublicReport = lazy(() => import('./pages/PublicReport'));
const FarmCalculators = lazy(() => import('./pages/public/FarmCalculators'));
const PublicLandingPage = lazy(() => import('./pages/public/PublicLandingPage'));
const CropLibraryHub = lazy(() => import('./pages/knowledge/CropLibraryHub'));
const CropArticlePage = lazy(() => import('./pages/knowledge/CropArticlePage'));
const PublicMandiPrices = lazy(() => import('./pages/public/PublicMandiPrices'));
const PublicFarmWeather = lazy(() => import('./pages/public/PublicFarmWeather'));
const NotFound = lazy(() => import('./pages/public/NotFound'));


function App() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const navigateRef = useRef(navigate);
  const locationRef = useRef(location);
  const hasBootstrappedRef = useRef(false);
  navigateRef.current = navigate;
  locationRef.current = location;

  const { i18n } = useTranslation();
  const { user } = useSelector(state => state.auth);
  const [isDarkTheme, setIsDarkTheme] = useState(false);
  const syncedUserLangRef = useRef(null);

  // Run authentication bootstrap ONCE on initial app mount (never re-runs on route navigation)
  useEffect(() => {
    if (hasBootstrappedRef.current) return;
    hasBootstrappedRef.current = true;

    // Support OAuth tokens or 2FA challenge tokens returned safely via URL fragment
    const hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search || '');
    const token = hashParams.get('token') || searchParams.get('token');
    const refreshToken = hashParams.get('refresh_token') || searchParams.get('refresh_token');
    const mfaToken = hashParams.get('mfa_token') || searchParams.get('mfa_token');

    if (mfaToken) {
      try {
        sessionStorage.setItem('pending_mfa_token', mfaToken);
        sessionStorage.setItem(
          'pending_mfa_meta',
          JSON.stringify({
            email_hint: hashParams.get('email_hint') || searchParams.get('email_hint') || '',
            mfa_methods: ['totp', 'backup_code', 'email_otp'],
            remember_me: true,
          })
        );
      } catch {
        // Ignore storage error
      }
      window.history.replaceState({}, document.title, window.location.pathname);
      dispatch(restoreSession());
      navigateRef.current('/login?mfa=1', { replace: true });
    } else if (token) {
      dispatch(setTokenFromOAuth({ token, refreshToken }));
      window.history.replaceState({}, document.title, window.location.pathname);

      const postAuthRedirect = sessionStorage.getItem('post_auth_redirect');
      if (postAuthRedirect && postAuthRedirect.startsWith('/') && !postAuthRedirect.startsWith('//')) {
        sessionStorage.removeItem('post_auth_redirect');
        if (postAuthRedirect !== window.location.pathname) {
          navigateRef.current(postAuthRedirect, { replace: true });
        }
      }
    } else {
      dispatch(restoreSession());
    }

    const handleRefreshed = (event) => {
      if (event?.detail?.token) {
        dispatch(tokenRefreshedFromInterceptor(event.detail));
      }
    };

    const handleUnauthorized = (event) => {
      dispatch(logout());
      dispatch(clearCart());
      const currentPath = locationRef.current?.pathname || '/';
      const publicPaths = ['/', '/login', '/register', '/forgot-password', '/reset-password', '/demo', '/privacy', '/terms', '/schemes', '/track'];
      const isPublic =
        publicPaths.some((p) => currentPath === p || currentPath.startsWith('/track/') || currentPath.startsWith('/report/')) ||
        ['/en', '/kn', '/hi'].some((prefix) => currentPath === prefix || currentPath.startsWith(`${prefix}/`));
      if (!isPublic) {
        const reason = event?.detail?.reason;
        navigateRef.current(reason === 'session_expired' ? '/login?session_expired=1' : '/login', { replace: true });
      }
    };

    const handleMfaRequired = () => {
      dispatch(fetchUser());
    };

    const handleStorageSync = (event) => {
      if (
        !event ||
        event.key === null ||
        ['token', 'refreshToken', 'user', 'dr_agri_remember_me'].includes(event.key)
      ) {
        if (event?.key === 'token' && !event?.newValue) {
          dispatch(logout());
          dispatch(clearCart());
          return;
        }
        dispatch(syncAuthFromStorage());
      }
    };

    window.addEventListener('auth:refreshed', handleRefreshed);
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    window.addEventListener('auth:mfa-required', handleMfaRequired);
    window.addEventListener('storage', handleStorageSync);

    return () => {
      window.removeEventListener('auth:refreshed', handleRefreshed);
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
      window.removeEventListener('auth:mfa-required', handleMfaRequired);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, [dispatch]);

  // Apply theme class to HTML root
  const userAppearance = user?.appearance;
  const hasUser = Boolean(user);
  useEffect(() => {
    const root = document.documentElement;
    // Prefer user setting from DB -> then LocalStorage -> then System
    const theme = userAppearance || localStorage.getItem('theme') || 'system';
    let darkActive = false;

    root.classList.remove('dark');

    if (theme === 'dark') {
      root.classList.add('dark');
      darkActive = true;
      if (!hasUser) localStorage.setItem('theme', 'dark');
    } else if (theme === 'light') {
      darkActive = false;
      if (!hasUser) localStorage.setItem('theme', 'light');
    } else if (theme === 'system') {
      if (!hasUser) localStorage.removeItem('theme');
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        root.classList.add('dark');
        darkActive = true;
      }
    }
    setIsDarkTheme(darkActive);
  }, [userAppearance, hasUser]);

  // Restore user's preferred language from profile once per authenticated session
  useEffect(() => {
    const uid = user?.id || user?._id || null;
    if (!uid) {
      syncedUserLangRef.current = null;
      return;
    }
    if (syncedUserLangRef.current === uid) return;
    syncedUserLangRef.current = uid;
    if (user?.preferred_language) {
      const target = normalizeAppUiLang(user.preferred_language);
      applyDocumentLanguage(target);
      if (i18n?.language !== target) {
        i18n.changeLanguage(target);
      }
    }
  }, [user?.id, user?._id, user?.preferred_language, i18n]);

  // Background onboarding sync when connectivity returns for authenticated users
  useEffect(() => {
    const uid = user?.id || user?._id;
    if (!uid || user?.is_onboarded) return undefined;

    const trySync = () => {
      if (!getPendingOnboardingSync(uid)) return;
      syncPendingOnboardingForUser(user, {
        onSynced: (savedUser) => {
          dispatch(setUser(savedUser));
          toast.success(
            i18n?.t?.('onb_synced_toast', 'Pending onboarding preferences synced to your account.') ||
              'Pending onboarding preferences synced to your account.'
          );
        },
      });
    };

    trySync();
    window.addEventListener('online', trySync);
    return () => {
      window.removeEventListener('online', trySync);
    };
  }, [user, dispatch, i18n]);

  return (
    <>
      <ToastContainer position="top-right" autoClose={3000} hideProgressBar={false} newestOnTop closeOnClick rtl={false} pauseOnFocusLoss draggable pauseOnHover theme={isDarkTheme ? 'dark' : 'light'} />
      <Suspense fallback={<PageLoader />}><Routes>
        {/* Public Marketing & Info Routes */}
        <Route path="/" element={<Home />} />
        <Route path="/demo" element={<DemoScan />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<TermsOfService />} />
        <Route path="/schemes" element={<PublicSchemes />} />
        <Route path="/track" element={<TrackOrder />} />
        <Route path="/track/:orderRef" element={<TrackOrder />} />
        <Route path="/report/:id" element={<PublicReport />} />

        {/* Localized Public SEO Landing, Knowledge Centre, Calculators, Mandi Prices & Weather Routes */}
        {['en', 'kn', 'hi'].flatMap((loc) => [
          <Route key={`${loc}-home`} path={`/${loc}`} element={<Home forcedLang={loc} />} />,
          <Route key={`${loc}-cdd`} path={`/${loc}/crop-disease-detection`} element={<PublicLandingPage slug="crop-disease-detection" forcedLang={loc} />} />,
          <Route key={`${loc}-pdi`} path={`/${loc}/plant-disease-identification`} element={<PublicLandingPage slug="plant-disease-identification" forcedLang={loc} />} />,
          <Route key={`${loc}-agro`} path={`/${loc}/ask-an-agronomist`} element={<PublicLandingPage slug="ask-an-agronomist" forcedLang={loc} />} />,
          <Route key={`${loc}-fm`} path={`/${loc}/farm-management`} element={<PublicLandingPage slug="farm-management" forcedLang={loc} />} />,
          <Route key={`${loc}-ai`} path={`/${loc}/agriculture-ai-assistant`} element={<PublicLandingPage slug="agriculture-ai-assistant" forcedLang={loc} />} />,
          <Route key={`${loc}-calc`} path={`/${loc}/farm-calculators`} element={<FarmCalculators forcedLang={loc} />} />,
          <Route key={`${loc}-weather`} path={`/${loc}/farm-weather`} element={<PublicFarmWeather forcedLang={loc} />} />,
          <Route key={`${loc}-mandi`} path={`/${loc}/mandi-prices`} element={<PublicMandiPrices forcedLang={loc} />} />,
          <Route key={`${loc}-mandi-state`} path={`/${loc}/mandi-prices/:stateSlug`} element={<PublicMandiPrices forcedLang={loc} />} />,
          <Route key={`${loc}-mandi-crop`} path={`/${loc}/mandi-prices/:stateSlug/:commoditySlug`} element={<PublicMandiPrices forcedLang={loc} />} />,
          <Route key={`${loc}-lib`} path={`/${loc}/crop-library`} element={<CropLibraryHub forcedLang={loc} />} />,
          <Route key={`${loc}-lib-art`} path={`/${loc}/crop-library/:slug`} element={<CropArticlePage forcedLang={loc} />} />,
          <Route key={`${loc}-schemes`} path={`/${loc}/government-schemes`} element={<PublicSchemes forcedLang={loc} />} />,
        ])}
        <Route path="/404" element={<NotFound />} />
        {/* Auth Routes (Split Screen Layout) */}
        <Route element={<AuthLayout />}>
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="forgot-password" element={<ForgotPassword />} />
          <Route path="reset-password" element={<ResetPassword />} />
        </Route>
        
        {/* Protected Dashboard Routes (Sidebar Layout) */}
        <Route element={<ProtectedRoute />}>
          <Route path="onboarding" element={<Onboarding />} />
          <Route element={<DashboardLayout />}>
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="scan" element={<Scan />} />
            <Route path="reports/:id" element={<OwnerReport />} />
            <Route path="history" element={<Navigate to="/scan?tab=history" replace />} />
            <Route path="more" element={<MoreHub />} />
            <Route path="finance" element={<Finance />} />
            <Route path="farm" element={<Navigate to="/crops?tab=plots" replace />} />
            <Route path="crops" element={<CropManager />} />
            <Route path="calendar" element={<Navigate to="/crops?tab=tasks" replace />} />
            <Route path="prices" element={<CommodityPrices />} />
            <Route path="drones" element={<DroneRecovery />} />
            <Route path="soil-lab" element={<SoilLab />} />
            <Route path="community" element={<CommunityHub />} />
            <Route path="agronomy" element={<Agronomy />} />
            <Route path="marketplace" element={<Marketplace />} />
            <Route path="marketplace/product/:id" element={<ProductDetailsPage />} />
            <Route path="marketplace/seller/:sellerId" element={<SellerStorefrontPage />} />
            <Route path="marketplace/cart" element={<ShoppingCartPage />} />
            <Route path="marketplace/checkout" element={<CheckoutPage />} />
            <Route path="marketplace/orders" element={<MyOrdersPage />} />
            <Route path="tracking/:orderId" element={<OrderTracking />} />
            <Route path="order-success/:orderId" element={<OrderSuccess />} />
            <Route path="consult" element={<Consultation />} />
            <Route path="support" element={<Support />} />
            <Route path="expert-dashboard" element={
              <RoleRoute allowedRoles={['AGRONOMY_EXPERT', 'ADMIN']}>
                <ExpertDashboard />
              </RoleRoute>
            } />

            <Route path="inventory" element={
              <RoleRoute allowedRoles={['WAREHOUSE_MANAGER', 'ADMIN']}>
                <Inventory />
              </RoleRoute>
            } />

            <Route path="b2b" element={
              <RoleRoute allowedRoles={['WAREHOUSE_MANAGER', 'ADMIN', 'SUPER_ADMIN']}>
                <EnterpriseB2B />
              </RoleRoute>
            } />
            <Route path="settings" element={<Settings />} />
            <Route path="settings/:section" element={<Settings />} />
            <Route path="profile" element={<Navigate to="/settings/profile" replace />} />
            <Route path="weather" element={<Navigate to="/dashboard?focus=weather" replace />} />
            <Route path="subscription/plans" element={<Navigate to="/settings?tab=billing" replace />} />
            <Route path="subscription/manage" element={<Navigate to="/settings?tab=billing" replace />} />
            <Route path="advertiser" element={
              <RoleRoute allowedRoles={['ADVERTISER', 'ADMIN', 'SUPER_ADMIN']}>
                <AdvertiserDashboard />
              </RoleRoute>
            } />
          </Route>

          {/* Dedicated Delivery Partner Portal Layout (No farmer sidebar or footer) */}
          <Route element={
            <RoleRoute allowedRoles={['DELIVERY_PARTNER', 'ADMIN', 'SUPER_ADMIN']}>
              <DeliveryLayout />
            </RoleRoute>
          }>
            <Route path="deliveries" element={<Deliveries />} />
            <Route path="deliveries/:section" element={<Deliveries />} />
          </Route>

          {/* Dedicated Seller Portal Layout (KYC onboarding open to farmers, store ops gated by verification) */}
          <Route element={
            <RoleRoute allowedRoles={['FARMER', 'SELLER', 'NURSERY_MANAGER', 'ADMIN', 'SUPER_ADMIN']}>
              <SellerLayout />
            </RoleRoute>
          }>
            <Route path="seller" element={<SellerPortal />} />
            <Route path="seller/:section" element={<SellerPortal />} />
          </Route>

          {/* Dedicated SaaS Admin Panel Layout (No farmer footer or bottom nav) */}
          <Route element={
            <RoleRoute allowedRoles={['ADMIN', 'SUPER_ADMIN', 'WAREHOUSE_MANAGER']}>
              <AdminLayout />
            </RoleRoute>
          }>
            <Route path="admin" element={<Admin defaultTab="overview" />} />
            <Route path="admin/:tab" element={<Admin />} />
            <Route path="mlops" element={<MLOpsDashboard />} />
            <Route path="cms" element={<CMS />} />
          </Route>
        </Route>

        {/* True Catch-All 404 Route */}
        <Route path="*" element={<NotFound />} />
      </Routes></Suspense>
      <ChatbotWidget />
    </>
  );
}

export default App;
