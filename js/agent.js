// Agent pages: dashboard, daily calendar, week-offs and error records.
import {
  esc, flash, showNow, errorText, busy, todayISO, fmtDate, fmtDMY, fmtInt, weekdayName,
  monthBounds, monthLabel, MONTHS, daysInMonth, parseISO,
} from './utils.js';
import { supabase, rpc, getTarget, entriesBetween, rosterBetween, selectAll } from './db.js';
import { selectedPeriod, agentKpis, approvalPct, errorPct } from './kpi.js';
import {
  href, navigate, reload, confirmAction, periodFilterHtml, wirePeriodFilter, callsChart, qualityChart, monthOptions,
} from './ui.js';

export async function agentDashboard(ctx) {
  const range = selectedPeriod(ctx.params);
  const [entries, roster, target] = await Promise.all([
    entriesBetween([ctx.user.id], range.start, range.end),
    rosterBetween([ctx.user.id], range.start, range.end),
    getTarget(range.start.slice(0, 7)),
  ]);
  const k = agentKpis(entries, roster, target);
  const y = range.start.slice(0, 4), m = String(Number(range.start.slice(5, 7)));

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">Performance from ${fmtDate(range.start)} to ${fmtDate(range.end)}.</p>
    ${periodFilterHtml(range)}
  </div>
  <div class="kpi-grid">
    <div class="kpi-card"><span>Total calls</span><strong>${fmtInt(k.total_calls)}</strong><small>Selected-period total</small></div>
    <div class="kpi-card"><span>Average calls</span><strong>${k.avg_calls}</strong><small>${k.working_days} working days</small></div>
    <div class="kpi-card"><span>Average approvals / working day</span><strong>${k.avg_approvals}</strong><small>Selected-period average</small></div>
    <div class="kpi-card"><span>Approval rate</span><strong>${k.appr_pct}<i>%</i></strong><small>Target: ${k.target.approval_pct}%</small></div>
    <div class="kpi-card"><span>Error rate</span><strong>${k.err_pct}<i>%</i></strong><small>Ceiling: ${k.target.error_pct}%</small></div>
  </div>
  <div class="grid two">
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">DAILY TREND</span><h2>Calls completed</h2></div><span class="tag">${k.days_done} entries</span></div><canvas id="callsChart" height="150"></canvas></div>
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">QUALITY TREND</span><h2>Approval & error rate</h2></div></div><canvas id="qualityChart" height="150"></canvas></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">RECENT ACTIVITY</span><h2>Daily entries</h2></div><a class="button button-secondary" href="${href('/agent/calendar', { y, m })}">Open calendar →</a></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Calls</th><th>Approvals</th><th>Errors</th><th>Approval %</th><th>Error %</th></tr></thead><tbody>
    ${k.entries.length ? [...k.entries].reverse().map(e => `<tr><td>${fmtDate(e.entry_date)}</td><td>${e.total_calls}</td><td>${e.approvals}</td><td>${e.errors}</td><td>${approvalPct(e)}%</td><td>${errorPct(e)}%</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">No entries for this period. Add your first daily entry from the calendar.</td></tr>'}
    </tbody></table></div>
  </div>`;

  wirePeriodFilter(ctx.el, '/agent');
  callsChart(ctx.el.querySelector('#callsChart'), k.chart.labels, k.chart.calls);
  qualityChart(ctx.el.querySelector('#qualityChart'), k.chart.labels, k.chart.approval_pct, k.chart.error_pct);
}

function parseMonth(params) {
  const today = todayISO();
  const y = Number(params.get('y') ?? today.slice(0, 4));
  const m = Number(params.get('m') ?? today.slice(5, 7));
  if (!Number.isInteger(y) || !Number.isInteger(m) || y < 2000 || y > 2100 || m < 1 || m > 12) {
    return [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  }
  return [y, m];
}

export async function agentCalendar(ctx) {
  const [y, m] = parseMonth(ctx.params);
  const [first, last] = monthBounds(y, m);
  const [entries, roster] = await Promise.all([
    entriesBetween([ctx.user.id], first, last),
    rosterBetween([ctx.user.id], first, last),
  ]);
  const today = todayISO();
  const byDate = Object.fromEntries(entries.map(e => [e.entry_date, e]));
  const offs = Object.fromEntries(roster.map(r => [r.off_date, r.roster_type]));
  const iso = d => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const lead = (parseISO(first).getDay() + 6) % 7; // blanks before day 1 (Monday first)
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<div class="day blank"></div>';
  for (let d = 1; d <= daysInMonth(y, m); d++) {
    const date = iso(d), e = byDate[date], off = offs[date];
    const cls = ['day', e && 'has-entry', off && 'week-off', date === today && 'today'].filter(Boolean).join(' ');
    const note = e ? `<small>${e.total_calls} calls</small>` : off ? `<small>${off === 'weekoff' ? 'Week-off' : 'Leave'}</small>` : '';
    cells += `<button type="button" class="${cls}" data-date="${date}"><span>${d}</span>${note}</button>`;
  }
  const prev = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  const next = m === 12 ? { y: y + 1, m: 1 } : { y, m: m + 1 };

  ctx.el.innerHTML = `
  <div class="intro-row"><p class="muted">Select a date to add or update your daily numbers. Green dates have saved entries; muted dates are week-offs or leave days.</p>
    <form class="month-filter" id="month-filter"><input type="number" name="y" value="${y}" min="2000" max="2100"><select name="m">${monthOptions(m)}</select><button class="button button-secondary">Go</button></form></div>
  <div class="grid calendar-layout">
    <div class="panel calendar-panel">
      <div class="calendar-title"><a href="${href('/agent/calendar', prev)}">‹</a><h2>${MONTHS[m]} ${y}</h2><a href="${href('/agent/calendar', next)}">›</a></div>
      <div class="calendar-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="weekday">${w}</div>`).join('')}${cells}</div>
      <div class="legend"><span><i class="dot green"></i> Entry saved</span><span><i class="dot gray"></i> Week-off / Leave</span><span><i class="dot blue"></i> Today</span></div>
    </div>
    <div class="panel entry-panel">
      <span class="eyebrow">DAILY DATA ENTRY</span><h2 id="entry-title">Select a date</h2>
      <form id="entry-form" class="stack-form">
        <label>Entry date<input type="date" name="entry_date" max="${today}" required></label>
        <label>Total calls<input type="number" name="total_calls" min="0" step="1" required></label>
        <label>Approvals<input type="number" name="approvals" min="0" step="1" required></label>
        <label>Errors<input type="number" name="errors" min="0" step="1" required></label>
        <button class="button full">Save daily performance</button>
      </form>
      <p class="hint">You can update an existing date. Previous values are retained in the entry history.</p>
    </div>
  </div>`;

  const form = ctx.el.querySelector('#entry-form');
  const fill = date => {
    const e = byDate[date];
    form.elements.entry_date.value = date;
    ctx.el.querySelector('#entry-title').textContent = `Entry · ${date}`;
    form.elements.total_calls.value = e ? e.total_calls : 0;
    form.elements.approvals.value = e ? e.approvals : 0;
    form.elements.errors.value = e ? e.errors : 0;
  };
  ctx.el.querySelectorAll('[data-date]').forEach(b => b.addEventListener('click', () => fill(b.dataset.date)));
  if (ctx.params.get('add') === '1') { fill(today <= last && today >= first ? today : first); form.scrollIntoView(); }

  ctx.el.querySelector('#month-filter').addEventListener('submit', e => {
    e.preventDefault();
    const f = new FormData(e.target);
    navigate('/agent/calendar', { y: f.get('y'), m: f.get('m') });
  });

  form.addEventListener('submit', e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const calls = Number(f.total_calls), appr = Number(f.approvals), errs = Number(f.errors);
    if (![calls, appr, errs].every(Number.isInteger) || Math.min(calls, appr, errs) < 0 || appr > calls || errs > calls) {
      showNow('Please enter valid whole-number values. Approvals and errors cannot exceed calls.'); return;
    }
    if (f.entry_date > todayISO()) { showNow('You cannot enter performance for a future date.'); return; }
    busy(form, async () => {
      try {
        await rpc('save_entry', { p_agent: ctx.user.id, p_date: f.entry_date, p_calls: calls, p_approvals: appr, p_errors: errs });
        flash('Daily performance saved.');
        navigate('/agent/calendar', { y: f.entry_date.slice(0, 4), m: String(Number(f.entry_date.slice(5, 7))) });
      } catch (err) { showNow(errorText(err)); }
    });
  });
}

export async function agentRoster(ctx) {
  const roster = await selectAll(() => supabase.from('roster').select('id, off_date, roster_type')
    .eq('agent_id', ctx.user.id).order('off_date').order('id'));

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">Add or update your week-off and leave dates. Saved dates are excluded from your working-day average KPI calculation and shown on your calendar.</p>
    <span class="tag">AGENT SELF-SERVICE</span>
  </div>
  <div class="panel narrow">
    <div class="panel-head"><div><span class="eyebrow">MY ROSTER</span><h2>Add a week-off or leave date</h2></div></div>
    <form id="roster-form" class="form-grid">
      <label class="span-two">Date<input type="date" name="off_date" required></label>
      <label class="span-two">Type<select name="roster_type" required><option value="weekoff">Week-off</option><option value="leave">Leave</option></select></label>
      <div class="span-two"><button class="button">Save date</button></div>
    </form>
    <p class="hint">You can add or manage week-off dates for past, present, and future dates.</p>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">MY SCHEDULE</span><h2>My dates <span class="count">${roster.length}</span></h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Day</th><th>Type</th><th>Action</th></tr></thead><tbody>
    ${roster.length ? roster.map(r => `<tr><td><strong>${fmtDate(r.off_date)}</strong></td><td>${weekdayName(r.off_date)}</td>
      <td>${r.roster_type === 'weekoff' ? 'Week-off' : 'Leave'}</td>
      <td><button class="text-button" data-remove="${r.id}">Remove</button></td></tr>`).join('')
      : '<tr><td colspan="4" class="empty">You have not added any week-off or leave dates yet.</td></tr>'}
    </tbody></table></div>
  </div>`;

  const form = ctx.el.querySelector('#roster-form');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const type = form.elements.roster_type.value;
    busy(form, async () => {
      try {
        await rpc('agent_save_roster', { p_date: form.elements.off_date.value, p_type: type });
        flash(`Your ${type === 'weekoff' ? 'week-off' : 'leave'} date has been saved.`); reload();
      } catch (err) { showNow(errorText(err)); }
    });
  });
  ctx.el.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirmAction('Remove this scheduled date?')) return;
    try {
      await rpc('agent_delete_roster', { p_id: Number(btn.dataset.remove) });
      flash('Your week-off date has been removed.'); reload();
    } catch (err) { showNow(errorText(err)); }
  }));
}

