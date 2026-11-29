import { CONFIG } from './config.js';
import { loadDashboard, loadInventoryTransactions, loadRevenueReport, loadRevenueOrders, createSalesOrder, confirmRevenuePayment, createRevenueRefund, stockStatus, filterItems, writeInventoryTransaction } from './api-service.js';
import { trafficChart, inventoryChart, sparkline } from './charts.js';
import { pages, loadPolicy, can, canVisit, allowedPages } from './permissions.js';
import { authRequest, getSession, login, logout, changePassword, clearSession } from './auth-service.js';
import { usersView, openUserEditor, openPasswordReset } from './users-view.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = value => new Intl.NumberFormat('vi-VN').format(value);
const icon = (name, cls = '') => `<i data-lucide="${name}" class="${cls}" aria-hidden="true"></i>`;
const badge = (text, tone = 'muted', dot = true) => `<span class="badge ${tone}">${dot ? '<span class="status-dot"></span>' : ''}${esc(text)}</span>`;
const demoBadge = () => badge('Dữ liệu demo', 'purple', false);
const time = date => new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(date);
function stored(key, fallback) { try { return localStorage.getItem(key) || fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, value); } catch { /* Private browsing may disable storage. */ } }

const initialPage = location.hash.slice(1);
const todayIso = new Date().toISOString().slice(0, 10);
const monthStartIso = `${todayIso.slice(0, 8)}01`;
const state = {
  page: initialPage || 'overview',
  mode: CONFIG.mode === 'LIVE' && CONFIG.liveApiEnabled ? 'LIVE' : 'MOCK',
  data: null, loading: true, query: '', stock: 'all', category: 'all', sort: 'code-asc', pageNumber: 1,
  period: '24h', collapsed: stored('mp-collapsed', 'false') === 'true', theme: stored('mp-theme', 'dark'), flowStep: -1, flowTimer: null,
  session: null, publicDemo: !CONFIG.authRequired, users: null,
  reportFrom: monthStartIso, reportTo: todayIso,
};
document.documentElement.dataset.theme = state.theme;

const user = () => state.session?.user;
const has = permission => state.publicDemo ? permission.endsWith('.view') : can(user(), permission);
const canOpen = id => state.publicDemo ? pages.some(p=>p.id===id&&p.id!=='users') : canVisit(user(),id);
const visiblePages = () => state.publicDemo ? pages.filter(p=>p.id!=='users') : allowedPages(user());
const firstPage = () => visiblePages()[0]?.id || 'none';
const technicalAccess = () => ['cloud.view','topology.view','backup.view','monitoring.view','users.manage'].some(has);
const liveAvailable = () => !state.publicDemo && CONFIG.liveApiEnabled && state.session?.liveEnabled;
const initials = () => (user()?.displayName || 'Demo').split(/\s+/).slice(-2).map(s=>s[0]).join('').toLocaleUpperCase('vi');

