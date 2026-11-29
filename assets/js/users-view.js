import { authRequest } from './auth-service.js';
import { permissionDefinitions, roleTemplates } from './permissions.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;

export function usersView(data, currentId) {
  const users=data?.users||[];
  return `<div class="inventory-summary user-summary"><article class="stat-card"><span class="metric-icon purple">${icon('users-round')}</span><p class="stat-label">Tổng tài khoản</p><div class="stat-value">${users.length}</div><small>Được lưu trong cơ sở dữ liệu tài khoản</small></article><article class="stat-card"><span class="metric-icon green">${icon('user-check')}</span><p class="stat-label">Đang hoạt động</p><div class="stat-value">${users.filter(u=>u.active).length}</div><small>Tài khoản có thể đăng nhập</small></article><article class="stat-card"><span class="metric-icon amber">${icon('user-round-x')}</span><p class="stat-label">Đã khóa</p><div class="stat-value">${users.filter(u=>!u.active).length}</div><small>Các phiên cũ đã được thu hồi</small></article><article class="stat-card"><span class="metric-icon cyan">${icon('shield-check')}</span><p class="stat-label">Có quyền quản trị</p><div class="stat-value">${users.filter(u=>u.active&&u.permissions.includes('users.manage')).length}</div><small>Luôn giữ ít nhất một quản trị viên</small></article></div>
    <section class="panel accounts-panel"><div class="panel-header"><div><h2>Danh sách tài khoản</h2><p>Vai trò là mẫu ban đầu. Quyền riêng của tài khoản quyết định truy cập.</p></div><button class="button primary" data-user-action="create">${icon('user-plus')}Tạo tài khoản</button></div><div class="table-wrap"><table><thead><tr><th>Tài khoản</th><th>Vai trò</th><th>Quyền đã cấp</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>${users.map(u=>`<tr><td><div class="account-name"><span class="avatar">${esc(u.displayName.slice(0,2).toLocaleUpperCase('vi'))}</span><div><b>${esc(u.displayName)}${u.id===currentId?' <span class="self-label">Bạn</span>':''}</b><small>${esc(u.username)}</small></div></div></td><td><span class="badge purple">${esc(u.roleLabel)}</span></td><td><div class="permission-tags">${u.permissions.length?u.permissions.map(p=>`<span title="${esc(p)}">${esc(permissionDefinitions.find(d=>d.code===p)?.label||p)}</span>`).join(''):'<span>Chưa có quyền</span>'}</div></td><td><span class="badge ${u.active?'green':'amber'}"><span class="status-dot"></span>${u.active?'Hoạt động':'Đã khóa'}</span>${u.mustChangePassword?'<small class="password-pending">Cần đổi mật khẩu</small>':''}</td><td><div class="account-actions"><button class="button" data-user-action="edit" data-user-id="${u.id}" aria-label="Phân quyền ${esc(u.username)}">${icon('sliders-horizontal')}Phân quyền</button><button class="icon-button" data-user-action="toggle" data-user-id="${u.id}" aria-label="${u.active?'Khóa':'Mở khóa'} ${esc(u.username)}" title="${u.active?'Khóa':'Mở khóa'} tài khoản">${icon(u.active?'lock-keyhole':'lock-keyhole-open')}</button><button class="icon-button" data-user-action="reset" data-user-id="${u.id}" aria-label="Đặt lại mật khẩu ${esc(u.username)}" title="Đặt lại mật khẩu">${icon('key-round')}</button></div></td></tr>`).join('')}</tbody></table></div></section>
    <div class="info-box">${icon('shield-check')}<span>Mọi yêu cầu quản trị được kiểm tra quyền tại server. Thay đổi quyền có hiệu lực với yêu cầu API tiếp theo; khóa tài khoản hoặc đặt lại mật khẩu sẽ thu hồi toàn bộ phiên đang đăng nhập.</span></div>`;
}

function permissionFields(grants) {
  return `<fieldset class="permission-fieldset"><legend>Quyền truy cập riêng của tài khoản</legend><p>Không đánh dấu nghĩa là không được cấp quyền.</p><div class="permission-checkboxes">${permissionDefinitions.map(p=>`<label><input type="checkbox" name="permissions" value="${p.code}" ${grants.includes(p.code)?'checked':''}><span><b>${esc(p.label)}</b><code>${p.code}</code></span></label>`).join('')}</div></fieldset>`;
}

