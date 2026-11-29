import { test, expect } from '@playwright/test';
import { apiLogin } from './helpers.js';
import { ORGANIZATION } from '../../assets/js/mock-data.js';

test.beforeEach(async({page})=>{await apiLogin(page);});

async function ready(page, hash = '') {
  await page.goto('/' + hash);
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy', 'false');
}

test('all six pages, real controls, no JS errors, MOCK data stays behind authorization', async ({ page }) => {
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if(message.type()==='error') errors.push(message.text()); });
  page.on('request', request => { if (/10\.77\.0\./.test(request.url())||/\/api\/(inventory|health)(\?|$)/.test(request.url())) requests.push(request.url()); });
  await ready(page);
  await expect(page.locator('.stat-card')).toHaveCount(6);
  await expect(page.locator('.stat-value').first()).toContainText('Chờ xác minh');
  await page.getByRole('button', { name: 'Chuyển chế độ sáng tối' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.screenshot({ path: 'test-results/overview-light.png', fullPage: true, animations: 'disabled' });
  await page.getByRole('button', { name: 'Chuyển chế độ sáng tối' }).click();
  await page.getByRole('button', { name: 'Thu gọn thanh điều hướng' }).click();
  await expect(page.locator('.sidebar')).toHaveClass(/collapsed/);
  await page.getByRole('button', { name: 'Mở rộng thanh điều hướng' }).click();
  await page.getByRole('button', { name: 'Chế độ Demo' }).click();
  await expect(page.locator('[data-mode="LIVE"]')).toBeDisabled();
  await page.getByRole('button', { name: 'Đóng hộp thoại' }).click();
  for (const id of ['cloud','topology','inventory','security','monitoring','overview']) {
    await page.locator(`[data-page="${id}"]`).click();
    await expect(page.locator('#page-content')).toHaveAttribute('aria-busy','false');
    await expect(page.locator('#main h1')).toBeVisible();
    await expect(page.locator(`[data-page="${id}"]`)).toHaveAttribute('aria-current', 'page');
    if(id!=='overview') await page.screenshot({ path:`test-results/${id}-desktop.png`, fullPage:true, animations:'disabled' });
  }
  await page.getByRole('button', { name: 'Làm mới dữ liệu' }).click();
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy', 'false');
  await page.screenshot({ path: 'test-results/overview-desktop.png', fullPage: true, animations: 'disabled' });
  expect(errors).toEqual([]);
  expect(requests).toEqual([]);
});

