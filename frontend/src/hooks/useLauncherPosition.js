import { useEffect } from 'react';

// Test the two lower corners first. Only move up if both cover an action.
export function launcherOffset(right, bottom, size, width, controls, boxHeight = size) {
  for (const rise of [0, 60, 120, 180]) {
    if (bottom - rise - boxHeight < 60) break;
    for (const x of [right - size, width - right]) {
      const y = bottom - rise - boxHeight;
      if (
        !controls.some(
          (r) =>
            r.left < x + size + 3 &&
            r.right > x - 3 &&
            r.top < y + boxHeight + 3 &&
            r.bottom > y - 3
        )
      ) {
        return [x - right + size, -rise];
      }
    }
  }
  return [0, 0];
}

function hasBlockingOverlay(wrapper) {
  const overlays = document.querySelectorAll(
    '[role="dialog"][aria-modal="true"], dialog[open], .fixed.inset-0.z-50'
  );
  for (const el of overlays) {
    if (wrapper.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return true;
  }
  return false;
}

export default function useLauncherPosition(ref, enabled) {
  useEffect(() => {
    const button = ref.current;
    if (!enabled || !button) return;
    const wrapper = button.parentElement;
    if (!wrapper) return;
    let frame = null;

    function resetStyles() {
      button.style.translate = '';
      button.style.visibility = '';
      button.style.pointerEvents = '';
    }

    function place() {
      frame = null;

      if (hasBlockingOverlay(wrapper)) {
        button.style.visibility = 'hidden';
        button.style.pointerEvents = 'none';
        return;
      }
      button.style.visibility = '';
      button.style.pointerEvents = '';

      const { right, bottom, width, height } = wrapper.getBoundingClientRect();
      if (!width || !height) return;

      // Measure top app bar and bottom mobile nav/sticky bar so launcher never touches either
      const headerEl = document.querySelector('header');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
      const minTopAllowed = headerRect && headerRect.height > 0 ? headerRect.bottom + 8 : 64;

      const controls = [];
      for (const el of document.querySelectorAll(
        'main :is(a,button,input,textarea,select,[role="button"])'
      )) {
        if (wrapper.contains(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height && r.bottom > bottom - 240 && r.top < bottom + 3) {
          controls.push(r);
        }
      }

      if (window.innerWidth >= 768) {
        let lift = 0;
        const leftEdge = right - width;
        for (const rise of [0, 60, 120, 180]) {
          const topEdge = bottom - rise - height;
          if (topEdge < minTopAllowed) break;
          if (
            !controls.some(
              (r) =>
                r.left < right + 3 &&
                r.right > leftEdge - 3 &&
                r.top < bottom - rise + 3 &&
                r.bottom > topEdge - 3
            )
          ) {
            lift = rise;
            break;
          }
        }
        button.style.translate = `0px ${-lift}px`;
        return;
      }

      let bottomBarrierTop = window.innerHeight;
      const bottomBar = document.querySelector(
        'nav[aria-label="Mobile Bottom Navigation"], .lg\\:hidden.fixed.bottom-0'
      );
      if (bottomBar && !wrapper.contains(bottomBar)) {
        const barRect = bottomBar.getBoundingClientRect();
        if (barRect.height > 0 && barRect.top < bottomBarrierTop) {
          bottomBarrierTop = barRect.top;
        }
      }

      let [x, y] = launcherOffset(right, bottom, width, window.innerWidth, controls, height);

      // Keep horizontally inside mobile viewport (min 12px margin from left edge)
      const minX = -(right - width - 12);
      if (x < minX) x = Math.min(0, minX);

      // Keep strictly above mobile bottom nav / purchase bar with >= 12px clearance
      const requiredBottom = bottomBarrierTop - 12;
      if (bottom + y > requiredBottom) {
        y = Math.min(y, requiredBottom - bottom);
      }

      // Never lift into the top header bar
      const topAfterShift = bottom - height + y;
      if (topAfterShift < minTopAllowed) {
        y = Math.min(0, minTopAllowed - (bottom - height));
      }

      button.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    }

    function schedule() {
      if (frame == null) frame = requestAnimationFrame(place);
    }

    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    resizeObserver?.observe?.(document.querySelector('main') || document.body);

    const mutationObserver =
      typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
    mutationObserver?.observe?.(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal', 'class'],
    });

    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    schedule();

    return () => {
      resetStyles();
      resizeObserver?.disconnect?.();
      mutationObserver?.disconnect?.();
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);
}