function icons() { window.lucide?.createIcons({ attrs: { 'stroke-width': 1.7 } }); }
let toastTimer;
function toast(message, error = false) {
  const target = $('#toast');
  target.textContent = message;
  target.className = `toast visible${error ? ' error' : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => target.classList.remove('visible'), 4200);
}

function shell() {
  $('#app').innerHTML = `
    <div class="sidebar-backdrop" data-action="close-menu"></div>
    <aside id="sidebar" class="sidebar ${state.collapsed ? 'collapsed' : ''}" aria-label="Điều hướng chính">
      <a class="brand" href="#${firstPage()}" aria-label="Minh Phát Cloud, trang được cấp quyền đầu tiên"><span class="brand-mark">${icon('layers-2')}</span><span class="brand-copy"><strong>MINH PHÁT<span class="brand-period">.</span></strong><small>HYBRID CLOUD PLATFORM</small></span></a>
      <button class="workspace-selector" data-action="workspace" title="Thông tin doanh nghiệp"><span class="workspace-icon">M</span><span class="nav-text"><b>Minh Phát Enterprise</b><small>Không gian làm việc</small></span>${icon('chevrons-up-down')}</button>
      <div class="nav-section-label">KHÔNG GIAN QUẢN LÝ</div>
      <nav aria-label="Trang được cấp quyền">${visiblePages().map(p => `<a class="nav-item ${p.id === state.page ? 'active' : ''}" href="#${p.id}" data-page="${p.id}" title="${p.label}" ${p.id === state.page ? 'aria-current="page"' : ''}>${icon(p.icon)}<span class="nav-text">${p.label}</span>${p.id === 'monitoring' ? '<span class="nav-dot"></span>' : ''}</a>`).join('')}</nav>
      <div class="sidebar-bottom">
        <div class="environment-panel"><span class="environment-kicker"><span class="status-dot"></span>MÔI TRƯỜNG ĐỒ ÁN</span><b>Hybrid Cloud Lab</b><p>AWS Cloud + On-Premises</p><div class="environment-line"><span></span><span></span><span class="pending"></span><span class="pending"></span></div><small>Cấu hình đề xuất · Chưa xác minh</small></div>
        ${technicalAccess()?`<button class="nav-item" data-action="help" title="Hướng dẫn tích hợp">${icon('circle-help')}<span class="nav-text">Hướng dẫn tích hợp</span>${icon('arrow-up-right', 'trailing-icon')}</button><button class="nav-item" data-action="settings" title="Cấu hình hệ thống">${icon('settings-2')}<span class="nav-text">Cấu hình hệ thống</span></button>`:''}
        ${!state.publicDemo?`<button class="nav-item" data-action="logout" title="Đăng xuất">${icon('log-out')}<span class="nav-text">Đăng xuất</span></button>`:''}
        <button class="collapse-button" data-action="collapse" aria-label="${state.collapsed ? 'Mở rộng' : 'Thu gọn'} thanh điều hướng">${icon(state.collapsed ? 'panel-left-open' : 'panel-left-close')}<span class="nav-text">Thu gọn thanh bên</span></button>
      </div>
    </aside>
    <div class="workspace ${state.collapsed ? 'sidebar-is-collapsed' : ''}">
      <header class="topbar">
        <div class="breadcrumb"><button class="icon-button mobile-menu" data-action="menu" aria-label="Mở điều hướng" aria-controls="sidebar" aria-expanded="false">${icon('menu')}</button><span class="breadcrumb-icon">${icon('cloud')}</span><span>Không gian làm việc</span>${icon('chevron-right')}<b id="breadcrumb-page"></b></div>
        <div class="topbar-actions">${has('inventory.view')?`<div class="global-search">${icon('search')}<input type="search" id="global-search" placeholder="Tìm kiếm sản phẩm..." aria-label="Tìm sản phẩm trên toàn hệ thống" value="${esc(state.query)}"><kbd>/</kbd></div>`:''}<button class="icon-button theme-button" data-action="theme" aria-label="Chuyển chế độ sáng tối" title="Chuyển chế độ sáng tối">${icon(state.theme === 'dark' ? 'sun' : 'moon')}</button><button class="icon-button notification-button" data-action="notifications" aria-label="Xem thông báo">${icon('bell')}<span></span></button><span class="topbar-divider"></span><button class="avatar" data-action="profile" aria-label="Hồ sơ cá nhân" title="${esc(user()?.displayName||'Demo công khai')}">${esc(initials())}</button></div>
      </header>
      <main id="main" tabindex="-1">
        <div class="page-heading"><div><div class="eyebrow" id="page-eyebrow"></div><h1 id="page-title"></h1><p id="page-description"></p></div><div class="heading-actions"><button class="mode-button" data-action="mode">${icon('flask-conical')}<span id="mode-label">Chế độ Demo</span>${icon('chevron-down')}</button><button class="button primary" data-action="refresh" id="refresh-button">${icon('refresh-cw')}<span>Làm mới dữ liệu</span></button></div></div>
        <div id="status-banner"></div>
        <div id="page-content" aria-busy="true"></div>
        <footer class="footer"><span>© ${new Date().getFullYear()} Minh Phát Enterprise <span class="footer-sep">·</span> Hybrid Cloud Infrastructure Dashboard</span><span>Thiết kế giải pháp hạ tầng Hybrid Cloud <span class="version">v1.0</span></span></footer>
      </main>
    </div>`;
  bindShell();
  syncSidebarAccess();
  renderPage();
}

function updateHeading() {
  const page = canOpen(state.page) ? pages.find(p => p.id === state.page) : { title:state.page==='none'?'Chưa được cấp quyền':'Không có quyền truy cập',eyebrow:'QUYỀN TRUY CẬP',description:'Liên hệ quản trị viên nếu bạn cần sử dụng chức năng này.',label:'Quyền truy cập' };
  $('#page-title').textContent = page.title;
  $('#page-eyebrow').textContent = page.eyebrow;
  $('#page-description').textContent = page.description;
  $('#breadcrumb-page').textContent = page.label;
  document.title = `Minh Phát Cloud · ${page.label}`;
  $$('.nav-item[data-page]').forEach(el => { const active = el.dataset.page === state.page; el.classList.toggle('active', active); if (active) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current'); });
  $('#mode-label').textContent = state.mode === 'MOCK' ? 'Chế độ Demo' : 'Chế độ LIVE';
  const button = $('#refresh-button');
  button.disabled = state.loading;
  button.classList.toggle('is-loading', state.loading);
  $('.heading-actions').hidden = !canOpen(state.page);
  $('.mode-button').hidden = state.page==='users';
  const liveHealth = currentHealth();
  $('#status-banner').innerHTML = state.mode === 'MOCK' ? `<div class="demo-banner"><span class="banner-icon">${icon('flask-conical')}</span><div><b>Bạn đang khám phá môi trường Demo</b><span>Dữ liệu được mô phỏng để trình diễn. Các kết nối hạ tầng chưa được xác minh.</span></div><button data-action="mode">Thiết lập kết nối ${icon('arrow-right')}</button></div>` : `<div class="demo-banner live-banner"><span class="banner-icon">${icon('radio')}</span><div><b>Chế độ LIVE · Dữ liệu từ API On-Premises</b><span>Trạng thái hạ tầng lấy từ Monitoring Gateway; dữ liệu tồn kho lấy từ TV2.</span></div>${badge(liveHealth?.status === 'online' ? 'API phản hồi' : state.data?.items ? 'Dữ liệu API' : 'Chưa kết nối', liveHealth?.status === 'online' || state.data?.items ? 'green' : 'amber')}</div>`;
  if(state.page==='users')$('#status-banner').innerHTML=`<div class="demo-banner live-banner"><span class="banner-icon">${icon('shield-check')}</span><div><b>Quản lý tài khoản tại máy chủ</b><span>Thay đổi quyền, khóa tài khoản và đặt lại mật khẩu có hiệu lực với các tài khoản trong hệ thống.</span></div>${badge('Phiên đã xác thực','green')}</div>`;
}

function skeleton() {
  return `<div class="stats-grid">${Array.from({length:6},()=>'<div class="stat-card skeleton-card"><div class="skeleton sk-icon"></div><div class="skeleton sk-line"></div><div class="skeleton sk-number"></div><div class="skeleton sk-line short"></div></div>').join('')}</div><div class="dashboard-middle"><div class="panel skeleton-panel skeleton"></div><div class="panel skeleton-panel skeleton"></div></div>`;
}

function renderPage() {
  if (!$('#page-content')) return;
  updateHeading();
  if (!canOpen(state.page) || state.serverDenied) {
    $('#page-content').setAttribute('aria-busy','false');
    $('#page-content').innerHTML=`<section class="panel forbidden-state">${icon('shield-alert')}<span class="eyebrow">${state.page==='none'?'CHƯA CÓ QUYỀN':'403 · TRUY CẬP BỊ TỪ CHỐI'}</span><h2>${state.page==='none'?'Tài khoản chưa được cấp quyền xem trang':'Bạn không có quyền truy cập chức năng này'}</h2><p>Nội dung và dữ liệu của trang này chưa được tải. Vui lòng liên hệ quản trị viên để được cấp quyền.</p>${firstPage()!=='none'?`<button class="button primary" data-action="first-page">${icon('arrow-left')}Về trang được cấp quyền</button>`:''}</section>`;
    icons();return;
  }
  $('#page-content').setAttribute('aria-busy', String(state.loading));
  if (state.loading) { $('#page-content').innerHTML = skeleton(); icons(); return; }
  const views = { overview: overviewView, cloud: cloudView, topology: topologyView, inventory: inventoryView, sales: salesView, revenue: revenueView, security: securityView, monitoring: monitoringView, users:()=>usersView(state.users,user()?.id) };
  const errors = state.data?.errors?.length ? `<div class="error-banner" role="alert">${icon('unplug')}<div><b>Không thể tải đầy đủ dữ liệu</b><p>${state.data.errors.map(esc).join(' ')}</p><small>Không sử dụng dữ liệu demo thay cho dữ liệu LIVE khi có lỗi.</small></div><button class="button" data-action="refresh">Thử lại</button></div>` : '';
  $('#page-content').innerHTML = errors + views[state.page]();
  bindView();
  icons();
}

function panelHeader(title, subtitle = '', right = '') {
  return `<div class="panel-header"><div><h2>${title}</h2>${subtitle ? `<p>${subtitle}</p>` : ''}</div>${right}</div>`;
}

function metric(iconName, label, value, detail, tone = 'purple', badgeText = '', valueClass = '') {
  return `<article class="stat-card"><div class="stat-top"><span class="metric-icon ${tone}">${icon(iconName)}</span><span class="stat-source">${badgeText || (state.mode === 'MOCK' ? 'DEMO' : 'LIVE')}</span></div><p class="stat-label">${label}</p><div class="stat-value ${valueClass}">${value}</div><div class="stat-detail">${detail}</div></article>`;
}

function stats() {
  const d = state.data;
  const total = d.items ? fmt(d.items.reduce((sum, i) => sum + i.quantity, 0)) : '—';
  const low = d.items?.filter(i => i.quantity <= CONFIG.lowStockThreshold).length;
  const summary = liveSummary();
  const infra = infrastructure();
  const health = currentHealth();
  const cards=[];
  if(has('cloud.view')){
    const cloudLive=summary&&infra.cloud?.status;
    cards.push(metric('cloud', 'Máy chủ Cloud', cloudLive ? (infra.cloud.status==='online' ? '<span class="value-dot green"></span>Online' : '<span class="value-dot amber"></span>Chưa đầy đủ') : '<span class="value-dot amber"></span>Chờ xác minh', `${icon('server')} AWS EC2 · Ubuntu`, 'blue', cloudLive ? 'LIVE' : 'HẠ TẦNG', 'status-value'));
  }
  if(technicalAccess())cards.push(metric('server', 'Máy chủ On-Premises', health?.status === 'online' ? '<span class="value-dot green"></span>API phản hồi' : '<span class="value-dot amber"></span>Chưa kết nối', `${icon('map-pin')} Máy chủ nội bộ · Hà Nội`, 'purple', health?.status === 'online' ? 'LIVE' : 'CHƯA XÁC MINH', 'status-value'));
  if(has('topology.view')){
    const vpnLive=summary&&infra.vpn?.status;
    const vpnText=!summary?'Chưa kết nối':vpnLive==='online'?'Đang hoạt động':'Chưa xác minh';
    cards.push(metric('waypoints', 'Kết nối VPN', vpnLive==='online' ? '<span class="value-dot green"></span>Đang hoạt động' : `<span class="value-dot amber"></span>${vpnText}`, `${icon('lock-keyhole')} WireGuard · ${vpnLive ? infra.vpn.status : 'Chờ kết nối'}`, 'cyan', vpnLive ? 'LIVE' : 'HẠ TẦNG', 'status-value'));
  }
  if(has('inventory.view'))cards.push(metric('package', 'Danh mục sản phẩm', d.items ? fmt(d.items.length) : '—', `${icon('layers')} ${d.items ? new Set(d.items.map(i=>i.category)).size : '—'} nhóm sản phẩm`, 'purple'),metric('boxes', 'Tổng hàng tồn kho', `${total}<small>đơn vị</small>`, `${icon('circle-alert', 'amber-text')} ${low ?? '—'} sản phẩm cần bổ sung`, 'cyan'));
  if(has('backup.view')){
    const backupLive=summary&&infra.backup?.status;
    cards.push(metric('cloud-upload', 'Sao lưu dữ liệu', backupLive === 'scheduled' ? '<span class="value-dot green"></span>Đang giám sát' : '<span class="value-dot muted"></span>Chờ xác minh', `${icon('database-backup')} Amazon S3 · ${backupLive === 'scheduled' ? 'Timer 5 phút' : 'Chưa có dữ liệu'}`, 'green', backupLive ? 'LIVE' : 'CHƯA CÓ DỮ LIỆU', 'status-value'));
  }
  return cards.length?`<div class="stats-grid ${cards.length<6?'partial-stats':''}">${cards.join('')}</div>`:'';
}

function overviewView() {
  const topology=has('topology.view'),monitoring=has('monitoring.view'),inventory=has('inventory.view');
  const vpn=liveSummary()?.infrastructure?.vpn;
  const vpnLabel=state.mode==='LIVE'&&vpn?.status==='online'?badge('VPN hoạt động','green'):state.mode==='LIVE'&&vpn?.status==='stale'?badge('Handshake cũ','amber'):badge('Chưa xác minh','muted');
  return `<div class="section-intro"><span>${icon('circle-dot')} Tổng quan vận hành <span class="subtle-dot">·</span> ${state.mode === 'MOCK' ? 'Môi trường trình diễn' : 'Kết nối API thực tế'}</span><small>${icon('clock-3')} Cập nhật ${time(state.data.updatedAt)}</small></div>${stats()}
    ${topology||monitoring?`<div class="dashboard-middle ${topology&&monitoring?'':'single-column'}">${topology?`<section class="panel topology-panel">${panelHeader('Kiến trúc Hybrid Cloud', 'Kết nối đám mây và hạ tầng doanh nghiệp', `<a class="text-link" href="#topology">Xem chi tiết ${icon('arrow-up-right')}</a>`)}${topologyDiagram(true)}<div class="panel-bottom topology-bottom"><span>${icon('shield-check')} Dữ liệu nội bộ. Kết nối bảo mật.</span><span>${vpnLabel}</span></div></section>`:''}
    ${monitoring?`<section class="panel traffic-panel">${panelHeader('Lưu lượng mạng', 'Tổng quan lưu lượng nhận và gửi', state.mode === 'MOCK' ? demoBadge() : badge('Chưa tích hợp', 'muted', false))}${trafficBody()}</section>`:''}</div>`:''}
    ${inventory||monitoring?`<div class="dashboard-bottom ${inventory&&monitoring?'':'single-column'}">${inventory?`<section class="panel inventory-panel">${panelHeader('Tồn kho gần đây', 'Dữ liệu nghiệp vụ từ máy chủ nội bộ', `<a class="text-link" href="#inventory">Tất cả sản phẩm ${icon('arrow-right')}</a>`)}${tableMarkup((state.data.items || []).slice(0,5), true)}<div class="panel-bottom"><span>${state.mode === 'MOCK' ? 'Nguồn: Dữ liệu mô phỏng' : 'Nguồn: On-Premises · SQLite'}</span><span>${state.data.items ? `Hiển thị ${Math.min(5,state.data.items.length)} / ${state.data.items.length} sản phẩm` : 'Không có dữ liệu'}</span></div></section>`:''}
    ${monitoring?`<section class="panel activity-panel">${panelHeader('Hoạt động gần đây', 'Nhật ký sự kiện hệ thống', state.mode === 'MOCK' ? demoBadge() : '')}${eventsMarkup()}<a class="panel-bottom activity-link" href="#monitoring">Xem giám sát hệ thống ${icon('arrow-right')}</a></section>`:''}</div>`:''}
    <div class="architecture-note">${icon('lock-keyhole')}<span>Thiết kế Hybrid Cloud: giao diện trên AWS, dữ liệu nghiệp vụ tại On-Premises, kết nối qua WireGuard VPN.</span><span class="note-brand">MINH PHÁT CLOUD</span></div>`;
}

function trafficBody() {
  const series = state.data.telemetry?.traffic[state.period];
  return `<div class="traffic-toolbar"><div class="chart-legend"><span><i class="legend-dot purple"></i>Nhận vào</span><span><i class="legend-dot cyan"></i>Gửi đi</span></div><div class="segmented" aria-label="Khoảng thời gian">${[['24h','24 giờ'],['7d','7 ngày'],['30d','30 ngày']].map(([value,label])=>`<button data-period="${value}" class="${state.period===value?'active':''}" aria-pressed="${state.period===value}">${label}</button>`).join('')}</div></div>${trafficChart(series)}<div class="traffic-totals"><div><span class="legend-dot purple"></span><span>Nhận vào</span><b>${series ? fmt(Math.round(series.incoming.reduce((a,b)=>a+b,0)/series.incoming.length)) : '—'}<small> Mbps</small></b></div><div><span class="legend-dot cyan"></span><span>Gửi đi</span><b>${series ? fmt(Math.round(series.outgoing.reduce((a,b)=>a+b,0)/series.outgoing.length)) : '—'}<small> Mbps</small></b></div><span class="traffic-average">${series ? 'Trung bình · Mô phỏng' : 'Chưa có giám sát'}</span></div>`;
}

function topologyDiagram(compact = false) {
  const summary=liveSummary();
  const infra=infrastructure();
  const live=state.mode==='LIVE'&&summary;
  const nodeState=id=>{
    if(!live)return {text:'Chưa xác minh',tone:'amber'};
    if(id==='cloud')return {text:infra.cloud?.status==='online'?'Online':'Chưa đầy đủ',tone:infra.cloud?.status==='online'?'green':'amber'};
    if(id==='vpn')return {text:infra.vpn?.status==='online'?'Đang hoạt động':infra.vpn?.status==='stale'?'Handshake cũ':'Chưa xác minh',tone:infra.vpn?.status==='online'?'green':infra.vpn?.status==='stale'?'amber':'muted'};
    return {text:summary.on_premises?.status==='online'?'API phản hồi':'Chưa kết nối',tone:summary.on_premises?.status==='online'?'green':'amber'};
  };
  const nodes = [
    { id: 'cloud', cls: 'node-cloud', icon: 'cloud', label: 'AWS Cloud', sub: 'EC2 · Ubuntu · Nginx', ip: CONFIG.cloudVpnIp, tone: 'orange', title: 'Cloud: trạng thái lấy từ Monitoring Gateway.' },
    { id: 'vpn', cls: 'node-vpn', icon: 'shield-check', label: 'WireGuard VPN', sub: 'Đường hầm mã hóa', ip: live ? (infra.vpn?.status==='online'?'Handshake OK':'Chưa xác minh') : 'Chờ kết nối', tone: 'purple', title: 'VPN: trạng thái lấy từ observer trên AWS.' },
    { id: 'prem', cls: 'node-prem', icon: 'server', label: 'On-Premises', sub: 'Ubuntu · FastAPI', ip: CONFIG.onPremVpnIp, tone: 'cyan', title: 'Máy chủ nội bộ chạy FastAPI; trạng thái lấy từ probe API.' },
  ];
  return `<div class="topology ${compact ? 'compact' : 'expanded'} ${state.flowStep >= 0 ? 'flow-running' : ''}">
    <div class="topology-grid-bg"></div><svg class="topology-lines" viewBox="0 0 800 320" preserveAspectRatio="none" aria-hidden="true"><path d="M160 160 H400 H640" class="connection-line"/><path d="M160 57 V160 M160 160 V272 M640 57 V160 M640 160 V272" class="branch-line"/><path d="M160 160 H640" class="data-flow"/></svg>
    <div class="topo-endpoint endpoint-user"><button data-node="user" title="Trình duyệt → Nginx · HTTPS" aria-label="Chi tiết Người dùng / Internet">${icon('globe')}<span>Người dùng / Internet</span>${icon('arrow-down', 'tiny-icon')}</button></div>
    <div class="topo-endpoint endpoint-api"><button data-node="api" title="GET /health và GET /inventory">${icon('braces')}<span>API nội bộ · :8000</span></button></div>
    ${nodes.map(n=>{const current=nodeState(n.id);return `<button class="topo-node ${n.cls} ${n.tone}" data-node="${n.id}" title="${esc(n.title)}"><span class="topo-icon ${n.tone}">${icon(n.icon)}</span><b>${n.label}</b><small>${n.sub}</small><code>${n.ip}</code><span class="node-state"><i class="status-dot ${current.tone}"></i>${current.text}</span></button>`;}).join('')}
    <span class="connection-label label-one">VPN bảo mật</span><span class="connection-label label-two">Mạng riêng</span>
    <div class="topo-endpoint endpoint-s3"><button data-node="s3" title="Amazon S3 · Lưu bản sao dữ liệu mã hóa">${icon('database-backup')}<span>Amazon S3 Backup</span><span class="endpoint-status">${live&&infra.backup?.status==='scheduled'?'Đang giám sát':'Chưa xác minh'}</span></button></div>
    <div class="topo-endpoint endpoint-db"><button data-node="sqlite" title="SQLite · Dữ liệu lưu tại On-Premises">${icon('database')}<span>SQLite Database</span><span class="endpoint-status">Dữ liệu nội bộ</span></button></div>
  </div>`;
}

function tableMarkup(items, compact = false) {
  if (!items.length) return `<div class="empty-state">${icon('package-search')}<h3>${state.data.items === null ? 'Không tải được dữ liệu tồn kho' : 'Không tìm thấy sản phẩm'}</h3><p>${state.data.items === null ? 'Kiểm tra API rồi thử làm mới dữ liệu.' : 'Thử thay đổi từ khóa hoặc bộ lọc của bạn.'}</p>${!compact && state.data.items !== null ? '<button class="button" data-action="reset-filters">Xóa bộ lọc</button>' : ''}</div>`;
  return `<div class="table-wrap"><table><thead><tr><th>Mã sản phẩm</th><th>Sản phẩm</th>${!compact?'<th>Danh mục</th>':''}<th class="number-cell">Số lượng</th><th>Trạng thái</th><th class="row-action-col"><span class="sr-only">Chi tiết</span></th></tr></thead><tbody>${items.map(item=>{ const status=stockStatus(item.quantity); return `<tr><td><code class="product-code">${esc(item.code)}</code></td><td><div class="product-name"><span class="product-icon">${icon(item.icon)}</span><div><b>${esc(item.name)}</b>${!compact?`<small>${esc(item.location)}</small>`:''}</div></div></td>${!compact?`<td><span class="category-label">${esc(item.category)}</span></td>`:''}<td class="number-cell"><b>${fmt(item.quantity)}</b>${!compact?'<small> đơn vị</small>':''}</td><td>${badge(status.text,status.tone)}</td><td><button class="icon-button row-action" data-product="${esc(item.code)}" aria-label="Chi tiết ${esc(item.name)}">${icon('arrow-up-right')}</button></td></tr>`; }).join('')}</tbody></table></div>`;
}

function eventsMarkup() {
  if (!state.data.events.length) return `<div class="empty-state small">${icon('list-checks')}<h3>Chưa có nhật ký giám sát</h3><p>Chờ tích hợp API sự kiện thực tế.</p></div>`;
  return `<div class="event-list">${state.data.events.map(event=>`<div class="event"><span class="event-icon ${event.tone}">${icon(event.icon)}</span><div><b>${esc(event.title)}</b><p>${esc(event.detail)}</p><small>${event.time} · Kịch bản demo</small></div><span class="event-indicator"></span></div>`).join('')}</div>`;
}

function inventoryView() {
  const items=state.data.items;
  const total=items?.reduce((a,b)=>a+b.quantity,0);
  const actions=`<div class="inventory-actions">${has('inventory.view')?`<button class="button" data-action="open-history">${icon('history')}Lịch sử</button>`:''}${has('inventory.edit')?`<button class="button" data-action="open-import">${icon('package-plus')}Nhập kho</button><button class="button primary" data-action="open-export">${icon('package-minus')}Xuất kho</button>`:''}<button class="button" data-action="export">${icon('download')}Xuất CSV</button></div>`;
  return `<div class="inventory-summary">${metric('package','Tổng sản phẩm',items ? fmt(items.length):'—','Danh mục trong hệ thống','purple')}${metric('boxes','Số lượng tồn kho',items ? fmt(total):'—','Đơn vị hàng hóa','cyan')}${metric('triangle-alert','Sắp hết hàng',items ? items.filter(i=>stockStatus(i.quantity).key==='low').length:'—',`Ngưỡng cảnh báo: ≤ ${CONFIG.lowStockThreshold} đơn vị`,'amber')}${metric('package-x','Đã hết hàng',items ? items.filter(i=>i.quantity===0).length:'—','Cần lên kế hoạch bổ sung','red')}</div>
    <section class="panel inventory-full">${panelHeader('Danh sách sản phẩm', 'Tìm kiếm, lọc và kiểm tra dữ liệu tồn kho', actions)}<div class="inventory-controls"><label class="search-field">${icon('search')}<input id="inventory-search" type="search" placeholder="Tìm tên hoặc mã sản phẩm..." value="${esc(state.query)}" aria-label="Tìm tên hoặc mã sản phẩm"></label><div class="filter-group"><label class="select-wrap">${icon('list-filter')}<select id="stock-filter" aria-label="Lọc trạng thái tồn kho">${[['all','Tất cả trạng thái'],['available','Còn hàng'],['low','Sắp hết hàng'],['out','Hết hàng']].map(([v,l])=>`<option value="${v}" ${state.stock===v?'selected':''}>${l}</option>`).join('')}</select></label><label class="select-wrap"><select id="category-filter" aria-label="Lọc danh mục"><option value="all">Tất cả danh mục</option>${[...new Set((items||[]).map(i=>i.category))].map(c=>`<option ${state.category===c?'selected':''}>${esc(c)}</option>`).join('')}</select></label><label class="select-wrap">${icon('arrow-up-down')}<select id="sort-select" aria-label="Sắp xếp sản phẩm">${[['code-asc','Mã tăng dần'],['name-asc','Tên A → Z'],['quantity-desc','Số lượng giảm dần'],['quantity-asc','Số lượng tăng dần']].map(([v,l])=>`<option value="${v}" ${state.sort===v?'selected':''}>${l}</option>`).join('')}</select></label></div></div><div id="inventory-results"></div></section>
    <div class="two-col inventory-charts"><section class="panel">${panelHeader('Phân bổ hàng tồn kho','Số lượng theo nhóm sản phẩm',state.mode==='MOCK'?demoBadge():badge('API thực tế','cyan',false))}${inventoryChart(items)}</section><section class="panel source-panel">${panelHeader('Nguồn dữ liệu','Kiến trúc tích hợp sẵn sàng')}<div class="source-path"><span>${icon('cloud')}AWS / Nginx</span>${icon('arrow-right')}<span>${icon('shield-check')}WireGuard</span>${icon('arrow-right')}<span>${icon('database')}SQLite</span></div><p>Trình duyệt chỉ gọi API cùng nguồn. Dữ liệu nghiệp vụ được truy vấn tại máy chủ nội bộ, không lưu trên frontend.</p><div class="key-value"><span>Chế độ hiện tại</span>${badge(state.mode,state.mode==='MOCK'?'purple':'green',false)}</div><div class="key-value"><span>Endpoint</span><code>/api/inventory</code></div><div class="key-value"><span>Cập nhật</span><b>${time(state.data.updatedAt)}</b></div></section></div>`;
}

function renderInventoryResults() {
  const target=$('#inventory-results');
  if (!target) return;
  const filtered=filterItems(state.data.items,{ query:state.query,stock:state.stock,category:state.category,sort:state.sort });
  const size=8,totalPages=Math.max(1,Math.ceil(filtered.length/size));
  state.pageNumber=Math.min(state.pageNumber,totalPages);
  const start=(state.pageNumber-1)*size;
  target.innerHTML=tableMarkup(filtered.slice(start,start+size))+`<div class="panel-bottom pagination"><span>${filtered.length?`${start+1}–${Math.min(start+size,filtered.length)}`:'0'} trên ${filtered.length} sản phẩm ${state.query||state.stock!=='all'||state.category!=='all'?'đã lọc':''}</span><div><button class="icon-button" data-action="prev-page" aria-label="Trang trước" ${state.pageNumber===1?'disabled':''}>${icon('chevron-left')}</button><span>Trang ${state.pageNumber} / ${totalPages}</span><button class="icon-button" data-action="next-page" aria-label="Trang tiếp theo" ${state.pageNumber===totalPages?'disabled':''}>${icon('chevron-right')}</button></div></div>`;
  icons();
}

function detailRows(rows) { return `<dl class="detail-rows">${rows.map(([key,value])=>`<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>`; }

function cloudView() {
  const summary=liveSummary(), infra=infrastructure(), health=currentHealth();
  const cloudStatus=summary&&infra.cloud?.status;
  const nginx=summary?.services?.nginx;
  const vpn=infra.vpn?.status;
  return `<div class="cloud-hero panel"><div class="cloud-hero-icon">${icon('cloud')}</div><div><span class="eyebrow">AMAZON WEB SERVICES</span><h2>${CONFIG.instance}</h2><p>Điểm truy cập ứng dụng · Trạng thái lấy từ Monitoring Gateway</p></div>${summary?infrastructureBadge(cloudStatus):badge('Chưa xác minh dịch vụ','amber')}<div class="cloud-hero-grid" aria-hidden="true"></div></div>
    <div class="technical-grid"><section class="panel">${panelHeader(`${icon('server')} Máy chủ đám mây`,'Thông số cấu hình đề xuất')}${detailRows([['Nhà cung cấp','Amazon Web Services'],['Dịch vụ','Amazon EC2'],['Instance',`<code>${CONFIG.instance}</code>`],['Hệ điều hành','Ubuntu Server'],['IP công khai',CONFIG.cloudPublicIp?`<code>${esc(CONFIG.cloudPublicIp)}</code>`:badge('Chưa cấu hình','muted',false)],['IP WireGuard',`<code>${CONFIG.cloudVpnIp}</code>`]])}</section><section class="panel">${panelHeader(`${icon('globe')} Dịch vụ ứng dụng`,'Web tĩnh, không cần Node.js ở production')}${detailRows([['Web server','Nginx'],['Thư mục website','<code>/var/www/html</code>'],['Frontend','HTML5 · CSS3 · JavaScript ES6'],['API cùng nguồn','<code>/api/health</code>'],['Trạng thái EC2',summary?infrastructureBadge(cloudStatus):badge('Chưa có giám sát','amber')],['Trạng thái Nginx',summary?serviceBadge(nginx):badge('Chưa có giám sát','amber')]])}</section><section class="panel">${panelHeader(`${icon('waypoints')} Kết nối nội bộ`,'Kênh truyền giữa AWS và On-Premises')}${detailRows([['Giao thức','WireGuard VPN'],['Cloud VPN IP',`<code>${CONFIG.cloudVpnIp}</code>`],['On-Premises VPN IP',`<code>${CONFIG.onPremVpnIp}</code>`],['API nội bộ','FastAPI · TCP 8000'],['Health check API',health?.status==='online'?badge('Phản hồi hợp lệ','green'):badge('Chưa kết nối','amber')],['Handshake VPN',summary?infrastructureBadge(vpn):badge('Chưa xác minh','muted')]])}</section></div>
    <section class="panel integration-callout"><span class="callout-icon">${icon('plug-zap')}</span><div><h2>Trạng thái lấy từ nguồn giám sát thật</h2><p>EC2, Nginx, WireGuard và API On-Premises được cập nhật qua Monitoring Gateway.</p></div><button class="button" data-action="refresh">Làm mới trạng thái ${icon('refresh-cw')}</button></section>`;
}

const flowSteps = [ ['Người dùng','Gửi yêu cầu HTTPS từ trình duyệt.'],['AWS / Nginx','Phục vụ website và định tuyến API đã được bảo vệ.'],['WireGuard VPN','Truyền yêu cầu qua đường hầm mạng riêng.'],['FastAPI','Kiểm tra yêu cầu và truy vấn dữ liệu nội bộ.'],['SQLite','Đọc dữ liệu tồn kho và trả về JSON.'],['Trả dữ liệu','API → VPN → Nginx → trình duyệt.'] ];

function topologyView() {
  const vpn=liveSummary()?.infrastructure?.vpn;
  const vpnLabel=state.mode==='LIVE'&&vpn?.status==='online'?badge('VPN hoạt động','green'):state.mode==='LIVE'&&vpn?.status==='stale'?badge('Handshake cũ','amber'):badge('Chưa xác minh','muted');
  return `<section class="panel topology-full">${panelHeader('Một kiến trúc. Hai môi trường.','Trạng thái lấy từ Monitoring Gateway.',`<button class="button primary" data-action="simulate">${icon('play')}Mô phỏng luồng dữ liệu</button>`)}<div class="topology-legend"><span><i class="legend-dot orange"></i>AWS Cloud</span><span><i class="legend-dot purple"></i>Kết nối bảo mật</span><span><i class="legend-dot cyan"></i>Hạ tầng nội bộ</span>${vpnLabel}</div>${topologyDiagram()}<div class="flow-caption" id="flow-caption" aria-live="polite">${icon('info')} Mô phỏng luồng chỉ minh họa; trạng thái thật lấy từ các probe bên trên.</div></section>
    <div class="flow-steps">${flowSteps.map(([name,desc],i)=>`<button class="flow-step ${state.flowStep===i?'active':''}" data-step="${i}"><span>${String(i+1).padStart(2,'0')}</span><b>${name}</b><small>${desc}</small></button>`).join('')}</div>
    <div class="two-col"><section class="panel">${panelHeader('Ranh giới dữ liệu','Phân tách trách nhiệm trong mô hình Hybrid Cloud')}${detailRows([['AWS Cloud','Phục vụ giao diện · Proxy API có kiểm soát'],['On-Premises','Lưu trữ dữ liệu · Xử lý nghiệp vụ'],['Amazon S3','Lưu bản sao đã mã hóa · Timer upload 5 phút'],['Trình duyệt','Chỉ gọi endpoint cùng nguồn <code>/api/*</code>']])}</section><section class="panel">${panelHeader('Trạng thái kết nối','Được hiển thị theo bằng chứng kiểm tra')}${detailRows([['Kênh WireGuard',vpnLabel],['API On-Premises',currentHealth()?.status==='online'?badge('Health check thành công','green'):badge('Chưa kết nối','muted')],['Nguồn tồn kho',badge(state.mode==='MOCK'?'Dữ liệu demo':'API thực tế',state.mode==='MOCK'?'purple':'cyan')],['Sao lưu Amazon S3',infrastructure().backup?.status==='scheduled'?badge('Đang giám sát','green'):badge('Chưa xác minh','muted')]])}</section></div>`;
}

const money = value => `${fmt(Number.isFinite(Number(value)) ? Number(value) : 0)} đ`;
const revenueId = prefix => `${prefix}-${new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

function salesView() {
  const items = Array.isArray(state.data?.items) ? state.data.items : [];
  const live = state.mode === 'LIVE' && liveAvailable();
  return `<section class="panel revenue-order-panel">${panelHeader('Tạo đơn bán hàng','Đơn bán hàng độc lập với xuất kho; chỉ TV2 mới ghi dữ liệu nghiệp vụ.',badge(live?'LIVE · TV2':'Chờ LIVE','green' ))}
    ${!live ? `<div class="info-box">${icon('plug-zap')}<span>Chuyển sang LIVE khi TV2 cung cấp API doanh thu. Không sử dụng dữ liệu giả cho đơn bán hàng.</span></div>` : ''}
    <form id="sales-order-form" class="account-form revenue-form">
      <div class="form-grid"><label>Mã đơn<input name="order_id" required maxlength="64" value="${esc(revenueId('SO'))}"></label><label>Khách hàng<input name="customer_name" required maxlength="160" placeholder="Tên khách hàng"></label><label>Sản phẩm<select name="product_code" required>${items.map(item=>`<option value="${esc(item.code)}">${esc(item.code)} · ${esc(item.name)}</option>`).join('')}</select></label><label>Số lượng<input name="quantity" type="number" min="1" step="1" required></label><label>Đơn giá (VND)<input name="unit_price" type="number" min="1" step="1" required></label><label>Thời gian<input name="occurred_at" type="datetime-local" required value="${new Date().toISOString().slice(0,16)}"></label></div>
      <label>Ghi chú<textarea name="note" maxlength="500" rows="3"></textarea></label><p id="sales-order-error" class="form-error" role="alert"></p><button class="button primary" type="submit" ${live&&items.length?'':'disabled'}>${icon('receipt-text')}Tạo đơn bán hàng</button>
    </form></section><section class="panel"><div class="info-box">${icon('shield-check')}<span>Xuất kho không tự tạo doanh thu. Đơn hàng phải được tạo qua API doanh thu và chỉ được ghi nhận theo trạng thái do TV2 trả về.</span></div></section>`;
}

function revenuePaymentDialog(orderId, amount, refund = false) {
  const prefix = refund ? 'REF' : 'PAY';
  const title = refund ? 'Ghi nhận hoàn tiền' : 'Xác nhận thanh toán';
  dialog(`${icon(refund ? 'rotate-ccw' : 'badge-check')} ${title}`, `<p class="dialog-intro">Đơn <code>${esc(orderId)}</code> · ${money(amount)}</p><form id="revenue-payment-form" class="account-form"><label>Số tiền (VND)<input name="amount" type="number" min="1" max="10000000000000" step="1" required value="${Number(amount)||''}"></label>${refund?'<label>Lý do hoàn tiền<textarea name="reason" maxlength="500" required></textarea></label>':'<label>Phương thức<input name="method" maxlength="40" required placeholder="Chuyển khoản, tiền mặt..."></label>'}<p id="revenue-payment-error" class="form-error" role="alert"></p><div class="form-footer"><button type="button" class="button" data-action="close-dialog">Hủy</button><button type="submit" class="button primary">${title}</button></div></form>`);
  $('#revenue-payment-form')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target, button = form.querySelector('[type="submit"]'), error = $('#revenue-payment-error');
    button.disabled = true;
    const amountValue = Number(form.elements.amount.value);
    try {
      if (!Number.isSafeInteger(amountValue) || amountValue <= 0) throw new Error('Số tiền phải là số nguyên dương.');
      const payload = refund ? { refund_id: revenueId(prefix), order_id: orderId, amount: amountValue, refunded_at: new Date().toISOString(), reason: form.elements.reason.value.trim() } : { payment_id: revenueId(prefix), order_id: orderId, amount: amountValue, paid_at: new Date().toISOString(), method: form.elements.method.value.trim() };
      const result = refund ? await createRevenueRefund(payload) : await confirmRevenuePayment(payload);
      $('#detail-dialog').close();
      await refresh(true);
      toast(`${refund ? 'Hoàn tiền' : 'Thanh toán'} đã được ghi nhận · ${money(result.amount || amountValue)}.`);
    } catch (requestError) { error.textContent = requestError.message; button.disabled = false; }
  });
}

function revenueView() {
  const revenue = state.data?.revenue;
  const report = revenue?.report;
  const orders = revenue?.orders?.items || [];
  if (!report) return `<section class="panel"><div class="info-box">${icon('plug-zap')}<span>Chưa nhận được API doanh thu từ TV2. Không hiển thị số liệu giả; trạng thái hiện tại là chờ tích hợp On-Premises.</span></div></section>`;
  const daily = Array.isArray(report.daily) ? report.daily : [];
  return `<form id="revenue-filter" class="panel revenue-filter"><div class="form-grid"><label>Từ ngày<input name="from" type="date" required value="${esc(state.reportFrom)}"></label><label>Đến ngày<input name="to" type="date" required value="${esc(state.reportTo)}"></label><button class="button primary" type="submit">${icon('filter')}Lọc báo cáo</button></div></form>
    <div class="stats-grid revenue-stats">${metric('receipt','Tổng giá trị đơn',money(report.total_order_value),'Không tính đơn hủy','purple','LIVE')}${metric('chart-no-axes-combined','Doanh thu ghi nhận',money(report.recognized_revenue),'Đơn hợp lệ theo trạng thái','cyan','LIVE')}${metric('badge-check','Thực thu',money(report.collected_amount),'Thanh toán đã xác nhận','green','LIVE')}${metric('rotate-ccw','Hoàn tiền',money(report.refund_amount),'Khấu trừ riêng khỏi thực thu','amber','LIVE')}</div>
    <section class="panel"><div class="panel-header"><div><h2>Doanh thu theo ngày</h2><p>${fmt(report.orders_count || 0)} đơn trong khoảng ${esc(state.reportFrom)} → ${esc(state.reportTo)}</p></div></div><div class="revenue-bars">${daily.length ? daily.map(day=>`<div class="revenue-bar-row"><span>${esc(day.date || '—')}</span><div class="revenue-bar-track"><i style="width:${Math.min(100, Math.max(0, Number(day.recognized_revenue||0) / Math.max(1, Number(report.recognized_revenue||0)) * 100))}%"></i></div><b>${money(day.recognized_revenue)}</b></div>`).join('') : '<div class="empty-state"><h3>Không có dữ liệu</h3><p>Không có doanh thu trong khoảng thời gian đã chọn.</p></div>'}</div></section>
    <section class="panel"><div class="panel-header"><div><h2>Chi tiết đơn hàng</h2><p>Dữ liệu thực từ On-Premises; đơn hủy và hoàn tiền được phân loại riêng.</p></div></div><div class="table-wrap"><table><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Thời gian</th><th>Trạng thái</th><th>Giá trị</th><th>Thực thu</th><th>Thao tác</th></tr></thead><tbody>${orders.length ? orders.map(order=>`<tr><td><code>${esc(order.order_id)}</code></td><td>${esc(order.customer_name || '—')}</td><td>${esc(order.occurred_at || '—')}</td><td>${badge(order.status || '—', order.status === 'CANCELLED' ? 'red' : 'green')}</td><td class="number-cell">${money(order.total_value)}</td><td class="number-cell">${money(order.collected_amount)}</td><td>${has('payments.manage') && order.status !== 'CANCELLED' ? `<button class="button small revenue-payment" data-order-id="${esc(order.order_id)}" data-amount="${Number(order.total_value)||0}">${icon('badge-check')}Thu tiền</button><button class="button small revenue-refund" data-order-id="${esc(order.order_id)}" data-amount="${Number(order.collected_amount)||Number(order.total_value)||0}">${icon('rotate-ccw')}Hoàn</button>` : '—'}</td></tr>`).join('') : '<tr><td colspan="7"><div class="empty-state"><h3>Không có đơn hàng</h3><p>API không trả dữ liệu cho khoảng thời gian này.</p></div></td></tr>'}</tbody></table></div></section>`;
}

function securityView() {
  const backup=infrastructure().backup||{};
  const last=backup.last_success;
  const backupState=state.mode==='LIVE'&&backup.status==='scheduled';
  const lastBackup=last?.name ? `${esc(last.name)} · ${last.at?time(new Date(last.at)):'—'}` : 'Chưa có dữ liệu';
  const vpn=infrastructure().vpn||{};
  const securityRules=[
    ['shield','VPN WireGuard','Handshake với peer 10.77.0.3 và tuyến 10.77.0.1 → wg0 được observer xác nhận.',vpn.status==='online'?'Đã xác minh':'Chưa xác minh',vpn.status==='online'?'green':'amber'],
    ['brick-wall','Firewall On-Premises','UFW active · mặc định deny inbound · chỉ cho phép 10.77.0.1 truy cập TCP 8000 trên wg0.', 'Đã xác minh · TV2','green'],
    ['key-round','Xác thực & phân quyền API','Session/RBAC ở AWS Gateway; API key chỉ nằm ở backend, không gửi ra trình duyệt.', 'Đã tích hợp','green'],
    ['file-lock-2','IAM và quyền truy cập S3','Public access đã bị chặn, không có bucket policy, Object Ownership là Bucket owner enforced; backup mới nhất đã mã hóa SSE-S3 AES256. IAM least-privilege và lifecycle vẫn cần audit riêng.', 'Public access PASS · Cần audit IAM','amber'],
    ['globe-lock','HTTPS trên AWS','TLS hợp lệ; HTTP tự chuyển hướng sang HTTPS trước khi vào Dashboard.', 'Đã xác minh','green'],
  ];
  return `<div class="inventory-summary">${metric('database-backup','Lưu trữ sao lưu','Amazon S3',backupState?'Timer upload đang hoạt động':'Chưa có dữ liệu giám sát','orange',backupState?'LIVE':'ĐỀ XUẤT','status-value')}${metric('history','RPO mục tiêu','24 <small>giờ</small>','Mục tiêu đề xuất · Chưa đo kiểm','purple','CHÍNH SÁCH')}${metric('timer','RTO mục tiêu','4 <small>giờ</small>','Mục tiêu đề xuất · Chưa đo kiểm','cyan','CHÍNH SÁCH')}${metric('shield-check','Tình trạng bảo mật',backupState?'Đang giám sát':'Chờ xác minh',backupState?'WireGuard và backup observer đang hoạt động':'VPN và Firewall chưa có giám sát','green',backupState?'LIVE':'HẠ TẦNG','status-value')}</div>
    <div class="two-col"><section class="panel">${panelHeader('Trạng thái sao lưu',backupState?'Đồng bộ từ observer trên AWS':'Chờ tích hợp với quy trình backup của nhóm',backupState?badge('Đang giám sát','green'):badge('Chưa có giám sát','amber'))}<div class="backup-empty">${icon('cloud-upload')}<h3>Bảo vệ dữ liệu từ nội bộ đến đám mây</h3><p>${backupState?'Timer xác minh/upload chạy mỗi 5 phút; backup database gốc được tạo theo lịch TV2.':'Chưa có kết quả giám sát sao lưu.'}</p></div>${detailRows([['Kho lưu trữ','Amazon S3 · backup On-Premises'],['Lần backup gần nhất',lastBackup],['Timer upload',backup.timer==='active'?'Đang chạy':'Chưa xác minh'],['Kết quả restore','Đã kiểm tra độc lập khi nghiệm thu']])}</section><section class="panel">${panelHeader('Chính sách sao lưu đề xuất','Áp dụng sau khi thống nhất với thành viên phụ trách')}<div class="policy-list">${[
    ['calendar-clock','Hằng ngày lúc 02:00','Tạo bản sao SQLite nhất quán bằng SQLite Backup API; không copy file DB đang ghi.'],
    ['lock-keyhole','Mã hóa trước khi tải lên','Mã hóa bản sao, lưu khóa ngoài mã nguồn và cấu hình IAM theo quyền tối thiểu.'],
    ['archive','Lưu giữ 7 ngày / 4 tuần','Bản hằng ngày trong 7 ngày và bản hằng tuần trong 4 tuần; cấu hình lifecycle S3.'],
    ['rotate-ccw','Kiểm thử khôi phục hằng tháng','Phục hồi vào môi trường riêng, đối chiếu dữ liệu và ghi thời gian thực tế.'],
  ].map(([i,t,d])=>`<div class="policy-item"><span class="metric-icon purple">${icon(i)}</span><div><h3>${t}</h3><p>${d}</p></div></div>`).join('')}</div></section></div>
    <section class="panel security-checklist">${panelHeader('Quy tắc bảo mật nền tảng','Bằng chứng triển khai · Một số mục cần audit định kỳ')}${securityRules.map(([i,t,d,s,tone])=>`<div class="security-rule">${icon(i)}<div><b>${t}</b><p>${d}</p></div>${badge(s,tone)}</div>`).join('')}</section>`;
}

function monitoringTone(value){return !Number.isFinite(value)?'muted':value>=CONFIG.monitoringCriticalThreshold?'red':value>=CONFIG.monitoringWarningThreshold?'amber':'green';}
function monitoringLevel(value){return !Number.isFinite(value)?'Unknown':value>=CONFIG.monitoringCriticalThreshold?'Critical':value>=CONFIG.monitoringWarningThreshold?'Warning':'Normal';}
function monitoringBytes(value){
  if(!Number.isFinite(value))return '—';
  const units=['B','KB','MB','GB','TB'];let amount=value,index=0;
  while(amount>=1024&&index<units.length-1){amount/=1024;index++;}
  return `${amount.toFixed(index?1:0)} ${units[index]}`;
}
function probeBadge(probe){
  if(!probe)return badge('Chưa có dữ liệu','muted',false);
  const labels={online:['Online','green'],offline:['Offline','amber'],error:['Lỗi','red']};
  const [label,tone]=labels[probe.status]||['Unknown','muted'];
  return badge(label,tone);
}
function serviceBadge(service){
  const status=service?.status;
  return badge(status==='running'?'Đang chạy':status==='stopped'?'Đã dừng':'Không xác định',status==='running'?'green':status==='stopped'?'red':'muted');
}
function liveSummary(){return state.mode==='LIVE'?state.data?.monitoring:null;}
function infrastructure(){return liveSummary()?.infrastructure||{};}
function infrastructureBadge(status, labels = {}){
  const value=labels[status] || (status === 'online' ? 'Online' : status === 'scheduled' ? 'Đang giám sát' : status === 'stale' ? 'Handshake cũ' : status === 'offline' ? 'Offline' : 'Chưa xác minh');
  const tone=status === 'online' || status === 'scheduled' ? 'green' : status === 'offline' || status === 'degraded' ? 'red' : status === 'stale' ? 'amber' : 'muted';
  return badge(value,tone);
}
function currentHealth(){
  const health=liveSummary()?.on_premises || state.data?.health;
  return health?.status==='ok'?{...health,status:'online'}:health;
}
function liveMonitoringView(summary){
  if(!summary)return `<div class="monitoring-note monitoring-unavailable">${icon('circle-alert')} Chưa nhận được số liệu giám sát thực tế. Không sử dụng dữ liệu mô phỏng để thay thế.</div>`;
  const ec2=summary.ec2||{};
  const resources=[
    {icon:'cpu',label:'Sử dụng CPU',value:Number(ec2.cpu_percent),detail:`Ngưỡng cảnh báo ${CONFIG.monitoringWarningThreshold}% · Critical ${CONFIG.monitoringCriticalThreshold}%`,tone:monitoringTone(Number(ec2.cpu_percent))},
    {icon:'memory-stick',label:'Bộ nhớ RAM',value:Number(ec2.memory?.used_percent),detail:`${monitoringBytes(ec2.memory?.used_bytes)} / ${monitoringBytes(ec2.memory?.total_bytes)}`,tone:monitoringTone(Number(ec2.memory?.used_percent))},
    {icon:'hard-drive',label:'Dung lượng ổ đĩa',value:Number(ec2.disk?.used_percent),detail:`${monitoringBytes(ec2.disk?.used_bytes)} / ${monitoringBytes(ec2.disk?.total_bytes)}`,tone:monitoringTone(Number(ec2.disk?.used_percent))},
  ];
  const resourceCards=resources.map(item=>`<article class="panel monitor-card"><span class="metric-icon ${item.tone}">${icon(item.icon)}</span>${badge(monitoringLevel(item.value),item.tone,false)}<p>${item.label}</p><strong>${Number.isFinite(item.value)?item.value.toFixed(1):'—'}<small>%</small></strong><div class="usage-track"><span class="${item.tone}" style="width:${Math.min(100,Math.max(0,Number.isFinite(item.value)?item.value:0))}%"></span></div><small>${esc(item.detail)}</small></article>`).join('');
  const services=summary.services||{};
  const health=summary.on_premises;
  const inventory=summary.inventory_api;
  const checked=health?.checked_at?new Date(health.checked_at):null;
  return `<div class="monitoring-note">${icon('radio')} Số liệu đo thật từ AWS EC2 và các endpoint cố định qua WireGuard. <span>Cập nhật ${summary.measured_at?time(new Date(summary.measured_at)):'—'}</span></div><div class="monitor-metrics">${resourceCards}</div><div class="dashboard-middle"><section class="panel">${panelHeader('Trạng thái dịch vụ','Kiểm tra systemd tại AWS EC2')}${detailRows([['Nginx / EC2',serviceBadge(services.nginx)],['FastAPI Gateway',serviceBadge(services.fastapi)],['Uptime',esc(ec2.uptime||'—')],['Đo lúc',esc(checked?time(checked):'—')]])}</section><section class="panel">${panelHeader('Kết nối On-Premises','Không đồng nhất lỗi API với mất VPN')}${detailRows([['FastAPI /health',probeBadge(health)],['Inventory API',probeBadge(inventory)],['Độ trễ health',health?.latency_ms!=null?`${health.latency_ms} ms`:'—'],['Độ trễ inventory',inventory?.latency_ms!=null?`${inventory.latency_ms} ms`:'—']])}<div class="monitor-probe-detail">${esc(health?.detail||'Chưa có kết quả kiểm tra.')}</div></section></div><section class="panel monitoring-events">${panelHeader('Chính sách cảnh báo','Ngưỡng áp dụng cho CPU, RAM và disk')}${detailRows([['Normal',`Dưới ${CONFIG.monitoringWarningThreshold}%`],['Warning',`Từ ${CONFIG.monitoringWarningThreshold}% đến dưới ${CONFIG.monitoringCriticalThreshold}%`],['Critical',`Từ ${CONFIG.monitoringCriticalThreshold}% trở lên`]])}</section>`;
}
function monitoringView() {
  if(state.mode==='LIVE')return liveMonitoringView(state.data.monitoring);
  const t=state.data.telemetry;
  const resources=t?.resources || [
    { icon:'cpu', key:'cpu', label:'Sử dụng CPU', tone:'purple' },
    { icon:'memory-stick', key:'memory', label:'Bộ nhớ RAM', tone:'cyan' },
    { icon:'hard-drive', key:'disk', label:'Dung lượng ổ đĩa', tone:'blue' },
  ];
  return `<div class="monitoring-note">${icon('info')} Demo Data · Chỉ dùng cho trình diễn. Chuyển sang LIVE để xem số liệu đo thực tế.</div><div class="monitor-metrics">${resources.map(({icon:i,key:k,label:l,detail:d,tone,history:values})=>`<article class="panel monitor-card"><span class="metric-icon ${tone}">${icon(i)}</span>${demoBadge()}<p>${l}</p><strong>${t?t[k]:'—'}<small>%</small></strong>${t?sparkline(values,tone):''}<div class="usage-track"><span class="${tone}" style="width:${t?t[k]:0}%"></span></div><small>${t?d:'Chưa có dữ liệu'}</small></article>`).join('')}</div><div class="dashboard-middle"><section class="panel">${panelHeader('Lưu lượng mạng','Đơn vị Mbps · Theo khoảng thời gian',demoBadge())}${trafficBody()}</section><section class="panel">${panelHeader('Trạng thái dịch vụ','Chế độ trình diễn')}${detailRows([['Nginx / EC2',badge('Chưa có giám sát','muted')],['FastAPI /health',badge('Chưa xác minh','muted')],['WireGuard',badge('Chưa có giám sát','muted')],['Amazon S3',badge('Chưa có giám sát','muted')]])}</section></div><section class="panel monitoring-events">${panelHeader('Nhật ký sự kiện gần đây','Kịch bản mẫu phục vụ trình diễn',demoBadge())}${eventsMarkup()}</section>`;
}

function dialog(title, body, wide = false) {
  const target=$('#detail-dialog');
  target.className=wide?'wide-dialog':'';
  target.innerHTML=`<div class="dialog-heading"><h2 id="dialog-title">${title}</h2><button class="icon-button" data-action="close-dialog" aria-label="Đóng hộp thoại">${icon('x')}</button></div><div class="dialog-body">${body}</div>`;
  if (!target.open) target.showModal();
  icons();
}

function modeDialog() {
  const live=liveAvailable();
  dialog('Nguồn dữ liệu',`<p class="dialog-intro">Chọn môi trường phù hợp với giai đoạn triển khai của nhóm.</p><button class="mode-option ${state.mode==='MOCK'?'selected':''}" data-mode="MOCK"><span class="metric-icon purple">${icon('flask-conical')}</span><span><b>MOCK · Trình diễn độc lập</b><small>Dữ liệu mẫu; quyền truy cập vẫn được kiểm tra tại server.</small></span>${icon(state.mode==='MOCK'?'circle-check':'circle')}</button><button class="mode-option ${state.mode==='LIVE'?'selected':''}" data-mode="LIVE" ${!live?'disabled':''}><span class="metric-icon cyan">${icon('radio')}</span><span><b>LIVE · Kết nối On-Premises</b><small>${live?'Kết nối qua gateway xác thực và mạng VPN.':'Chưa được mở trong cấu hình triển khai.'}</small></span>${icon(live?'circle':'lock-keyhole')}</button><div class="info-box">${icon('info')}<span>${state.publicDemo?'Bản giới thiệu công khai chỉ dùng MOCK, không đăng nhập và không kết nối dữ liệu thật.':'Chế độ LIVE cần được bật ở cả frontend và gateway, sau khi hoàn tất HTTPS, phân quyền và kết nối VPN.'}</span></div>`);
}

function nodeDialog(id) {
  const summary=liveSummary(), infra=infrastructure(), health=currentHealth();
  const cloudStatus=summary&&infra.cloud?.status==='online'?'Online':'Chưa xác minh';
  const vpnStatus=!summary?'Chưa có handshake':infra.vpn?.status==='online'?'Handshake hợp lệ':infra.vpn?.status==='stale'?'Handshake cũ':'Chưa xác minh';
  const backupStatus=summary&&infra.backup?.status==='scheduled'?'Timer upload đang chạy':'Chưa xác minh';
  const details={
    user:['Người dùng / Internet',[['Vai trò','Truy cập website qua HTTPS'],['Luồng yêu cầu','Trình duyệt → AWS Nginx'],['API','Chỉ endpoint cùng nguồn /api/*'],['Mạng VPN','Trình duyệt không truy cập trực tiếp IP VPN']]],
    cloud:['AWS Cloud Server',[['Instance',CONFIG.instance],['Dịch vụ','Amazon EC2 · Ubuntu Server · Nginx'],['VPN IP',`<code>${CONFIG.cloudVpnIp}</code>`],['Public IP',esc(CONFIG.cloudPublicIp||'Chưa cấu hình')],['Trạng thái',cloudStatus]]],
    vpn:['WireGuard VPN',[['Vai trò','Đường hầm mã hóa giữa hai môi trường'],['Cloud peer',`<code>${CONFIG.cloudVpnIp}</code>`],['On-Premises peer',`<code>${CONFIG.onPremVpnIp}</code>`],['Trạng thái',vpnStatus],['Kiểm tra trên máy chủ','<code>sudo wg show</code>']]],
    prem:['Máy chủ On-Premises',[['Nền tảng','Ubuntu Server trên máy ảo Windows'],['VPN IP',`<code>${CONFIG.onPremVpnIp}</code>`],['Backend','Python FastAPI · Cổng nội bộ 8000'],['Database','SQLite'],['API health',health?.status==='online'?'Health check phản hồi hợp lệ':'Chưa kết nối']]],
    api:['Internal API · FastAPI',[['Health','<code>GET /health</code>'],['Tồn kho','<code>GET /inventory</code>'],['Proxy trên AWS','<code>/api/health</code> · <code>/api/inventory</code>'],['Bảo vệ','Xác thực, phân quyền và HTTPS trước khi mở proxy'],['Trạng thái',health?.status==='online'?'Health check phản hồi hợp lệ':'Chưa kết nối']]],
    sqlite:['SQLite Database',[['Vị trí','Máy chủ On-Premises'],['Vai trò','Lưu dữ liệu nghiệp vụ tồn kho'],['Truy cập','Thông qua FastAPI; không công khai database'],['Dữ liệu hiện tại',state.mode==='MOCK'?'Dữ liệu demo':'Dữ liệu API On-Premises'],['Backup','Dùng SQLite Backup API để tạo bản sao nhất quán']]],
    s3:['Amazon S3 Backup',[['Vai trò','Lưu bản sao dữ liệu đã mã hóa'],['Bucket','minhphat-hybrid-backup-2026'],['Lần sao lưu',backupStatus],['Restore','Đã kiểm tra độc lập khi nghiệm thu'],['Quyền truy cập','IAM tối thiểu · Block public access']]],
  };
  const [title,rows]=details[id]||details.cloud;
  dialog(`${icon(id==='vpn'?'shield-check':'network')} ${title}`,detailRows(rows));
}

function workspaceDialog() {
  if (!state.data?.organization) { toast('Đang tải thông tin doanh nghiệp.'); return; }
  const org=state.data.organization;
  dialog('Minh Phát Enterprise',`<div class="profile-cover"><span class="avatar large">MP</span><h3>${esc(org.name)}</h3><p>Môi trường đồ án · Nhập môn Công nghệ nền tảng</p></div>${detailRows([['Quy mô',`${org.employees} nhân viên`],['Văn phòng',org.offices.join(' · ')],['Phòng ban',org.departments.join(', ')],['Mô hình','AWS Cloud + On-Premises']])}`);
}

function helpDialog() {
  dialog('Hướng dẫn tích hợp',`<p class="dialog-intro">Ba thành viên, một luồng dữ liệu xuyên suốt.</p><div class="help-step"><span>01</span><div><h3>Thành viên On-Premises (Windows)</h3><p>Chạy Ubuntu VM, FastAPI và SQLite. Trả đúng JSON cho <code>/health</code> và <code>/inventory</code>; chỉ mở cổng 8000 qua VPN.</p></div></div><div class="help-step"><span>02</span><div><h3>Thành viên VPN & backup (Windows)</h3><p>Kết nối WireGuard, kiểm tra handshake và firewall. Tạo bản sao nhất quán, mã hóa, tải lên S3 và ghi kết quả restore.</p></div></div><div class="help-step"><span>03</span><div><h3>Thành viên frontend & AWS (MacBook)</h3><p>Kiểm tra API bằng curl từ EC2. Hoàn thành HTTPS và bảo vệ proxy trước khi bật LIVE trong cấu hình.</p></div></div><div class="info-box">${icon('book-open')}<span>Lệnh chạy trên Mac/Ubuntu, cấu hình Nginx và checklist nghiệm thu được ghi trong <b>README.md</b> ở thư mục dự án.</span></div>`,true);
}

function settingsDialog() {
  dialog('Cấu hình hệ thống',`${detailRows([['Nguồn dữ liệu',state.mode],['Cho phép LIVE',CONFIG.liveApiEnabled?'Đã mở trong cấu hình':'Chưa mở'],['API base',`<code>${CONFIG.apiBase}</code>`],['Timeout',`${(state.publicDemo?CONFIG.timeoutMs:CONFIG.authTimeoutMs)/1000} giây`],['Public IP',esc(CONFIG.cloudPublicIp||'Chưa cấu hình')],['Ngưỡng tồn kho thấp',`≤ ${CONFIG.lowStockThreshold} đơn vị`]])}<div class="info-box">${icon('file-cog')}<span>Chỉnh cấu hình công khai tại <code>assets/js/config.js</code>. Không lưu mật khẩu hoặc khóa bí mật trong frontend.</span></div><button class="button full-width" data-action="theme">${icon(state.theme==='dark'?'sun':'moon')}Chuyển giao diện ${state.theme==='dark'?'sáng':'tối'}</button>`);
}

function makeTransactionId(type) {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth()+1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const suffix = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${type === 'IMPORT' ? 'IMP' : 'EXP'}-${stamp}-${suffix}`;
}

function transactionDialog(type, initialCode = '') {
  const isImport = type === 'IMPORT';
  const items = state.data?.items || [];
  const selected = items.find(item => item.code === initialCode) || items[0];
  const live = state.mode === 'LIVE';
  const title = isImport ? 'Nhập kho' : 'Xuất kho';
  const options = items.map(item => `<option value="${esc(item.code)}" ${selected?.code === item.code ? 'selected' : ''}>${esc(item.code)} · ${esc(item.name)} · còn ${fmt(item.quantity)}</option>`).join('');
  const extra = isImport
    ? `<label>Nhà cung cấp<input name="supplier" maxlength="120" placeholder="Ví dụ: Nhà cung cấp A"></label>`
    : `<label>Mã đơn hàng / lý do<input name="reference" maxlength="120" placeholder="Ví dụ: DH001"></label>`;
  dialog(`${icon(isImport ? 'package-plus' : 'package-minus')} ${title}`, `<p class="dialog-intro">${isImport ? 'Tăng tồn kho bằng giao dịch thật trên máy chủ On-Premises.' : 'Giảm tồn kho bằng giao dịch thật; TV2 sẽ kiểm tra tồn kho trong transaction.'}</p>
    ${!live ? `<div class="info-box">${icon('flask-conical')}<span>Chức năng ghi chỉ hoạt động ở chế độ LIVE. Chế độ MOCK không giả lập giao dịch nghiệp vụ.</span></div>` : ''}
    <form id="inventory-transaction-form" class="transaction-form">
      <label>Sản phẩm<select name="product_code" required>${options}</select></label>
      ${!isImport ? `<div class="transaction-stock" id="transaction-stock">Tồn hiện tại: ${selected ? fmt(selected.quantity) : '—'} đơn vị</div>` : ''}
      <label>Số lượng<input name="quantity" type="number" min="1" max="1000000000" step="1" required inputmode="numeric"></label>
      ${extra}
      <label>Ghi chú<textarea name="note" maxlength="500" rows="3" placeholder="Ghi chú tùy chọn"></textarea></label>
      <p id="transaction-error" class="form-error" role="alert"></p>
      <div class="form-footer"><button type="button" class="button" data-action="close-dialog">Hủy</button><button type="submit" class="button primary" ${live && items.length ? '' : 'disabled'}>${icon('check')}Xác nhận ${isImport ? 'nhập' : 'xuất'} kho</button></div>
    </form>`);
  const form = $('#inventory-transaction-form');
  if (!form) return;
  const product = form.elements.product_code;
  const stock = $('#transaction-stock');
  const updateStock = () => {
    const item = items.find(entry => entry.code === product.value);
    if (stock) stock.textContent = `Tồn hiện tại: ${item ? fmt(item.quantity) : '—'} đơn vị`;
  };
  product?.addEventListener('change', updateStock);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const error = $('#transaction-error');
    const button = form.querySelector('[type="submit"]');
    const quantity = Number(form.elements.quantity.value);
    const item = items.find(entry => entry.code === product.value);
    if (!live) { error.textContent = 'Hãy chuyển sang LIVE sau khi TV2 cung cấp API contract.'; return; }
    if (!item || !Number.isSafeInteger(quantity) || quantity <= 0) { error.textContent = 'Chọn sản phẩm và nhập số nguyên dương.'; return; }
    if (!isImport && quantity > item.quantity) { error.textContent = `Không thể xuất quá tồn kho hiện tại (${fmt(item.quantity)}).`; return; }
    button.disabled = true;
    const payload = { transaction_id: makeTransactionId(type), product_code: item.code, quantity, note: form.elements.note.value.trim() || undefined };
    if (isImport) payload.supplier = form.elements.supplier.value.trim() || undefined;
    else payload.reference = form.elements.reference.value.trim() || undefined;
    try {
      const result = await writeInventoryTransaction(type, payload);
      $('#detail-dialog').close();
      await refresh(true);
      toast(`${isImport ? 'Nhập' : 'Xuất'} kho thành công · ${result.product_code} còn ${fmt(result.after_quantity)} đơn vị.`);
    } catch (requestError) {
      error.textContent = requestError.message;
      button.disabled = false;
    }
  });
}

