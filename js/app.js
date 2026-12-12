// App start-up, sign-in, page layout and routing.
import { esc, flash, takeFlashes, flashHtml, nowLabel, showNow, errorText, busy, todayISO } from './utils.js';
import { supabase, isConfigured, loginEmail, USERNAME_RE } from './db.js';
import { href, destroyCharts, exportTeam, reload } from './ui.js';
import { adminUsers, adminRoster } from './admin.js';
import { agentDashboard, agentCalendar, agentRoster, agentErrors } from './agent.js';
import { tlTeam, tlAgent, tlErrors } from './tl.js';
import { agentGame, agentMusic } from './embeds.js';

const root = document.getElementById('app');
let currentUser = null;

const routes = [
  { path: '/admin/users',  roles: ['admin'], heading: 'Administration',             page: adminUsers },
  { path: '/admin/roster', roles: ['admin'], heading: 'Week-off roster',            page: adminRoster },
  { path: '/agent',        roles: ['agent'], heading: 'My Performance Overview',    page: agentDashboard },
  { path: '/agent/calendar', roles: ['agent'], heading: 'Daily performance calendar', page: agentCalendar },
  { path: '/agent/roster', roles: ['agent'], heading: 'My week-offs & leave',       page: agentRoster },
  { path: '/agent/errors', roles: ['agent'], heading: 'My Error Management',        page: agentErrors },
  { path: '/agent/game',   roles: ['agent'], heading: 'Firing Fish',                page: agentGame },
  { path: '/agent/music',  roles: ['agent'], heading: 'Music',                      page: agentMusic },
  { path: '/tl/team',      roles: ['tl'],    heading: 'Team performance',           page: tlTeam },
  { path: /^\/tl\/agent\/([0-9a-f-]{36})$/, roles: ['tl'], heading: 'Agent performance', page: tlAgent },
  { path: '/tl/errors',    roles: ['tl'],    heading: 'Error Management Database',  page: tlErrors },
];
const HOME = { admin: '/admin/users', tl: '/tl/team', agent: '/agent' };


const NAV = {
  admin: [['/admin/users', '◫', 'User management'], ['/admin/roster', '▦', 'Week-off roster']],
  tl: [['/tl/team', '▥', 'Team overview'], ['/tl/errors', '▤', 'Upload Error Spreadsheet'], ['export', '⇩', 'Export Excel']],
  agent: [['/agent', '▥', 'My dashboard'], ['/agent/calendar', '▦', 'Daily calendar'], ['/agent/roster', '◷', 'My week-offs'], ['/agent/errors', '▤', 'Error Management'],
    ['/agent/game', '🎮', 'Play Firing Fish'],
    ['/agent/music', '🎵', 'Listen to Music']],
};

// Change the address and render once (hashchange does not fire for the same hash).
function go(hash) {
  if (location.hash === hash) router(); else location.hash = hash;
}

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path, params: new URLSearchParams(query) };
}

// ---------------------------------------------------------------- layout
function shellHtml(user, heading, path) {
  const nav = NAV[user.role].map(([to, icon, label]) => {
    if (to === 'export') return `<button type="button" class="nav-link" id="nav-export">${icon} &nbsp; ${label}</button>`;
    if (to.startsWith('https://')) return `<a href="${esc(to)}" target="_blank" rel="noopener noreferrer">${icon} &nbsp; ${label}</a>`;
    return `<a href="${href(to)}" class="${path === to ? 'active' : ''}">${icon} &nbsp; ${label}</a>`;
  }).join('');
  return `
  <div class="app-shell">
    <aside class="sidebar">
      <div class="brand"><span class="brand-mark">DP</span><div><strong>Daily Tracker</strong><small>Performance workspace</small></div></div>
      <div class="profile"><div class="avatar">${esc(user.full_name.slice(0, 1).toUpperCase())}</div><div><strong>${esc(user.full_name)}</strong><small>${esc(user.role.toUpperCase())}</small></div></div>
      <nav>${nav}</nav>
      <div class="sidebar-bottom">
        ${user.role !== 'agent' ? `
        <form id="change-password" class="password-form">
          <label>Change password</label><input type="password" name="new_password" minlength="8" autocomplete="new-password" placeholder="New password" required>
          <button class="button button-ghost full">Update password</button>
        </form>` : ''}
        <button class="button button-ghost full" id="sign-out">↪ Sign out</button>
      </div>
    </aside>
    <main class="main-area">
      <header class="topbar">
        <div><span class="eyebrow">OPERATIONS / PERFORMANCE</span><h1>${esc(heading)}</h1></div>
        <div class="topbar-actions">
          ${user.role === 'agent' ? `
          <details class="calendar-dropdown"><summary class="button button-secondary">▦ Calendar</summary>
            <div class="calendar-dropdown-menu"><a href="${href('/agent/calendar')}">Open Daily Calendar</a><a href="${href('/agent/calendar', { add: 1 })}">Add Daily Entry</a></div>
          </details>
          <a href="${href('/agent/calendar', { add: 1 })}" class="button">+ Add Entry</a>` : ''}
          <div class="top-date">${nowLabel()}</div>
        </div>
      </header>
      <section class="content"><div id="flash-box"></div><div id="page"><div class="loading">Loading…</div></div></section>
    </main>
  </div>`;
}

