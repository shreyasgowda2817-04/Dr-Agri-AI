import RetryPanel from '../components/ui/RetryPanel';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell, Check, CheckCheck, CloudRain, Droplets, Megaphone, Package,
  Settings, ShieldCheck, Sprout, Ticket, Trash2, AlertTriangle, Video
} from 'lucide-react';
import { toast } from 'react-toastify';
import api from '../services/api';
import {
  clearReadNotifications,
  deleteNotification,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../store/slices/notificationSlice';
import {
  formatRelativeTime,
  getCategoryBadgeClass,
  getCategoryLabel,
  getUiLabel,
  groupNotificationsByDate,
  localizeNotificationText,
  resolveSafeActionUrl,
} from '../utils/notificationTemplates';

const ICON_MAP = {
  weather: CloudRain,
  crop: Sprout,
  scan: Droplets,
  order: Package,
  delivery: Package,
  consultation: Video,
  support: Ticket,
  inventory: AlertTriangle,
  system: AlertTriangle,
  security: ShieldCheck,
  ads: Megaphone,
};

const EMPTY_NOTIF_STATE = {};

const Notifications = () => {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { items = [], unreadCount = 0, error, loading = false, hasMore = false, page = 1 } = useSelector(
    (state) => state.notifications || EMPTY_NOTIF_STATE
  );
  const [tab, setTab] = useState('all');
  const [category, setCategory] = useState('all');
  const touchStartX = useRef({});

  useEffect(() => {
    dispatch(fetchNotifications({ tab, category, page: 1, limit: 20, append: false }));
  }, [tab, category, dispatch]);

  const grouped = useMemo(() => groupNotificationsByDate(items, lang), [items, lang]);

  const handleAction = async (e, notif, action) => {
    e.stopPropagation();
    try {
      if (String(action.method || 'POST').toLowerCase() === 'put') await api.put(action.endpoint);
      else await api.post(action.endpoint);
      toast.success(`${action.label} completed`);
      dispatch(markNotificationRead(notif.id));
      dispatch(fetchNotifications({ tab, category, page: 1, limit: 20 }));
    } catch (err) {
      toast.error(err?.response?.data?.detail || `Failed: ${action.label}`);
    }
  };

  const handleSwipeEnd = (notif, endX) => {
    const startX = touchStartX.current[notif.id];
    delete touchStartX.current[notif.id];
    if (typeof startX !== 'number') return;
    const delta = endX - startX;
    if (delta < -80) dispatch(deleteNotification(notif.id));
    else if (delta > 80 && !notif.is_read) dispatch(markNotificationRead(notif.id));
  };

  const categories = ['all', 'crop', 'weather', 'scan', 'order', 'delivery', 'consultation', 'support', 'subscription', 'inventory', 'system'];

  return (
    <div className="max-w-4xl mx-auto w-full space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#047857] flex items-center justify-center text-white shrink-0">
            <Bell size={20} />
          </div>
          <div>
            <h1 className="text-[20px] sm:text-2xl font-bold text-[#0F172A] dark:text-white">
              {getUiLabel('notifications', lang)}
            </h1>
            <p className="text-sm text-[#64748B] dark:text-slate-400">
              {error || loading ? "—" : unreadCount > 0 ? `${unreadCount} unread` : getUiLabel('caught_up', lang)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => dispatch(markAllNotificationsRead())}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#047857] text-white text-sm font-semibold cursor-pointer"
            >
              <CheckCheck size={15} /> {getUiLabel('mark_all_read', lang)}
            </button>
          )}
          {items.some((n) => n.is_read) && (
            <button
              type="button"
              onClick={() => dispatch(clearReadNotifications())}
              className="px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#64748B] hover:text-rose-600 cursor-pointer"
            >
              {getUiLabel('clear_read', lang)}
            </button>
          )}
          <Link
            to="/settings/notifications"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-[#0F172A] dark:text-slate-200"
          >
            <Settings size={15} /> {getUiLabel('settings', lang)}
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-3 space-y-2.5">
        <div className="flex gap-1.5 bg-[#F8FAFC] dark:bg-slate-800 p-1 rounded-xl max-w-sm">
          {['all', 'unread', 'important'].map((tKey) => (
            <button
              key={tKey}
              type="button"
              onClick={() => setTab(tKey)}
              className={`flex-1 py-1.5 text-sm font-semibold rounded-lg transition cursor-pointer ${
                tab === tKey
                  ? 'bg-white dark:bg-slate-900 text-[#047857] dark:text-emerald-300 shadow-2xs'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              {getUiLabel(tKey, lang)}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap border transition cursor-pointer ${
                category === cat
                  ? 'border-[#047857] bg-emerald-50 text-[#047857] dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'border-[#E2E8F0] dark:border-slate-700 text-[#64748B] dark:text-slate-400'
              }`}
            >
              {getCategoryLabel(cat, lang)}
            </button>
          ))}
        </div>
      </div>

      {/* History List */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E2E8F0] dark:border-slate-800 overflow-hidden">
        {error ? <RetryPanel retry={() => dispatch(fetchNotifications({tab, category, page:1, limit:20, append:false}))}/> : loading && items.length === 0 ? (
          <div className="p-6 space-y-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
        ) : grouped.length === 0 ? (
          <div className="p-16 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-[#047857] dark:text-emerald-300 flex items-center justify-center mx-auto mb-4">
              <Check size={30} />
            </div>
            <h3 className="text-lg font-bold text-[#0F172A] dark:text-white">{getUiLabel('caught_up', lang)}</h3>
            <p className="text-sm text-[#64748B] dark:text-slate-400 mt-1">{getUiLabel('empty_sub', lang)}</p>
          </div>
        ) : (
          grouped.map((group) => (
            <section key={group.key}>
              <h2 className="px-5 py-2 bg-[#F8FAFC] dark:bg-slate-800/60 border-y border-[#E2E8F0] dark:border-slate-800 text-xs font-bold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                {group.label}
              </h2>
              <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {group.items.map((notif) => {
                  const Icon = ICON_MAP[String(notif.category || '').toLowerCase()] || Bell;
                  const loc = localizeNotificationText(notif, lang);
                  return (
                    <div
                      key={notif.id}
                      onTouchStart={(e) => {
                        touchStartX.current[notif.id] = e.changedTouches?.[0]?.clientX;
                      }}
                      onTouchEnd={(e) => handleSwipeEnd(notif, e.changedTouches?.[0]?.clientX)}
                      onClick={() => {
                        if (!notif.is_read) dispatch(markNotificationRead(notif.id));
                        navigate(resolveSafeActionUrl(notif.action_url));
                      }}
                      className={`p-4 sm:p-5 flex gap-4 cursor-pointer transition hover:bg-[#F8FAFC] dark:hover:bg-slate-800/50 ${
                        !notif.is_read ? 'bg-emerald-50/35 dark:bg-emerald-950/15' : ''
                      } ${notif.priority === 'critical' ? 'border-l-4 border-l-rose-500' : ''}`}
                    >
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${getCategoryBadgeClass(notif.category)}`}>
                        <Icon size={20} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h3 className={`text-sm sm:text-base ${!notif.is_read ? 'font-bold text-[#0F172A] dark:text-white' : 'font-semibold text-slate-700 dark:text-slate-300'}`}>
                            {loc.title}
                          </h3>
                          <span className="text-xs text-[#64748B] whitespace-nowrap">
                            {formatRelativeTime(notif.created_at || notif.timestamp, lang)}
                          </span>
                        </div>
                        {loc.message && (
                          <p className="text-sm text-[#64748B] dark:text-slate-400 mt-1 leading-relaxed">{loc.message}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${getCategoryBadgeClass(notif.category)}`}>
                            {getCategoryLabel(notif.category, lang)}
                          </span>
                          {(notif.actions || []).map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              onClick={(e) => handleAction(e, notif, act)}
                              className="px-3 py-1 rounded-lg bg-[#047857] text-white text-xs font-semibold cursor-pointer"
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
                              className="text-xs font-semibold text-[#047857] dark:text-emerald-400 hover:underline cursor-pointer"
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
                            className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))
        )}

        {hasMore && (
          <div className="p-4 border-t border-[#E2E8F0] dark:border-slate-800 text-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => dispatch(fetchNotifications({ tab, category, page: page + 1, limit: 20, append: true }))}
              className="px-5 py-2 rounded-xl border border-[#E2E8F0] dark:border-slate-700 text-sm font-semibold text-[#047857] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer disabled:opacity-50"
            >
              {loading ? 'Loading...' : getUiLabel('load_more', lang)}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default Notifications;
