// Team Lead pages: team overview, single-agent detail and error-spreadsheet imports.
import { esc, flash, showNow, errorText, busy, fmtDate, fmtInt, fmtDateTime, MONTHS } from './utils.js';
import { supabase, rpc, getTarget, entriesBetween, rosterBetween, myAgents } from './db.js';
import { selectedPeriod, agentKpis, teamKpis } from './kpi.js';
import {
  href, navigate, reload, confirmAction, periodFilterHtml, wirePeriodFilter, periodParams,
  callsChart, qualityChart, barChart, exportTeam,
} from './ui.js';
import { readErrorRows, readFile, fetchGoogleSheet } from './importer.js';

export async function tlTeam(ctx) {
  const range = selectedPeriod(ctx.params);
  const agents = await myAgents(ctx.user.id);
  const ids = agents.map(a => a.id);
  const [entries, roster, target] = await Promise.all([
    entriesBetween(ids, range.start, range.end),
    rosterBetween(ids, range.start, range.end),
    getTarget(range.start.slice(0, 7)),
  ]);
  const { rows, team, chart } = teamKpis(agents, entries, roster, target);
  const y = Number(range.start.slice(0, 4)), m = Number(range.start.slice(5, 7));
  const back = periodParams(range);

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">Team performance: ${fmtDate(range.start)} – ${fmtDate(range.end)}.</p>
    <div class="actions">${periodFilterHtml(range, 'Period')}<button class="button button-secondary" id="export">⇩ Excel</button></div>
  </div>
  <div class="kpi-grid">
    <div class="kpi-card"><span>Active agents</span><strong>${team.agent_count}</strong><small>Assigned to you</small></div>
    <div class="kpi-card"><span>Team calls</span><strong>${fmtInt(team.total_calls)}</strong><small>Selected-period total</small></div>
    <div class="kpi-card"><span>Average calls</span><strong>${team.avg_calls}</strong><small>${team.working_days} agent working days</small></div>
    <div class="kpi-card"><span>Average approvals</span><strong>${team.avg_approvals}</strong><small>${team.working_days} agent working days</small></div>
    <div class="kpi-card"><span>Approval rate</span><strong>${team.appr_pct}<i>%</i></strong><small>Team weighted rate</small></div>
    <div class="kpi-card"><span>Error rate</span><strong>${team.err_pct}<i>%</i></strong><small>Team weighted rate</small></div>
  </div>
  <div class="grid two">
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">TEAM TREND</span><h2>Daily calls</h2></div></div><canvas id="teamTrend" height="155"></canvas></div>
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">VOLUME DISTRIBUTION</span><h2>Calls by agent</h2></div></div><canvas id="agentChart" height="155"></canvas></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">TEAM ROSTER</span><h2>Agent scorecard</h2></div><span class="tag">${MONTHS[m]} ${y}</span></div>
    <div class="table-wrap"><table><thead><tr><th>Agent</th><th>Days entered</th><th>Total calls</th><th>Total approvals</th><th>Total errors</th><th>Avg calls</th><th>Avg approvals</th><th>Approval %</th><th>Error %</th><th>Details</th></tr></thead><tbody>
    ${rows.length ? rows.map(({ agent, k }) => `<tr><td><strong>${esc(agent.full_name)}</strong></td><td>${k.days_done}</td><td>${fmtInt(k.total_calls)}</td>
      <td>${fmtInt(k.total_appr)}</td><td>${fmtInt(k.total_err)}</td><td>${k.avg_calls}</td><td>${k.avg_approvals}</td><td>${k.appr_pct}%</td><td>${k.err_pct}%</td>
      <td><a class="text-button" href="${href(`/tl/agent/${agent.id}`, back)}">View →</a></td></tr>`).join('')
      : '<tr><td colspan="10" class="empty">No active agents are assigned to your account. Ask an administrator to assign agents.</td></tr>'}
    </tbody></table></div>
  </div>`;

  wirePeriodFilter(ctx.el, '/tl/team');
  ctx.el.querySelector('#export').addEventListener('click', () => exportTeam(ctx.user, y, m));
  callsChart(ctx.el.querySelector('#teamTrend'), chart.labels, chart.calls);
  barChart(ctx.el.querySelector('#agentChart'), chart.agent_names, chart.agent_calls);
}

export async function tlAgent(ctx) {
  const { data: agent, error } = await supabase.from('profiles').select('id, full_name, role, tl_id')
    .eq('id', ctx.id).maybeSingle();
  if (error) throw error;
  if (!agent || agent.role !== 'agent' || agent.tl_id !== ctx.user.id) {
    ctx.el.innerHTML = '<div class="panel"><div class="empty">Access denied. This agent is not assigned to you.</div></div>';
    return;
  }
  const range = selectedPeriod(ctx.params);
  const [entries, roster, target] = await Promise.all([
    entriesBetween([agent.id], range.start, range.end),
    rosterBetween([agent.id], range.start, range.end),
    getTarget(range.start.slice(0, 7)),
  ]);
  const k = agentKpis(entries, roster, target);
  const path = `/tl/agent/${agent.id}`;

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">${esc(agent.full_name)}: ${fmtDate(range.start)} – ${fmtDate(range.end)}.</p>
    <div class="actions">${periodFilterHtml(range, 'Period')}</div>
  </div>
  <div class="intro-row"><a class="text-button" href="${href('/tl/team', periodParams(range))}">← Back to team</a><span class="tag">AGENT DETAIL</span></div>
  <div class="kpi-grid">
    <div class="kpi-card"><span>Total calls</span><strong>${fmtInt(k.total_calls)}</strong></div>
    <div class="kpi-card"><span>Total approvals</span><strong>${fmtInt(k.total_appr)}</strong></div>
    <div class="kpi-card"><span>Total errors</span><strong>${fmtInt(k.total_err)}</strong></div>
    <div class="kpi-card"><span>Average calls / working day</span><strong>${k.avg_calls}</strong><small>${k.working_days} working days</small></div>
    <div class="kpi-card"><span>Average approvals / working day</span><strong>${k.avg_approvals}</strong><small>Selected-period average</small></div>
    <div class="kpi-card"><span>Approval rate</span><strong>${k.appr_pct}<i>%</i></strong><small>Target ${k.target.approval_pct}%</small></div>
    <div class="kpi-card"><span>Error rate</span><strong>${k.err_pct}<i>%</i></strong><small>Ceiling ${k.target.error_pct}%</small></div>
  </div>
  <div class="grid two">
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">DAILY TREND</span><h2>Calls completed</h2></div></div><canvas id="agentTrend" height="155"></canvas></div>
    <div class="panel"><div class="panel-head"><div><span class="eyebrow">QUALITY TREND</span><h2>Approval & error rate</h2></div></div><canvas id="agentQuality" height="155"></canvas></div>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">TL DATA ENTRY</span><h2>Add or update this agent's daily metrics</h2></div></div>
    <form id="tl-entry" class="form-grid">
      <label>Date<input type="date" name="entry_date" max="${range.end}" value="${range.end}" required></label>
      <label>Total calls<input type="number" name="total_calls" min="0" step="1" required></label>
      <label>Total approvals<input type="number" name="approvals" min="0" step="1" required></label>
      <label>Total errors<input type="number" name="errors" min="0" step="1" required></label>
      <div class="span-two"><button class="button">Save agent performance</button></div>
    </form>
    <p class="muted">Saving an existing date updates that day's record and writes an audit-history entry.</p>
  </div>
  <div class="panel"><div class="panel-head"><div><span class="eyebrow">AUDIT TRAIL</span><h2>Entry change history</h2></div></div><div id="history" class="history-list">Loading entry history…</div></div>`;

  wirePeriodFilter(ctx.el, path);
  callsChart(ctx.el.querySelector('#agentTrend'), k.chart.labels, k.chart.calls);
  qualityChart(ctx.el.querySelector('#agentQuality'), k.chart.labels, k.chart.approval_pct, k.chart.error_pct);

  const form = ctx.el.querySelector('#tl-entry');
  form.addEventListener('submit', e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const calls = Number(f.total_calls), appr = Number(f.approvals), errs = Number(f.errors);
    if (![calls, appr, errs].every(Number.isInteger) || Math.min(calls, appr, errs) < 0 || appr > calls || errs > calls) {
      showNow('Invalid entry. Approvals and errors cannot exceed calls.'); return;
    }
    busy(form, async () => {
      try {
        await rpc('save_entry', { p_agent: agent.id, p_date: f.entry_date, p_calls: calls, p_approvals: appr, p_errors: errs });
        flash('Agent performance updated.');
        navigate(path, { period: 'day', date: f.entry_date });
      } catch (err) { showNow(errorText(err)); }
    });
  });

  const box = ctx.el.querySelector('#history');
  try {
    const items = await rpc('get_entry_history', { p_agent: agent.id });
    box.innerHTML = items.length ? items.map(x => `<div class="history-row"><div><strong>${esc(x.changed_by_name)}</strong><small>${fmtDateTime(x.changed_at)}</small></div>
      <div><small>Before</small><b>${esc(x.old_values)}</b></div><div><small>After</small><b>${esc(x.new_values)}</b></div></div>`).join('')
      : 'No changes recorded yet.';
  } catch { box.textContent = 'Could not load history.'; }
}