export function openUserEditor(user, { dialog, icons, saved }) {
  const creating=!user;
  const values=user||{role:'custom',permissions:[],displayName:'',username:''};
  dialog(creating?'Tạo tài khoản':'Phân quyền tài khoản',`<form id="user-editor" class="account-form"><div class="form-grid"><label>Tên hiển thị<input name="displayName" required maxlength="100" value="${esc(values.displayName)}" autocomplete="off"></label><label>Tên đăng nhập<input name="username" required pattern="[a-zA-Z0-9_.\-]{3,40}" minlength="3" maxlength="40" value="${esc(values.username)}" ${creating?'':'disabled'} autocomplete="off"></label></div>${creating?'<label>Mật khẩu tạm thời<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"><small>Từ 12 đến 128 ký tự; người dùng phải đổi khi đăng nhập lần đầu.</small></label>':''}<div class="role-template-row"><label>Vai trò<select name="role">${roleTemplates.map(r=>`<option value="${r.id}" ${values.role===r.id?'selected':''}>${esc(r.label)}</option>`).join('')}</select></label><button type="button" class="button" id="apply-role-template">${icon('copy-check')}Áp dụng mẫu quyền</button></div>${permissionFields(values.permissions)}<p class="form-error" id="user-editor-error" role="alert"></p><div class="form-footer"><button type="button" class="button" data-action="close-dialog">Hủy</button><button class="button primary" type="submit">${icon('save')}${creating?'Tạo tài khoản':'Lưu quyền truy cập'}</button></div></form>`,true);
  const form=document.querySelector('#user-editor');
  const checkboxes=()=>[...form.querySelectorAll('[name="permissions"]')];
  form.querySelector('#apply-role-template').addEventListener('click',()=>{
    const role=roleTemplates.find(r=>r.id===form.elements.role.value);
    checkboxes().forEach(input=>{input.checked=role.permissions.includes(input.value);});
  });
  // Selecting a role changes the label only; the explicit button applies grants.
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('[type="submit"]');button.disabled=true;
    const payload={displayName:form.elements.displayName.value.trim(),role:form.elements.role.value,permissions:checkboxes().filter(i=>i.checked).map(i=>i.value)};
    if(creating){payload.username=form.elements.username.value.trim();payload.password=form.elements.password.value;}
    try {
      await authRequest(creating?'/api/users':`/api/users/${user.id}`,{method:creating?'POST':'PATCH',body:payload});
      document.querySelector('#detail-dialog').close();
      await saved(creating?'Đã tạo tài khoản. Người dùng cần đổi mật khẩu ở lần đăng nhập đầu.':'Đã cập nhật quyền tài khoản.');
    } catch(error){document.querySelector('#user-editor-error').textContent=error.message;}
    finally{button.disabled=false;}
  });
  icons();
}

export function openPasswordReset(user, { dialog, saved }) {
  dialog('Đặt lại mật khẩu',`<form id="reset-user-password" class="account-form"><p class="dialog-intro">Đặt mật khẩu tạm thời cho <b>${esc(user.username)}</b>. Thao tác này thu hồi tất cả phiên cũ và bắt buộc đổi mật khẩu khi đăng nhập.</p><label>Mật khẩu tạm thời<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><label>Nhập lại mật khẩu<input name="confirm" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><p id="reset-user-error" class="form-error" role="alert"></p><div class="form-footer"><button type="button" class="button" data-action="close-dialog">Hủy</button><button class="button primary" type="submit">Đặt lại và thu hồi phiên</button></div></form>`);
  document.querySelector('#reset-user-password').addEventListener('submit',async event=>{
    event.preventDefault();const form=event.target;const error=document.querySelector('#reset-user-error');
    if(form.elements.password.value!==form.elements.confirm.value){error.textContent='Hai mật khẩu không khớp.';return;}
    const button=form.querySelector('[type="submit"]');button.disabled=true;
    try{await authRequest(`/api/users/${user.id}/reset-password`,{method:'POST',body:{password:form.elements.password.value}});document.querySelector('#detail-dialog').close();await saved('Đã đặt lại mật khẩu và thu hồi mọi phiên cũ.');}
    catch(e){error.textContent=e.message;}finally{button.disabled=false;}
  });
}
