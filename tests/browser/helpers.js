import { expect } from '@playwright/test';

export const TEST_PASSWORD='TestOnly-StrongPassword-2026!';
export const ORIGIN='http://127.0.0.1:8080';

export async function apiLogin(page,username='superadmin',password=TEST_PASSWORD) {
  const response=await page.request.post('/api/auth/login',{headers:{Origin:ORIGIN},data:{username,password}});
  expect(response.status(),await response.text()).toBe(200);
  return response.json();
}

export async function uiLogin(page,username,password=TEST_PASSWORD) {
  await page.goto('/');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-username').fill(username);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
}

export async function writeAPI(request,method,path,body) {
  const me=await request.get('/api/auth/me');
  const {csrfToken}=await me.json();
  return request[method](path,{headers:{Origin:ORIGIN,'X-CSRF-Token':csrfToken},data:body});
}
