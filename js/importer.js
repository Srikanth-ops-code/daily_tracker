// Reads a Team Lead's error spreadsheet in the browser (.xlsx/.xlsm/.xls/.csv/.docx
// or a public Google Sheets link) and returns clean rows. Same rules as the Flask app.
// Uses the SheetJS (XLSX) and JSZip libraries loaded in index.html.

const MAX_BYTES = 10 * 1024 * 1024;
const MONTH_ABBR = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const normalizeHeader = v => String(v ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const cellText = v => String(v ?? '').trim();
const pad = n => String(n).padStart(2, '0');

function isoFromParts(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

// Date formats tried in the same order as the Python version.
const DATE_PATTERNS = [
  [/^(\d{4})-(\d{1,2})-(\d{1,2})$/, m => [m[1], m[2], m[3]]],                       // %Y-%m-%d
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, m => [m[3], m[2], m[1]]],                      // %d/%m/%Y
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, m => [m[3], m[1], m[2]]],                      // %m/%d/%Y
  [/^(\d{1,2})-(\d{1,2})-(\d{4})$/, m => [m[3], m[2], m[1]]],                        // %d-%m-%Y
  [/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, m => [m[1], m[2], m[3]]],                      // %Y/%m/%d
  [/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, m => [m[3], m[2], m[1]]],                      // %d.%m.%Y
  [/^(\d{4})-(\d{1,2})-(\d{1,2}) \d{1,2}:\d{1,2}:\d{1,2}$/, m => [m[1], m[2], m[3]]], // %Y-%m-%d %H:%M:%S
  [/^(\d{1,2})\/(\d{1,2})\/(\d{4}) \d{1,2}:\d{1,2}:\d{1,2}$/, m => [m[3], m[2], m[1]]], // %d/%m/%Y %H:%M:%S
  [/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/, m => [m[3], MONTH_ABBR.indexOf(m[2].toLowerCase()) + 1, m[1]]], // %d-%b-%Y
  [/^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/, m => [m[3], MONTH_ABBR.indexOf(m[2].toLowerCase()) + 1, m[1]]], // %d %b %Y
  [/^(\d{4})-(\d{2})-(\d{2})[T ].*$/, m => [m[1], m[2], m[3]]],                      // ISO date-time
];

export function parseErrorDate(value) {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return isoFromParts(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const p = globalThis.XLSX.SSF.parse_date_code(value);   // Excel serial date
    if (p) { const iso = isoFromParts(p.y, p.m, p.d); if (iso) return iso; }
  }
  const text = cellText(value);
  if (!text) return null;
  for (const [re, parts] of DATE_PATTERNS) {
    const m = text.match(re);
    if (m) { const iso = isoFromParts(...parts(m)); if (iso) return iso; }
  }
  throw new Error('Could not read a Date value. Use a normal Excel date or DD/MM/YYYY / YYYY-MM-DD.');
}

function rowsFromMatrix(matrix) {
  matrix = matrix.map(r => Array.from(r || []));
  while (matrix.length && !matrix[0].some(c => cellText(c))) matrix.shift();
  if (!matrix.length) throw new Error('The spreadsheet or document is empty.');
  const headers = matrix[0].map(cellText);
  return matrix.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = i < row.length ? row[i] : null; });
    return obj;
  });
}

function matrixFromSheet(workbook) {
  const activeIndex = workbook.Workbook?.WBView?.[0]?.activeTab ?? 0;
  const name = workbook.SheetNames[activeIndex] || workbook.SheetNames[0];
  return globalThis.XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true });
}

async function matrixFromDocx(bytes) {
  const zip = await globalThis.JSZip.loadAsync(bytes);
  const file = zip.file('word/document.xml');
  if (!file) throw new Error('The DOCX file could not be read.');
  const xml = new DOMParser().parseFromString(await file.async('string'), 'application/xml');
  const table = xml.getElementsByTagNameNS(W_NS, 'tbl')[0];
  if (!table) throw new Error('The DOCX file must contain a table with the required column headers.');
  const kids = (el, name) => Array.from(el.childNodes).filter(n => n.localName === name && n.namespaceURI === W_NS);
  return kids(table, 'tr').map(tr => kids(tr, 'tc').map(tc =>
    kids(tc, 'p').map(p => Array.from(p.getElementsByTagNameNS(W_NS, 't')).map(t => t.textContent).join('')).join('\n').trim()
  ));
}

