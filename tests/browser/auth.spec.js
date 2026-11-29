import { test, expect } from '@playwright/test';
import { apiLogin, uiLogin, writeAPI, TEST_PASSWORD, ORIGIN } from './helpers.js';

test('unauthenticated deep link never renders protected content or requests its data',async({page})=>{
  await page.addInitScript(()=>{
    window.protectedFlash=false;
    new MutationObserver(()=>{if(document.querySelector('.sidebar,.monitor-card,.accounts-panel'))window.protectedFlash=true;}).observe(document,{childList:true,subtree:true});
  });
  const protectedRequests=[];
  page.on('request',request=>{if(request.url().includes('/api/pages/'))protectedRequests.push(request.url());});
  await page.route('**/api/auth/me',async route=>{
    await new Promise(resolve=>setTimeout(resolve,650));
    await route.continue();
  });
  await page.goto('/#monitoring');
  await expect(page.locator('.auth-gate')).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await expect(page.locator('.monitor-card')).toHaveCount(0);
  await expect(page.locator('#login-form')).toBeVisible();
  expect(protectedRequests).toEqual([]);
  expect(await page.evaluate(()=>window.protectedFlash)).toBe(false);
  await page.screenshot({path:'test-results/login-desktop.png',fullPage:true,animations:'disabled'});
});

test('login validates credentials, toggles password, and is responsive',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/');
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-username').fill('warehouse');
  await page.locator('#login-password').fill('wrong-password');
  await page.getByRole('button',{name:'Hiện mật khẩu',exact:true}).click();
  await expect(page.locator('#login-password')).toHaveAttribute('type','text');
  await page.getByRole('button',{name:'Ẩn mật khẩu',exact:true}).click();
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await expect(page.locator('#login-error')).toContainText('Tên đăng nhập hoặc mật khẩu không đúng');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  await page.screenshot({path:'test-results/login-mobile.png',fullPage:true,animations:'disabled'});
});

for(const [username,expected] of [
  ['superadmin',['overview','cloud','topology','inventory','security','monitoring','users']],
  ['itadmin',['cloud','topology','security','monitoring']],
  ['director',['overview','inventory']],
  ['warehouse',['inventory']],
  ['accountant',[]],
]) {
  test(`${username}: sidebar contains exactly explicit grants and login goes to first permitted page`,async({page})=>{
    await uiLogin(page,username);
    await expect(page.locator('.sidebar')).toBeVisible();
    await expect(page.locator('#page-content')).toHaveAttribute('aria-busy','false');
    const ids=await page.locator('[data-page]').evaluateAll(nodes=>nodes.map(n=>n.dataset.page));
    expect(ids).toEqual(expected);
    expect(new URL(page.url()).hash).toBe(`#${expected[0]||'none'}`);
    if(username==='director'){
      await expect(page.locator('.topology')).toHaveCount(0);
      await expect(page.locator('.traffic-chart')).toHaveCount(0);
      await expect(page.locator('a[href="#cloud"]')).toHaveCount(0);
    }
    if(username==='warehouse'){
      await page.screenshot({path:'test-results/warehouse-dashboard.png',fullPage:true,animations:'disabled'});
    }
  });
}

test('warehouse cannot bypass hash routing, direct API, localStorage or forged headers',async({page})=>{
  await apiLogin(page,'warehouse');
  const pageCalls=[];
  page.on('request',r=>{if(r.url().includes('/api/pages/monitoring'))pageCalls.push(r.url());});
  await page.goto('/#monitoring');
  await expect(page.getByText('Bạn không có quyền truy cập chức năng này',{exact:true})).toBeVisible();
  await expect(page.locator('.monitor-card')).toHaveCount(0);
  await expect(page.locator('[data-page="monitoring"]')).toHaveCount(0);
  expect(pageCalls).toEqual([]);
  const denied=await page.request.get('/api/monitoring',{headers:{'X-Permissions':'monitoring.view','X-Role':'super_admin'}});
  expect(denied.status()).toBe(403);
  await page.evaluate(()=>{localStorage.setItem('permissions',JSON.stringify(['users.manage','monitoring.view']));localStorage.setItem('role','super_admin');location.hash='users';});
  await expect(page.locator('[data-page="users"]')).toHaveCount(0);
  await expect(page.locator('.accounts-panel')).toHaveCount(0);
  await expect(page.getByText('Bạn không có quyền truy cập chức năng này',{exact:true})).toBeVisible();
});

