// Public configuration only. Never put passwords, tokens or secret keys here.
export const CONFIG = Object.freeze({
  authRequired: true, // Keep true for authenticated dashboard. False = public MOCK-only showcase, never real data.
  mode: 'LIVE', // Production dashboard reads authenticated data from the AWS gateway.
  liveApiEnabled: true, // Backend session/RBAC and HTTPS remain authoritative gates.
  apiBase: '/api',
  timeoutMs: 8000,
  authTimeoutMs: 20000, // Gateway may check both internal endpoints (6s each).
  cloudPublicIp: '', // Configure on deployment; never inferred from browser connectivity.
  cloudVpnIp: '10.77.0.1',
  onPremVpnIp: '10.77.0.3',
  instance: 'CLOUD-WEB-01',
  lowStockThreshold: 10,
  monitoringWarningThreshold: 80,
  monitoringCriticalThreshold: 90,
});
