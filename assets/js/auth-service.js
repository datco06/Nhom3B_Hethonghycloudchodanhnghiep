import { CONFIG } from './config.js';

export class AuthError extends Error {
  constructor(message, status) { super(message); this.name = 'AuthError'; this.status = status; }
}

let session = null;
let csrfToken = null; // In memory only. The actual session cookie is HttpOnly.
let authEpoch = 0;

export function currentSession() { return session; }
export function clearSession() { ++authEpoch; session = null; csrfToken = null; }

export async function authRequest(path, { method = 'GET', body, signal } = {}) {
  const epoch = authEpoch;
  if (!path.startsWith('/api/')) throw new AuthError('Endpoint không hợp lệ.', 0);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.authTimeoutMs);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken;
  try {
    const response = await fetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body),
      headers, credentials: 'same-origin', cache: 'no-store', signal: signal || controller.signal });
    let data;
    try { data = await response.json(); }
    catch { throw new AuthError('Máy chủ không trả JSON hợp lệ. Kiểm tra backend xác thực và Nginx.', response.status); }
    if (!response.ok) {
      if (response.status === 401 && !path.endsWith('/login') && epoch === authEpoch && session) {
        clearSession();
        window.dispatchEvent(new CustomEvent('auth:expired'));
      }
      throw new AuthError(typeof data.detail === 'string' ? data.detail : 'Không thể thực hiện yêu cầu.', response.status);
    }
    return data;
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(error.name === 'AbortError' ? 'Yêu cầu quá thời gian chờ. Vui lòng thử lại.' : 'Không thể kết nối máy chủ. Kiểm tra mạng và thử lại.', 0);
  } finally { clearTimeout(timer); }
}

export async function getSession() {
  const epoch = authEpoch;
  const data = await authRequest('/api/auth/me');
  if (epoch !== authEpoch) throw new AuthError('Phiên đăng nhập đã thay đổi.', 409);
  session = data;
  csrfToken = data.csrfToken;
  return data;
}

export async function login(username, password) {
  clearSession();
  const data = await authRequest('/api/auth/login', { method: 'POST', body: { username, password } });
  session = data; csrfToken = data.csrfToken;
  return getSession();
}

export async function logout() {
  ++authEpoch;
  await authRequest('/api/auth/logout', { method: 'POST', body: {} });
  clearSession();
}

export async function changePassword(currentPassword, newPassword) {
  const data = await authRequest('/api/auth/change-password', { method: 'POST', body: { currentPassword, newPassword } });
  csrfToken = data.csrfToken;
  return getSession();
}
