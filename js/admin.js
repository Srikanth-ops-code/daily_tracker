// Admin pages: user management, KPI targets and the week-off roster.
import { esc, flash, showNow, errorText, busy, todayISO, fmtDate } from './utils.js';
import { supabase, rpc, getTarget, USERNAME_RE } from './db.js';
import { reload, confirmAction } from './ui.js';

const roleLabel = { agent: 'Agent', tl: 'Team Lead', admin: 'Admin' };

function tlOptions(tls, selected) {
  return tls.map(t => `<option value="${esc(t.id)}" ${t.id === selected ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('');
}
function roleOptions(selected) {
  return Object.entries(roleLabel).map(([v, l]) => `<option value="${v}" ${v === selected ? 'selected' : ''}>${l}</option>`).join('');
}

export async function adminUsers(ctx) {
  const month = todayISO().slice(0, 7);
  const [{ data: users, error }, target] = await Promise.all([
    supabase.from('profiles').select('id, username, full_name, role, tl_id, active').order('role').order('full_name'),
    getTarget(month),
  ]);
  if (error) throw error;
  const byId = Object.fromEntries(users.map(u => [u.id, u]));
  const tls = users.filter(u => u.role === 'tl' && u.active);

  ctx.el.innerHTML = `
  <div class="intro-row"><div><p class="muted">Manage access, reporting structure and monthly performance expectations.</p></div><span class="tag">ADMIN CONTROL</span></div>
  <div class="grid two">
    <div class="panel">
      <div class="panel-head"><div><span class="eyebrow">ACCESS CONTROL</span><h2>Create user</h2></div></div>
      <form id="create-user" class="form-grid">
        <label>Full name<input name="full_name" maxlength="100" required></label>
        <label>Username<input name="username" maxlength="50" pattern="[A-Za-z0-9._\\-]+" title="Letters, numbers, dot, dash and underscore" required></label>
        <label>Temporary password<input type="password" name="password" minlength="8" autocomplete="new-password" required></label>
        <label>Role<select name="role" required>${roleOptions('agent')}</select></label>
        <label class="span-two" data-tl>Assign Team Lead<select name="tl_id"><option value="">Choose Team Lead</option>${tlOptions(tls)}</select></label>
        <div class="span-two"><button class="button">Create account</button></div>
      </form>
      <p class="hint">Usernames can use letters, numbers, dot, dash and underscore. For agents, use their Emp ID so error imports match automatically.</p>
    </div>
    <div class="panel">
      <div class="panel-head"><div><span class="eyebrow">MONTHLY EXPECTATIONS</span><h2>Set KPI targets</h2></div></div>
      <form id="targets" class="form-grid">
        <label>Month<input type="month" name="month" value="${month}" required></label>
        <label>Average calls / day<input type="number" name="avg_calls" min="0" step="1" value="${target.avg_calls}" required></label>
        <label>Approval target (%)<input type="number" name="approval_pct" min="0" max="100" step="0.01" value="${target.approval_pct}" required></label>
        <label>Error ceiling (%)<input type="number" name="error_pct" min="0" max="100" step="0.01" value="${target.error_pct}" required></label>
        <div class="span-two"><button class="button button-secondary">Save targets</button></div>
      </form>
      <p class="hint">Default targets: 170 average calls, 45% approvals, maximum 0.5% errors.</p>
    </div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">USER DIRECTORY & ADMIN CONTROL</span><h2>Accounts <span class="count">${users.length}</span></h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Team Lead</th><th>Status</th><th>Account controls</th></tr></thead><tbody>
    ${users.map(u => `<tr>
      <td><strong>${esc(u.full_name)}</strong></td><td>${esc(u.username)}</td>
      <td><span class="role-pill ${esc(u.role)}">${esc(u.role.toUpperCase())}</span></td>
      <td>${u.role === 'agent' && byId[u.tl_id] ? esc(byId[u.tl_id].full_name) : '—'}</td>
      <td><span class="status ${u.active ? 'active' : 'inactive'}">${u.active ? 'Active' : 'Inactive'}</span></td>
      <td>${u.id === ctx.user.id ? '<span class="muted">Current admin</span>' : `
        <details class="admin-account-tools"><summary class="text-button">Edit / Reset password</summary>
          <form class="admin-edit-form" data-edit="${esc(u.id)}">
            <label>Full name<input name="full_name" value="${esc(u.full_name)}" maxlength="100" required></label>
            <label>Username<input name="username" value="${esc(u.username)}" maxlength="50" required></label>
            <label>Role<select name="role" required>${roleOptions(u.role)}</select></label>
            <label data-tl>Team Lead<select name="tl_id"><option value="">Select TL</option>${tlOptions(tls, u.tl_id)}</select></label>
            <button class="button button-secondary">Save account details</button>
          </form>
          <form class="admin-edit-form" data-reset="${esc(u.id)}" data-name="${esc(u.full_name)}">
            <label>New password<input type="password" name="new_password" minlength="8" autocomplete="new-password" required placeholder="At least 8 characters"></label>
            <button class="button">Reset password</button>
          </form>
          <form data-toggle="${esc(u.id)}"><button class="text-button">${u.active ? 'Deactivate' : 'Activate'} account</button></form>
        </details>`}</td>
    </tr>`).join('')}
    </tbody></table></div>
  </div>`;

  // Show the Team Lead picker only for agents.
  ctx.el.querySelectorAll('form').forEach(form => {
    const role = form.elements.role, tl = form.querySelector('[data-tl]');
    if (!role || !tl) return;
    const sync = () => { tl.style.display = role.value === 'agent' ? 'block' : 'none'; };
    role.addEventListener('change', sync); sync();
  });

  const run = async (form, action, okMessage) => busy(form, async () => {
    try {
      await action();
      flash(okMessage, 'success');
      reload();
    } catch (err) { showNow(errorText(err)); }
  });

  const create = ctx.el.querySelector('#create-user');
  create.addEventListener('submit', e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(create));
    if (!USERNAME_RE.test(f.username.trim())) { showNow('Username may only use letters, numbers, dot, dash and underscore.'); return; }
    if (f.role === 'agent' && !f.tl_id) { showNow('Select a valid Team Lead for the agent.'); return; }
    run(create, () => rpc('admin_create_user', {
      p_username: f.username.trim(), p_full_name: f.full_name.trim(), p_password: f.password,
      p_role: f.role, p_tl_id: f.role === 'agent' ? f.tl_id : null,
    }), 'User created successfully.');
  });

  const targets = ctx.el.querySelector('#targets');
  targets.elements.month.addEventListener('change', async () => {
    try {
      const t = await getTarget(targets.elements.month.value);
      targets.elements.avg_calls.value = t.avg_calls;
      targets.elements.approval_pct.value = t.approval_pct;
      targets.elements.error_pct.value = t.error_pct;
    } catch { /* keep current values */ }
  });
  targets.addEventListener('submit', e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(targets));
    run(targets, () => rpc('admin_save_target', {
      p_month: f.month, p_avg_calls: Number(f.avg_calls), p_approval_pct: Number(f.approval_pct), p_error_pct: Number(f.error_pct),
    }), 'Monthly targets saved.');
  });

  ctx.el.querySelectorAll('form[data-edit]').forEach(form => form.addEventListener('submit', e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    run(form, () => rpc('admin_update_user', {
      p_id: form.dataset.edit, p_username: f.username.trim(), p_full_name: f.full_name.trim(),
      p_role: f.role, p_tl_id: f.role === 'agent' ? (f.tl_id || null) : null,
    }), 'User details updated.');
  }));

  ctx.el.querySelectorAll('form[data-reset]').forEach(form => form.addEventListener('submit', e => {
    e.preventDefault();
    run(form, () => rpc('admin_reset_password', { p_id: form.dataset.reset, p_password: form.elements.new_password.value }),
      `Password reset for ${form.dataset.name}. Share the new password securely.`);
  }));

  ctx.el.querySelectorAll('form[data-toggle]').forEach(form => form.addEventListener('submit', e => {
    e.preventDefault();
    if (!confirmAction("Change this user's active status?")) return;
    run(form, () => rpc('admin_toggle_user', { p_id: form.dataset.toggle }), 'User status updated.');
  }));
}

export async function adminRoster(ctx) {
  const [{ data: agents, error: e1 }, { data: roster, error: e2 }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, active').eq('role', 'agent').order('full_name'),
    supabase.from('roster').select('id, agent_id, off_date').order('off_date', { ascending: false }).order('id', { ascending: false }).limit(100),
  ]);
  if (e1) throw e1;
  if (e2) throw e2;
  const names = Object.fromEntries(agents.map(a => [a.id, a.full_name]));

  ctx.el.innerHTML = `
  <p class="muted">Add an agent's scheduled week-off dates. These dates are excluded from the monthly catch-up calculation.</p>
  <div class="panel narrow">
    <div class="panel-head"><div><span class="eyebrow">ROSTER MANAGEMENT</span><h2>Add week-off</h2></div></div>
    <form id="add-off" class="form-grid">
      <label class="span-two">Agent<select name="agent_id" required><option value="">Select agent</option>
        ${agents.filter(a => a.active).map(a => `<option value="${esc(a.id)}">${esc(a.full_name)}</option>`).join('')}</select></label>
      <label class="span-two">Week-off date<input type="date" name="off_date" required></label>
      <div class="span-two"><button class="button">Save week-off</button></div>
    </form>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">SCHEDULE</span><h2>Recent week-offs</h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Agent</th><th>Date</th><th>Action</th></tr></thead><tbody>
    ${roster.length ? roster.map(r => `<tr><td>${esc(names[r.agent_id] || '—')}</td><td>${fmtDate(r.off_date)}</td>
      <td><button class="text-button" data-remove="${r.id}">Remove</button></td></tr>`).join('')
      : '<tr><td colspan="3" class="empty">No week-off dates added yet.</td></tr>'}
    </tbody></table></div>
  </div>`;

  const form = ctx.el.querySelector('#add-off');
  form.addEventListener('submit', e => {
    e.preventDefault();
    busy(form, async () => {
      try {
        await rpc('admin_add_roster', { p_agent: form.elements.agent_id.value, p_date: form.elements.off_date.value });
        flash('Week-off date saved.'); reload();
      } catch (err) { showNow(errorText(err, 'Please select a valid agent and date.')); }
    });
  });
  ctx.el.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirmAction('Remove this week-off?')) return;
    try {
      await rpc('admin_delete_roster', { p_id: Number(btn.dataset.remove) });
      flash('Week-off removed.'); reload();
    } catch (err) { showNow(errorText(err)); }
  }));
}
