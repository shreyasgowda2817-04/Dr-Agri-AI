import axios from 'axios';
import {
  readAuthStorage,
} from '../utils/authStorage';
import {
  resolveApiBaseUrl,
  refreshSessionSingleFlight,
  isOfflineBrowser,
} from '../utils/apiConfig';

const API_URL = resolveApiBaseUrl();

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true, // Send and receive HttpOnly cookies across origins
  timeout: 60000, // 60 seconds timeout for ML Inference + Image Uploads
});

// Add a request interceptor to attach the JWT access token
api.interceptors.request.use(
  (config) => {
    if (config.url === '/chat/message' && config.data?.stream === true) {
      config.adapter = 'fetch';
      config.responseType = 'stream';
    }
    const token = readAuthStorage('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Add a response interceptor to handle token refresh and 401 gracefully
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Only retry reads; a failed POST may already have committed on the server.
    if (
      originalRequest &&
      originalRequest.method?.toLowerCase() === 'get' &&
      !originalRequest._networkRetry &&
      !originalRequest.signal?.aborted &&
      error.code !== 'ERR_CANCELED' &&
      (!error.response || [502, 503, 504].includes(error.response.status)) &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      originalRequest._networkRetry = true;
      await new Promise((resolve) => setTimeout(resolve, 600 + Math.random() * 250));
      return api(originalRequest);
    }

    // If no response or already retried, reject immediately
    if (!error.response || !originalRequest) {
      return Promise.reject(error);
    }

    // Do NOT intercept auth endpoints to avoid refresh loops
    const authEndpoints = [
      '/auth/login',
      '/auth/register',
      '/auth/refresh',
      '/auth/logout',
      '/auth/email-otp/',
      '/auth/otp/',
      '/auth/forgot-password',
      '/auth/reset-password',
    ];
    const isAuthEndpoint = authEndpoints.some((ep) => originalRequest.url?.includes(ep));

    if (error.response.status === 401 && !originalRequest._retry && !isAuthEndpoint) {
      if (isOfflineBrowser()) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        const refreshed = await refreshSessionSingleFlight({ apiUrl: API_URL });
        api.defaults.headers.common.Authorization = `Bearer ${refreshed.access_token}`;
        originalRequest.headers.Authorization = `Bearer ${refreshed.access_token}`;
        return api(originalRequest);
      } catch (refreshError) {
        return Promise.reject(refreshError);
      }
    }

    if (
      error.response.status === 403 &&
      String(error.response.headers?.['x-mfa-required'] || '').toLowerCase() === 'enroll' &&
      typeof window !== 'undefined'
    ) {
      window.dispatchEvent(new CustomEvent('auth:mfa-required'));
    }

    return Promise.reject(error);
  }
);

export default api;
