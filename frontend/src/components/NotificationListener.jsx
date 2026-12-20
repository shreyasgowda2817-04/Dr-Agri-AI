import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import {
  applyRemoteClearRead,
  applyRemoteDelete,
  applyRemoteRead,
  applyRemoteReadAll,
  fetchMissedNotifications,
  fetchNotifications,
  pushLiveNotification,
  resetNotifications,
  setWsConnected,
} from '../store/slices/notificationSlice';
import { localizeNotificationText } from '../utils/notificationTemplates';
import { useTranslation } from 'react-i18next';

function playSubtleChime() {
  try {
    if (typeof window === 'undefined') return;
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (prefersReduced) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.03, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.19);
  } catch {
    // Ignore autoplay restriction errors
  }
}

const NotificationListener = () => {
  const { i18n } = useTranslation();
  const dispatch = useDispatch();
  const { user, token } = useSelector((state) => state.auth);
  const lastSyncedAt = useSelector((state) => state.notifications?.lastSyncedAt);
  const lastSyncedRef = useRef(lastSyncedAt);
  const ws = useRef(null);
  const reconnectTimeout = useRef(null);
  const pingInterval = useRef(null);
  const isMounted = useRef(true);
  const seenToastIds = useRef(new Set());
  const hasConnectedOnce = useRef(false);

  useEffect(() => {
    lastSyncedRef.current = lastSyncedAt;
  }, [lastSyncedAt]);

  useEffect(() => {
    isMounted.current = true;
    if (!user || !user.id) {
      dispatch(resetNotifications());
      return undefined;
    }

    // Load initial persisted notifications once per user session
    dispatch(fetchNotifications({ tab: 'all', page: 1, limit: 20 }));

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let defaultWsHost = window.location.hostname === 'localhost' ? 'localhost:8000' : 'dr-agri-ai.onrender.com';
    if (import.meta.env.VITE_API_URL) {
      try {
        defaultWsHost = new URL(import.meta.env.VITE_API_URL).host;
      } catch {}
    }

    const wsHost = import.meta.env.VITE_WS_HOST || defaultWsHost;
    const tokenParam = token ? `?token=${encodeURIComponent(token)}` : '';
    const wsUrl = `${wsProtocol}//${wsHost}/api/v1/notifications/ws/${user.id}${tokenParam}`;

    let retryAttempt = 0;

    const connect = () => {
      if (!isMounted.current) return;
      try {
        const socket = new WebSocket(wsUrl);
        ws.current = socket;

        socket.onopen = () => {
          if (!isMounted.current) {
            socket.close(1000, 'Component unmounted');
            return;
          }
          retryAttempt = 0;
          dispatch(setWsConnected(true));

          // Retrieve missed notifications after reconnect
          if (hasConnectedOnce.current) {
            dispatch(fetchMissedNotifications(lastSyncedRef.current));
          }
          hasConnectedOnce.current = true;

          if (pingInterval.current) clearInterval(pingInterval.current);
          pingInterval.current = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) {
              socket.send('ping');
            }
          }, 30000);
        };

        socket.onmessage = (event) => {
          if (event.data === 'pong') return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'NOTIFICATION' && data.notification) {
              dispatch(pushLiveNotification(data));
              const nid = data.notification.id;
              if (nid && !seenToastIds.current.has(nid)) {
                seenToastIds.current.add(nid);
                if (seenToastIds.current.size > 200) seenToastIds.current.clear();
                if (data.sound_enabled) playSubtleChime();
                const loc = localizeNotificationText(data.notification, i18n.language);
                if (data.notification.priority === 'critical') {
                  toast.error(loc.title, { toastId: `notif_${nid}` });
                } else if (data.notification.priority === 'high') {
                  toast.info(loc.title, { toastId: `notif_${nid}` });
                }
              }
            } else if (data.type === 'NOTIFICATION_READ') {
              dispatch(applyRemoteRead(data));
            } else if (data.type === 'NOTIFICATION_READ_ALL') {
              dispatch(applyRemoteReadAll());
            } else if (data.type === 'NOTIFICATION_DELETED') {
              dispatch(applyRemoteDelete(data));
            } else if (data.type === 'NOTIFICATION_CLEARED_READ') {
              dispatch(applyRemoteClearRead(data));
            } else if (
              typeof data.type === 'string' &&
              (data.type.startsWith('DELIVERY_') || data.type.startsWith('PARTNER_') || data.type === 'RETURN_UPDATED')
            ) {
              window.dispatchEvent(new CustomEvent('dragri:delivery-event', { detail: data }));
            }
          } catch {
            // Ignore non-JSON frames
          }
        };

        socket.onerror = () => {};

        socket.onclose = (event) => {
          if (pingInterval.current) clearInterval(pingInterval.current);
          dispatch(setWsConnected(false));
          if (!isMounted.current) return;
          if (event.code !== 1000 && event.code !== 1008) {
            const delay = Math.min(30000, 3000 * Math.pow(1.5, retryAttempt));
            retryAttempt += 1;
            if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
            reconnectTimeout.current = setTimeout(() => {
              if (isMounted.current) connect();
            }, delay);
          }
        };
      } catch {
        dispatch(setWsConnected(false));
      }
    };

    connect();

    return () => {
      isMounted.current = false;
      if (pingInterval.current) clearInterval(pingInterval.current);
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
      if (ws.current) {
        const socket = ws.current;
        if (socket.readyState === WebSocket.OPEN) {
          socket.close(1000, 'Component unmounted');
        } else if (socket.readyState === WebSocket.CONNECTING) {
          socket.onopen = () => socket.close(1000, 'Closed after mount');
        }
      }
    };
  }, [user?.id, token, dispatch, i18n.language]);

  return null;
};

export default NotificationListener;