function wireShell(user) {
  root.querySelector('#sign-out').addEventListener('click', async () => {
    await supabase.auth.signOut();
    currentUser = null;
    flash('You have been logged out.');
    go('#/login');
  });
  const exp = root.querySelector('#nav-export');
  if (exp) exp.addEventListener('click', () => {
    const t = todayISO();
    exportTeam(user, Number(t.slice(0, 4)), Number(t.slice(5, 7)));
  });
  const pw = root.querySelector('#change-password');
  if (pw) pw.addEventListener('submit', e => {
    e.preventDefault();
    busy(pw, async () => {
      const { error } = await supabase.auth.updateUser({ password: pw.elements.new_password.value });
      if (error) showNow(errorText(error)); else { pw.reset(); showNow('Password updated.', 'success'); }
    });
  });
}

// ---------------------------------------------------------------- sign-in pages
function loginPage() {
  root.innerHTML = `
  <main class="main-area main-login"><section class="content"><div class="login-wrap"><div class="login-card">
    <div class="brand-mark large">DP</div>
    <span class="eyebrow">OPERATIONS PERFORMANCE SUITE</span>
    <h1>Welcome back.</h1><p class="muted">Sign in to access your performance workspace.</p>
    <div id="flash-box">${flashHtml(takeFlashes())}</div>
    <form id="login-form" class="stack-form">
      <label>Username<input name="username" autocomplete="username" required autofocus></label>
      <label>Password<input type="password" name="password" autocomplete="current-password" required></label>
      <button class="button full">Sign in <span>→</span></button>
    </form>
    <div class="login-note"><a href="#/forgot">Forgot password?</a><br>If you need access, contact your administrator for your login credentials.</div>
  </div></div></section></main>`;

  const form = root.querySelector('#login-form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const username = form.elements.username.value.trim();
    const password = form.elements.password.value;
    busy(form, async () => {
      if (!USERNAME_RE.test(username)) { showNow('Incorrect username or password.'); return; }
      const { error } = await supabase.auth.signInWithPassword({ email: loginEmail(username), password });
      if (error) {
        showNow(error.message);
        return;
      }
      currentUser = null;
      go('#/');
    });
  });
}

function forgotPage() {
  root.innerHTML = `
  <main class="main-area main-login"><section class="content"><div class="login-wrap"><div class="login-card">
    <div class="brand-mark large">DP</div>
    <span class="eyebrow">ACCOUNT HELP</span>
    <h1>Forgot password?</h1>
    <p class="muted">Ask your administrator to reset it. They can set a new password for you from the User management page, then share it with you securely.</p>
    <div class="login-note"><a href="#/login">← Back to sign in</a></div>
  </div></div></section></main>`;
}

function setupPage() {
  root.innerHTML = `<div class="setup-warning"><h2>Almost there</h2>
    <p>Open <code>js/config.js</code> and paste your Supabase <b>Project URL</b> and <b>anon / publishable key</b>.
    Then reload this page. The README file explains every step.</p></div>`;
}

// ---------------------------------------------------------------- session
async function loadUser() {
  if (currentUser) return currentUser;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data: profile, error } = await supabase.from('profiles')
    .select('id, username, full_name, role, active').eq('id', session.user.id).maybeSingle();
  if (error) throw error;
  if (!profile || !profile.active) {
    await supabase.auth.signOut();
    flash('Your account is not active. Please contact your administrator.', 'danger');
    return null;
  }
  currentUser = profile;
  return profile;
}

// ---------------------------------------------------------------- router
let renderToken = 0;
async function router() {
  const token = ++renderToken;
  destroyCharts();
  if (!isConfigured) { setupPage(); return; }
  const { path, params } = parseHash();

  let user;
  try { user = await loadUser(); } catch (err) {
    root.innerHTML = `<div class="setup-warning">${esc(errorText(err))}</div>`;
    return;
  }
  if (token !== renderToken) return;

  if (!user) {
    if (path === '/forgot') forgotPage(); else loginPage();
    return;
  }

  let route = null, id = null;
  for (const r of routes) {
    if (typeof r.path === 'string' ? r.path === path : r.path.test(path)) {
      route = r;
      if (typeof r.path !== 'string') id = path.match(r.path)[1];
      break;
    }
  }
  if (!route || !route.roles.includes(user.role)) {
    location.replace(`#${HOME[user.role]}`);
    return;
  }

  root.innerHTML = shellHtml(user, route.heading, path);
  wireShell(user);
  root.querySelector('#flash-box').innerHTML = flashHtml(takeFlashes());
  const el = root.querySelector('#page');
  try {
    await route.page({ user, params, id, el, rerender: reload });
  } catch (err) {
    if (token !== renderToken) return;
    el.innerHTML = `<div class="panel"><div class="empty">${esc(errorText(err, 'Could not load this page.'))}</div></div>`;
  }
}

window.addEventListener('hashchange', router);
if (supabase) {
  supabase.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT') currentUser = null;
  });
}
router();
