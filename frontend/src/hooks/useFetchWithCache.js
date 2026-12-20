import { useState, useEffect } from 'react';
import api from '../services/api';

// Global cache map & in-flight deduplication across route changes
const globalCache = new Map();
const inFlightRequests = new Map();

export const clearFetchCache = () => {
  globalCache.clear();
  inFlightRequests.clear();
};

export const fetchWithCache = (url) => {
  if (!url) return Promise.resolve({ data: null });
  let reqPromise = inFlightRequests.get(url);
  if (!reqPromise) {
    reqPromise = api.get(url)
      .then((res) => {
        globalCache.set(url, res.data);
        return res;
      })
      .finally(() => {
        inFlightRequests.delete(url);
      });
    inFlightRequests.set(url, reqPromise);
  }
  return reqPromise;
};

export default function useFetchWithCache(url, defaultValue = null) {
  // If data is in cache, return it immediately to prevent UI skeletons
  const cachedData = globalCache.get(url);
  const [data, setData] = useState(cachedData !== undefined ? cachedData : defaultValue);
  const [loading, setLoading] = useState(cachedData === undefined);
  const [error, setError] = useState(null);

  useEffect(() => {
    let isMounted = true;
    if (!url) return () => { isMounted = false; };

    // Background stale-while-revalidate fetch (shared in-flight deduplication)
    fetchWithCache(url)
      .then(res => {
        if (isMounted) {
          const result = res.data;
          
          // Only update state if data actually changed to prevent redundant re-renders
          setData((prev) =>
            JSON.stringify(prev) === JSON.stringify(result) ? prev : result
          );
          setLoading(false);
          setError(null);
        }
      })
      .catch(err => {
        if (isMounted) {
          console.error(`Error fetching ${url}:`, err);
          setError(err);
          setLoading(false);
        }
      });

    return () => { isMounted = false; };
  }, [url]);

  return { data, loading, error };
}