function historyDialog() {
  dialog(`${icon('history')} Lịch sử nhập/xuất`, `<div id="history-content"><div class="loading-state">Đang tải lịch sử giao dịch…</div></div>`, true);
  const target = $('#history-content');
  if (state.mode !== 'LIVE') {
    target.innerHTML = `<div class="info-box">${icon('radio')}<span>Lịch sử nghiệp vụ chỉ đọc từ API TV2 ở chế độ LIVE; không dùng dữ liệu MOCK.</span></div>`;
    return;
  }
  let page = 0;
  let type = 'ALL';
  let query = '';
  let total = 0;
  let items = [];
  const limit = 20;
  const render = () => {
    const filtered = items.filter(item => (type === 'ALL' || item.type === type) && (!query || `${item.product_code} ${item.product_name || item.name || ''}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi'))));
    const rows = filtered.map(item => {
      const date = item.created_at ? new Date(item.created_at) : null;
      const timestamp = date && !Number.isNaN(date.valueOf()) ? new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' }).format(date) : item.created_at || '—';
      const label = item.type === 'IMPORT' ? 'Nhập' : item.type === 'EXPORT' ? 'Xuất' : item.type || '—';
      return `<tr><td><code>${esc(item.transaction_id)}</code></td><td>${badge(label, item.type === 'IMPORT' ? 'green' : 'amber')}</td><td><b>${esc(item.product_code)}</b><small>${esc(item.product_name || item.name || '')}</small></td><td class="number-cell">${fmt(item.quantity)}</td><td class="number-cell">${fmt(item.before_quantity)} → ${fmt(item.after_quantity)}</td><td>${esc(item.performed_by || item.username || '—')}</td><td>${esc(timestamp)}</td></tr>`;
    }).join('');
    target.innerHTML = `<div class="history-toolbar"><label class="search-field">${icon('search')}<input id="history-search" type="search" placeholder="Tìm mã sản phẩm…" value="${esc(query)}"></label><label class="select-wrap"><select id="history-type"><option value="ALL" ${type === 'ALL' ? 'selected' : ''}>Tất cả giao dịch</option><option value="IMPORT" ${type === 'IMPORT' ? 'selected' : ''}>Nhập kho</option><option value="EXPORT" ${type === 'EXPORT' ? 'selected' : ''}>Xuất kho</option></select></label></div><div class="table-wrap history-table"><table><thead><tr><th>Mã GD</th><th>Loại</th><th>Sản phẩm</th><th>Số lượng</th><th>Trước → Sau</th><th>Người thực hiện</th><th>Thời điểm</th></tr></thead><tbody>${rows || `<tr><td colspan="7"><div class="empty-state"><h3>Không có giao dịch</h3><p>Chưa có dữ liệu phù hợp với bộ lọc.</p></div></td></tr>`}</tbody></table></div><div class="panel-bottom pagination"><span>${total ? `${page * limit + 1}–${Math.min(page * limit + items.length, total)} trên ${total}` : '0 giao dịch'}</span><div><button class="icon-button" data-history-nav="prev" aria-label="Trang lịch sử trước" ${page === 0 ? 'disabled' : ''}>${icon('chevron-left')}</button><span>Trang ${page + 1}</span><button class="icon-button" data-history-nav="next" aria-label="Trang lịch sử sau" ${(page + 1) * limit >= total ? 'disabled' : ''}>${icon('chevron-right')}</button></div></div>`;
    $('#history-search')?.addEventListener('input', event => { query = event.target.value; render(); });
    $('#history-type')?.addEventListener('change', event => { type = event.target.value; render(); });
    icons();
  };
  const load = async () => {
    target.innerHTML = `<div class="loading-state">Đang tải lịch sử giao dịch…</div>`;
    try {
      const result = await loadInventoryTransactions({ limit, offset: page * limit });
      items = Array.isArray(result.items) ? result.items : [];
      total = Number.isInteger(result.total) ? result.total : items.length;
      render();
    } catch (error) {
      target.innerHTML = error.status === 501 ? `<div class="info-box">${icon('plug-zap')}<span>TV2 chưa hỗ trợ API lịch sử nhập/xuất theo contract. Không hiển thị dữ liệu giả.</span></div>` : `<div class="error-banner" role="alert">${icon('unplug')}<div><b>Không tải được lịch sử</b><p>${esc(error.message)}</p></div></div>`;
      icons();
    }
  };
  target.addEventListener('click', event => {
    const button = event.target.closest('[data-history-nav]');
    if (!button || button.disabled) return;
    page += button.dataset.historyNav === 'next' ? 1 : -1;
    load();
  });
  load();
}

function showProduct(code) {
  const item=state.data.items?.find(i=>i.code===code);
  if (!item) return;
  const status=stockStatus(item.quantity);
  dialog('Chi tiết sản phẩm',`<div class="product-detail-title"><span class="metric-icon purple">${icon(item.icon)}</span><div><code>${esc(item.code)}</code><h3>${esc(item.name)}</h3></div></div>${detailRows([['Số lượng',`${fmt(item.quantity)} đơn vị`],['Trạng thái',badge(status.text,status.tone)],['Danh mục',esc(item.category)],['Vị trí',esc(item.location)],['Nguồn',state.mode==='MOCK'?demoBadge():badge('API On-Premises','cyan')]])}${has('inventory.edit') ? `<div class="transaction-shortcuts"><button class="button" data-transaction="IMPORT" data-product-code="${esc(item.code)}">${icon('package-plus')}Nhập kho</button><button class="button primary" data-transaction="EXPORT" data-product-code="${esc(item.code)}">${icon('package-minus')}Xuất kho</button></div>${state.mode==='MOCK'?`<form id="stock-edit-form" class="account-form stock-edit-form"><label>Cập nhật số lượng demo<input name="quantity" type="number" required min="0" max="1000000000" step="1" value="${item.quantity}"></label><small class="muted">Chỉ thay dữ liệu mô phỏng; không ghi vào kho On-Premises.</small><p id="stock-edit-error" class="form-error" role="alert"></p><button type="submit" class="button">${icon('save')}Lưu số lượng demo</button></form>`:''}` : ''}<div class="info-box">${icon('shield-check')}<span>Giao dịch LIVE chỉ được xác nhận sau khi TV2 xử lý transaction và trả tồn kho mới. Chế độ MOCK không tạo giao dịch nghiệp vụ.</span></div>`);
  $('#stock-edit-form')?.addEventListener('submit',async event=>{
    event.preventDefault();const form=event.target,button=form.querySelector('[type="submit"]');button.disabled=true;
    try{await authRequest(`/api/inventory/${encodeURIComponent(item.code)}?mode=MOCK`,{method:'PATCH',body:{quantity:Number(form.elements.quantity.value)}});$('#detail-dialog').close();await refresh(true);}
    catch(error){if($('#stock-edit-error'))$('#stock-edit-error').textContent=error.message;}finally{button.disabled=false;}
  });
}

function exportCSV() {
  const items=filterItems(state.data.items,{query:state.query,stock:state.stock,category:state.category,sort:state.sort});
  if (!items.length) { toast('Không có dữ liệu để xuất.',true); return; }
  // Prefix spreadsheet formula characters; quote every field and escape embedded quotes.
  const cell=value=>`"${String(value).replace(/^[=+@\-\t\r\n]/,"'$&").replace(/"/g,'""')}"`;
  const rows=[['Mã sản phẩm','Tên sản phẩm','Số lượng','Danh mục','Nguồn'],...items.map(i=>[i.code,i.name,i.quantity,i.category,state.mode==='MOCK'?'DEMO':'On-Premises'])];
  const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=`minh-phat-ton-kho-${state.mode.toLowerCase()}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  toast(`Đã xuất ${items.length} sản phẩm (${state.mode}).`);
}

function stopFlow() { clearInterval(state.flowTimer); state.flowTimer=null; state.flowStep=-1; }
function showFlowStep(step) {
  state.flowStep=step;
  $$('.flow-step').forEach((el,i)=>el.classList.toggle('active',i===step));
  const caption=$('#flow-caption');
  if (caption) caption.innerHTML=`${icon('play')}<b>Mô phỏng · Bước ${step+1}/6: ${flowSteps[step][0]}</b> ${flowSteps[step][1]} <span class="simulation-only">Không gửi yêu cầu mạng</span>`;
  $('.topology')?.classList.add('flow-running');
  $$('.topology [data-node]').forEach(el=>el.classList.toggle('flow-active',el.dataset.node===['user','cloud','vpn','api','sqlite','cloud'][step]));
  const button=$('[data-action="simulate"]');
  if (button) button.innerHTML=`${icon('square')}Dừng mô phỏng`;
  icons();
}

function simulate() {
  if (state.flowTimer || state.flowStep>=0) { stopFlow(); renderPage(); return; }
  showFlowStep(0);
  state.flowTimer=setInterval(()=>{
    if (state.flowStep>=5) { stopFlow(); renderPage(); toast('Đã hoàn tất mô phỏng luồng dữ liệu. Không có kết nối thật được thực hiện.'); }
    else showFlowStep(state.flowStep+1);
  },1800);
}

async function navigate(page) {
  if (!state.session && !state.publicDemo) return;
  stopFlow();state.page=page || firstPage();
  if (location.hash!==`#${page}`) history.pushState(null,'',`#${page}`);
  setMenu(false);
  window.scrollTo({top:0,behavior:'instant'});
  await refresh();
}

let loadSequence=0;
let monitoringTimer=null;
function stopMonitoringTimer(){if(monitoringTimer){clearInterval(monitoringTimer);monitoringTimer=null;}}
function syncMonitoringTimer(){
  stopMonitoringTimer();
  if(!state.publicDemo&&state.page==='monitoring'&&state.mode==='LIVE'&&!state.loading){
    monitoringTimer=setInterval(()=>{if(!document.hidden)refresh(true,false);},15000);
  }
}
async function refresh(notify=false, verify=true) {
  const sequence=++loadSequence;
  stopMonitoringTimer();
  let verified=state.publicDemo||!verify;
  state.loading=true;state.data=null;state.users=null;state.serverDenied=false;renderPage();
  try {
    if(!state.publicDemo&&verify) {
      const session=await getSession();
      if(sequence!==loadSequence)return;
      state.session=session;
      verified=true;
      if(session.user.mustChangePassword){renderPasswordChange();return;}
      shell();
    }
    if(!canOpen(state.page)){state.loading=false;renderPage();return;}
    const data=await loadDashboard(state.page==='users'?'MOCK':state.mode,{authenticated:!state.publicDemo,page:state.page,from:state.reportFrom,to:state.reportTo});
    if(sequence!==loadSequence)return;
    if(state.page==='users'){
      const result=await authRequest('/api/users');
      if(sequence!==loadSequence)return;
      state.users=result;
    }
    state.data=data;
  }
  catch (error) {
    if(sequence!==loadSequence)return;
    if(error.status===401){endSession();return;}
    if(!verified){renderSessionGate('Không thể xác minh phiên. Vui lòng kiểm tra kết nối.');$('#app').insertAdjacentHTML('beforeend','<button class="button auth-retry" data-action="retry-auth">Kiểm tra lại phiên</button>');return;}
    if(error.status===403){state.loading=false;state.data=null;state.users=null;await checkSession();state.serverDenied=true;renderPage();toast(error.message,true);return;}
    state.data={items:null,health:null,telemetry:null,events:[],errors:[error.message],updatedAt:new Date()};
  }
  state.loading=false;renderPage();
  syncMonitoringTimer();
  if (notify) toast(state.data.errors.length?'Dữ liệu chưa tải đầy đủ. Xem thông báo lỗi.':state.page==='users'?'Đã cập nhật danh sách tài khoản.':`Đã cập nhật ${state.mode==='MOCK'?'dữ liệu demo':'dữ liệu API'}.`,Boolean(state.data.errors.length));
}

function bindView() {
  if (state.page==='inventory') {
    renderInventoryResults();
    $('#inventory-search').addEventListener('input',event=>{state.query=event.target.value;state.pageNumber=1;renderInventoryResults();});
    [['stock-filter','stock'],['category-filter','category'],['sort-select','sort']].forEach(([id,key])=>$('#'+id).addEventListener('change',event=>{state[key]=event.target.value;state.pageNumber=1;renderInventoryResults();}));
  }
  if (state.page==='sales') {
    $('#sales-order-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.target, button = form.querySelector('[type="submit"]'), error = $('#sales-order-error');
      const items = state.data?.items || [];
      const quantity = Number(form.elements.quantity.value), unitPrice = Number(form.elements.unit_price.value);
      if (!Number.isSafeInteger(quantity) || quantity <= 0 || !Number.isSafeInteger(unitPrice) || unitPrice <= 0) { error.textContent = 'Số lượng và đơn giá phải là số nguyên dương.'; return; }
      button.disabled = true;
      try {
        const result = await createSalesOrder({ order_id: form.elements.order_id.value.trim(), customer_name: form.elements.customer_name.value.trim(), occurred_at: new Date(form.elements.occurred_at.value).toISOString(), status: 'CONFIRMED', items: [{ product_code: form.elements.product_code.value, quantity, unit_price: unitPrice }], note: form.elements.note.value.trim() || undefined });
        toast(`Đã tạo đơn ${result.order_id}. Xuất kho không tự động phát sinh.`);
        form.reset();
        form.elements.order_id.value = revenueId('SO');
      } catch (requestError) { error.textContent = requestError.message; }
      finally { button.disabled = false; }
    });
  }
  if (state.page==='revenue') {
    $('#revenue-filter')?.addEventListener('submit', event => {
      event.preventDefault();
      const form = event.target;
      if (!form.elements.from.value || !form.elements.to.value || form.elements.from.value > form.elements.to.value) { toast('Khoảng thời gian không hợp lệ.', true); return; }
      state.reportFrom=form.elements.from.value; state.reportTo=form.elements.to.value; refresh(true);
    });
    $$('.revenue-payment').forEach(button=>button.addEventListener('click',()=>revenuePaymentDialog(button.dataset.orderId,button.dataset.amount,false)));
    $$('.revenue-refund').forEach(button=>button.addEventListener('click',()=>revenuePaymentDialog(button.dataset.orderId,button.dataset.amount,true)));
  }
}

const actions={
  refresh:()=>{stopFlow();refresh(true);},
  collapse:()=>{state.collapsed=!state.collapsed;save('mp-collapsed',String(state.collapsed));$('.sidebar').classList.toggle('collapsed',state.collapsed);$('.workspace').classList.toggle('sidebar-is-collapsed',state.collapsed);const button=$('[data-action="collapse"]');button.setAttribute('aria-label',`${state.collapsed?'Mở rộng':'Thu gọn'} thanh điều hướng`);button.innerHTML=icon(state.collapsed?'panel-left-open':'panel-left-close')+'<span class="nav-text">Thu gọn thanh bên</span>';icons();},
  menu:()=>setMenu(true),
  'close-menu':()=>setMenu(false),
  theme:()=>{state.theme=state.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=state.theme;save('mp-theme',state.theme);$('.theme-button').innerHTML=icon(state.theme==='dark'?'sun':'moon');if ($('#detail-dialog').open && $('#dialog-title').textContent==='Cấu hình hệ thống') settingsDialog();icons();},
  mode:modeDialog,workspace:workspaceDialog,help:helpDialog,settings:settingsDialog,
  profile:()=>dialog('Hồ sơ cá nhân',`<div class="profile-cover"><span class="avatar large">${esc(initials())}</span><h3>${esc(user()?.displayName||'Khách xem demo')}</h3><p>${esc(user()?.username||'Bản giới thiệu công khai')} · ${esc(user()?.roleLabel||'Dữ liệu mô phỏng')}</p></div>${state.publicDemo?'':`${detailRows([['Số quyền được cấp',user().permissions.length],['Phiên đăng nhập','Cookie HttpOnly · Không lưu trong localStorage']])}<button class="button full-width" data-action="change-password">${icon('key-round')}Đổi mật khẩu</button><button class="button full-width logout-profile" data-action="logout">${icon('log-out')}Đăng xuất</button>`}`),
  notifications:()=>dialog('Thông báo hệ thống',`<div class="notification-item">${icon('flask-conical')}<div><h3>${state.mode==='MOCK'?'Bạn đang sử dụng chế độ Demo':'Chế độ LIVE đã được bật'}</h3><p>${state.mode==='MOCK'?'Dữ liệu mẫu chỉ phục vụ trình diễn đồ án.':'Dữ liệu tồn kho được tải từ API cùng nguồn.'}</p></div></div><div class="notification-item">${icon('unplug')}<div><h3>Hạ tầng cần được xác minh</h3><p>Chưa có API giám sát EC2, VPN, S3 và Firewall.</p></div></div>`),
  'close-dialog':()=>$('#detail-dialog').close(),
  'reset-filters':()=>{state.query='';state.stock='all';state.category='all';state.sort='code-asc';state.pageNumber=1;renderPage();},
  'prev-page':()=>{state.pageNumber--;renderInventoryResults();},
  'next-page':()=>{state.pageNumber++;renderInventoryResults();},
  export:()=>{if(has('inventory.view'))exportCSV();},
  'open-import':()=>{if(has('inventory.edit'))transactionDialog('IMPORT');},
  'open-export':()=>{if(has('inventory.edit'))transactionDialog('EXPORT');},
  'open-history':()=>{if(has('inventory.view'))historyDialog();},
  simulate,
  logout:performLogout,
  'retry-logout':performLogout,
  'change-password':()=>{$('#detail-dialog').close();renderPasswordChange();},
  'first-page':()=>navigate(firstPage()),
  'retry-auth':bootstrap,
};

function bindShell() {
  $('#global-search')?.addEventListener('input',event=>{
    if (state.loading) return;
    state.query=event.target.value;state.pageNumber=1;
    if (state.page!=='inventory') navigate('inventory');
    else { $('#inventory-search').value=state.query;renderInventoryResults(); }
  });
}

function syncSidebarAccess() {
  if(!$('#sidebar'))return;
  const open=document.body.classList.contains('menu-open');
  $('#sidebar').inert=window.matchMedia('(max-width: 520px)').matches&&!open;
  $('[data-action="menu"]').setAttribute('aria-expanded',String(open));
}
function setMenu(open) {
  document.body.classList.toggle('menu-open',open);
  syncSidebarAccess();
  if(open) $('.nav-item.active')?.focus();
}
window.matchMedia('(max-width: 520px)').addEventListener('change',syncSidebarAccess);

function authBrand() {
  return `<a class="brand auth-brand" href="#"><span class="brand-mark">${icon('layers-2')}</span><span class="brand-copy"><strong>MINH PHÁT<span class="brand-period">.</span></strong><small>HYBRID CLOUD PLATFORM</small></span></a>`;
}

function renderSessionGate(message='Đang kiểm tra phiên đăng nhập...') {
  $('#detail-dialog').close();
  document.body.classList.remove('menu-open');
  $('#app').innerHTML=`<main id="main" class="auth-gate">${authBrand()}<span class="auth-spinner" aria-hidden="true"></span><p role="status">${esc(message)}</p></main>`;
  icons();
}

function renderLogin(message='',unavailable=false) {
  $('#detail-dialog').close();
  document.title='Đăng nhập · Minh Phát Cloud';
  $('#app').innerHTML=`<main id="main" class="auth-layout"><section class="auth-story">${authBrand()}<div class="auth-story-content"><span class="eyebrow">MỘT NỀN TẢNG. KẾT NỐI TOÀN DIỆN.</span><h1>Hạ tầng kết nối.<br>Dữ liệu được bảo vệ.</h1><p>Không gian vận hành Hybrid Cloud<br>dành cho doanh nghiệp Minh Phát.</p><div class="auth-network"><span>${icon('cloud')}AWS Cloud</span><div class="auth-network-line"></div><span class="auth-network-shield">${icon('shield-check')}</span><div class="auth-network-line"></div><span>${icon('server')}On-Premises</span></div><div class="auth-security-note">${icon('lock-keyhole')}Quyền truy cập riêng cho từng tài khoản</div></div><div class="auth-story-footer">Minh Phát Enterprise <span>Hybrid Cloud Infrastructure</span></div></section><section class="auth-form-panel"><button class="icon-button theme-button auth-theme" data-action="theme" aria-label="Chuyển chế độ sáng tối" title="Chuyển chế độ sáng tối">${icon(state.theme==='dark'?'sun':'moon')}</button><div class="login-box"><div class="login-emblem">${icon('fingerprint')}</div><span class="eyebrow">CHÀO MỪNG TRỞ LẠI</span><h2>Đăng nhập hệ thống</h2><p>Sử dụng tài khoản được quản trị viên cấp cho bạn.</p><form id="login-form" class="account-form"><label for="login-username">Tên đăng nhập</label><div class="auth-input">${icon('user-round')}<input id="login-username" name="username" type="text" required maxlength="40" autocomplete="username" placeholder="Nhập tên đăng nhập" autocapitalize="none" spellcheck="false"></div><label for="login-password">Mật khẩu</label><div class="auth-input">${icon('lock-keyhole')}<input id="login-password" name="password" type="password" required maxlength="128" autocomplete="current-password" placeholder="Nhập mật khẩu"><button type="button" class="icon-button" data-toggle-password="login-password" aria-label="Hiện mật khẩu">${icon('eye')}</button></div><p class="form-error" id="login-error" role="alert">${esc(message)}</p><button type="submit" class="button primary login-submit">Đăng nhập ${icon('arrow-right')}</button></form>${unavailable?'<button class="button full-width" data-action="retry-auth">Kiểm tra lại dịch vụ</button>':''}<div class="login-help">${icon('shield-check')}Chỉ các chức năng được cấp quyền mới hiển thị.</div><p class="login-contact">Cần tài khoản hoặc đặt lại mật khẩu?<br>Liên hệ quản trị viên hệ thống Minh Phát.</p></div><div class="login-footer">© ${new Date().getFullYear()} Minh Phát Enterprise · Kết nối an toàn</div></section></main>`;
  icons();
  $('#login-form').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.target;const button=form.querySelector('[type="submit"]');
    button.disabled=true;button.innerHTML=`${icon('loader-circle','spin')}Đang xác thực...`;icons();$('#login-error').textContent='';
    try{
      state.session=await login(form.elements.username.value.trim(),form.elements.password.value);
      form.elements.password.value='';
      state.query='';state.stock='all';state.category='all';state.sort='code-asc';state.pageNumber=1;state.data=null;state.users=null;
      if(user().mustChangePassword){renderPasswordChange();return;}
      state.page=firstPage();history.replaceState(null,'',`#${state.page}`);state.loading=true;shell();await refresh(false,false);
    }catch(error){if($('#login-error'))$('#login-error').textContent=error.message;}
    finally{if(button.isConnected){button.disabled=false;button.innerHTML=`Đăng nhập ${icon('arrow-right')}`;icons();}}
  });
}

