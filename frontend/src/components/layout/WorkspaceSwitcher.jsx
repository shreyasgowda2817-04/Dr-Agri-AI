import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowRightLeft, ChevronDown, ShieldCheck, Sprout, Store, Check, Video, Megaphone } from 'lucide-react';
import { ADMIN_PORTALS, normalizeUserRole } from '../../config/navigationConfig';

/**
 * Shared one-place Workspace Switcher across Admin, Farmer, Delivery, and Seller layouts.
 * Enforces strict RBAC so standard FARMER / DELIVERY_PARTNER accounts never see Admin portals.
 */
const WorkspaceSwitcher = ({ currentPortal = 'admin' }) => {
  const location = useLocation();
  const { user } = useSelector((state) => state.auth);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  const role = normalizeUserRole(user?.role);
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const isWarehouse = role === 'WAREHOUSE_MANAGER';
  const isSeller = role === 'SELLER' || role === 'NURSERY_MANAGER';
  const isExpert = role === 'AGRONOMY_EXPERT';
  const isAdvertiser = role === 'ADVERTISER';

  let options = [];
  if (isAdmin) {
    options = ADMIN_PORTALS;
  } else if (isWarehouse && currentPortal === 'admin') {
    options = [
      {
        id: 'admin',
        label: 'Warehouse Portal',
        to: '/admin/delivery-dashboard',
        desc: 'Order packing & dispatch queue',
        icon: ShieldCheck,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        to: '/dashboard',
        desc: 'Crop scans, marketplace & plots',
        icon: Sprout,
      },
    ];
  } else if (isSeller) {
    options = [
      {
        id: 'seller',
        label: 'Seller Portal',
        to: '/seller',
        desc: 'Vendor store, catalog & packing',
        icon: Store,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        to: '/dashboard',
        desc: 'Marketplace & farm dashboard',
        icon: Sprout,
      },
    ];
  } else if (isExpert) {
    options = [
      {
        id: 'expert',
        label: 'Expert Portal',
        to: '/expert-dashboard',
        desc: 'Consultations & review queue',
        icon: Video,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        to: '/dashboard',
        desc: 'Disease scans & crop tools',
        icon: Sprout,
      },
    ];
  } else if (isAdvertiser) {
    options = [
      {
        id: 'advertiser',
        label: 'Advertiser Portal',
        to: '/advertiser',
        desc: 'Sponsored campaign analytics',
        icon: Megaphone,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        to: '/dashboard',
        desc: 'Browse marketplace & feeds',
        icon: Sprout,
      },
    ];
  }

  if (options.length === 0) return null;

  const activeMeta = options.find((o) => o.id === currentPortal) || options[0];

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Switch workspace"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:border-[#047857] transition cursor-pointer"
      >
        <ArrowRightLeft size={15} className="text-[#047857] shrink-0" />
        <span className="hidden sm:inline">{activeMeta.label}</span>
        <ChevronDown size={14} className={`text-[#64748B] transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            aria-label="Portal workspaces"
            className="absolute right-0 mt-2 w-72 bg-white dark:bg-slate-900 rounded-xl shadow-xl border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-50"
          >
            <div className="px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#64748B]">
              Switch Portal
            </div>
            {options.map((ws) => {
              const Icon = ws.icon || ShieldCheck;
              const isCurrent = ws.id === currentPortal;
              return (
                <Link
                  key={ws.id}
                  to={ws.to}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`flex items-start gap-3 px-3.5 py-2.5 transition ${
                    isCurrent
                      ? 'bg-[#047857]/10 dark:bg-emerald-950/50'
                      : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                  }`}
                >
                  <div className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${
                    isCurrent
                      ? 'bg-[#047857] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#047857] dark:text-emerald-400 border border-[#E2E8F0] dark:border-slate-700'
                  }`}>
                    <Icon size={15} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className={`text-sm font-semibold truncate ${
                        isCurrent ? 'text-[#047857] dark:text-emerald-300' : 'text-[#0F172A] dark:text-white'
                      }`}>
                        {ws.label}
                      </p>
                      {isCurrent && <Check size={14} className="text-[#047857] dark:text-emerald-300 shrink-0" />}
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 truncate">{ws.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

export default WorkspaceSwitcher;
