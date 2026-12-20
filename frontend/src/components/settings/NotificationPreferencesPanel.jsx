import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Bell, Save, Smartphone } from 'lucide-react';
import { toast } from 'react-toastify';
import {
  fetchNotificationPreferences,
  saveNotificationPreferences,
} from '../../store/slices/notificationSlice';
import { enableBrowserPushNotifications } from '../../services/pushService';

const TOGGLES = [
  { key: 'in_app', label: 'In-app notifications', desc: 'Show live alerts inside the bell dropdown and notification hub.' },
  { key: 'push', label: 'Browser push notifications', desc: 'Deliver background notifications when browser permission is granted.' },
  { key: 'email', label: 'Email notifications', desc: 'Receive order receipts, support replies, and summary digests.' },
  { key: 'sms', label: 'SMS notifications', desc: 'Receive SMS alerts when Twilio gateway is configured.' },
  { key: 'weather_alerts', label: 'Weather warnings', desc: 'Heavy rain, heat, and fungal disease risk alerts.' },
  { key: 'crop_reminders', label: 'Crop & task reminders', desc: 'Irrigation, fertilizer, inspection, and follow-up reminders.' },
  { key: 'order_updates', label: 'Order & delivery updates', desc: 'Order placement, dispatch, OTP readiness, and refund status.' },
  { key: 'market_alerts', label: 'Market & finance summaries', desc: 'Monthly finance digests and verified price alerts.' },
  { key: 'consultation_alerts', label: 'Expert consultations', desc: 'Appointment reminders, requests, and follow-ups.' },
  { key: 'promotional', label: 'Promotional & scheme announcements', desc: 'Optional government schemes and product updates.' },
  { key: 'sound_enabled', label: 'Notification sound', desc: 'Play a subtle chime for incoming real-time alerts.' },
];

const NotificationPreferencesPanel = () => {
  const dispatch = useDispatch();
  const stored = useSelector((state) => state.notifications?.preferences);
  const [form, setForm] = useState({
    in_app: true,
    push: false,
    email: true,
    sms: false,
    weather_alerts: true,
    crop_reminders: true,
    order_updates: true,
    market_alerts: true,
    consultation_alerts: true,
    promotional: false,
    sound_enabled: true,
    quiet_hours_enabled: false,
    quiet_hours_start: '22:00',
    quiet_hours_end: '07:00',
    reminder_frequency: 'instant',
    timezone: 'Asia/Kolkata',
    language: 'en',
  });
  const [saving, setSaving] = useState(false);
  const [pushStatusMsg, setPushStatusMsg] = useState('');

  useEffect(() => {
    dispatch(fetchNotificationPreferences());
  }, [dispatch]);

  useEffect(() => {
    if (stored) setForm((prev) => ({ ...prev, ...stored }));
  }, [stored]);

  const handleEnablePush = async () => {
    const res = await enableBrowserPushNotifications();
    setPushStatusMsg(res.message);
    if (res.ok) {
      setForm((prev) => ({ ...prev, push: true }));
      toast.success(res.message);
    } else {
      setForm((prev) => ({ ...prev, push: false }));
      toast.warning(res.message);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await dispatch(saveNotificationPreferences(form)).unwrap();
      toast.success('Notification preferences saved');
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'Could not save notification preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="bg-white dark:bg-slate-900 border border-[#E2E8F0] dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] dark:border-slate-800 pb-4">
        <div className="flex items-center gap-2.5">
          <Bell size={20} className="text-[#047857]" />
          <div>
            <h2 className="text-lg font-bold text-[#0F172A] dark:text-white">Notification Preferences</h2>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Security notifications always remain enabled for account protection.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleEnablePush}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#047857] text-[#047857] dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
        >
          <Smartphone size={14} /> Enable Browser Push
        </button>
      </div>

      {pushStatusMsg && (
        <p className="text-xs px-3 py-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-800 text-[#64748B] dark:text-slate-300 border border-[#E2E8F0] dark:border-slate-700">
          {pushStatusMsg}
        </p>
      )}

      <div className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
        {TOGGLES.map((t) => (
          <label key={t.key} className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <div>
              <p className="text-sm font-semibold text-[#0F172A] dark:text-white">{t.label}</p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">{t.desc}</p>
            </div>
            <input
              type="checkbox"
              checked={Boolean(form[t.key])}
              onChange={(e) => setForm((prev) => ({ ...prev, [t.key]: e.target.checked }))}
              className="w-5 h-5 accent-[#047857] rounded cursor-pointer shrink-0"
            />
          </label>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-[#E2E8F0] dark:border-slate-800 text-sm">
        <label className="flex items-center gap-2 sm:col-span-2 lg:col-span-4 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(form.quiet_hours_enabled)}
            onChange={(e) => setForm((prev) => ({ ...prev, quiet_hours_enabled: e.target.checked }))}
            className="w-4 h-4 accent-[#047857]"
          />
          <span className="font-semibold text-[#0F172A] dark:text-white">Enable Quiet Hours (non-critical alerts muted)</span>
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-[#64748B]">Quiet Start</span>
          <input
            type="time"
            value={form.quiet_hours_start}
            onChange={(e) => setForm((prev) => ({ ...prev, quiet_hours_start: e.target.value }))}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white dark:[color-scheme:dark]"
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-[#64748B]">Quiet End</span>
          <input
            type="time"
            value={form.quiet_hours_end}
            onChange={(e) => setForm((prev) => ({ ...prev, quiet_hours_end: e.target.value }))}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white dark:[color-scheme:dark]"
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-[#64748B]">Reminder Frequency</span>
          <select
            value={form.reminder_frequency}
            onChange={(e) => setForm((prev) => ({ ...prev, reminder_frequency: e.target.value }))}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
          >
            <option value="instant">Instant</option>
            <option value="daily">Daily Digest</option>
            <option value="weekly">Weekly Summary</option>
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-[#64748B]">Timezone</span>
          <select
            value={form.timezone}
            onChange={(e) => setForm((prev) => ({ ...prev, timezone: e.target.value }))}
            className="mt-1 w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-slate-700 bg-white dark:bg-slate-800 text-[#0F172A] dark:text-white"
          >
            <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
            <option value="UTC">UTC</option>
          </select>
        </label>
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
        >
          <Save size={15} /> {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </div>
    </form>
  );
};

export default NotificationPreferencesPanel;