function renderPasswordChange() {
  $('#detail-dialog').close();stopFlow();++loadSequence;state.data=null;state.users=null;
  document.title='Đổi mật khẩu · Minh Phát Cloud';
  $('#app').innerHTML=`<main id="main" class="auth-gate password-change-screen">${authBrand()}<section class="panel password-change-card"><span class="login-emblem">${icon('key-round')}</span><h1>${user()?.mustChangePassword?'Thiết lập mật khẩu của bạn':'Đổi mật khẩu'}</h1><p>${user()?.mustChangePassword?'Để bảo vệ tài khoản, bạn cần đổi mật khẩu tạm thời trước khi sử dụng hệ thống.':'Các phiên đăng nhập khác sẽ được thu hồi sau khi đổi mật khẩu.'}</p><form id="change-password-form" class="account-form"><label>Mật khẩu hiện tại<input name="currentPassword" type="password" required maxlength="128" autocomplete="current-password"></label><label>Mật khẩu mới<input name="newPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password"><small>Từ 12 đến 128 ký tự, khác mật khẩu hiện tại.</small></label><label>Nhập lại mật khẩu mới<input name="confirmPassword" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><p id="change-password-error" class="form-error" role="alert"></p><button type="submit" class="button primary full-width">Lưu mật khẩu mới ${icon('arrow-right')}</button></form><button class="button full-width logout-profile" data-action="logout">Đăng xuất</button></section></main>`;
  icons();
  $('#change-password-form').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.target,error=$('#change-password-error'),button=form.querySelector('[type="submit"]');
    if(form.elements.newPassword.value!==form.elements.confirmPassword.value){error.textContent='Hai mật khẩu mới không khớp.';return;}
    button.disabled=true;
    try{state.session=await changePassword(form.elements.currentPassword.value,form.elements.newPassword.value);state.page=firstPage();history.replaceState(null,'',`#${state.page}`);state.loading=true;shell();await refresh(false,false);toast('Đã đổi mật khẩu. Các phiên cũ đã được thu hồi.');}
    catch(e){if(error.isConnected)error.textContent=e.message;}finally{button.disabled=false;}
  });
}

