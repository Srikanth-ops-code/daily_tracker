// KPI calculations - same rules as the original Flask app.
import { isValidISO, addDays, parseISO, monthBounds, round, fmtShort, todayISO } from './utils.js';

export const DEFAULT_TARGET = { avg_calls: 170, approval_pct: 45, error_pct: 0.5 };

// Work out the date range for the Day / Week / Month / Custom filter.
// Every range stops at today. Returns ISO date strings.
export function selectedPeriod(params, today = todayISO()) {
  const get = k => params.get(k);
  let period = get('period') || 'month';
  let start, end;
  try {
    if (period === 'day') {
      const chosen = get('date') || today;
      if (!isValidISO(chosen)) throw new Error();
      start = end = chosen;
    } else if (period === 'week') {
      const chosen = get('date') || today;
      if (!isValidISO(chosen)) throw new Error();
      const weekday = (parseISO(chosen).getDay() + 6) % 7; // Monday = 0
      start = addDays(chosen, -weekday);
      end = addDays(start, 6);
    } else if (period === 'custom') {
      start = get('start'); end = get('end');
      if (!isValidISO(start) || !isValidISO(end) || end < start) throw new Error();
    } else {
      period = 'month';
      const [ty, tm] = today.split('-').map(Number);
      const y = Number(get('y') ?? ty);
      const m = Number(get('m') ?? tm);
      if (!Number.isInteger(y) || !Number.isInteger(m) || y < 2000 || y > 2100 || m < 1 || m > 12) throw new Error();
      [start, end] = monthBounds(y, m);
    }
    if (start > today) start = today;
    if (end > today) end = today;
    if (end < start) end = start;
    return { period, start, end };
  } catch {
    const [ty, tm] = today.split('-').map(Number);
    return { period: 'month', start: monthBounds(ty, tm)[0], end: today };
  }
}

export const approvalPct = e => (e.total_calls ? round(e.approvals * 100 / e.total_calls, 2) : 0);
export const errorPct = e => (e.approvals ? round(e.errors * 100 / e.approvals, 2) : 0);

// Working days = dates with an entry, minus dates the agent marked as Week-off or Leave.
export function workingDays(entries, roster) {
  const off = new Set(roster
    .filter(r => r.agent_entered && (r.roster_type === 'weekoff' || r.roster_type === 'leave'))
    .map(r => r.off_date));
  return [...new Set(entries.map(e => e.entry_date))].filter(d => !off.has(d)).sort();
}

// entries/roster: rows for ONE agent inside the selected range.
export function agentKpis(entries, roster, target = DEFAULT_TARGET) {
  const sorted = [...entries].sort((a, b) => (a.entry_date < b.entry_date ? -1 : 1));
  const totalCalls = sorted.reduce((s, e) => s + e.total_calls, 0);
  const totalAppr = sorted.reduce((s, e) => s + e.approvals, 0);
  const totalErr = sorted.reduce((s, e) => s + e.errors, 0);
  const divisor = workingDays(sorted, roster).length;
  return {
    target,
    days_done: sorted.length,
    working_days: divisor,
    total_calls: totalCalls,
    total_appr: totalAppr,
    total_err: totalErr,
    avg_calls: divisor ? round(totalCalls / divisor, 1) : 0,
    avg_approvals: divisor ? round(totalAppr / divisor, 1) : 0,
    appr_pct: totalCalls ? round(totalAppr * 100 / totalCalls, 2) : 0,
    err_pct: totalAppr ? round(totalErr * 100 / totalAppr, 2) : 0,
    chart: {
      labels: sorted.map(e => fmtShort(e.entry_date)),
      calls: sorted.map(e => e.total_calls),
      approvals: sorted.map(e => e.approvals),
      approval_pct: sorted.map(approvalPct),
      error_pct: sorted.map(errorPct),
    },
    entries: sorted,
  };
}

// agents: [{id, full_name}], entries/roster: rows for all those agents.
export function teamKpis(agents, entries, roster, target = DEFAULT_TARGET) {
  const rows = agents.map(agent => ({
    agent,
    k: agentKpis(entries.filter(e => e.agent_id === agent.id), roster.filter(r => r.agent_id === agent.id), target),
  }));
  let calls = 0, appr = 0, err = 0, workdays = 0;
  const daily = new Map();
  for (const { k } of rows) {
    calls += k.total_calls; appr += k.total_appr; err += k.total_err; workdays += k.working_days;
    for (const e of k.entries) {
      const b = daily.get(e.entry_date) || [0, 0, 0];
      b[0] += e.total_calls; b[1] += e.approvals; b[2] += e.errors;
      daily.set(e.entry_date, b);
    }
  }
  const days = [...daily.keys()].sort();
  return {
    rows,
    team: {
      total_calls: calls, total_approvals: appr, total_errors: err,
      avg_calls: workdays ? round(calls / workdays, 1) : 0,
      avg_approvals: workdays ? round(appr / workdays, 1) : 0,
      appr_pct: calls ? round(appr * 100 / calls, 2) : 0,
      err_pct: appr ? round(err * 100 / appr, 2) : 0,
      agent_count: agents.length, working_days: workdays, target,
    },
    chart: {
      labels: days.map(fmtShort),
      calls: days.map(d => daily.get(d)[0]),
      approval_pct: days.map(d => { const b = daily.get(d); return b[0] ? round(b[1] * 100 / b[0], 2) : 0; }),
      error_pct: days.map(d => { const b = daily.get(d); return b[1] ? round(b[2] * 100 / b[1], 2) : 0; }),
      agent_names: rows.map(r => r.agent.full_name),
      agent_calls: rows.map(r => r.k.total_calls),
    },
  };
}
