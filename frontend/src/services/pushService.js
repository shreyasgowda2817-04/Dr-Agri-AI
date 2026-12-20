import api from './api';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export function getBrowserPushSupport() {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/**
 * Requests browser push permission ONLY from explicit user interaction.
 * Gracefully handles permission denial and unconfigured VAPID keys.
 */
export async function enableBrowserPushNotifications() {
  if (!getBrowserPushSupport()) {
    return { ok: false, reason: 'unsupported', message: 'Push notifications are not supported on this browser.' };
  }
  if (window.Notification.permission === 'denied') {
    return { ok: false, reason: 'denied', message: 'Browser notification permission is blocked. Enable it in browser site settings.' };
  }

  let permission = window.Notification.permission;
  if (permission === 'default') {
    permission = await window.Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return { ok: false, reason: 'denied', message: 'Notification permission was not granted.' };
  }

  try {
    const cfgRes = await api.get('/notifications/push/config');
    const vapidKey = cfgRes?.data?.vapid_public_key;
    if (!vapidKey) {
      return {
        ok: true,
        foregroundOnly: true,
        message: 'Browser permission granted. Foreground alerts active; background Web Push requires VAPID keys on the server.',
      };
    }

    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey),
    });
    const subJson = sub.toJSON();
    await api.post('/notifications/push/subscribe', {
      endpoint: subJson.endpoint,
      keys: subJson.keys || {},
      device_label: navigator.userAgent.slice(0, 80),
      platform: 'web',
    });
    return { ok: true, foregroundOnly: false, message: 'Background push notifications enabled for this device.' };
  } catch (err) {
    return { ok: false, reason: 'error', message: err?.response?.data?.detail || 'Could not register push subscription.' };
  }
}

export async function unregisterBrowserPushOnLogout() {
  try {
    if (!getBrowserPushSupport()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const endpoint = sub.endpoint;
      await api.delete('/notifications/push/unsubscribe', { data: { endpoint } }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
  } catch {
    // Non-blocking cleanup on logout/account switch
  }
}
