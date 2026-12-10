// Shared page pieces: navigation, the period filter, charts and the Excel export.
import { esc, MONTHS, monthBounds, showNow, errorText } from './utils.js';
import { supabase, entriesBetween, myAgents } from './db.js';
import { approvalPct, errorPct } from './kpi.js';

// ---------------------------------------------------------------- navigation
export function href(path, params) {
  const qs = params ? new URLSearchParams(params).toString() : '';
  return `#${path}${qs ? `?${qs}` : ''}`;
}
export function navigate(path, params) {
  const target = href(path, params);
  if (location.hash === target) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = target;
}
export function reload() { window.dispatchEvent(new HashChangeEvent('hashchange')); }

// Ask before destructive actions (replaces the old data-confirm attribute).
export function confirmAction(message) { return window.confirm(message); }

// ---------------------------------------------------------------- charts
let charts = [];
export function destroyCharts() { charts.forEach(c => c.destroy()); charts = []; }

const baseOptions = () => ({
  plugins: { legend: { labels: { color: '#a9b8d0' } } },
  scales: {
    x: { ticks: { color: '#8292ac' }, grid: { color: '#24344e' } },
    y: { ticks: { color: '#8292ac' }, grid: { color: '#24344e' }, beginAtZero: true },
  },
});

export function callsChart(canvas, labels, calls) {
  if (!window.Chart) return;
  charts.push(new window.Chart(canvas, {
    type: 'line',
    data: { labels, datasets: [{ label: 'Calls', data: calls, borderColor: '#58a6ff', backgroundColor: 'rgba(88,166,255,.12)', fill: true, tension: 0.35 }] },
    options: baseOptions(),
  }));
}
export function qualityChart(canvas, labels, approvals, errors) {
  if (!window.Chart) return;
  charts.push(new window.Chart(canvas, {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Approval %', data: approvals, borderColor: '#42d6a4', tension: 0.35 },
      { label: 'Error %', data: errors, borderColor: '#ff7d8a', tension: 0.35 },
    ] },
    options: baseOptions(),
  }));
}
export function barChart(canvas, labels, values) {
  if (!window.Chart) return;
  charts.push(new window.Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Calls', data: values, backgroundColor: '#42b8d5', borderRadius: 6 }] },
    options: baseOptions(),
  }));
}

// ---------------------------------------------------------------- period filter
export function monthOptions(selected) {
  return MONTHS.slice(1).map((name, i) =>
    `<option value="${i + 1}" ${i + 1 === selected ? 'selected' : ''}>${name}</option>`).join('');
}

export function periodFilterHtml({ period, start, end }, label = 'View period') {
  const y = Number(start.slice(0, 4));
  const m = Number(start.slice(5, 7));
  const opt = (v, text) => `<option value="${v}" ${period === v ? 'selected' : ''}>${text}</option>`;
  return `
  <form class="period-filter" id="period-filter">
    <label>${esc(label)}<select name="period">
      ${opt('day', 'Day')}${opt('week', 'Week')}${opt('month', 'Month')}${opt('custom', 'Custom range')}
    </select></label>
    <label data-show="day week">Date<input type="date" name="date" value="${esc(start)}"></label>
    <label data-show="month">Year<input type="number" name="y" value="${y}" min="2000" max="2100"></label>
    <label data-show="month">Month<select name="m">${monthOptions(m)}</select></label>
    <label data-show="custom">From<input type="date" name="start" value="${esc(start)}"></label>
    <label data-show="custom">To<input type="date" name="end" value="${esc(end)}"></label>
    <button class="button button-secondary">Apply</button>
  </form>`;
}

export function wirePeriodFilter(root, path) {
  const form = root.querySelector('#period-filter');
  const select = form.elements.period;
  const sync = () => form.querySelectorAll('[data-show]').forEach(el => {
    el.hidden = !el.dataset.show.split(' ').includes(select.value);
  });
  select.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', e => {
    e.preventDefault();
    const fd = new FormData(form);
    const p = { period: fd.get('period') };
    if (p.period === 'day' || p.period === 'week') p.date = fd.get('date');
    if (p.period === 'month') { p.y = fd.get('y'); p.m = fd.get('m'); }
    if (p.period === 'custom') { p.start = fd.get('start'); p.end = fd.get('end'); }
    navigate(path, p);
  });
}

export function periodParams({ period, start, end }) {
  return { period, date: start, start, end, y: start.slice(0, 4), m: String(Number(start.slice(5, 7))) };
}

// ---------------------------------------------------------------- Excel export
export async function exportTeam(user, year, month) {
  try {
    if (!window.XLSX) throw new Error('The Excel library did not load. Check your internet connection.');
    let agents;
    if (user.role === 'tl') {
      agents = await myAgents(user.id);
    } else {
      const { data, error } = await supabase.from('profiles').select('id, full_name')
        .eq('role', 'agent').eq('active', true).order('full_name');
      if (error) throw error;
      agents = data;
    }
    const [first, last] = monthBounds(year, month);
    const entries = await entriesBetween(agents.map(a => a.id), first, last);
    const rows = [['Agent', 'Date', 'Total Calls', 'Approvals', 'Errors', 'Approval %', 'Error %']];
    for (const agent of agents) {
      entries.filter(e => e.agent_id === agent.id).forEach(e => rows.push([
        agent.full_name, e.entry_date, e.total_calls, e.approvals, e.errors, approvalPct(e), errorPct(e),
      ]));
    }
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, window.XLSX.utils.aoa_to_sheet(rows), 'Daily Performance');
    window.XLSX.writeFile(wb, `performance_${year}_${String(month).padStart(2, '0')}.xlsx`);
  } catch (err) {
    showNow(errorText(err, 'Could not create the Excel file.'));
  }
}