test('session survives reload; logout removes dashboard and revokes server token',async({page})=>{
  await uiLogin(page,'warehouse');
  await expect(page.locator('#inventory-search')).toBeVisible();
  const cookies=await page.context().cookies();
  const sessionCookie=cookies.find(c=>c.name==='mp_session');
  expect(sessionCookie.httpOnly).toBe(true);
  expect(sessionCookie.sameSite).toBe('Lax');
  expect(await page.evaluate(()=>document.cookie)).not.toContain('mp_session');
  expect(await page.evaluate(()=>Object.keys(localStorage))).not.toContain('session');
  await page.reload();
  await expect(page.locator('#inventory-search')).toBeVisible();
  await page.locator('[data-action="logout"]').click();
  await expect(page.locator('#login-form')).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  await page.goBack();
  await expect(page.locator('.inventory-panel')).toHaveCount(0);
  expect((await page.request.get('/api/inventory?mode=MOCK')).status()).toBe(401);
});

test('revoked grants disappear on refresh and old session is denied by server immediately',async({page,browser})=>{
  const username=`revoked_${Date.now()}`;
  await apiLogin(page);
  const created=await writeAPI(page.request,'post','/api/users',{username,displayName:'Thu hồi quyền',password:TEST_PASSWORD,permissions:['inventory.view']});
  expect(created.status()).toBe(201);
  const id=(await created.json()).user.id;
  const other=await browser.newContext();const employee=await other.newPage();
  await apiLogin(employee,username);
  // First-login password change is enforced even for custom grants.
  await employee.goto('/');
  await expect(employee.locator('#change-password-form')).toBeVisible();
  await employee.locator('[name="currentPassword"]').fill(TEST_PASSWORD);
  await employee.locator('[name="newPassword"]').fill('My-New-Password-2026!');
  await employee.locator('[name="confirmPassword"]').fill('My-New-Password-2026!');
  await employee.getByRole('button',{name:'Lưu mật khẩu mới'}).click();
  await expect(employee.locator('#inventory-search')).toBeVisible();
  const revoke=await writeAPI(page.request,'patch',`/api/users/${id}/permissions`,{permissions:[]});
  expect(revoke.status()).toBe(200);
  expect((await employee.request.get('/api/inventory?mode=MOCK')).status()).toBe(403);
  await employee.getByRole('button',{name:'Làm mới dữ liệu'}).click();
  await expect(employee.locator('[data-page="inventory"]')).toHaveCount(0);
  await expect(employee.locator('#inventory-search')).toHaveCount(0);
  await expect(employee.getByText('Bạn không có quyền truy cập chức năng này',{exact:true})).toBeVisible();
  await other.close();
});

test('account management creates exact per-account grants, edits, locks, resets and keeps last admin',async({page})=>{
  await apiLogin(page);
  await page.goto('/#users');
  await page.reload(); // API setup changes the cookie; bootstrap must read the new identity.
  await expect(page.locator('.accounts-panel')).toBeVisible();
  await page.getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
  const username=`ui_${Date.now()}`;
  await page.locator('#user-editor [name="displayName"]').fill('Nhân viên tạo từ giao diện');
  await page.locator('#user-editor [name="username"]').fill(username);
  await page.locator('#user-editor [name="password"]').fill(TEST_PASSWORD);
  await page.locator('#user-editor [value="inventory.view"]').check();
  await page.locator('#user-editor').getByRole('button',{name:'Tạo tài khoản',exact:true}).click();
  await expect(page.locator('dialog')).not.toBeVisible();
  const row=page.locator('tr').filter({hasText:username});
  await expect(row).toBeVisible();
  await row.getByRole('button',{name:`Phân quyền ${username}`}).click();
  await expect(page.locator('#user-editor [value="inventory.view"]')).toBeChecked();
  await expect(page.locator('#user-editor [value="monitoring.view"]')).not.toBeChecked();
  await page.locator('#user-editor [value="topology.view"]').check();
  await page.locator('#user-editor').getByRole('button',{name:'Lưu quyền truy cập'}).click();
  await expect(page.locator('dialog')).not.toBeVisible();
  await row.getByRole('button',{name:`Khóa ${username}`,exact:true}).click();
  await page.locator('#confirm-user-toggle').click();
  await expect(row).toContainText('Đã khóa');
  await row.getByRole('button',{name:`Mở khóa ${username}`,exact:true}).click();
  await page.locator('#confirm-user-toggle').click();
  await expect(row).toContainText('Hoạt động');
  await row.getByRole('button',{name:`Đặt lại mật khẩu ${username}`}).click();
  await page.locator('#reset-user-password [name="password"]').fill('Reset-From-UI-2026!');
  await page.locator('#reset-user-password [name="confirm"]').fill('Reset-From-UI-2026!');
  await page.getByRole('button',{name:'Đặt lại và thu hồi phiên'}).click();
  await expect(page.locator('dialog')).not.toBeVisible();
  await page.locator('tr').filter({hasText:'superadmin'}).getByRole('button',{name:'Phân quyền superadmin'}).click();
  await page.locator('#user-editor [value="users.manage"]').uncheck();
  await page.getByRole('button',{name:'Lưu quyền truy cập'}).click();
  await expect(page.locator('#user-editor-error')).toContainText('quản trị cuối cùng');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{window.scrollTo(0,0);document.activeElement?.blur();});
  await page.screenshot({path:'test-results/accounts-desktop.png',fullPage:true,animations:'disabled'});
});