function endSession(message='Phiên đã hết hạn. Vui lòng đăng nhập lại.') {
  ++loadSequence;stopFlow();clearSession();state.session=null;state.data=null;state.users=null;state.loading=true;
  state.query='';state.stock='all';state.category='all';state.pageNumber=1;
  document.body.classList.remove('menu-open');
  renderLogin(message);
}

async function performLogout() {
  ++loadSequence;stopFlow();state.data=null;state.users=null;
  renderSessionGate('Đang thu hồi phiên đăng nhập...');
  try{await getSession();await logout();state.session=null;history.replaceState(null,'',location.pathname);renderLogin();}
  catch(error){
    if(error.status===401){endSession('Bạn đã đăng xuất.');return;}
    $('#app').innerHTML=`<main id="main" class="auth-gate">${authBrand()}<p role="alert">Chưa thể thu hồi phiên trên máy chủ. Vui lòng kiểm tra mạng và thử lại.</p><button class="button primary" data-action="retry-logout">Thử đăng xuất lại</button></main>`;icons();
  }
}

let checkingSession=false;
async function checkSession() {
  if(state.publicDemo||!state.session||checkingSession)return;
  checkingSession=true;
  const sequence=loadSequence;
  try{
    const old=JSON.stringify(state.session.user),session=await getSession();
    if(sequence!==loadSequence||!state.session)return;
    state.session=session;
    if(session.user.mustChangePassword){renderPasswordChange();return;}
    if(JSON.stringify(session.user)!==old){++loadSequence;state.data=null;state.users=null;state.loading=true;shell();await refresh(false,false);}
  }catch(error){if(sequence!==loadSequence)return;if(error.status===401)endSession();else{state.data=null;state.users=null;renderSessionGate('Không thể xác minh phiên. Vui lòng kiểm tra kết nối.');$('#app').insertAdjacentHTML('beforeend','<button class="button auth-retry" data-action="retry-auth">Kiểm tra lại phiên</button>');}}
  finally{checkingSession=false;}
}

