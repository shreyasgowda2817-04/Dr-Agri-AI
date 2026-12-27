import { readAuthStorage } from '../../utils/authStorage';
import { resolveWsUrl } from '../../utils/apiConfig';

// The socket never sends drafts, names, message bodies or file contents.
export function messageEvents(id, refresh, typing) {
  let socket, reconnect, heartbeat, stopped = false, attempts = 0, last = 0;
  const channel = {
    ready: false,
    notify() {
      if (!channel.ready || Date.now() - last < 1600 || socket?.readyState !== 1) return;
      last = Date.now();
      socket.send('typing');
    },
    stop() {
      stopped = true;
      clearInterval(heartbeat);
      clearTimeout(reconnect);
      socket?.close();
    },
  };
  function retry() {
    if (!stopped) reconnect = setTimeout(connect, Math.min(30000, 1000 * 2 ** attempts++));
  }
  function connect() {
    if (stopped || !window.WebSocket) return;
    const token = readAuthStorage('token');
    if (!token) return retry();
    try {
      socket = new WebSocket(resolveWsUrl('/api/v1/consultations/ws/messages/' + encodeURIComponent(id)));
    } catch { retry(); return; }
    socket.onopen = () => socket.send(JSON.stringify({type:'authenticate', token}));
    socket.onmessage = ({data}) => {
      if (stopped) return;
      let event;
      try { event = JSON.parse(data).type; } catch { return; }
      if (event === 'ready') {
        attempts = 0;
        channel.ready = true;
        heartbeat = setInterval(() => {
          if (token !== readAuthStorage('token')) socket.close();
          else if (socket.readyState === 1) socket.send('ping');
        }, 18000);
        refresh();
      } else if (event === 'changed') refresh();
      else if (event === 'typing') typing();
    };
    socket.onclose = () => {
      clearInterval(heartbeat);
      channel.ready = false;
      if (!stopped) { refresh(); retry(); }
    };
  }
  connect();
  return channel;
}
