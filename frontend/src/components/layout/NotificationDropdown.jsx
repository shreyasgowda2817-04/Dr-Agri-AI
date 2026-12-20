import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell, Check, CheckCheck, CloudRain, Droplets, Package, Settings,
  Sprout, Ticket, Trash2, AlertTriangle, Video, X, ShieldCheck, Megaphone
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-toastify';
import api from '../../services/api';
import {
  clearReadNotifications,
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../store/slices/notificationSlice';
import {
  formatRelativeTime,
  getCategoryBadgeClass,
  getCategoryLabel,
  getUiLabel,
  groupNotificationsByDate,
  localizeNotificationText,
  resolveSafeActionUrl,
} from '../../utils/notificationTemplates';

const getCategoryIcon = (category) => {
  switch (String(category || '').toLowerCase()) {
    case 'weather': return CloudRain;
    case 'crop': return Sprout;
    case 'scan': return Droplets;
    case 'order':
    case 'delivery': return Package;
    case 'consultation': return Video;
    case 'support': return Ticket;
    case 'inventory':
    case 'system': return AlertTriangle;
    case 'security': return ShieldCheck;
    case 'ads': return Megaphone;
    default: return Bell;
  }
};

const EMPTY_NOTIF_STATE = {};

const NotificationDropdown = () => {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const buttonRef = useRef(null);
  const menuRef = useRef(null);

  const { items = [], unreadCount = 0, loading = false, bellPulseToken = 0 } = useSelector(
    (state) => state.notifications || EMPTY_NOTIF_STATE
  );

  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState('all'); // all | unread | important
  const [category, setCategory] = useState('all');
  const [pulsing, setPulsing] = useState(false);
  const [desktopPos, setDesktopPos] = useState({ top: 72, right: 16, isMobile: false });

  const updatePosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const isMobile = window.innerWidth < 640;
    if (isMobile) {
      setDesktopPos({ top: 0, right: 0, isMobile: true });
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const top = Math.min(rect.bottom + 10, Math.max(12, window.innerHeight - 200));
    const right = Math.max(12, Math.min(window.innerWidth - rect.right, window.innerWidth - 360));
    setDesktopPos({ top, right, isMobile: false });
  }, []);

  // Subtle bell animation when a new unread notification arrives
  useEffect(() => {
    if (!bellPulseToken) return undefined;
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) return undefined;
    setPulsing(true);
    const t = setTimeout(() => setPulsing(false), 700);
    return () => clearTimeout(t);
  }, [bellPulseToken]);

  // Reposition on open/resize/scroll & close on outside click or Escape
  useEffect(() => {
    if (!isOpen) return undefined;
    updatePosition();
    const handleOutside = (e) => {
      if (buttonRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      setIsOpen(false);
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, updatePosition]);

  // Fetch filtered slice whenever dropdown opens or tab/category changes
  useEffect(() => {
    if (isOpen) {
      dispatch(fetchNotifications({ tab, category, page: 1, limit: 20 }));
    }
  }, [isOpen, tab, category, dispatch]);

  const filteredItems = useMemo(() => {
    return (items || []).filter((n) => {
      if (tab === 'unread' && n.is_read) return false;
      if (tab === 'important' && !['high', 'critical'].includes(n.priority)) return false;
      if (category !== 'all' && n.category !== category) return false;
      return true;
    });
  }, [items, tab, category]);

  const grouped = useMemo(() => groupNotificationsByDate(filteredItems, lang), [filteredItems, lang]);

  const handleToggle = () => {
    if (!isOpen) updatePosition();
    setIsOpen((v) => !v);
  };

  const handleOpenNotification = (notif) => {
    if (!notif.is_read) dispatch(markNotificationRead(notif.id));
    setIsOpen(false);
    navigate(resolveSafeActionUrl(notif.action_url));
  };

  const handleActionClick = async (e, notif, action) => {
    e.stopPropagation();
    try {
      const method = String(action.method || 'POST').toLowerCase();
      if (method === 'put') await api.put(action.endpoint);
      else await api.post(action.endpoint);
      toast.success(`${action.label} completed`);
      dispatch(markNotificationRead(notif.id));
      dispatch(fetchNotifications({ tab, category, page: 1, limit: 20 }));
    } catch (err) {
      toast.error(err?.response?.data?.detail || `Could not run ${action.label}`);
    }
  };

  const quickCategories = ['all', 'crop', 'weather', 'order', 'delivery', 'consultation', 'support'];

  const panelContent = (
    <AnimatePresence>
      {isOpen && desktopPos.isMobile && (
        <motion.div
          key="notif-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px] z-[110]"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}
      {isOpen && (
        <motion.div
          key="notif-panel"
          ref={menuRef}
          role="menu"
          aria-label="Notification Center"
          initial={{ opacity: 0, y: desktopPos.isMobile ? 24 : 8, scale: desktopPos.isMobile ? 1 : 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: desktopPos.isMobile ? 24 : 8, scale: desktopPos.isMobile ? 1 : 0.98 }}
          transition={{ duration: 0.16 }}
          style={
            desktopPos.isMobile
              ? undefined
              : { top: `${desktopPos.top}px`, right: `${desktopPos.right}px` }
          }
          className={
            desktopPos.isMobile
              ? 'fixed inset-x-0 bottom-0 w-full max-h-[82vh] bg-white dark:bg-slate-900 rounded-t-2xl shadow-2xl border-t border-[#E2E8F0] dark:border-slate-800 overflow-hidden z-[120] flex flex-col'
              : 'fixed w-[400px] max-w-[calc(100vw-24px)] max-h-[min(540px,calc(100vh-96px))] bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden z-[120] flex flex-col'
          }
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[#E2E8F0] dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-sm font-bold text-[#0F172A] dark:text-white">
                {getUiLabel('notifications', lang)}
              </h3>
              {unreadCount > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {unreadCount}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => dispatch(markAllNotificationsRead())}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#047857] dark:text-emerald-400 hover:underline px-1.5 py-1 cursor-pointer"
                >
                  <CheckCheck size={14} /> {getUiLabel('mark_all_read', lang)}
                </button>
              )}
              <Link
                to="/settings/notifications"
                onClick={() => setIsOpen(false)}
                aria-label={getUiLabel('settings', lang)}
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F8FAFC] dark:hover:bg-slate-800"
              >
                <Settings size={15} />
              </Link>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close notifications"
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F8FAFC] dark:hover:bg-slate-800 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="px-4 pt-2.5 pb-2 border-b border-[#E2E8F0] dark:border-slate-800 space-y-2 shrink-0">
            <div className="flex gap-1 bg-[#F8FAFC] dark:bg-slate-800 p-1 rounded-lg">
              {['all', 'unread', 'important'].map((tKey) => (
                <button
                  key={tKey}
                  type="button"
                  onClick={() => setTab(tKey)}
                  className={`flex-1 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer ${
                    tab === tKey
                      ? 'bg-white dark:bg-slate-900 text-[#047857] dark:text-emerald-300 shadow-2xs'
                      : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white'
                  }`}
                >
                  {getUiLabel(tKey, lang)}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {quickCategories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap border transition cursor-pointer ${
                    category === cat
                      ? 'border-[#047857] bg-emerald-50 text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-400 hover:border-[#047857]'
                  }`}
                >
                  {getCategoryLabel(cat, lang)}
                </button>
              ))}
            </div>
          </div>

          {/* Notification List */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-slate-800">
            {loading && filteredItems.length === 0 ? (
              <div className="p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ))}
              </div>
            ) : grouped.length === 0 ? (
              <div className="p-8 text-center">
                <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 flex items-center justify-center mx-auto mb-2.5">
                  <Check size={22} />
                </div>
                <p className="text-sm font-bold text-[#0F172A] dark:text-white">{getUiLabel('caught_up', lang)}</p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-1">{getUiLabel('empty_sub', lang)}</p>
              </div>
            ) : (
              grouped.map((group) => (
                <div key={group.key}>
                  <div className="px-4 py-1.5 bg-[#F8FAFC] dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                    {group.label}
                  </div>
                  {group.items.map((notif) => {
                    const Icon = getCategoryIcon(notif.category);
                    const loc = localizeNotificationText(notif, lang);
                    const isCritical = notif.priority === 'critical';
                    return (
                      <div
                        key={notif.id}
                        onClick={() => handleOpenNotification(notif)}
                        className={`px-4 py-3 flex gap-3 cursor-pointer transition hover:bg-[#F8FAFC] dark:hover:bg-slate-800/50 ${
                          !notif.is_read ? 'bg-emerald-50/40 dark:bg-emerald-950/15' : ''
                        } ${isCritical ? 'border-l-4 border-l-rose-500' : ''}`}
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${getCategoryBadgeClass(notif.category)}`}>
                          <Icon size={17} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <p className={`text-sm leading-snug ${!notif.is_read ? 'font-bold text-[#0F172A] dark:text-white' : 'font-medium text-slate-700 dark:text-slate-300'}`}>
                              {loc.title}
                            </p>
                            <span className="text-xs text-[#64748B] whitespace-nowrap shrink-0">
                              {formatRelativeTime(notif.created_at || notif.timestamp, lang)}
                            </span>
                          </div>
                          {loc.message && (
                            <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5 line-clamp-2 leading-relaxed">
                              {loc.message}
                            </p>
                          )}
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {(notif.actions || []).map((act) => (
                              <button
                                key={act.id}
                                type="button"
                                onClick={(e) => handleActionClick(e, notif, act)}
                                className="px-2.5 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer hover:bg-emerald-800"
                              >
                                {act.label}
                              </button>
                            ))}
                            {!notif.is_read && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  dispatch(markNotificationRead(notif.id));
                                }}
                                className="text-xs font-medium text-[#047857] dark:text-emerald-400 hover:underline cursor-pointer"
                              >
                                Mark read
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label="Delete notification"
                              onClick={(e) => {
                                e.stopPropagation();
                                dispatch(deleteNotification(notif.id));
                              }}
                              className="ml-auto p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 border-t border-[#E2E8F0] dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-800/50 flex items-center justify-between text-xs shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Link
              to="/notifications"
              onClick={() => setIsOpen(false)}
              className="font-semibold text-[#047857] dark:text-emerald-400 hover:underline"
            >
              {getUiLabel('view_all', lang)}
            </Link>
            {items.some((n) => n.is_read) && (
              <button
                type="button"
                onClick={() => dispatch(clearReadNotifications())}
                className="font-medium text-[#64748B] hover:text-rose-600 cursor-pointer"
              >
                {getUiLabel('clear_read', lang)}
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        aria-label={getUiLabel('notifications', lang)}
        aria-expanded={isOpen}
        aria-haspopup="menu"
        className="relative z-10 bg-gray-50 dark:bg-gray-700 p-2.5 rounded-xl border border-gray-100 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-gray-600 transition cursor-pointer"
      >
        <Bell size={20} className={pulsing ? 'animate-bounce text-[#047857]' : ''} />
        <AnimatePresence>
          {unreadCount > 0 && (
            <motion.span
              key={unreadCount}
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.5, opacity: 0 }}
              className="absolute -top-1.5 -right-1.5 bg-rose-600 text-white text-[11px] font-bold min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full shadow-xs pointer-events-none"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      {typeof document !== 'undefined' ? createPortal(panelContent, document.body) : panelContent}
    </div>
  );
};

export default NotificationDropdown;