async function bootstrap() {
  ++loadSequence;renderSessionGate();
  try{
    await loadPolicy();
    if(!state.publicDemo){state.session=await getSession();if(user().mustChangePassword){renderPasswordChange();return;}}
    if(!initialPage&&!location.hash)state.page=firstPage();
    else state.page=location.hash.slice(1)||firstPage();
    if(!liveAvailable())state.mode='MOCK';
    state.loading=true;shell();await refresh(false,false);
  }catch(error){clearSession();state.session=null;renderLogin(error.status===401?'':'Dịch vụ đăng nhập chưa sẵn sàng. Vui lòng liên hệ quản trị viên.',error.status!==401);}
}

async function accountSaved(message) {
  await refresh(false);toast(message);
}

async function handleUserAction(action,id) {
  if(!has('users.manage')||state.publicDemo)return;
  const target=state.users?.users?.find(u=>u.id===Number(id));
  const helpers={dialog,icons,saved:accountSaved};
  if(action==='create'){openUserEditor(null,helpers);return;}
  if(!target)return;
  if(action==='edit')openUserEditor(target,helpers);
  if(action==='reset')openPasswordReset(target,helpers);
  if(action==='toggle'){
    dialog(target.active?'Khóa tài khoản':'Mở khóa tài khoản',`<p class="dialog-intro">${target.active?'Khóa tài khoản sẽ thu hồi mọi phiên đang đăng nhập của':'Cho phép đăng nhập trở lại cho'} <b>${esc(target.username)}</b>.</p><p class="form-error" id="lock-user-error" role="alert"></p><div class="form-footer"><button class="button" data-action="close-dialog">Hủy</button><button class="button primary" id="confirm-user-toggle">${target.active?'Khóa tài khoản':'Mở khóa'}</button></div>`);
    $('#confirm-user-toggle').addEventListener('click',async event=>{
      event.target.disabled=true;
      try{await authRequest(`/api/users/${target.id}`,{method:'PATCH',body:{active:!target.active}});$('#detail-dialog').close();await accountSaved('Đã cập nhật trạng thái tài khoản.');}
      catch(error){if($('#lock-user-error'))$('#lock-user-error').textContent=error.message;event.target.disabled=false;}
    });
  }
}

