import { useEffect } from 'react';

// Test the two lower corners first. Only move up if both cover an action.
export function launcherOffset(right, bottom, size, width, controls) {
  for (const rise of [0, 60, 120, 180]) {
    if (bottom - rise - size < 60) break;
    for (const x of [right - size, width - right]) {
      const y = bottom - rise - size;
      if (!controls.some(r => r.left < x + size + 3 && r.right > x - 3 &&
        r.top < y + size + 3 && r.bottom > y - 3)) return [x - right + size, -rise];
    }
  }
  return [0, 0];
}

export default function useLauncherPosition(ref, enabled) {
  useEffect(() => {
    const button = ref.current;
    if (!enabled || !button) return;
    const wrapper = button.parentElement;
    let frame;
    function place() {
      frame = null;
      if (window.innerWidth >= 768) {
        button.style.translate = '';
        return;
      }
      const { right, bottom, width } = wrapper.getBoundingClientRect();
      const controls = [];
      for (const el of document.querySelectorAll('main :is(a,button,input,textarea,select,[role="button"])')) {
        if (wrapper.contains(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height && r.bottom > bottom - 240 && r.top < bottom + 3) controls.push(r);
      }
      const [x,y] = launcherOffset(right, bottom, width, window.innerWidth, controls);
      button.style.translate = x + 'px ' + y + 'px';
    }
    function schedule() {
      if (frame == null) frame = requestAnimationFrame(place);
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    observer?.observe?.(document.querySelector('main') || document.body);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      button.style.translate = "";
      observer?.disconnect?.();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);
}
