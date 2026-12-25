import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { ArrowRightLeft, ChevronDown, ShieldCheck, Sprout, Store, Check, Video, Megaphone } from 'lucide-react';
import { toast } from 'react-toastify';
import { ADMIN_PORTALS, normalizeUserRole } from '../../config/navigationConfig';
import {
  getPortalIdForRoute,
  hasEffectiveMfaRequirement,
  requiresAdminMfa,
} from '../../utils/roleRouting';

export function getWorkspaceOptionsForUser(user, _currentPortal = 'admin') {
  const role = normalizeUserRole(user?.role);
  const isAdmin = role === 'ADMIN' || role === 'SUPER_ADMIN';
  const isWarehouse = role === 'WAREHOUSE_MANAGER';
  const isSeller = role === 'SELLER' || role === 'NURSERY_MANAGER';
  const isExpert = role === 'AGRONOMY_EXPERT';
  const isAdvertiser = role === 'ADVERTISER';

  if (isAdmin) {
    return ADMIN_PORTALS;
  }
  if (isWarehouse) {
    return [
      {
        id: 'admin',
        label: 'Warehouse Portal',
        shortLabel: 'Warehouse',
        to: '/admin/delivery-dashboard',
        desc: 'Order packing & dispatch queue',
        icon: ShieldCheck,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        shortLabel: 'Farmer',
        to: '/dashboard',
        desc: 'Crop scans, marketplace & plots',
        icon: Sprout,
      },
    ];
  }
  if (isSeller) {
    return [
      {
        id: 'seller',
        label: 'Seller Portal',
        shortLabel: 'Seller',
        to: '/seller',
        desc: 'Vendor store, catalog & packing',
        icon: Store,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        shortLabel: 'Farmer',
        to: '/dashboard',
        desc: 'Marketplace & farm dashboard',
        icon: Sprout,
      },
    ];
  }
  if (isExpert) {
    return [
      {
        id: 'expert',
        label: 'Expert Portal',
        shortLabel: 'Expert',
        to: '/expert-dashboard',
        desc: 'Consultations & review queue',
        icon: Video,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        shortLabel: 'Farmer',
        to: '/dashboard',
        desc: 'Disease scans & crop tools',
        icon: Sprout,
      },
    ];
  }
  if (isAdvertiser) {
    return [
      {
        id: 'advertiser',
        label: 'Advertiser Portal',
        shortLabel: 'Ads',
        to: '/advertiser',
        desc: 'Sponsored campaign analytics',
        icon: Megaphone,
      },
      {
        id: 'farmer',
        label: 'Farmer Platform',
        shortLabel: 'Farmer',
        to: '/dashboard',
        desc: 'Browse marketplace & feeds',
        icon: Sprout,
      },
    ];
  }
  return [];
}

/**
 * Shared one-place Workspace Switcher across Admin, Farmer, Delivery, and Seller layouts.
 * Uses document click/Escape listeners + viewport-safe mobile positioning without header blur clipping.
 * Enforces strict RBAC so single-role FARMER / DELIVERY_PARTNER accounts never see Admin portals.
 */
const WorkspaceSwitcher = ({ currentPortal = 'admin' }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const resolvedPortal = getPortalIdForRoute(location.pathname) || currentPortal;
  const options = getWorkspaceOptionsForUser(user, resolvedPortal);
  if (options.length === 0) return null;

  const activeMeta = options.find((o) => o.id === resolvedPortal) || options[0];
  const needsAdminMfa = hasEffectiveMfaRequirement(user);

  const handleSelectPortal = (targetRoute) => {
    setOpen(false);
    if (!targetRoute) return;

    if (needsAdminMfa && requiresAdminMfa(targetRoute)) {
      try {
        sessionStorage.setItem('post_auth_redirect', targetRoute);
      } catch {}
      if (location.pathname.startsWith('/settings/security')) {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('auth:mfa-highlight'));
        }
        toast.info('Complete Two-Factor Authentication below to unlock the Admin Portal.');
        navigate(`/settings/security?mfa_setup=1&next=${encodeURIComponent(targetRoute)}`, {
          replace: true,
        });
        return;
      }
      navigate(`/settings/security?mfa_setup=1&next=${encodeURIComponent(targetRoute)}`, {
        state: { mfaRequired: true, from: { pathname: targetRoute } },
      });
      return;
    }

    navigate(targetRoute);
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Switch workspace"
        aria-haspopup="menu"
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[44px] py-1.5 rounded-xl border border-[#E2E8F0] dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-800 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:border-[#047857] transition cursor-pointer shrink-0"
      >
        <ArrowRightLeft size={15} className="text-[#047857] dark:text-emerald-400 shrink-0" />
        <span className="inline sm:hidden">{activeMeta.shortLabel || activeMeta.label}</span>
        <span className="hidden sm:inline">{activeMeta.label}</span>
        <ChevronDown size={14} className={`text-[#64748B] transition-transform duration-150 shrink-0 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Portal workspaces"
          className="fixed left-3 right-3 top-[62px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-72 bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-[#E2E8F0] dark:border-slate-700 py-1.5 z-[70]"
        >
          <div className="px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-[#64748B] border-b border-slate-100 dark:border-slate-800">
            Switch Portal
          </div>
          {options.map((ws) => {
            const Icon = ws.icon || ShieldCheck;
            const isCurrent = ws.id === resolvedPortal;
            const gatedByMfa = needsAdminMfa && requiresAdminMfa(ws.to);
            return (
              <button
                key={ws.id}
                type="button"
                role="menuitem"
                onClick={() => handleSelectPortal(ws.to)}
                className={`w-full text-left flex items-start gap-3 px-3.5 py-2.5 min-h-[48px] transition cursor-pointer ${
                  isCurrent
                    ? 'bg-[#047857]/10 dark:bg-emerald-950/50'
                    : 'hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                }`}
              >
                <div
                  className={`mt-0.5 p-1.5 rounded-lg shrink-0 ${
                    isCurrent
                      ? 'bg-[#047857] text-white'
                      : 'bg-[#F8FAFC] dark:bg-slate-800 text-[#047857] dark:text-emerald-400 border border-[#E2E8F0] dark:border-slate-700'
                  }`}
                >
                  <Icon size={15} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-sm font-semibold truncate ${
                        isCurrent ? 'text-[#047857] dark:text-emerald-300' : 'text-[#0F172A] dark:text-white'
                      }`}
                    >
                      {ws.label}
                    </p>
                    {gatedByMfa ? (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold shrink-0">
                        2FA Required
                      </span>
                    ) : (
                      isCurrent && <Check size={14} className="text-[#047857] dark:text-emerald-300 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 truncate">{ws.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default WorkspaceSwitcher;
