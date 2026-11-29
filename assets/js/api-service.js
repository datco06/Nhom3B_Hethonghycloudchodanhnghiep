import { CONFIG } from './config.js';
import { MOCK_ITEMS, TELEMETRY, DEMO_EVENTS, ORGANIZATION } from './mock-data.js';
import { authRequest } from './auth-service.js';

export class ServiceError extends Error {
  constructor(message, code = 'NETWORK') { super(message); this.name = 'ServiceError'; this.code = code; }
}

export function normalizeInventory(data) {
  if (data?.source !== 'on-premises' || !Array.isArray(data.items)) throw new ServiceError('API tồn kho trả dữ liệu không đúng định dạng.', 'SCHEMA');
  const codes = new Set();
  return data.items.map(item => {
    if (typeof item.code !== 'string' || !item.code.trim() || typeof item.name !== 'string' || !item.name.trim() || !Number.isSafeInteger(item.quantity) || item.quantity < 0 || codes.has(item.code)) {
      throw new ServiceError('Sản phẩm phải có mã duy nhất, tên và số lượng nguyên không âm.', 'SCHEMA');
    }
    codes.add(item.code);
    return { code: item.code, name: item.name, quantity: item.quantity, category: 'Chưa phân loại', location: 'On-Premises', icon: 'package' };
  });
}

export async function requestJSON(path, { config = CONFIG, fetchImpl = globalThis.fetch } = {}) {
  if (!config.liveApiEnabled) throw new ServiceError('LIVE chưa được bật trong cấu hình. Hoàn thành bảo vệ API trước khi kết nối.', 'LOCKED');
  if (config.apiBase !== '/api' || !['/health', '/inventory'].includes(path)) throw new ServiceError('API phải sử dụng endpoint cùng nguồn /api.', 'CONFIG');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  try {
    const response = await fetchImpl(`${config.apiBase}${path}`, { signal: controller.signal, credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } });
    if (!response.ok) {
      const message = response.status === 401 || response.status === 403 ? 'Bạn chưa được xác thực hoặc chưa có quyền truy cập API.' : `Không thể kết nối API (HTTP ${response.status}).`;
      throw new ServiceError(message, `HTTP_${response.status}`);
    }
    try { return await response.json(); }
    catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ServiceError('API không trả về JSON hợp lệ.', 'SCHEMA');
    }
  } catch (error) {
    if (error instanceof ServiceError) throw error;
    throw new ServiceError(error.name === 'AbortError' ? 'API phản hồi quá thời gian chờ. Kiểm tra VPN và máy chủ nội bộ.' : 'Không thể kết nối máy chủ. Kiểm tra mạng và reverse proxy.', error.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK');
  } finally { clearTimeout(timer); }
}

export async function writeInventoryTransaction(type, payload) {
  const endpoint = type === 'IMPORT' ? '/api/inventory/import' : type === 'EXPORT' ? '/api/inventory/export' : null;
  if (!endpoint) throw new ServiceError('Loại giao dịch không hợp lệ.', 'CONFIG');
  return authRequest(endpoint, { method: 'POST', body: payload });
}

export async function loadInventoryTransactions({ limit = 20, offset = 0 } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0) {
    throw new ServiceError('Tham số lịch sử giao dịch không hợp lệ.', 'CONFIG');
  }
  return authRequest(`/api/inventory/transactions?limit=${limit}&offset=${offset}`);
}

export async function loadRevenueReport({ from, to } = {}) {
  if (!from || !to) throw new ServiceError('Cần chọn khoảng thời gian báo cáo.', 'CONFIG');
  return authRequest(`/api/revenue/report?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}

export async function loadRevenueOrders({ from, to, limit = 20, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  return authRequest(`/api/revenue/orders?${params.toString()}`);
}

export async function createSalesOrder(payload) {
  return authRequest('/api/revenue/orders', { method: 'POST', body: payload });
}

export async function confirmRevenuePayment(payload) {
  return authRequest('/api/revenue/payments', { method: 'POST', body: payload });
}

export async function createRevenueRefund(payload) {
  return authRequest('/api/revenue/refunds', { method: 'POST', body: payload });
}

export async function loadMonitoringSummary() {
  return authRequest('/api/monitoring/summary');
}

export async function loadDashboard(mode, options = {}) {
  if (options.authenticated) {
    // Page scope is independently authorized by the gateway, including MOCK.
    const result = await authRequest(`/api/pages/${encodeURIComponent(options.page)}?mode=${mode}`);
    if (options.page === 'monitoring' && mode === 'LIVE') {
      try {
        return { ...result, monitoring: result.monitoring || await loadMonitoringSummary(), updatedAt: new Date(result.updatedAt) };
      } catch (error) {
        return { ...result, monitoring: null, errors: [...new Set([...(result.errors || []), error.message])], updatedAt: new Date(result.updatedAt) };
      }
    }
    if (options.page === 'revenue' && mode === 'LIVE') {
      const today = new Date().toISOString().slice(0, 10);
      try {
        const [report, orders] = await Promise.all([
          loadRevenueReport({ from: options.from || today, to: options.to || today }),
          loadRevenueOrders({ from: options.from || today, to: options.to || today }),
        ]);
        return { ...result, revenue: { report, orders }, updatedAt: new Date(result.updatedAt) };
      } catch (error) {
        return { ...result, revenue: null, errors: [...new Set([...(result.errors || []), error.message])], updatedAt: new Date(result.updatedAt) };
      }
    }
    return { ...result, updatedAt: new Date(result.updatedAt) };
  }
  if (mode === 'MOCK') {
    await new Promise(resolve => setTimeout(resolve, 450));
    return { items: MOCK_ITEMS.map(item => ({ ...item })), health: null, errors: [], source: 'demo', telemetry: TELEMETRY, events: DEMO_EVENTS, organization: ORGANIZATION, updatedAt: new Date() };
  }
  const [healthResult, inventoryResult] = await Promise.allSettled([requestJSON('/health', options), requestJSON('/inventory', options)]);
  const errors = [];
  let health = null;
  let items = null;
  if (healthResult.status === 'fulfilled') {
    if (healthResult.value?.status === 'ok' && healthResult.value?.location === 'on-premises') health = healthResult.value;
    else errors.push('Health check không xác nhận được máy chủ On-Premises.');
  } else errors.push(healthResult.reason.message);
  if (inventoryResult.status === 'fulfilled') {
    try { items = normalizeInventory(inventoryResult.value); } catch (error) { errors.push(error.message); }
  } else errors.push(inventoryResult.reason.message);
  return { items, health, errors: [...new Set(errors)], source: 'on-premises', telemetry: null, events: [], organization: ORGANIZATION, updatedAt: new Date() };
}

export function stockStatus(quantity) {
  return quantity === 0 ? { text: 'Hết hàng', tone: 'red', key: 'out' } : quantity <= CONFIG.lowStockThreshold ? { text: 'Sắp hết hàng', tone: 'amber', key: 'low' } : { text: 'Còn hàng', tone: 'green', key: 'available' };
}

export function filterItems(items, { query = '', stock = 'all', category = 'all', sort = 'code-asc' } = {}) {
  const fold = value => value.toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const search = fold(query.trim());
  const result = (items || []).filter(item => (!search || fold(`${item.code} ${item.name}`).includes(search)) && (stock === 'all' || stockStatus(item.quantity).key === stock) && (category === 'all' || item.category === category));
  const [field, direction] = sort.split('-');
  return result.sort((a, b) => (field === 'quantity' ? a.quantity - b.quantity : a[field].localeCompare(b[field], 'vi', { numeric: true })) * (direction === 'desc' ? -1 : 1));
}
