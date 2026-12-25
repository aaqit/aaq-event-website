/* AAQ HRMS — shared ID Card markup + session helpers.
   Used by the in-app ID Card view and both standalone card pages. */
import { TODAY } from './config.js';

export const CARD_SESSION = 'aaq_hrms_user_v2';
export const ESS_VIEW_FLAG = 'aaq_hrms_view_as_ess';

export function isEssView() { return localStorage.getItem(ESS_VIEW_FLAG) === '1'; }
export function setEssView(on) { localStorage.setItem(ESS_VIEW_FLAG, on ? '1' : '0'); }

/* applyEssView=true → ADMIN bhi ESS chip click karne par apna card dekhe */
export function getCardSession(applyEssView = false) {
  let s;
  try { s = JSON.parse(localStorage.getItem(CARD_SESSION) || 'null'); }
  catch (e) { s = null; }
  if (s && applyEssView && isEssView()) return { ...s, role: 'ESS' };
  return s;
}

export function isAdminSession(s) {
  const role = String(s?.role || '').toUpperCase();
  return ['ADMIN', 'HR', 'HRMS', 'SUPERADMIN'].includes(role) ||
    ['hr.admin@aaq.com', 'admin@aaq.com', 'aaqsolutioninfoteam@gmail.com']
      .includes(String(s?.email || '').toLowerCase());
}

export const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));

function rawDate(v) {
  if (!v) return '';
  if (typeof v.toDate === 'function') { try { return rawDate(v.toDate()); } catch(e) { return ''; } }
  if (v instanceof Date) return v.toISOString().slice(0,10);
  return String(v);
}
function niceDate(v) {
  const s = rawDate(v);
  if (!s) return '—';
  const d = new Date(s);
  return isNaN(d.getTime()) ? s.slice(0, 16) : d.toLocaleDateString('en-GB');
}
function inputDate(v) {
  const s = rawDate(v);
  return s ? s.slice(0,10) : '';
}
function shortId(v) {
  return String(v || '').replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase();
}
function plusYears(v, years=2) {
  const s = rawDate(v) || TODAY();
  const d = new Date(s);
  if (isNaN(d.getTime())) return '—';
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString().slice(0,10);
}

export function normalizeCard(row = {}, opts = {}) {
  const name = row.staffName || row.candidateName || row.name || 'Employee';
  const status = row.status || 'Active';
  const provisional = !!row.__provisional || opts.provisional;
  const initial = name.trim().split(/\s+/).slice(0,2).map(w => w[0] || '').join('').toUpperCase() || 'AAQ';
  return {
    id: row.id || row.staffId || '',
    name,
    role: row.position || row.designation || 'Employee',
    department: row.department || 'HRMS',
    employeeId: row.idCardNumber || row.staffId || shortId(row.id) || 'AAQ-0001',
    phone: row.phone || row.mobile || '—',
    email: row.email || '—',
    joining: niceDate(row.joiningDate || row.issueDate),
    issued: niceDate(row.issueDate || row.joiningDate || TODAY()),
    valid: niceDate(row.returnDate || row.validUntil || plusYears(row.joiningDate || TODAY())),
    issueInput: inputDate(row.issueDate || row.joiningDate),
    returnInput: inputDate(row.returnDate),
    cardNumber: row.idCardNumber || '',
    status,
    provisional,
    photo: row.photoURL || row.photoUrl || row.photo || row.image || '',
    badge: provisional ? 'PROVISIONAL' : String(status).toUpperCase(),
    badgeClass: provisional ? 'provisional' : /exit|inactive|terminat/i.test(status) ? 'exited' : '',
    initial,
    qrData: ['AAQ-HRMS', name, row.idCardNumber || shortId(row.id) || row.staffId || '', row.email || '']
      .filter(Boolean).join('|')
  };
}

