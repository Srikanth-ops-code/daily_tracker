// Supabase connection and data helpers.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, LOGIN_EMAIL_DOMAIN } from './config.js';
import { DEFAULT_TARGET } from './kpi.js';

export const isConfigured = !SUPABASE_URL.includes('YOUR-PROJECT') && !SUPABASE_ANON_KEY.startsWith('YOUR-');

export const supabase = isConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

export const USERNAME_RE = /^[A-Za-z0-9._-]{1,50}$/;
export const loginEmail = username => `${username.trim().toLowerCase()}@${LOGIN_EMAIL_DOMAIN}`;

// Supabase returns at most 1000 rows per request, so page through bigger results.
export async function selectAll(makeQuery) {
  const size = 1000;
  let from = 0;
  const rows = [];
  for (;;) {
    const { data, error } = await makeQuery().range(from, from + size - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < size) return rows;
    from += size;
  }
}

// Call a database function; throws an Error with the database's message.
export async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

export async function getTarget(month) {
  const { data, error } = await supabase.from('targets').select('*').eq('month', month).maybeSingle();
  if (error) throw error;
  return data ? { avg_calls: Number(data.avg_calls), approval_pct: Number(data.approval_pct), error_pct: Number(data.error_pct) }
    : { ...DEFAULT_TARGET };
}

export function entriesBetween(agentIds, start, end) {
  if (!agentIds.length) return Promise.resolve([]);
  return selectAll(() => supabase.from('daily_entries')
    .select('agent_id, entry_date, total_calls, approvals, errors')
    .in('agent_id', agentIds).gte('entry_date', start).lte('entry_date', end)
    .order('entry_date').order('id'));
}

export function rosterBetween(agentIds, start, end) {
  if (!agentIds.length) return Promise.resolve([]);
  return selectAll(() => supabase.from('roster')
    .select('id, agent_id, off_date, roster_type, agent_entered')
    .in('agent_id', agentIds).gte('off_date', start).lte('off_date', end)
    .order('off_date').order('id'));
}

// Active agents assigned to the signed-in Team Lead.
export async function myAgents(tlId) {
  const { data, error } = await supabase.from('profiles')
    .select('id, username, full_name').eq('role', 'agent').eq('tl_id', tlId).eq('active', true)
    .order('full_name');
  if (error) throw error;
  return data;
}