document.addEventListener('click',async event=>{
  const toggle=event.target.closest('[data-toggle-password]');
  if(toggle){const input=$('#'+toggle.dataset.togglePassword);const reveal=input.type==='password';input.type=reveal?'text':'password';toggle.setAttribute('aria-label',reveal?'Ẩn mật khẩu':'Hiện mật khẩu');toggle.innerHTML=icon(reveal?'eye-off':'eye');icons();return;}
  const userAction=event.target.closest('[data-user-action]');
  if(userAction){await handleUserAction(userAction.dataset.userAction,userAction.dataset.userId);return;}
  const element=event.target.closest('[data-action],[data-page],[data-node],[data-product],[data-period],[data-mode],[data-step],[data-transaction]');
  if (!element || element.disabled) return;
  if (element.dataset.action) { actions[element.dataset.action]?.();return; }
  if (element.dataset.page) {event.preventDefault();navigate(element.dataset.page);return;}
  if (state.loading) return;
  if (element.dataset.transaction) { if (has('inventory.edit')) transactionDialog(element.dataset.transaction, element.dataset.productCode); return; }
  if (element.dataset.node&&has('topology.view')) nodeDialog(element.dataset.node);
  if (element.dataset.product&&has('inventory.view')) showProduct(element.dataset.product);
  if (element.dataset.period) {state.period=element.dataset.period;renderPage();}
  if (element.dataset.mode) { const mode=element.dataset.mode;if(mode==='LIVE'&&!liveAvailable())return;$('#detail-dialog').close();state.mode=mode;state.pageNumber=1;state.category='all';state.stock='all';state.query='';if($('#global-search'))$('#global-search').value='';await refresh(true); }
  if (element.dataset.step!==undefined) {stopFlow();showFlowStep(Number(element.dataset.step));}
});
$('#detail-dialog').addEventListener('click',event=>{if(event.target===$('#detail-dialog')){const rect=event.target.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)event.target.close();}});
$('#detail-dialog').addEventListener('close',()=>{$$('input[type="password"]',$('#detail-dialog')).forEach(input=>{input.value='';});});
document.addEventListener('keydown',event=>{
  if(event.key==='/'&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)&&!$('#detail-dialog').open&&$('#global-search')){event.preventDefault();$('#global-search').focus();}
  if(event.key==='Escape'&&document.body.classList.contains('menu-open')){setMenu(false);$('[data-action="menu"]').focus();}
});
window.addEventListener('hashchange',()=>navigate(location.hash.slice(1)));
window.addEventListener('popstate',()=>navigate(location.hash.slice(1)||firstPage()));
window.addEventListener('auth:expired',()=>{if(!state.publicDemo)endSession();});
window.addEventListener('focus',checkSession);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkSession();});
setInterval(()=>{if(!document.hidden)checkSession();},30000);
bootstrap();
