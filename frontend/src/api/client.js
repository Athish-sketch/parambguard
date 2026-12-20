/**
 * HTTP client & auth session storage for the ParambGuard FastAPI backend.
 */

const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8000';
const AUTH_STORAGE_KEY = 'parambguard_auth_v1';

export function getAuthSession() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.access_token && parsed?.user?.email) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function setAuthSession(session) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthSession() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getApiBaseUrl() {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : '';
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, '');
  }

  if (typeof window !== 'undefined' && window.location) {
    const { protocol, port } = window.location;
    if (protocol === 'https:' || port === '5173' || port === '4173') {
      return '';
    }
  }

  return DEFAULT_API_BASE_URL;
}

async function requestJson(path, options = {}) {
  const url = `${getApiBaseUrl()}${path}`;
  const timeoutMs = options.timeoutMs ?? 15000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const session = getAuthSession();
  const authHeader = session?.access_token
    ? { Authorization: `Bearer ${session.access_token}` }
    : {};

  let response;
  try {
    const fetchOpts = { ...options };
    delete fetchOpts.timeoutMs;
    response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...authHeader,
        ...(fetchOpts.headers || {}),
      },
      ...fetchOpts,
    });
  } catch (err) {
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      throw new Error(
        'Server is taking longer to wake up. Please try again in a few seconds.'
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errorBody = await response.json();
      if (errorBody?.detail) {
        detail =
          typeof errorBody.detail === 'string'
            ? errorBody.detail
            : JSON.stringify(errorBody.detail);
      }
    } catch {
      // Ignore JSON parsing failure on non-JSON error responses
    }
    const err = new Error(detail);
    err.status = response.status;
    throw err;
  }

  return response.json();
}

export function checkBackendHealth() {
  return requestJson('/api/health', { method: 'GET', timeoutMs: 3500 });
}

export function verifyEmailOnServer(email) {
  return requestJson('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ email }),
    timeoutMs: 45000,
  });
}

export function registerWithGmail({ email, password, full_name }) {
  return requestJson('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, full_name }),
    timeoutMs: 55000,
  });
}

export function loginWithGmail({ email, password }) {
  return requestJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
    timeoutMs: 55000,
  });
}

export function loginWithGoogle(payload) {
  return requestJson('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 55000,
  });
}

export function getGoogleClientId() {
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    return (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  }
  return '';
}

export function createPlotOnServer(payload) {
  return requestJson('/api/plots', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 10000,
  });
}

export function getPlotFromServer(plotId) {
  return requestJson(`/api/plots/${plotId}`, {
    method: 'GET',
    timeoutMs: 10000,
  });
}

export function postSyncBatch(payload) {
  return requestJson('/api/sync', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 55000,
  });
}

export function postLockPlot(plotId) {
  return requestJson(`/api/plots/${plotId}/lock`, {
    method: 'POST',
    timeoutMs: 45000,
  });
}

export function fetchPlotsFromServer() {
  return requestJson('/api/plots?include_trees=true', {
    method: 'GET',
    timeoutMs: 10000,
  });
}
