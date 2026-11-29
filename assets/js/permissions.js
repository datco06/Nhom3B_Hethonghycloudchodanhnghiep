// Shared policy metadata. The server independently reads the same policy file.
// This module controls presentation only; it never grants server access.
export const pages = [];
export const permissionDefinitions = [];
export const roleTemplates = [];

export async function loadPolicy() {
  if (pages.length) return;
  const response = await fetch('assets/data/access-policy.json', { cache: 'no-cache' });
  if (!response.ok) throw new Error('Không thể tải cấu hình điều hướng. Vui lòng tải lại trang.');
  const policy = await response.json();
  pages.push(...policy.pages);
  permissionDefinitions.push(...policy.permissions);
  roleTemplates.push(...policy.roles);
}

export function can(user, permission) {
  return Boolean(user?.permissions?.includes(permission));
}

export function allowedPages(user) {
  return pages.filter(page => can(user, page.permission));
}

export function canVisit(user, id) {
  const page = pages.find(item => item.id === id);
  return Boolean(page && can(user, page.permission));
}
