import { useState, useEffect, useCallback } from 'react';

/**
 * URL-synced internal tab state without requiring a React Router context,
 * keeping standalone unit tests safe while supporting deep links, reloads,
 * and Browser Back/Forward navigation.
 */
export default function useQueryTab(validTabs, defaultTab, paramName = 'tab') {
  const normalizeTab = useCallback(
    (candidate) => (candidate && validTabs.includes(candidate) ? candidate : defaultTab),
    [validTabs, defaultTab]
  );

  const readFromWindow = useCallback(() => {
    if (typeof window === 'undefined') return defaultTab;
    const params = new URLSearchParams(window.location.search);
    return normalizeTab(params.get(paramName));
  }, [defaultTab, normalizeTab, paramName]);

  const [activeTab, setActiveTabState] = useState(readFromWindow);

  useEffect(() => {
    const handlePopState = () => {
      setActiveTabState(readFromWindow());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [readFromWindow]);

  const setActiveTab = useCallback(
    (nextTab) => {
      const normalized = normalizeTab(nextTab);
      setActiveTabState(normalized);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (normalized === defaultTab) {
          url.searchParams.delete(paramName);
        } else {
          url.searchParams.set(paramName, normalized);
        }
        const nextRelative = `${url.pathname}${url.search}${url.hash}`;
        if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextRelative) {
          window.history.pushState({}, '', nextRelative);
        }
      }
    },
    [defaultTab, normalizeTab, paramName]
  );

  return [activeTab, setActiveTab];
}