export async function readErrorRows(bytes, filename, month) {
  const ext = (filename.toLowerCase().match(/\.[a-z0-9]+$/) || [''])[0];
  let matrix;
  if (ext === '.csv') {
    const text = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
    // raw:true keeps every value as typed text (no US-style date guessing).
    matrix = matrixFromSheet(globalThis.XLSX.read(text, { type: 'string', raw: true }));
  } else if (ext === '.xlsx' || ext === '.xlsm' || ext === '.xls') {
    matrix = matrixFromSheet(globalThis.XLSX.read(bytes, { type: 'array' }));
  } else if (ext === '.docx') {
    matrix = await matrixFromDocx(bytes);
  } else {
    throw new Error('Supported uploads: .xlsx, .xlsm, .xls, .csv, and .docx files.');
  }

  const rawRows = rowsFromMatrix(matrix);
  if (!rawRows.length) throw new Error('No data rows were found in the file.');

  const headers = {};
  Object.keys(rawRows[0]).forEach(k => { headers[normalizeHeader(k)] = k; });
  const pick = keys => { const k = keys.find(x => x in headers); return k ? headers[k] : null; };
  const dateKey = pick(['date', 'errordate', 'createddate']);
  const userKey = pick(['empid', 'employeeid', 'employeeusername', 'username', 'agentusername', 'agentuser', 'login', 'agentlogin']);
  const nameKey = pick(['agentname', 'employeename', 'fullname', 'name']);
  const uuidKey = pick(['uuid', 'errorid', 'erroruuid', 'errorcode', 'errornumber', 'qaerrorid']);
  const catKey = pick(['errorcategory', 'category', 'errorreason', 'reason', 'errordescription', 'description', 'remarks']);
  if (!dateKey || !userKey || !nameKey || !uuidKey || !catKey) {
    throw new Error('Required columns not found. Include Date, Emp ID, Agent Name, UUID, and error_category.');
  }

  const parsed = [];
  rawRows.forEach((row, i) => {
    const rowNumber = i + 2;
    const values = [dateKey, userKey, nameKey, uuidKey, catKey].map(k => row[k]);
    if (!values.some(v => cellText(v))) return;
    let errorDate;
    try { errorDate = parseErrorDate(row[dateKey]); } catch (e) { throw new Error(`Row ${rowNumber}: ${e.message}`); }
    const rec = {
      error_date: errorDate,
      username: cellText(row[userKey]),
      agent_name: cellText(row[nameKey]),
      error_id: cellText(row[uuidKey]),
      category: cellText(row[catKey]),
    };
    if (!rec.error_date || !rec.username || !rec.agent_name || !rec.error_id || !rec.category) {
      throw new Error(`Row ${rowNumber} is missing Date, Emp ID, Agent Name, UUID, or error_category.`);
    }
    if (rec.error_date.slice(0, 7) !== month) {
      throw new Error(`Row ${rowNumber} has date ${rec.error_date}, which is outside the selected month ${month}.`);
    }
    parsed.push(rec);
  });
  if (!parsed.length) throw new Error('No complete error records were found.');
  return parsed;
}

export async function readFile(file) {
  if (file.name.length > 255) throw new Error('The uploaded filename is too long.');
  if (file.size > MAX_BYTES) throw new Error('The file is larger than the 10 MB import limit.');
  return new Uint8Array(await file.arrayBuffer());
}

// Download a Google Sheet shared as "Anyone with the link - Viewer" as CSV.
export async function fetchGoogleSheet(sheetUrl) {
  let url;
  try { url = new URL(sheetUrl); } catch { throw new Error('The Google Sheets URL is not valid.'); }
  if (url.protocol !== 'https:' || !['docs.google.com', 'www.docs.google.com'].includes(url.hostname.toLowerCase())) {
    throw new Error('Use a Google Sheets URL, or upload an Excel, CSV, or DOCX file.');
  }
  const idMatch = url.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!idMatch) throw new Error('The Google Sheets URL is not valid.');
  const gid = url.searchParams.get('gid') || (url.hash.match(/gid=(\d+)/) || [])[1] || '0';
  const candidates = [
    `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv&gid=${gid}`,
    `https://docs.google.com/spreadsheets/d/${idMatch[1]}/gviz/tq?tqx=out:csv&headers=1&gid=${gid}`,
  ];
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate);
      if (!res.ok) continue;
      const buf = new Uint8Array(await res.arrayBuffer());
      if (buf.length > MAX_BYTES) throw new Error('The Google Sheet is larger than the 10 MB import limit.');
      const head = new TextDecoder().decode(buf.slice(0, 200)).trimStart().toLowerCase();
      if (head.startsWith('<!doctype html') || head.startsWith('<html')) continue;
      return buf;
    } catch (e) {
      if (/10 MB/.test(e.message)) throw e;
    }
  }
  throw new Error('Could not read the Google Sheet. Set sharing to "Anyone with the link - Viewer", then try again.');
}
