// Small shared helpers: HTML escaping, dates, number formatting, flash messages.

export const MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// ---------------------------------------------------------------- dates
// All dates are handled as 'YYYY-MM-DD' strings in the user's local time.
const pad = n => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function todayISO() { return toISO(new Date()); }

export function isValidISO(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}
export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}
export function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }
export function monthBounds(y, m) {
  return [`${y}-${pad(m)}-01`, `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`];
}
export function monthKey(iso) { return iso.slice(0, 7); }

// '05 Mar 2026'
export function fmtDate(iso) {
  const d = parseISO(iso);
  return `${pad(d.getDate())} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
// '05 Mar'
export function fmtShort(iso) {
  const d = parseISO(iso);
  return `${pad(d.getDate())} ${SHORT_MONTHS[d.getMonth()]}`;
}
// '05-03-2026'
export function fmtDMY(iso) {
  const [y, m, d] = iso.split('-');
  return `${d}-${m}-${y}`;
}
export function weekdayName(iso) { return WEEKDAYS[parseISO(iso).getDay()]; }
export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MONTHS[m]} ${y}`;
}
export function nowLabel() {
  const d = new Date();
  return `${WEEKDAYS[d.getDay()]}, ${pad(d.getDate())} ${MONTHS[d.getMonth() + 1]} ${d.getFullYear()}`;
}
export function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${fmtDate(toISO(d))} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------------------------------------------------------------- numbers
export function round(value, digits) {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}
export function fmtInt(n) { return Number(n || 0).toLocaleString('en-US'); }

// ---------------------------------------------------------------- flash messages
let pending = [];
export function flash(message, category = 'success') {
  pending.push({ message, category });
}
export function takeFlashes() {
  const out = pending;
  pending = [];
  return out;
}
export function flashHtml(items) {
  return items.map(f => `<div class="flash ${esc(f.category)}">${esc(f.message)}</div>`).join('');
}

// Show a message immediately at the top of the page.
export function showNow(message, category = 'danger') {
  const box = document.getElementById('flash-box');
  if (!box) return;
  box.innerHTML = flashHtml([{ message, category }]);
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// Turn a Supabase error into a friendly sentence.
export function errorText(error, fallback = 'Something went wrong. Please try again.') {
  if (!error) return fallback;
  const msg = error.message || String(error);
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Could not reach the server. Check your internet connection.';
  return msg || fallback;
}

// Disable a form's submit button while an async action runs.
export async function busy(form, fn) {
  const btns = form.querySelectorAll('button');
  btns.forEach(b => { b.disabled = true; });
  try { return await fn(); } finally { btns.forEach(b => { b.disabled = false; }); }
}