test('account and login pages have no viewport overflow at mobile widths',async({page})=>{
  for(const width of [320,390,768]){
    await page.setViewportSize({width,height:900});
    await page.goto('/');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  }
  await apiLogin(page);
  await page.goto('/#users');
  await page.reload();
  await expect(page.locator('.accounts-panel')).toBeVisible();
  for(const width of [320,390,768]){
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);
  }
});

test('changing accounts in one browser replaces the sidebar and previous page content',async({page})=>{
  await uiLogin(page,'superadmin');
  await expect(page.locator('[data-page]')).toHaveCount(7);
  await page.locator('[data-action="logout"]').click();
  await expect(page.locator('#login-form')).toBeVisible();
  await page.locator('#login-username').fill('warehouse');
  await page.locator('#login-password').fill(TEST_PASSWORD);
  await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
  await expect(page.locator('#inventory-search')).toBeVisible();
  expect(await page.locator('[data-page]').evaluateAll(nodes=>nodes.map(n=>n.dataset.page))).toEqual(['inventory']);
  await expect(page.locator('.topology,.monitor-card,.accounts-panel')).toHaveCount(0);
});

test('a stale in-flight session response cannot restore the dashboard after logout',async({page})=>{
  await apiLogin(page,'warehouse');
  await page.goto('/#inventory');
  await expect(page.locator('#inventory-search')).toBeVisible();
  let first=true,captured=false,release;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/auth/me',async route=>{
    if(first){first=false;const response=await route.fetch();captured=true;await hold;await route.fulfill({response});}
    else await route.continue();
  });
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect.poll(()=>captured).toBe(true);
  await page.locator('[data-action="logout"]').click();
  await expect(page.locator('#login-form')).toBeVisible();
  const delayedResponse=page.waitForResponse(response=>response.url().endsWith('/api/auth/me')&&response.status()===200);
  release();
  await delayedResponse;
  await page.unroute('**/api/auth/me');
  await expect(page.locator('.sidebar')).toHaveCount(0);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
});

test('inventory edit is available only to an explicitly authorized account and remains demo-only',async({page})=>{
  await apiLogin(page,'warehouse');
  await page.goto('/#inventory');
  await page.locator('tbody tr').first().getByRole('button').click();
  await expect(page.locator('#stock-edit-form')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await apiLogin(page);
  await page.reload();
  await expect(page.locator('#inventory-search')).toBeVisible();
  await page.locator('tbody tr').first().getByRole('button').click();
  await page.locator('#stock-edit-form [name="quantity"]').fill('43');
  await page.getByRole('button',{name:'Lưu số lượng demo'}).click();
  await expect(page.locator('tbody tr').first().locator('.number-cell')).toContainText('43');
  const reset=await writeAPI(page.request,'patch','/api/inventory/SP001?mode=MOCK',{quantity:42});
  expect(reset.status()).toBe(200);
});

test('explicit public showcase uses only MOCK assets and cannot grant anonymous API access',async({page})=>{
  const protectedCalls=[];
  page.on('request',r=>{if(r.url().includes('/api/'))protectedCalls.push(r.url());});
  await page.route('**/assets/js/config.js',async route=>{
    const response=await route.fetch();const source=(await response.text()).replace('authRequired: true','authRequired: false');
    await route.fulfill({response,body:source});
  });
  await page.goto('/');
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy','false');
  await expect(page.locator('[data-page]')).toHaveCount(6);
  await expect(page.locator('[data-page="users"]')).toHaveCount(0);
  await page.getByRole('button',{name:'Chế độ Demo'}).click();
  await expect(page.locator('[data-mode="LIVE"]')).toBeDisabled();
  expect(protectedCalls).toEqual([]);
  expect((await page.request.get('/api/monitoring')).status()).toBe(401);
});