/* Offline-safe QR fallback — external QR service fail ho jaye to bhi card print hota rahe */
function qrFallback(data) {
  let h = 2166136261;
  for (let i=0; i<data.length; i++) h = Math.imul(h ^ data.charCodeAt(i), 16777619) >>> 0;
  const n = 21, cell = 6, pad = 6, size = n*cell + pad*2;
  const finder = (ox, oy) => {
    let s = '';
    for (let y=0; y<7; y++) for (let x=0; x<7; x++) {
      const edge = x===0 || y===0 || x===6 || y===6;
      const core = x>=2 && x<=4 && y>=2 && y<=4;
      if (edge || core) s += `<rect x="${(ox+x)*cell+pad}" y="${(oy+y)*cell+pad}" width="${cell}" height="${cell}" fill="#0F172A"/>`;
    }
    return s;
  };
  let rects = '';
  for (let y=0; y<n; y++) for (let x=0; x<n; x++) {
    const inFinder = (x<8&&y<8) || (x>12&&y<8) || (x<8&&y>12);
    if (inFinder) continue;
    h ^= h << 13; h >>>= 0; h ^= h >> 17; h ^= h << 5; h >>>= 0;
    if ((h % 100) < 46) rects += `<rect x="${x*cell+pad}" y="${y*cell+pad}" width="${cell}" height="${cell}" fill="#0F172A"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><rect width="${size}" height="${size}" fill="#fff"/>${finder(0,0)}${finder(14,0)}${finder(0,14)}${rects}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function qrSrc(data) {
  return 'https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=1&data=' + encodeURIComponent(data);
}

/* One card markup for every surface. opts: { compact, edit, printTarget, provisional } */
export function cardMarkup(row = {}, opts = {}) {
  const d = normalizeCard(row, opts);
  const photo = d.photo
    ? `<img src="${esc(d.photo)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'">`
    : '';
  const edit = opts.edit ? `
    <div class="hcard-edit no-print">
      <div><label>Card Number</label><input data-card-field="idCardNumber" value="${esc(d.cardNumber)}" placeholder="AAQ-001"></div>
      <div><label>Issue Date</label><input type="date" data-card-field="issueDate" value="${esc(d.issueInput)}"></div>
      <div><label>Return Date</label><input type="date" data-card-field="returnDate" value="${esc(d.returnInput)}"></div>
      <div class="hcard-actions">
        <button class="hcard-btn primary" data-card-save>Save to Firestore</button>
        <button class="hcard-btn light" data-card-print>Print Card</button>
      </div>
    </div>` : '';
  return `
  <article class="hcard ${opts.compact ? 'compact' : ''} ${opts.printTarget ? 'print-target' : ''}"
    data-card-id="${esc(d.id)}" data-card-name="${esc(d.name)}">
    <div class="hcard-strip"></div>
    <div class="hcard-head">
      <div class="hcard-brand">
        <div class="hcard-mark">AAQ</div>
        <div><b>AAQ SOLUTIONS</b><span>EMPLOYEE IDENTITY CARD</span></div>
      </div>
      <div class="hcard-badge ${esc(d.badgeClass)}">${esc(d.badge)}</div>
    </div>
    <div class="hcard-body">
      <div class="hcard-photo">${photo}<div class="hcard-initial" style="${d.photo ? '' : 'display:flex'}">${esc(d.initial)}</div></div>
      <div class="hcard-info">
        <div class="hcard-name">${esc(d.name)}</div>
        <div class="hcard-role">${esc(d.role)}</div>
        <div class="hcard-fields">
          <div class="hcard-field"><span>Employee ID</span><b>${esc(d.employeeId)}</b></div>
          <div class="hcard-field"><span>Department</span><b>${esc(d.department)}</b></div>
          <div class="hcard-field"><span>Joining Date</span><b>${esc(d.joining)}</b></div>
          <div class="hcard-field"><span>Phone</span><b>${esc(d.phone)}</b></div>
          <div class="hcard-field"><span>Email</span><b>${esc(d.email)}</b></div>
          <div class="hcard-field"><span>Status</span><b>${esc(d.status)}</b></div>
        </div>
      </div>
    </div>
    <div class="hcard-foot">
      <div class="hcard-qr"><img src="${esc(qrSrc(d.qrData))}" alt="QR"
        onerror="this.onerror=null;this.src='${qrFallback(d.qrData).replace(/'/g, '%27')}'"></div>
      <div class="hcard-valid">Issued: <b>${esc(d.issued)}</b><br>Valid till: <b>${esc(d.valid)}</b><br>
        <span>Scan for AAQ HRMS identity</span></div>
      <div class="hcard-sign"><i></i>Authorised</div>
    </div>
    ${edit}
  </article>`;
}

/* Session/URL se card ka subject nikalna — ESS apna, admin ?id= se kisi bhi employee ka */
export function findCardSubject(session, staffs = [], offers = [], params = new URLSearchParams(location.search), opts = {}) {
  const email = String(session?.email || '').toLowerCase();
  const staffId = String(session?.staffId || '');
  const byId = params.get('id') || params.get('staff') || params.get('staffId') || '';
  const byEmail = params.get('email') || '';
  const byName = params.get('name') || '';

  if (byId) {
    const s = staffs.find(x => x.id === byId || x.staffId === byId || x.idCardNumber === byId);
    if (s) return s;
    const o = offers.find(x => x.id === byId || x.email?.toLowerCase() === byId.toLowerCase());
    if (o) return { ...o, __provisional: true };
  }
  if (byEmail) {
    const s = staffs.find(x => (x.email || '').toLowerCase() === byEmail.toLowerCase());
    if (s) return s;
    const o = offers.find(x => (x.email || '').toLowerCase() === byEmail.toLowerCase());
    if (o) return { ...o, __provisional: true };
  }
  if (byName) {
    const s = staffs.find(x => x.staffName === byName) || offers.find(x => x.candidateName === byName);
    if (s) return { ...s, __provisional: s.__provisional || !staffs.some(y => y.staffName === byName) };
  }
  if (email) {
    const s = staffs.find(x => (x.email || '').toLowerCase() === email);
    if (s) return s;
    const o = offers.find(x => (x.email || '').toLowerCase() === email);
    if (o) return { ...o, __provisional: true };
  }
  if (staffId) {
    const s = staffs.find(x => x.id === staffId || x.staffId === staffId);
    if (s) return s;
  }
  if (session?.name) {
    const s = staffs.find(x => x.staffName === session.name);
    if (s) return s;
    const o = offers.find(x => x.candidateName === session.name);
    if (o) return { ...o, __provisional: true };
  }
  /* Admin ne ESS chip dabaya ho to uska apna card bana diya jata hai */
  if (opts.synthetic && session) {
    return { id:'HR-ADMIN', staffName:session.name || 'HR Admin', email:session.email || '',
      phone:'—', department:'HR', position:'HR Administrator', joiningDate:'2026-01-01',
      status:'Active', __synthetic:true };
  }
  return null;
}