export async function tlErrors(ctx) {
  const { data: sheets, error } = await supabase.from('error_spreadsheets')
    .select('id, month, spreadsheet_url, source_name, agent_errors(count)')
    .eq('tl_id', ctx.user.id).order('month', { ascending: false });
  if (error) throw error;
  const editId = Number(ctx.params.get('edit')) || null;
  const editing = editId ? sheets.find(s => s.id === editId) : null;
  if (editId && !editing) { flash('That spreadsheet was not found in your team.', 'danger'); navigate('/tl/errors'); return; }
  const useLink = !!(editing && editing.spreadsheet_url);

  ctx.el.innerHTML = `
  <div class="intro-row">
    <p class="muted">Import your team's error records from a file on your device or from a public Google Sheets link. Imported records are saved in the database and shown only to the matching agents.</p>
    <a class="text-button" href="${href('/tl/team')}">← Back to team</a>
  </div>
  <div class="panel narrow">
    <div class="panel-head"><div><span class="eyebrow">IMPORT TEAM ERRORS</span><h2>${editing ? 'Update monthly error data' : 'Import monthly error data'}</h2></div></div>
    <form id="import-form" class="form-grid">
      <label>Database entry month<input type="month" name="month" value="${editing ? esc(editing.month) : ''}" required></label>
      <div class="span-two"><label>Choose import method
        <select name="method"><option value="device" ${useLink ? '' : 'selected'}>Upload file from device</option>
        <option value="link" ${useLink ? 'selected' : ''}>Import using Google Sheets link</option></select></label></div>
      <div class="span-two" data-method="device"><span class="eyebrow">UPLOAD FROM DEVICE</span>
        <label>Select Excel / CSV / DOCX file<input type="file" name="file" accept=".xlsx,.xls,.xlsm,.csv,.docx"></label></div>
      <div class="span-two" data-method="link" hidden><span class="eyebrow">SPREADSHEET LINK</span>
        <label>Paste Google Sheets link<input type="url" name="url" value="${editing ? esc(editing.spreadsheet_url) : ''}" placeholder="https://docs.google.com/spreadsheets/..." maxlength="2000"></label>
        <p class="muted">The sheet must be shared as "Anyone with the link – Viewer". For SharePoint or other private files, download the file and upload it from your device.</p></div>
      <div class="span-two actions">
        <button class="button">${editing ? 'Import and update records' : 'Import spreadsheet'}</button>
        ${editing ? `<a class="button button-secondary" href="${href('/tl/errors')}">Cancel</a>` : ''}
      </div>
    </form>
    <p class="hint">Use one source per month. Supported file formats: .xlsx, .xls, .xlsm, .csv, and .docx (DOCX must contain a table). Required columns: Date, Emp ID, Agent Name, UUID, error_category. Other columns are ignored. Date values must belong to the selected month.</p>
  </div>
  <div class="panel">
    <div class="panel-head"><div><span class="eyebrow">IMPORTED DATABASE</span><h2>Monthly error imports</h2></div></div>
    <div class="table-wrap"><table><thead><tr><th>Month</th><th>Source</th><th>Imported errors</th><th>Actions</th></tr></thead><tbody>
    ${sheets.length ? sheets.map(s => {
      const safeUrl = /^https:\/\//i.test(s.spreadsheet_url || '') ? s.spreadsheet_url : '';
      return `<tr><td><strong>${esc(s.month)}</strong></td>
      <td>${safeUrl ? `<a class="text-button" href="${esc(safeUrl)}" target="_blank" rel="noopener noreferrer">${esc(s.source_name || 'Imported spreadsheet')} ↗</a>` : esc(s.source_name || 'Uploaded file')}</td>
      <td>${s.agent_errors?.[0]?.count ?? 0}</td>
      <td><div class="actions"><a class="button button-secondary" href="${href('/tl/errors', { edit: s.id })}">Replace / Edit</a>
        <button class="button button-ghost" data-delete="${s.id}" data-month="${esc(s.month)}">Delete</button></div></td></tr>`;
    }).join('') : '<tr><td colspan="4" class="empty">No error data has been imported yet.</td></tr>'}
    </tbody></table></div>
  </div>`;

  const form = ctx.el.querySelector('#import-form');
  const sync = () => {
    const link = form.elements.method.value === 'link';
    form.querySelector('[data-method="device"]').hidden = link;
    form.querySelector('[data-method="link"]').hidden = !link;
    form.elements.file.required = !link;
    form.elements.url.required = link;
  };
  form.elements.method.addEventListener('change', sync);
  sync();

  form.addEventListener('submit', e => {
    e.preventDefault();
    const month = form.elements.month.value.trim();
    busy(form, async () => {
      try {
        if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Please provide a valid month.');
        let bytes, name, sourceUrl = '', sourceName;
        if (form.elements.method.value === 'device') {
          const file = form.elements.file.files[0];
          if (!file) throw new Error('Choose a file from your device or enter a Google Sheets link.');
          bytes = await readFile(file); name = file.name; sourceName = file.name;
        } else {
          sourceUrl = form.elements.url.value.trim();
          if (!sourceUrl) throw new Error('Choose a file from your device or enter a Google Sheets link.');
          if (sourceUrl.length > 2000) throw new Error('The spreadsheet link is too long.');
          bytes = await fetchGoogleSheet(sourceUrl); name = 'sheet.csv'; sourceName = 'Google Sheets';
        }
        const rows = await readErrorRows(bytes, name, month);
        const result = await rpc('tl_import_errors', {
          p_month: month, p_source_url: sourceUrl, p_source_name: sourceName, p_rows: rows, p_existing_id: editing ? editing.id : null,
        });
        flash(editing ? `Updated ${month}: imported ${result.imported} error records.` : `Imported ${result.imported} error records for ${month}.`);
        if (result.skipped?.length) {
          flash(`Rows skipped because these usernames are not assigned to your team: ${result.skipped.slice(0, 10).join(', ')}`, 'warning');
        }
        navigate('/tl/errors');
      } catch (err) { showNow(errorText(err, 'The spreadsheet could not be imported. Check its format and try again.')); }
    });
  });

  ctx.el.querySelectorAll('[data-delete]').forEach(btn => btn.addEventListener('click', async () => {
    if (!confirmAction(`Delete the ${btn.dataset.month} import and all its imported error records?`)) return;
    try {
      await rpc('tl_delete_spreadsheet', { p_id: Number(btn.dataset.delete) });
      flash('Spreadsheet and its imported error records deleted.'); reload();
    } catch (err) { showNow(errorText(err)); }
  }));
}