export async function agentErrors(ctx) {
  const records = await selectAll(() => supabase.from('agent_errors')
    .select('id, month, error_id, error_date, agent_name, category, reason')
    .eq('agent_id', ctx.user.id)
    .order('month', { ascending: false }).order('error_date', { ascending: false, nullsFirst: false }).order('error_id'));
  const groups = new Map();
  records.forEach(r => { if (!groups.has(r.month)) groups.set(r.month, []); groups.get(r.month).push(r); });

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">These are the error records imported by your Team Lead and matched to your Emp ID.</p>
    <a class="text-button" href="${href('/agent/roster')}">← Back to week-offs</a>
  </div>
  ${groups.size ? [...groups].map(([month, rows]) => `
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">MONTHLY ERROR RECORDS</span><h2>${monthLabel(month)}</h2></div>
      <span class="muted">${rows.length} error${rows.length !== 1 ? 's' : ''}</span></div>
    <div class="table-wrap"><table><thead><tr><th>Date</th><th>Emp ID</th><th>Agent Name</th><th>UUID</th><th>error_category</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${r.error_date ? fmtDMY(r.error_date) : esc(r.month)}</td><td>${esc(ctx.user.username)}</td>
        <td>${esc(r.agent_name || ctx.user.full_name)}</td><td><strong>${esc(r.error_id)}</strong></td><td>${esc(r.category || r.reason)}</td></tr>`).join('')}
    </tbody></table></div>
  </div>`).join('') : '<div class="panel"><div class="empty">Your Team Lead has not imported any error records for your Emp ID yet.</div></div>'}`;
}
