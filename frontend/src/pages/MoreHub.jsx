import React from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useTranslation } from 'react-i18next';
import {
  Store,
  Map,
  FlaskConical,
  Video,
  PieChart,
  BarChart3,
  CalendarDays,
  Landmark,
  Bell,
  Crown,
  LifeBuoy,
  Settings,
  Camera,
  ShieldCheck,
  Megaphone,
  Building2,
  Truck,
  Package,
  ChevronRight,
  LayoutGrid
} from 'lucide-react';

import { normalizeUserRole } from '../config/navigationConfig';
import { PageContainer, PageHeader } from '../components/ui/LayoutPrimitives';

const MoreHub = () => {
  const { t } = useTranslation();
  const { user } = useSelector((state) => state.auth);
  const role = normalizeUserRole(user?.role);

  const sections = [
    {
      title: t('farm_and_advisory', 'Additional Farm & Field Tools'),
      items: [
        {
          title: 'Soil & Irrigation Lab',
          desc: 'Analyze NPK test cards & schedule watering',
          to: '/soil-lab',
          icon: FlaskConical,
          color: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-900/30 dark:text-cyan-300',
        },
        {
          title: t('drone_recovery', 'Field Photo Recovery'),
          desc: 'Track leaf pathology progress across plots',
          to: '/drones',
          icon: Camera,
          color: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
        },
        {
          title: t('govt_schemes', 'Govt Schemes & Subsidies'),
          desc: 'Check PM-KISAN, crop insurance & state grants',
          to: '/schemes',
          icon: Landmark,
          color: 'bg-orange-50 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
        },
        {
          title: 'Community & Disease Alerts',
          desc: 'Farmer discussions, guides & regional alerts',
          to: '/community',
          icon: Bell,
          color: 'bg-lime-50 text-lime-800 dark:bg-lime-900/30 dark:text-lime-300',
        },
        {
          title: t('consult', 'Expert Consultations'),
          desc: 'Video calls, appointments & e-prescriptions',
          to: '/consult',
          icon: Video,
          color: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
        },
        {
          title: t('ai_assistant', 'AI Agronomy Assistant'),
          desc: 'Kannada, Hindi & English crop guidance',
          to: '/agronomy',
          icon: FlaskConical,
          color: 'bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300',
        },
      ],
    },
    {
      title: t('market_and_finance', 'Quick Shortcuts to Sub-Modules'),
      items: [
        {
          title: t('scan_history', 'Scan History & Reports'),
          desc: 'View past AI diagnoses & sync queued scans',
          to: '/scan?tab=history',
          icon: Package,
          color: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
        },
        {
          title: t('farm_plots', 'Farm Plots & GPS Boundaries'),
          desc: 'Boundaries, acreage & soil telemetry',
          to: '/crops?tab=plots',
          icon: Map,
          color: 'bg-[#096B50]/10 text-[#096B50] dark:bg-[#096B50]/25 dark:text-[#D3F881]',
        },
        {
          title: t('daily_tasks', 'Daily Tasks & Crop Schedule'),
          desc: 'Track sprays, irrigation & weather shifts',
          to: '/crops?tab=tasks',
          icon: CalendarDays,
          color: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
        },
        {
          title: t('price_predictor', 'Market Insights & Prices'),
          desc: 'Commodity rates & APMC price predictions',
          to: '/prices',
          icon: BarChart3,
          color: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
        },
        {
          title: 'Farm Income & Expenses',
          desc: 'Income, expenses, CSV & loan dossier',
          to: '/finance',
          icon: PieChart,
          color: 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
        },
        {
          title: t('marketplace', 'Marketplace & My Orders'),
          desc: 'Certified inputs, wishlist & package tracking',
          to: '/marketplace',
          icon: Store,
          color: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
        },
      ],
    },
    {
      title: t('account_and_support', 'Account & Preferences'),
      items: [
        {
          title: t('notifications', 'Notification Centre'),
          desc: 'Disease warnings, order updates & reminders',
          to: '/notifications',
          icon: Bell,
          color: 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
        },
        {
          title: t('billing', 'Plans & Scan Quota'),
          desc: 'Manage subscription & AI scan allowance',
          to: '/settings?tab=billing',
          icon: Crown,
          color: 'bg-yellow-50 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300',
        },
        {
          title: t('settings', 'Settings & Security'),
          desc: 'Language, passkeys, active devices & privacy',
          to: '/settings',
          icon: Settings,
          color: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200',
        },
        {
          title: t('support', 'Help & Support'),
          desc: 'Raise tickets or contact Dr Agri support',
          to: '/support',
          icon: LifeBuoy,
          color: 'bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300',
        },
      ],
    },
  ];

  const roleItems = [];
  if (role === 'AGRONOMY_EXPERT' || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Expert Portal', desc: 'Review flagged crop scans', to: '/expert-dashboard', icon: FlaskConical });
  }
  if (role === 'WAREHOUSE_MANAGER' || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Inventory & B2B', desc: 'Stock & enterprise contracts', to: '/inventory', icon: Package });
    roleItems.push({ title: 'Bulk Crop Selling', desc: 'Wholesale buyer bids', to: '/b2b', icon: Building2 });
  }
  if (role === 'DELIVERY_PARTNER' || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Deliveries', desc: 'Assigned fulfillment tasks', to: '/deliveries', icon: Truck });
  }
  if (role === 'FARMER' || role === 'SELLER' || role === 'NURSERY_MANAGER' || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Seller Portal', desc: 'Vendor store, catalog & payouts', to: '/seller', icon: Store });
  }
  if (role === 'ADVERTISER' || role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Advertiser Portal', desc: 'Campaign budgets & reach', to: '/advertiser', icon: Megaphone });
  }
  if (role === 'ADMIN' || role === 'SUPER_ADMIN') {
    roleItems.push({ title: 'Admin Console', desc: 'Users, moderation & audits', to: '/admin', icon: ShieldCheck });
  }

  return (
    <PageContainer maxWidth="max-w-5xl">
      <PageHeader
        title={t('more_features_title', 'All Farm Tools & Services')}
        subtitle="Quick access to plots, treatments, mandi prices, govt schemes, and account security."
        badge={
          <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-[#047857] dark:text-[#D3F881] bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-full">
            <LayoutGrid size={12} /> Hub
          </span>
        }
        action={
          <Link
            to="/scan"
            className="inline-flex items-center justify-center gap-2 px-4 min-h-[44px] py-2 rounded-xl bg-[#096B50] hover:bg-[#103D32] text-white font-bold text-sm transition shadow-xs shrink-0"
          >
            Open Crop Scanner
          </Link>
        }
      />

      {sections.map((section) => (
        <section key={section.title} className="space-y-3">
          <h2 className="text-base font-extrabold text-[#103D32] dark:text-[#D3F881] uppercase tracking-wider px-1">
            {section.title}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {section.items.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 flex items-center gap-4 hover:border-[#096B50] hover:shadow-md transition-all duration-200"
                >
                  <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${item.color}`}>
                    <Icon size={22} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-gray-900 dark:text-white group-hover:text-[#096B50] dark:group-hover:text-[#D3F881] truncate">
                      {item.title}
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mt-0.5">{item.desc}</p>
                  </div>
                  <ChevronRight size={18} className="text-gray-400 group-hover:text-[#096B50] shrink-0 transition-transform group-hover:translate-x-0.5" />
                </Link>
              );
            })}
          </div>
        </section>
      ))}

      {roleItems.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-extrabold text-[#103D32] dark:text-[#D3F881] uppercase tracking-wider px-1">
            Role Workspaces
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {roleItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group bg-white dark:bg-[#13261F] border border-gray-200/80 dark:border-[#1E3B2F] rounded-2xl p-4 flex items-center gap-4 hover:border-[#096B50] hover:shadow-md transition-all duration-200"
                >
                  <div className="w-11 h-11 rounded-2xl bg-[#096B50]/10 text-[#096B50] dark:text-[#D3F881] flex items-center justify-center shrink-0">
                    <Icon size={20} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-gray-900 dark:text-white truncate">{item.title}</div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{item.desc}</p>
                  </div>
                  <ChevronRight size={18} className="text-gray-400 shrink-0" />
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </PageContainer>
  );
};

export default MoreHub;