test('inventory: accent-insensitive search, filters, sort, pagination, CSV and details', async ({ page }) => {
  await ready(page, '#inventory');
  await expect(page.locator('tbody tr')).toHaveCount(8);
  await page.getByRole('button', { name: 'Trang tiếp theo' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.locator('#inventory-search').fill('man hinh');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await page.locator('#stock-filter').selectOption('low');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText('SP010');
  await page.locator('#inventory-search').fill('khong-co-san-pham');
  await expect(page.getByText('Không tìm thấy sản phẩm', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Xóa bộ lọc' }).click();
  await page.locator('#sort-select').selectOption('quantity-desc');
  await expect(page.locator('tbody tr').first()).toContainText('SP003');
  await page.locator('#category-filter').selectOption('Thiết bị mạng');
  await expect(page.locator('tbody tr')).toHaveCount(2);
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Xuất CSV' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('minh-phat-ton-kho-mock.csv');
  await page.locator('tbody tr').first().getByRole('button').click();
  await expect(page.locator('dialog')).toContainText('Chi tiết sản phẩm');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).not.toBeVisible();
});

test('topology nodes, simulated flow and chart periods respond', async ({ page }) => {
  await ready(page, '#topology');
  await page.locator('[data-node="vpn"]').click();
  await expect(page.locator('dialog')).toContainText('Chưa có handshake');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mô phỏng luồng dữ liệu' }).click();
  await expect(page.locator('#flow-caption')).toContainText('Bước 1/6');
  await page.getByRole('button', { name: 'Dừng mô phỏng' }).click();
  await page.locator('[data-step="4"]').click();
  await expect(page.locator('#flow-caption')).toContainText('SQLite');
  await page.locator('[data-page="monitoring"]').click();
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy','false');
  const path = await page.locator('.line-in').getAttribute('d');
  await page.locator('[data-period="7d"]').click();
  expect(await page.locator('.line-in').getAttribute('d')).not.toBe(path);
  await page.locator('#global-search').fill('laptop');
  await expect(page.locator('#page-title')).toHaveText('Quản lý tồn kho');
  await expect(page.locator('tbody tr')).toHaveCount(2);
});

for (const width of [320, 390, 768, 1024, 1440, 1920]) {
  test(`responsive: all pages have no viewport overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const id of ['overview','cloud','topology','inventory','security','monitoring']) {
      await ready(page, `#${id}`);
      await expect(page.locator(`[data-page="${id}"]`)).toHaveAttribute('aria-current','page');
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      expect(overflow, `${id} overflows ${width}px`).toBe(false);
      if (id === 'overview' && [390,1440].includes(width)) await page.screenshot({ path: `test-results/overview-${width}.png`, fullPage: true, animations: 'disabled' });
    }
    if (width < 520) {
      await page.getByRole('button', { name: 'Mở điều hướng' }).click();
      await page.locator('[data-page="inventory"]').click();
      await expect(page.locator('#page-title')).toHaveText('Quản lý tồn kho');
      await expect(page.locator('body')).not.toHaveClass(/menu-open/);
    }
  });
}

async function enableLive(page) {
  await page.route('**/api/auth/me',async route=>{
    const response=await route.fetch();const data=await response.json();
    await route.fulfill({response,json:{...data,liveEnabled:true}});
  });
  await page.route('**/assets/js/config.js', async route => {
    const response = await route.fetch();
    const source = (await response.text()).replace("mode: 'MOCK'", "mode: 'LIVE'").replace('liveApiEnabled: false', 'liveApiEnabled: true');
    await route.fulfill({ response, body: source });
  });
}

test('LIVE contract renders real values, sanitizes HTML, and keeps telemetry unknown', async ({ page }) => {
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await enableLive(page);
  await page.route('**/api/pages/overview?mode=LIVE',route=>route.fulfill({json:{source:'on-premises',items:[{code:'REAL001',name:'<img src=x onerror=alert(1)>',quantity:123,category:'Chưa phân loại',location:'On-Premises',icon:'package'}],health:{status:'ok',location:'on-premises'},telemetry:null,events:[],errors:[],organization:ORGANIZATION,updatedAt:new Date().toISOString()}}));
  await ready(page);
  await expect(page.locator('#mode-label')).toHaveText('Chế độ LIVE');
  await expect(page.locator('tbody')).toContainText('REAL001');
  await expect(page.locator('tbody img')).toHaveCount(0);
  await expect(page.locator('.stat-value').nth(1)).toContainText('API phản hồi');
  await expect(page.locator('.stat-value').nth(2)).toContainText('Chưa kết nối');
  await expect(page.locator('.stat-value').nth(4)).toContainText('123');
  await expect(page.locator('.line-in')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('LIVE failures and empty inventory show useful states without demo fallback', async ({ page }) => {
  await enableLive(page);
  const payload={source:'on-premises',items:null,health:null,telemetry:null,events:[],errors:['Không thể kết nối API nội bộ.'],organization:ORGANIZATION,updatedAt:new Date().toISOString()};
  await page.route('**/api/pages/overview?mode=LIVE',route=>route.fulfill({json:payload}));
  await ready(page);
  await expect(page.locator('.error-banner')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(0);
  await expect(page.getByText('Không tải được dữ liệu tồn kho', {exact:true})).toBeVisible();
  await page.unroute('**/api/pages/overview?mode=LIVE');
  await page.route('**/api/pages/overview?mode=LIVE',route=>route.fulfill({json:{...payload,items:[]}}));
  await page.getByRole('button', {name:'Làm mới dữ liệu'}).click();
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy','false');
  await expect(page.getByText('Không tìm thấy sản phẩm',{exact:true})).toBeVisible();
  await expect(page.locator('.stat-value').nth(3)).toHaveText('0');
});

test('LIVE monitoring renders measured summary and never substitutes demo values on summary failure', async ({ page }) => {
  await enableLive(page);
  await page.route('**/api/pages/monitoring?mode=LIVE', route => route.fulfill({json: {
    source: 'on-premises', items: null, health: null, telemetry: null, events: [], errors: [],
    organization: ORGANIZATION, updatedAt: new Date().toISOString(),
  }}));
  await page.route('**/api/monitoring/summary', route => route.fulfill({json: {
    ok: true, measured_at: '2026-11-19T00:00:00+00:00',
    ec2: {cpu_percent: 42.5, memory: {used_bytes: 40, total_bytes: 100, used_percent: 40}, disk: {used_bytes: 50, total_bytes: 100, used_percent: 50}, uptime_seconds: 120, uptime: '0d 00h 02m'},
    services: {nginx: {status: 'running'}, fastapi: {status: 'running'}},
    on_premises: {status: 'online', http_status: 200, latency_ms: 12, checked_at: '2026-11-19T00:00:00+00:00', detail: 'API phản hồi hợp lệ.'},
    inventory_api: {status: 'online', http_status: 200, latency_ms: 15, checked_at: '2026-11-19T00:00:00+00:00', detail: 'API phản hồi hợp lệ.'},
  }}));
  await ready(page, '#monitoring');
  await expect(page.locator('#mode-label')).toHaveText('Chế độ LIVE');
  await expect(page.locator('.monitor-card')).toHaveCount(3);
  await expect(page.locator('.monitor-card').first()).toContainText('42.5');
  await expect(page.getByText('Đang chạy').first()).toBeVisible();
  await expect(page.getByText('Online').first()).toBeVisible();

  await page.unroute('**/api/monitoring/summary');
  await page.route('**/api/monitoring/summary', route => route.fulfill({status: 403, json: {detail: 'Bạn không có quyền truy cập chức năng này'}}));
  await page.getByRole('button', {name: 'Làm mới dữ liệu'}).click();
  await expect(page.locator('#page-content')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.error-banner')).toBeVisible();
  await expect(page.locator('.monitoring-unavailable')).toBeVisible();
  await expect(page.getByText('Demo Data')).toHaveCount(0);
});
