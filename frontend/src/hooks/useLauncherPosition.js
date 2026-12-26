import { useEffect } from 'react';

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
      wrapper.style.removeProperty('--mitra-bar-height');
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

      // Only persistent bottom bars affect the anchor. Scrolling content passes behind it.
      const bars = document.querySelectorAll(
        'nav[aria-label="Mobile Bottom Navigation"], .lg\\:hidden.fixed.bottom-0'
      );
      let height = 0;
      for (const bar of bars) {
        resizeObserver?.observe(bar);
        const rect = bar.getBoundingClientRect();
        if (rect.width && rect.height && rect.bottom >= window.innerHeight - 1) {
          height = Math.max(height, Math.ceil(window.innerHeight - rect.top));
        }
      }
      wrapper.style.setProperty('--mitra-bar-height', height + 'px');
    }

    function schedule() {
      if (frame == null) frame = requestAnimationFrame(place);
    }

    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;

    const mutationObserver =
      typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null;
    mutationObserver?.observe?.(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal', 'class'],
    });

    window.addEventListener('resize', schedule);
    schedule();

    return () => {
      resetStyles();
      resizeObserver?.disconnect?.();
      mutationObserver?.disconnect?.();
      window.removeEventListener('resize', schedule);
      if (frame != null) cancelAnimationFrame(frame);
    };
  }, [ref, enabled]);
}
