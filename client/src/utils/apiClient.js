let cachedCsrfToken = null;
let csrfPromise = null;

export async function getCsrfToken(forceRefresh = false) {
  if (cachedCsrfToken && !forceRefresh) return cachedCsrfToken;
  if (csrfPromise && !forceRefresh) return csrfPromise;
  csrfPromise = fetch('/api/csrf-token', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((d) => {
      cachedCsrfToken = d.csrfToken;
      csrfPromise = null;
      return cachedCsrfToken;
    })
    .catch((err) => {
      csrfPromise = null;
      throw err;
    });
  return csrfPromise;
}

export async function apiFetch(url, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const timeoutMs = options.timeoutMs || 30000;
  const headers = new Headers(options.headers || {});

  if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
    const token = await getCsrfToken();
    headers.set('X-CSRF-Token', token);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...options,
      method,
      headers,
      credentials: 'same-origin',
      signal: options.signal || controller.signal,
    });
    // Retry once if CSRF cookie rotated
    if (res.status === 403 && method !== 'GET' && !options._retriedCsrf) {
      const fresh = await getCsrfToken(true);
      headers.set('X-CSRF-Token', fresh);
      return await fetch(url, {
        ...options,
        method,
        headers,
        credentials: 'same-origin',
        _retriedCsrf: true,
      });
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}
