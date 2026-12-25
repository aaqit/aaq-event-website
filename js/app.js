/* AAQ HRMS — App engine */
import { MODULES, SPECIAL_PAGES, LEGACY_ADMINS, TODAY, THIS_MONTH } from './config.js';
import { list, watch, create, update, get, upsert, findAdmins, ping } from './store.js';
import { cardMarkup, setEssView, isEssView } from './card-ui.js';
import { officialDocHTML, downloadOfficialDoc } from './doc-ui.js';

const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => '₹' + (Number(v)||0).toLocaleString('en-IN');
const empCodes = s => [s?.empCode, s?.employeeCode, s?.staffCode, s?.emp_code,
  s?.employeeId, s?.staffId, s?.idCardNumber]
  .map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean);
/* EMP Code — nayi entry me khali chhodne par next available code, duplicate nahi */
const nextEmpCode = (rows=[]) => {
  const codes = rows.flatMap(r => empCodes(r)).map(c => String(c).toUpperCase());
  const nums = codes.map(c => c.match(/^EMP-(\d+)$/)).filter(Boolean)
    .map(m => Number(m[1]));
  let n = nums.length ? Math.max(...nums) + 1 : 1;
  let code = 'EMP-' + String(n).padStart(4, '0');
  while (codes.includes(code)) { n++; code = 'EMP-' + String(n).padStart(4, '0'); }
  return code;
};
/* Purane staff records jinme EMP Code nahi — admin login par once backfill */
async function backfillEmpCodes() {
  if (S.__empBackfill || !isAdminBase()) return;
  const rows = S.data.staffs || [];
  if (!rows.length) return;
  S.__empBackfill = true;
  const missing = rows.filter(r => !empCodes(r).length);
  if (!missing.length) return;
  const pool = [...rows];
  for (const r of missing) {
    const code = nextEmpCode(pool);
    pool.push({ empCode: code });
    await upsert('staffs', r.id, { empCode: code });
  }
  toast('Purane ' + missing.length + ' employee ko EMP Code assign ho gaya.');
}
const fmtWhen = v => {
  if (!v) return '—';
  if (typeof v === 'object') {
    if (typeof v.toDate === 'function') return v.toDate().toLocaleString('en-IN');
    if (v.seconds) return new Date(v.seconds * 1000).toLocaleString('en-IN');
  }
  return String(v);
};
/* Purane attendance logs DD/MM/YYYY, M/D/YYYY aur YYYY-MM-DD — sabko ek format me laate hain */
function dateKey(v) {
  const s = String(v||'').trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2,'0')}`;
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (m) {
    const a=Number(m[1]), b=Number(m[2]);
    const mo = a>12 ? b : (b>12 ? a : m[2]); // DD/MM ya MM/DD dono
    const da = a>12 ? a : (b>12 ? b : m[1]);
    return `${m[3]}-${String(mo).padStart(2,'0')}`;
  }
  return s.slice(0,7);
}
/* "New" employee — joining date last 6 months me ya current month */
const slug = v => String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
/* Offer me select ki gayi policies hi assign — select khali ho to sab active. Fake default nahi. */
function offerPolicyTitles(offer, policies) {
  const refs = offer
    ? (Array.isArray(offer.policyRefs) ? offer.policyRefs : docList(offer.policyRefs))
    : [];
  if (refs.length) return refs;
  return (policies || []).filter(p => p.status !== 'Archived').map(p => p.title);
}
async function assignPolicies(person, offer) {
  if (!person) return { added:0, total:0 };
  const policies = await list('policies');
  const titles = offerPolicyTitles(offer, policies);
  let added = 0;
  for (const title of titles) {
    const p = policies.find(x => x.title === title || slug(x.title) === slug(title));
    const id = 'policy_' + slug(person) + '_' + slug(title);
    if (!await get('policy_acknowledgements', id)) {
      await upsert('policy_acknowledgements', id, {
        staffName:person, policyTitle:p?.title || title,
        assignedDate:offer?.issueDate || TODAY(), status:'Accepted with Offer',
        acknowledgedDate:offer?.acceptedOn || TODAY(), source:'Offer Accepted'
      });
      added++;
    }
  }
  return { added, total:titles.length };
}
/* Leave types master se aate hain — company apne rules khud badal sakti hai. Fallback default. */
const DEFAULT_LEAVE_TYPES = [
  { name:'Casual', annualQuota:12, accrual:'Yearly', carryForward:'No', encashment:'No' },
  { name:'Sick', annualQuota:10, accrual:'Yearly', carryForward:'No', encashment:'No' },
  { name:'Earned', annualQuota:15, accrual:'Yearly', carryForward:'Yes', maxCarryDays:5, encashment:'Yes' },
  { name:'Unpaid', annualQuota:0, accrual:'Yearly', carryForward:'No', encashment:'No' }
];
async function leaveTypeDefs() {
  try {
    const defs = (await list('leave_types')).filter(t => t.name && t.status !== 'Archived' && t.status !== 'Inactive');
    return defs.length ? defs : DEFAULT_LEAVE_TYPES;
  } catch (e) { return DEFAULT_LEAVE_TYPES; }
}
/* Har employee ke liye har leave type ka cycle — carry-forward bhi yahin apply */
async function ensureLeaveCycles(person, year, source) {
  if (!person) return 0;
  let added = 0;
  const [existing, defs] = await Promise.all([list('leavecycle'), leaveTypeDefs()]);
  for (const def of defs) {
    const type = def.name, quota = Number(def.annualQuota) || 0;
    const id = 'offer_lc_' + slug(person) + '_' + year + '_' + slug(type);
    const already = existing.some(c => String(c.staffName||'').trim() === String(person).trim()
      && c.leaveType === type && String(c.cycleYear) === String(year) && c.status !== 'Closed');
    if (!already && !await get('leavecycle', id)) {
      let opening = quota;
      const maxCarry = Number(def.maxCarryDays) || 0;
      if (yes(def.carryForward) && maxCarry > 0) {
        const prev = String(Number(year) - 1);
        const prevCycle = existing.find(c => String(c.staffName||'').trim() === String(person).trim()
          && c.leaveType === type && String(c.cycleYear) === prev);
        if (prevCycle)
          opening += Math.min(Math.max(0, Number(prevCycle.remainingBalance) || 0), maxCarry);
      }
      await upsert('leavecycle', id, {
        staffName: person, leaveType: type, cycleYear: String(year),
        openingBalance: opening, usedDays: 0, remainingBalance: opening,
        cycleStart: year + '-01-01', cycleEnd: year + '-12-31',
        accrual: def.accrual || 'Yearly', carryForward: def.carryForward || 'No',
        encashment: def.encashment || 'No',
        status: 'Active', source: source || 'Auto'
      });
      added++;
    }
  }
  return added;
}
/* Leave request ke din count karein (single/multi-day + half-day support) */
function leaveDays(l) {
  let d;
  if (Number(l?.days) > 0) d = Number(l.days);
  else {
    const a = String(l?.fromDate || '').slice(0,10), b = String(l?.toDate || a).slice(0,10);
    const d1 = new Date(a), d2 = new Date(b);
    d = (!a || isNaN(d1.getTime()) || isNaN(d2.getTime()))
      ? 1 : Math.max(1, Math.round((d2 - d1) / 86400000) + 1);
  }
  return String(l?.duration || '').toLowerCase().includes('half') ? Math.max(0.5, d * 0.5) : d;
}
/* Leave approve hote hi employee ke us leave type ke cycle ko update — pending form par depend nahi */
async function syncLeaveCycle(person, leave) {
  if (!person || !leave || leave.status !== 'Approved') return 0;
  const year = String(leave.fromDate || TODAY()).slice(0,4);
  await ensureLeaveCycles(person, year, 'Leave Approved');
  const all = await list('leave_requests');
  const otherUsed = all.filter(l => l.status === 'Approved' && l.id !== leave.id &&
    String(l.staffName||'').trim() === String(person).trim() &&
    l.leaveType === leave.leaveType && String(l.fromDate||'').startsWith(year))
    .reduce((s,l) => s + leaveDays(l), 0);
  const used = otherUsed + leaveDays(leave);
  const cycles = await list('leavecycle');
  let updated = 0;
  for (const c of cycles.filter(c => String(c.staffName||'').trim() === String(person).trim()
    && c.leaveType === leave.leaveType && String(c.cycleYear) === String(year) && c.status !== 'Closed')) {
    await update('leavecycle', c.id, {
      usedDays:used, remainingBalance:Math.max(0, (Number(c.openingBalance)||0) - used),
      lastLeaveDate:leave.fromDate || '', updatedBy:S.user?.name||'system'
    });
    updated++;
  }
  return updated;
}
/* Employee entry karte hi usi data ka offer letter auto-generate — company wala flow */
async function autoOfferFromEmployee(row) {
  const person = row.staffName;
  if (!person) return;
  const key = String(row.email || person).toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
  const offers = await list('offers');
  const existing = offers.find(o => o.candidateName === person ||
    (row.email && (o.email||'').toLowerCase() === String(row.email).toLowerCase()));
  const payload = {
    candidateName: person, empCode: row.empCode || '', email: row.email || '', phone: row.phone || '',
    photo: row.photo || existing?.photo || '',
    position: row.position || '', department: row.department || '',
    offeredSalary: Number(row.monthlyBasic) || 0,
    workingHours: row.workingHours || `${setting('officeStartTime','09:00')} – ${setting('officeEndTime','18:00')}`,
    weeklyOff: row.weeklyOff || setting('workingDays','Monday – Friday'),
    allowances: Number(row.allowances) || 0,
    deductions: Number(row.deductions) || 0,
    issueDate: TODAY(), joiningDate: row.joiningDate || TODAY(),
    status: 'Joined', employeeStatus: '✓ Employee + Salary Ready',
    role: row.role || 'EMPLOYEE', manager: row.manager || '',
    essPassword: row.essPassword || 'Emp@123',
    source: 'Employee Entry', policyRefs: row.policyRefs || []
  };
  const id = existing?.id || 'offer_auto_' + key;
  await upsert('offers', id, payload);
  await runHook('offerJoined', { ...payload, id, source: 'Employee Entry' });
  toast('📄 ' + person + ' ka offer letter bhi ban gaya — Offers me available hai.');
}
const isNewEmp = r => {
  const j = String(r?.joiningDate||'').slice(0,10);
  if (!j) return false;
  const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth()-6);
  return new Date(j) >= cutoff;
};
const SESSION = 'aaq_hrms_user_v2';
const THEME = 'aaq_hrms_theme';

const S = {
  user: null, role: 'ADMIN', baseRole: 'ADMIN', viewAsEss: false, module: 'dashboard', q: '', pendingHash: '',
  data: {}, staff: [], unsubs: [], searchTimer: null, saving: false
};

/* ---------- Reusable Digital Signature Pad (Draw + Type) ---------- */
function sigPadHTML(prefix, existingData = '', existingText = '') {
  return `<div class="sig-box" id="${prefix}_wrap">
    <div class="sig-tabs">
      <button type="button" class="sig-tab active" data-sig-mode="draw" data-sig-prefix="${prefix}">✍️ Draw Signature</button>
      <button type="button" class="sig-tab" data-sig-mode="type" data-sig-prefix="${prefix}">⌨️ Type Name</button>
    </div>
    <div id="${prefix}_drawPane">
      <canvas class="sig-canvas" id="${prefix}_canvas" width="440" height="120"></canvas>
      <div class="sig-actions">
        <button type="button" class="btn btn-sm" id="${prefix}_clear">Clear</button>
        <span style="font-size:11px;color:var(--muted)">Mouse ya finger se sign karein</span>
      </div>
    </div>
    <div id="${prefix}_typePane" class="hidden">
      <input id="${prefix}_text" value="${esc(existingText)}" placeholder="Apna poora naam likhein (signature style me print hoga)" style="width:100%;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--text)">
    </div>
    ${existingData ? `<div style="margin-top:8px;font-size:11px;color:var(--muted)">Current saved signature:
      <img class="sig-preview-img" src="${esc(existingData)}" alt="Saved signature"></div>` : ''}
  </div>`;
}

function mountSigPad(prefix) {
  const canvas = document.getElementById(prefix + '_canvas');
  if (!canvas) return { getSignature: () => ({ data: '', text: '' }) };
  const ctx = canvas.getContext('2d');
  ctx.strokeStyle = '#0F172A';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  let drawing = false, hasStroke = false, mode = 'draw';

  const posOf = e => {
    const r = canvas.getBoundingClientRect();
    const pt = e.touches ? e.touches[0] : e;
    return {
      x: (pt.clientX - r.left) * (canvas.width / r.width),
      y: (pt.clientY - r.top) * (canvas.height / r.height)
    };
  };
  const start = e => { drawing = true; hasStroke = true; const p = posOf(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); e.preventDefault(); };
  const move = e => { if (!drawing) return; const p = posOf(e); ctx.lineTo(p.x, p.y); ctx.stroke(); e.preventDefault(); };
  const stop = () => { drawing = false; };

  canvas.addEventListener('mousedown', start);
  canvas.addEventListener('mousemove', move);
  window.addEventListener('mouseup', stop);
  canvas.addEventListener('touchstart', start, { passive: false });
  canvas.addEventListener('touchmove', move, { passive: false });
  canvas.addEventListener('touchend', stop);

  document.getElementById(prefix + '_clear')?.addEventListener('click', () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasStroke = false;
  });

  document.querySelectorAll(`[data-sig-prefix="${prefix}"]`).forEach(btn => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.sigMode;
      document.querySelectorAll(`[data-sig-prefix="${prefix}"]`).forEach(b => b.classList.toggle('active', b === btn));
      document.getElementById(prefix + '_drawPane')?.classList.toggle('hidden', mode !== 'draw');
      document.getElementById(prefix + '_typePane')?.classList.toggle('hidden', mode !== 'type');
    });
  });

  return {
    getSignature() {
      if (mode === 'type') {
        const text = (document.getElementById(prefix + '_text')?.value || '').trim();
        return { data: '', text };
      }
      return { data: hasStroke ? canvas.toDataURL('image/png') : '', text: '' };
    }
  };
}

function setting(key, fallback) {
  const row = (S.data.settings || []).find(x => x.id === key);
  return row ? row.value : fallback;
}
const isOn = (key, fallback=false) => {
  const v = setting(key, fallback ? 'Yes' : 'No');
  return ['true','yes','enabled','1'].includes(String(v).toLowerCase());
};
const yes = v => ['true','yes','enabled','1'].includes(String(v ?? '').toLowerCase().trim());

/* ---------- Unified Core · Audit / Scoping / Governance helpers (Plan §1, §6) ---------- */
async function audit(action, collection, id, summary, before, after) {
  try {
    const key = 'audit_' + slug(collection || 'app') + '_' + slug(id || 'row') + '_'
      + slug(action) + '_' + String(Date.now()).slice(-7);
    await upsert('audit_logs', key, {
      actor: S.user?.name || S.user?.email || 'system', role: S.role || 'SYSTEM',
      action, collection: collection || '', recordId: String(id || ''),
      summary: String(summary || '').slice(0, 300),
      before: before ? JSON.stringify(before).slice(0, 1500) : '',
      after: after ? JSON.stringify(after).slice(0, 1500) : '',
      scope: isEss() ? 'SELF' : 'COMPANY', at: new Date().toLocaleString('en-IN')
    });
  } catch (e) { /* audit failure business write ko rokta nahi */ }
}
const maskSecret = v => {
  const s = String(v ?? '');
  return !s ? '—' : (s.length <= 4 ? '••' : '••••••' + s.slice(-4));
};
function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = d => d * Math.PI / 180;
  const dLat = rad(Number(lat2) - Number(lat1)), dLng = rad(Number(lng2) - Number(lng1));
  const a = Math.sin(dLat/2)**2 + Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(dLng/2)**2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
/* Attendance cutoff — lock month ya usse purana period badla nahi jata */
function periodLocked(dateStr) {
  const m = String(dateStr || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return false;
  return (S.data.payroll_locks || []).some(l => yes(l.locked) && l.status !== 'Inactive'
    && /^\d{4}-\d{2}$/.test(String(l.month || '')) && m <= String(l.month).slice(0, 7));
}
function pageMeta(k) {
  if (k === 'dashboard') return { title:'Overview', icon:'fa-gauge-high', group:'Workspace' };
  if (k === 'reports') return { title:'Reports & Analytics', icon:'fa-chart-pie', group:'Insights' };
  if (SPECIAL_PAGES[k]) return SPECIAL_PAGES[k];
  return MODULES[k] || { title:k, icon:'fa-circle', group:'HR' };
}
const isSpecial = k => !!SPECIAL_PAGES[k];

/* ---------- Section pages — har sidebar group ki alag HTML page (sab aapas me linked) ---------- */
const SECTIONS = [
  { key:'workspace',     file:'workspace.html',     title:'Workspace',      icon:'fa-house',             groups:['Workspace'] },
  { key:'core-hr',       file:'core-hr.html',       title:'Core HR',        icon:'fa-users',             groups:['Core HR'] },
  { key:'growth',        file:'growth.html',        title:'Growth',         icon:'fa-seedling',          groups:['Growth', 'Talent'] },
  { key:'hr-operations', file:'hr-operations.html', title:'HR Operations',  icon:'fa-clipboard-list',    groups:['HR Operations'] },
  { key:'finance',       file:'finance.html',       title:'Finance System', icon:'fa-indian-rupee-sign', groups:['Finance'] },
  { key:'organization',  file:'organization.html',   title:'Organization',   icon:'fa-sitemap',           groups:['Organization'] },
  { key:'insights',      file:'insights.html',      title:'Insights',       icon:'fa-chart-line',        groups:['Insights'] }
];
function currentSection() {
  const f = String(location.pathname.split('/').pop() || '').toLowerCase();
  return SECTIONS.find(s => s.file === f) || null;
}
const SECTION = currentSection();
/* Modular files (app-v2/index.html + section pages) me links './' se; single-file root AAQ-HRMS.html me 'app-v2/' se */
const STANDALONE_BASE = document.querySelector('script[type="module"][src*="js/app.js"]') ? '' : 'app-v2/';
const sectionByGroup = g => SECTIONS.find(s => s.groups.includes(g)) || null;
const initials = name => String(name || '').trim().split(/\s+/).slice(0,2).map(w => w[0] || '').join('').toUpperCase() || '?';
function avatarHTML(name, photo, cls='') {
  return `<span class="avatar-sm ${cls} ${photo ? 'has-photo' : ''}">${photo
    ? `<img src="${esc(photo)}" alt="">` : esc(initials(name))}</span>`;
}

const isEss = () => !['ADMIN','HR','HR_ADMIN','HRMS','SUPERADMIN','PAYROLL_ADMIN','FINANCE']
  .includes(String(S.role || '').toUpperCase());
const isAdminBase = () => ['ADMIN','HR','HR_ADMIN','HRMS','SUPERADMIN','PAYROLL_ADMIN','FINANCE']
  .includes(String(S.baseRole || S.user?.role || '').toUpperCase());
const ESS_CAN_ADD = ['leave_requests','timeadd','backdate_requests','profile_requests',
  'expense_claims','helpdesk_tickets','employee_documents'];
/* Manager Self-Service — Role=MANAGER ya jinke direct reports hain unhe MSS + approval inbox milega */
function isManager() {
  if (String(S.user?.role || '').toUpperCase() === 'MANAGER') return true;
  const me = essIdentity();
  if (!me?.staffName) return false;
  return (S.data.staffs || []).some(s =>
    String(s.manager || '').trim() === String(me.staffName).trim() && s.id !== me.id);
}
/* Normal ESS employee ko Org Chart / Directory NAHI dikhega — sirf Manager/Admin/HR ko kaam ka view */
const essNav = () => isManager()
  ? [...STAFF_NAV, 'tickets', 'expenses', 'teamview', 'approvals', 'directory']
  : [...STAFF_NAV, 'tickets', 'expenses'];
/* Full-app nav keys + current section page ke keys */
function baseNavKeys() {
  const hidden = k => (k==='offers' && !isOn('showOffers',true)) || (k==='idcards' && !isOn('showIdCards',true));
  if (isEss()) return [...new Set(essNav())];
  return [...new Set(['dashboard', 'myprofile', ...Object.keys(MODULES).filter(k=>!hidden(k)), 'reports',
    ...Object.keys(SPECIAL_PAGES).filter(k=>!['myprofile','myoffer'].includes(k))])];
}
function sectionKeys(sec = SECTION) {
  const keys = baseNavKeys();
  if (!sec) return keys;
  return keys.filter(k => sec.groups.includes(pageMeta(k).group));
}
function sectionDefault(sec = SECTION) {
  if (!sec) return isEss() ? 'myprofile' : 'dashboard';
  return sectionKeys(sec)[0] || '';
}
/* Sidebar chhupana kaafi nahi — direct hash se bhi ESS admin page na khule
   Manager ko Employee 360 (apni team ka) allowed hai — topbar EMP search aur MSS se khulta hai
   Section page sirf apne section ke modules kholta hai — baaki ke liye sidebar Sections links */
const canOpen = k => {
  if (!k) return false;
  const base = !isEss() || essNav().includes(k) || (isManager() && k === 'employee360');
  if (!base) return false;
  return !SECTION || SECTION.groups.includes(pageMeta(k).group);
};

/* ---------- Toast ---------- */
let toastT;
function toast(msg, kind='ok') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = 'toast show ' + (kind === 'err' ? 'err' : 'ok');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.className = 'toast', 2600);
}

/* ---------- Session ---------- */
function loadSession() {
  try { return JSON.parse(localStorage.getItem(SESSION) || 'null'); } catch(e) { return null; }
}
function saveSession(u) { localStorage.setItem(SESSION, JSON.stringify(u)); }
function clearSession() { localStorage.removeItem(SESSION); setEssView(false); }

/* ---------- Login ---------- */
async function doLogin(e) {
  e?.preventDefault();
  const email = ($('#loginEmail')?.value || '').trim().toLowerCase();
  const pass = $('#loginPass')?.value || '';
  const box = $('#loginAlert');
  if (!email || !pass) { box.className='alert error'; box.textContent='Email / EMP Code aur password dono zaroori hain.'; return; }
  box.className='alert'; box.textContent='Sign in ho raha hai...';

  try {
    // 1) Admin — Firestore admins collection (password enforced) + legacy admins
    let admin = null;
    const admins = await findAdmins(email);
    if (admins.length) {
      const a = admins[0];
      if (a.active === false) throw new Error('Ye admin account inactive hai.');
      if (pass !== (a.password || 'Admin@123')) throw new Error('Galat password.');
      admin = { email, name: a.name || 'Administrator', role: a.role || 'ADMIN' };
    } else if (LEGACY_ADMINS.includes(email)) {
      if (pass !== 'Admin@123') throw new Error('Galat password.');
      admin = { email, name: 'Administrator', role: 'ADMIN' };
    }

    // 2) Staff — match by email or EMP Code in staffs collection (password enforced)
    if (!admin) {
      const staff = (await list('staffs')).find(s =>
        (s.email||'').toLowerCase() === email || empCodes(s).includes(email));
      if (staff) {
        const expectedPass = String(staff.essPassword || 'Emp@123');
        if (pass !== expectedPass) throw new Error('Galat password. (Default ESS password: Emp@123)');
        const staffRole = String(staff.role || 'EMPLOYEE').toUpperCase();
        const resolvedRole = ['HR_ADMIN','ADMIN','SUPERADMIN','PAYROLL_ADMIN','FINANCE'].includes(staffRole)
          ? staffRole : (staffRole === 'MANAGER' ? 'MANAGER' : 'ESS');
        const u = { email: (staff.email||'').toLowerCase() || email, loginId: email,
          empCode: staff.empCode || '',
          name: staff.staffName, role: resolvedRole, staffId: staff.id };
        saveSession(u); enterApp(u); audit('Login','sessions',staff.id, resolvedRole + ' login · ' + staff.staffName);
        toast('Welcome ' + u.name + '!'); return;
      }
      /* Naye candidate ka offer bhi ESS login deta hai — pehle letter dekhe, sign karke accept kare */
      const offer = (await list('offers')).find(o =>
        (o.email||'').toLowerCase() === email || empCodes(o).includes(email));
      if (offer) {
        const expectedPass = String(offer.essPassword || 'Emp@123');
        if (pass !== expectedPass) throw new Error('Galat password. (Candidate ESS password: Emp@123)');
        const u = { email: (offer.email||'').toLowerCase() || email, loginId: email,
          empCode: offer.empCode || '',
          name: offer.candidateName, role:'ESS', offerId:offer.id, staffId:null };
        saveSession(u); enterApp(u); audit('Login','sessions',offer.id,'Candidate ESS login · ' + offer.candidateName);
        toast('Welcome ' + u.name + '!'); return;
      }
      throw new Error('Ye Email / EMP Code kisi account se match nahi karta.');
    }

    saveSession(admin); enterApp(admin); audit('Login','sessions',email,'Admin login · ' + admin.role);
    toast('Welcome ' + admin.name + '!');
  } catch (err) {
    box.className = 'alert error';
    box.textContent = '❌ ' + (err.message || 'Login fail ho gaya.');
  }
}

function logout() {
  audit('Logout','sessions','', 'Session logout').catch(()=>{});
  clearSession(); S.user = null; S.pendingHash = ''; S.unsubs.forEach(u=>u()); S.unsubs = [];
  toggleNotifPanel(false);
  $('#appView').classList.add('hidden');
  $('#loginView').classList.remove('hidden');
  if ($('#loginPass')) $('#loginPass').value = '';
}

/* ---------- Shell ---------- */
const STAFF_NAV = ['dashboard','myprofile','myoffer','notifcenter','attendance','leave','timeadd','payroll','documents','idcards','policyacks'];

function navHTML() {
  const keys = SECTION ? sectionKeys() : baseNavKeys();
  const groups = {};
  keys.forEach(k => {
    const m = pageMeta(k);
    (groups[m.group] ||= []).push({ k, label:m.title, icon:m.icon });
  });
  if (SECTION) {
    /* Section page: upar saare 7 section pages ke links (aapas me linked), neeche sirf is section ke modules */
    const secLinks = SECTIONS.map(s => `
      <a class="nav-section-link ${s.key===SECTION.key?'active':''}" href="${STANDALONE_BASE}${s.file}"
        title="${esc(s.title)} page kholein"><i class="fa-solid ${s.icon}"></i>${esc(s.title)}</a>`).join('');
    const fullLink = `<a class="nav-section-link nav-full-link" href="${STANDALONE_BASE}index.html"
        title="Saare modules ek hi page par"><i class="fa-solid fa-table-cells-large"></i>Full App (sab modules)</a>`;
    return `<div class="nav-label">Sections</div>${secLinks}${fullLink}
      ${keys.length ? Object.entries(groups).map(([g, items]) => `
        <div class="nav-label">${esc(g)}</div>
        ${items.map(i => `<a data-nav="${i.k}" class="${S.module===i.k?'active':''}"><i class="fa-solid ${i.icon}"></i>${esc(i.label)}</a>`).join('')}
      `).join('') : `<div class="nav-label">${esc(SECTION.title)}</div>
        <div class="nav-empty">Is section me aapke role ke liye koi module nahi hai — upar se koi aur section kholein.</div>`}`;
  }
  /* Full app: har group ka label uske section page ka link hai */
  return Object.entries(groups).map(([g, items]) => {
    const sec = sectionByGroup(g);
    const label = sec
      ? `<a class="nav-label nav-sec" href="${STANDALONE_BASE}${sec.file}" title="${esc(sec.title)} ka alag page kholein">${esc(g)} <i class="fa-solid fa-arrow-up-right-from-square sec-arrow"></i></a>`
      : `<div class="nav-label">${esc(g)}</div>`;
    return `${label}
      ${items.map(i => `<a data-nav="${i.k}" class="${S.module===i.k?'active':''}"><i class="fa-solid ${i.icon}"></i>${esc(i.label)}</a>`).join('')}`;
  }).join('');
}

function buildShell() {
  $('#sidebarNav').innerHTML = navHTML();
  const chip = $('#roleChip');
  chip.textContent = S.role;
  chip.classList.toggle('switchable', isAdminBase());
  chip.title = isAdminBase() ? 'Click karein: HRMS ⇄ ESS' : 'ESS Portal';
  chip.setAttribute('role', isAdminBase() ? 'button' : '');
  chip.onclick = isAdminBase() ? toggleRoleView : null;
  $('#userName').textContent = S.user?.name || 'User';
  updateAvatar();
  $$('[data-nav]').forEach(a => a.addEventListener('click', () => go(a.dataset.nav)));
  refreshTopEmpSearch();
  updateNotifUI();
  mobileClose();
}

/* Topbar avatar — employee ya offer ki photo (agar lagi ho) warna naam ka initial */
function avatarPhotoFor(user = S.user) {
  if (!user) return '';
  const eu = String(user.email || '').toLowerCase();
  const staff = (S.data.staffs || []).find(x =>
    (eu && String(x.email || '').toLowerCase() === eu) || x.staffName === user.name);
  if (staff?.photo) return staff.photo;
  const offer = (S.data.offers || []).find(x =>
    (eu && String(x.email || '').toLowerCase() === eu) || x.candidateName === user.name);
  return offer?.photo || '';
}
function updateAvatar() {
  const el = $('#userInitial'); if (!el) return;
  const photo = avatarPhotoFor();
  const initial = (S.user?.name || 'U').charAt(0).toUpperCase();
  el.classList.toggle('has-photo', !!photo);
  if (photo) el.innerHTML = `<img src="${esc(photo)}" alt="">`;
  else el.textContent = initial;
}

function refreshTopEmpSearch() {
  const wrap = $('#topEmpSearchWrap'), listEl = $('#topEmpList');
  if (!wrap || !listEl) return;
  const canSearch = !isEss() || isManager();
  wrap.classList.toggle('hidden', !canSearch);
  if (!canSearch) return;
  const me = essIdentity();
  const rows = (S.data.staffs || []).filter(s =>
    !isEss() || String(s.manager || '').trim() === String(me?.staffName || '').trim()
  );
  listEl.innerHTML = rows.map(s => {
    const code = s.empCode || s.id;
    return `<option value="${esc(code)}" label="${esc(s.staffName + ' · ' + (s.department || ''))}">${esc(s.staffName)}</option>`;
  }).join('');
}

function openEmpByQuery(raw) {
  const q = String(raw || '').trim().toLowerCase();
  if (!q) return;
  const staffs = S.data.staffs || [];
  const found = staffs.find(s =>
    empCodes(s).includes(q) ||
    String(s.id || '').toLowerCase() === q ||
    String(s.staffName || '').toLowerCase() === q ||
    String(s.email || '').toLowerCase() === q
  ) || staffs.find(s =>
    String(s.staffName || '').toLowerCase().includes(q) ||
    empCodes(s).some(c => c.includes(q))
  );
  if (!found) { toast('EMP Code "' + raw + '" nahi mila.', 'err'); return; }
  if (isEss() && isManager()) {
    const me = essIdentity();
    if (String(found.manager || '').trim() !== String(me?.staffName || '').trim() && found.id !== me?.id) {
      toast('Manager sirf apni team ka EMP Code search kar sakte hain.', 'err'); return;
    }
  }
  S.emp360 = found.staffName;
  go('employee360');
}

/* Upar wala ADMIN/ESS chip click — admin khud ke ESS view me aa jata hai */
function toggleRoleView() {
  if (!isAdminBase()) { toast('Aap pehle se ESS me hain.'); return; }
  S.viewAsEss = !S.viewAsEss;
  S.role = S.viewAsEss ? 'ESS' : S.baseRole;
  setEssView(S.viewAsEss);
  buildShell();
  go(S.viewAsEss ? 'myprofile' : 'dashboard');
  toast(S.viewAsEss ? 'ESS view chal gaya — aapka apna profile khul gaya.' : 'HRMS Admin view wapas aa gaya.');
}

function essIdentity() {
  const staffs = S.data.staffs || [];
  const me = staffs.find(s =>
    (S.user?.email && (s.email||'').toLowerCase()===S.user.email.toLowerCase()) ||
    s.staffName===S.user?.name);
  if (me) return me;
  if (!isAdminBase()) return null;
  /* Admin ke paas alag staff record nahi hota — ESS dikhane ke liye synthetic identity */
  return { id:'HR-ADMIN', staffName:S.user?.name || 'HR Admin', email:S.user?.email || '',
    phone:'—', department:'HR', position:'HR Administrator', joiningDate:'2026-01-01',
    monthlyBasic:0, status:'Active', __synthetic:true };
}

function enterApp(user) {
  S.user = user;
  S.baseRole = user.role || 'ADMIN';
  S.viewAsEss = isAdminBase() && isEssView();
  S.role = S.viewAsEss ? 'ESS' : S.baseRole;
  $('#loginView').classList.add('hidden');
  $('#appView').classList.remove('hidden');
  S.unsubs.forEach(u=>u()); S.unsubs = [];
  buildShell();
  startWatchers();
  const hash = (location.hash || '').replace('#', '');
  const known = !!(hash && (hash === 'dashboard' || hash === 'reports' || MODULES[hash] || SPECIAL_PAGES[hash]));
  const allowed = known && canOpen(hash);
  const fallback = SECTION ? sectionDefault() : (isEss() ? 'myprofile' : 'dashboard');
  const target = allowed ? hash : fallback;
  /* Manager pages (teamview/approvals/directory/employee360) staffs load hone par allow hoti hain —
     fresh reload par hash yaad rakhein taake data aane ke baad wahi page khule (normal ESS ko blocked hi rahega) */
  if (target) go(target); else { S.module = ''; renderSectionEmpty(); }
  const inThisSection = !SECTION || SECTION.groups.includes(pageMeta(hash || '').group);
  S.pendingHash = (known && !allowed && inThisSection) ? hash : '';
  clockTick();
}

function renderSectionEmpty() {
  const sec = SECTION; if (!sec) return;
  $('#content').innerHTML = `
    <div class="hero"><div class="glow"></div>
      <h1>${esc(sec.title)} <span class="pill blue">Section Page</span></h1>
      <p>Is section me aapke role (${esc(S.role)}) ke liye koi module nahi hai. Neeche se koi aur section kholein ya Full App me saare modules dekhein.</p>
    </div>
    <div class="panel">
      <div class="panel-head"><h2><i class="fa-solid fa-table-cells-large"></i> Saare Section Pages</h2></div>
      <div class="sec-grid">${SECTIONS.map(s => `
        <a class="sec-card ${s.key===sec.key?'active':''}" href="${STANDALONE_BASE}${s.file}">
          <i class="fa-solid ${s.icon}"></i>
          <div><b>${esc(s.title)}</b><span>${esc(s.groups.join(' + '))}</span></div>
        </a>`).join('')}</div>
      <div style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap">
        <a class="btn btn-sm btn-primary" href="${STANDALONE_BASE}index.html"><i class="fa-solid fa-table-cells-large"></i> Full App kholein</a>
        <a class="btn btn-sm" href="${STANDALONE_BASE}workspace.html"><i class="fa-solid fa-house"></i> Workspace</a>
        <a class="btn btn-sm" href="${STANDALONE_BASE}workspace.html#notifcenter"><i class="fa-solid fa-bell"></i> Notifications</a>
      </div>
    </div>`;
  const crumb = $('#crumbNow'); if (crumb) crumb.textContent = sec.title + ' · koi module nahi';
  $$('[data-nav]').forEach(a => a.classList.remove('active'));
}

function go(mod) {
  if (!canOpen(mod)) {
    if (SECTION) {
      /* Section page sirf apne modules dikhata hai — doosre section ka module yahan nahi khulega */
      const first = sectionDefault();
      if (first && mod && mod !== first) toast('Ye module is section page par nahi hai — sidebar ke Sections se us page par jayein.', 'err');
      if (!first) { S.module = ''; S.q = ''; if (location.hash) history.replaceState(null, '', location.pathname); renderSectionEmpty(); return; }
      mod = first;
    } else {
      toast('Ye page ESS access me available nahi hai.', 'err');
      mod = isEss() ? 'myprofile' : 'dashboard';
    }
  }
  S.module = mod; S.q = '';
  if (location.hash !== '#' + mod) history.replaceState(null, '', '#' + mod);
  $$('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === mod));
  const crumb = $('#crumbNow');
  if (crumb) crumb.textContent = mod === 'reports' ? 'Reports' : pageMeta(mod).title;
  render();
}

function mobileOpen() { $('.sidebar').classList.add('open'); $('#sidebarOverlay').style.display='block'; }
function mobileClose() { $('.sidebar').classList.remove('open'); const o=$('#sidebarOverlay'); if(o) o.style.display='none'; }

function clockTick() {
  const el = $('#clock');
  if (el) el.innerHTML = new Date().toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
}
setInterval(clockTick, 1000);

/* ---------- Watchers ---------- */
function startWatchers() {
  const names = [...new Set([...Object.values(MODULES).map(m=>m.collection),
    'staffs', 'settings', 'notifications'])];
  names.forEach(n => {
    S.unsubs.push(watch(n, rows => {
      S.data[n] = rows;
      if (n === 'notifications') updateNotifUI();
      if (n === 'staffs' || n === 'offers') updateAvatar();
      if (n === 'staffs') {
        S.staff = rows.map(r => r.staffName).filter(Boolean);
        backfillEmpCodes();
        if (isEss()) {
          /* Staffs data aane par Manager MSS nav turant sync ho — page reload ke baad bhi */
          const showMss = isManager();
          const hasMss = !!$('#sidebarNav [data-nav="teamview"]');
          if (showMss !== hasMss) {
            buildShell();
            if (!canOpen(S.module)) go(showMss ? 'teamview' : 'myprofile');
          }
        }
        refreshTopEmpSearch();
        if (S.pendingHash && canOpen(S.pendingHash)) {
          const target = S.pendingHash; S.pendingHash = '';
          go(target);
          return;
        }
      }
      if (S.saving) return;
      if (S.module === 'dashboard' || S.module === 'reports' || LIVE_VIEWS.includes(S.module) || S.module === n ||
          moduleCollection(S.module) === n || DEPENDENTS[n]?.includes(S.module)) render();
    }, err => toast('Firestore read error: ' + err.message, 'err')));
  });
}

/* ---------- Workflow hooks ---------- */
async function notifyHR(title, message, type = 'Info', key = '') {
  try {
    const id = 'hr_' + (slug(key || title) || Date.now());
    await upsert('notifications', id, {
      title, message, type, audience: 'HR', active: true,
      dateStr: new Date().toLocaleString('en-IN'), updatedBy: S.user?.name || 'system'
    });
  } catch (e) { /* notification failure business write ko rokta nahi */ }
}

const employmentLogId = (person, type, date) =>
  'emplog_' + slug(person) + '_' + slug(type) + '_' + String(date || TODAY()).slice(0,10);

/* ---------- Unified Record Verification flow ----------
   Pending -> Verified / Rejected (dono taraf change allowed).
   Har decision: employee master (recordVerified/kycStatus), verification_records,
   employee_documents, employment_log aur HR notification sync hota hai. */
const VERIF_DOC_PENDING = ['Pending Verification','Expiring','Expired'];
const verifStatusOf = s => ({
  'Verified':'Verified', 'Valid':'Verified', 'Rejected':'Rejected',
  'Pending':'Pending', 'Pending Verification':'Pending'
}[s] || 'Pending');

async function syncDocVerificationRecord(doc, status) {
  const person = String(doc?.staffName || '').trim();
  if (!person) return;
  const by = doc?.verifiedBy || S.user?.name || 'HR';
  await upsert('verification_records', 'ver_' + slug(person) + '_doc_' + slug(doc.id || doc.docType), {
    staffName: person, verificationType: 'Documents',
    verifiedBy: by, verifiedOn: TODAY(),
    remark: (doc.docType || 'Document') + ' — ' + status + (doc.docNumber ? ' (' + doc.docNumber + ')' : ''),
    status, sourceId: doc.id || '', updatedBy: S.user?.name || 'system'
  });
}

async function syncEmployeeVerification(person, opts = {}) {
  person = String(person || '').trim();
  if (!person) return 'Pending';
  const [staffs, vers, docs] = await Promise.all([
    list('staffs'), list('verification_records'), list('employee_documents')
  ]);
  const emp = staffs.find(s => String(s.staffName||'').trim() === person);
  const byEmp = r => String(r.staffName||'').trim() === person && r.status !== 'Archived';
  const vRows = vers.filter(byEmp);
  const dRows = docs.filter(byEmp);
  const states = [...vRows, ...dRows].map(r => verifStatusOf(r.status));
  let final = 'Pending';
  if (states.includes('Rejected')) final = 'Rejected';
  else if (states.includes('Pending') || !states.length) final = 'Pending';
  else final = 'Verified';

  const lastDecision = [...vRows, ...dRows]
    .filter(r => ['Verified','Rejected'].includes(r.status))
    .sort((a,b) => String(b.verifiedOn||'').localeCompare(String(a.verifiedOn||'')))[0];
  const patch = {
    recordVerified: final,
    kycStatus: final === 'Verified' ? 'Verified' : (vRows.length || dRows.length ? 'Submitted' : 'Pending'),
    verifiedBy: final === 'Verified' ? (opts.verifiedBy || lastDecision?.verifiedBy || S.user?.name || 'HR') : '',
    verifiedOn: final === 'Verified' ? (opts.verifiedOn || lastDecision?.verifiedOn || TODAY()) : ''
  };
  if (emp && Object.entries(patch).some(([k,v]) => String(emp[k]||'') !== String(v||'')))
    await update('staffs', emp.id, patch);

  /* Verification ka apna log ID — Status / Exit log se kabhi collide nahi karta */
  await upsert('employment_log', employmentLogId(person, 'Record Verification ' + final, TODAY()), {
    staffName: person, changeType: 'Record Verification', effectiveDate: TODAY(),
    remark: `${final} — ${opts.label || 'Record Verification'} (${vRows.length} records, ${dRows.length} documents)`,
    status: final === 'Verified' ? 'Approved' : final === 'Rejected' ? 'Rejected' : 'Pending',
    updatedBy: patch.verifiedBy || S.user?.name || 'system'
  });
  await audit('Verification', opts.collection || 'verification_records', opts.id || person,
    `${final}: ${person} — ${opts.label || 'Record Verification'}`, null, patch);
  await notifyHR(`Record ${final} — ${person}`,
    `${opts.label || 'Verification'} ${final.toLowerCase()} by ${patch.verifiedBy || S.user?.name || 'HR'}. Employee status = ${final}.`,
    final === 'Verified' ? 'Success' : 'Warning',
    'recver_' + slug(person) + '_' + final + '_' + TODAY());
  return final;
}

/* Verify / Reject ka single entry point — table action, queue, Approval Inbox, Employee 360 sab yahin se */
async function applyVerificationDecision(col, id, status, extra = {}) {
  if (!isAdminBase()) { toast('Sirf Admin/HR verification change kar sakta hai.', 'err'); return; }
  const item = (S.data[col] || []).find(r => r.id === id) || extra.item || {};
  const person = String(item.staffName || extra.staffName || '').trim();
  if (!person) { toast('Employee select nahi mila.', 'err'); return; }
  const by = S.user?.name || 'HR';
  const patch = { status, verifiedBy: by, verifiedOn: TODAY(), updatedBy: by };
  await update(col, id, patch);
  const label = col === 'employee_documents'
    ? (item.docType || 'Document') + (item.docNumber ? ' • ' + item.docNumber : '')
    : (item.verificationType || 'Record Verification');
  if (col === 'employee_documents') {
    await syncDocVerificationRecord({ ...item, ...patch }, status);
    const final = await syncEmployeeVerification(person, {
      verifiedBy: by, verifiedOn: TODAY(),
      label: label + ' ' + status, collection: col, id
    });
    toast('✔ ' + label + ' ' + status + ' — Employee verification: ' + final + '.');
  } else {
    const final = await syncEmployeeVerification(person, {
      verifiedBy: by, verifiedOn: TODAY(),
      label: label + ' ' + status, collection: col, id
    });
    toast('✔ ' + person + ' — Record ' + final + ', Employee + Employment Log update.');
  }
}
/* Natural-key modules — baar baar save karne par duplicate nahi, existing record sync */
function deterministicId(mod, p) {
  const keyOf = (...parts) => slug(parts.filter(Boolean).join('_')) || 'row';
  if (mod.collection === 'staffs') return 'staff_' + keyOf(p.email || p.staffName, p.phone);
  if (mod.collection === 'offers') return 'offer_' + keyOf(p.email || p.candidateName, p.position);
  if (mod.collection === 'policies') return 'pol_' + keyOf(p.title);
  /* Attendance natural key = employee + date — quick punch aur Manager Mark Att. ek hi record update karein */
  if (mod.collection === 'attendance') return 'att_' + slug(p.staffName) + '_' + String(p.date || TODAY()).slice(0,10);
  if (mod.collection === 'profile_requests') return 'profile_req_' + keyOf(p.staffName, p.reason || p.requestedOn);
  const fixed = {
    org_departments:'org_dep_', org_designations:'org_des_', org_grades:'org_grd_',
    org_costcenters:'org_cc_', org_shifts:'org_shift_', org_holidays:'org_hol_',
    leave_types:'leavetype_', approval_flows:'flow_', requisitions:'req_',
    interviews:'int_', onboarding_tasks:'onb_', offboarding_tasks:'offb_',
    salary_structures:'salstruct_', payroll_locks:'paylock_', punch_logs:'punch_',
    expense_claims:'expense_', helpdesk_tickets:'ticket_'
  }[mod.collection];
  if (fixed) {
    const part = p.name || p.title || p.gradeName || p.code || p.shiftName || p.module
      || p.staffName || p.candidateName || p.subject || p.month || 'row';
    const second = p.level || p.dueDate || p.claimDate || p.raisedOn || p.effectiveFrom || p.punchTime || p.direction;
    return fixed + keyOf(part, second);
  }
  return null;
}

async function runHook(hook, row) {
  if (hook === 'employeeEntry') return autoOfferFromEmployee(row);
  if (hook !== 'offerJoined') return runLinkedHook(hook, row);
  const person = row.candidateName || row.staffName;
  if (!person) return;
  const joining = row.joiningDate || TODAY();
  const month = joining.slice(0, 7);
  const basic = Number(row.offeredSalary) || 0;
  const key = String(row.email || person).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

  /* 1) Employee — offer se direct, existing ho to sync (deterministic ID) */
  const staffs = await list('staffs');
  const existing = staffs.find(s => s.staffName === person || (row.email && s.email === row.email))
    || await get('staffs', 'offer_staff_' + key);
  const staffData = {
    staffName: person, empCode: row.empCode || existing?.empCode || nextEmpCode(staffs),
    email: row.email || existing?.email || '', phone: row.phone || existing?.phone || '',
    photo: row.photo || existing?.photo || '',
    role: row.role || existing?.role || 'EMPLOYEE',
    manager: row.manager || existing?.manager || '',
    essPassword: row.essPassword || existing?.essPassword || 'Emp@123',
    department: row.department || existing?.department || '', position: row.position || existing?.position || '',
    joiningDate: joining, monthlyBasic: basic,
    status: (existing && ['Exited','Inactive'].includes(existing.status)) ? existing.status : 'Active',
    source: row.source || 'Offer Letter'
  };
  if (existing) await update('staffs', existing.id, staffData);
  else await upsert('staffs', 'offer_staff_' + key, staffData);

  /* 2) Payroll — joining month ka record. ID fixed → kitni baar bhi save karein duplicate nahi */
  const [yy, mm] = month.split('-').map(Number);
  const days = new Date(yy, mm, 0).getDate();
  const payId = 'offer_pay_' + key + '_' + month;
  const payDoc = await get('payroll', payId);
  if (!payDoc) {
    await upsert('payroll', payId, {
      staffName: person, month, basicSalary: basic, workingDays: days,
      presentDays: 0, lateDays: 0, halfDays: 0, absentDays: 0, paidDays: 0,
      earnedBasic: 0, overtimeMinutes: 0, overtimePay: 0,
      allowances: 0, deductions: 0, loanDeduction: 0, adjustment: 0, netSalary: 0,
      status: 'Draft', source: row.source || 'Offer Letter'
    });
  } else {
    /* Basic badla to salary dobara calculate — attendance/adjustment waise hi rahein */
    const calc = computeValues(MODULES.payroll, { ...payDoc, basicSalary: basic });
    await update('payroll', payId, {
      basicSalary: basic, earnedBasic: calc.earnedBasic,
      overtimePay: calc.overtimePay, netSalary: calc.netSalary
    });
  }

  /* 3) Leave Cycle — joining year ke saare leave types (fixed ID, duplicate nahi) */
  const year = String(joining).slice(0, 4);
  await ensureLeaveCycles(person, year, 'Offer Joined');

  /* 4) Offer par bhi nishan — Employee + Salary ready */
  const offers = await list('offers');
  const offer = offers.find(o => o.id === row.id || (row.email && o.email === row.email)
    || o.candidateName === person);
  if (offer) await update('offers', offer.id, { employeeStatus: '✓ Employee + Salary Ready' });

  /* 5) Onboarding checklist — hire ke saath hi KYC/bank/ID/orientation tasks ban jate hain */
  const onboardingTasks = [
    ['KYC documents upload','HR'], ['Bank details verify','Finance'],
    ['ID card issue','Admin'], ['Join orientation','Manager']
  ];
  for (const [task, owner] of onboardingTasks)
    await upsert('onboarding_tasks', 'onb_' + key + '_' + slug(task), {
      staffName:person, task, owner, dueDate:joining, status:'Pending', source:'Auto · Offer Joined'
    });

  /* 6) Policies bhi assign — direct Joined mark karne par bhi employee ko policy milegi */
  const pol = await assignPolicies(person, row.policyRefs ? row : offer);
  await notifyHR('Joining completed — ' + person,
    person + ' employee, Payroll (' + month + ') aur 4 leave types ka Leave Cycle add ho gaya. ' + pol.total + ' policies assign hain.',
    'Success', 'offer_join_' + (row.id || person));
  toast('✅ ' + person + ' — Employee, Payroll (' + month + '), 4 Leave Cycles + ' + pol.total + ' policies ready.');
}

/* Baaki modules ke cross-module hooks — ek action doosre module ko update karta hai */
async function runLinkedHook(hook, row) {
  const person = row.staffName || row.candidateName;
  if (!person) return;
  const staffs = await list('staffs');
  const emp = staffs.find(s => String(s.staffName||'').trim() === String(person).trim());
  const month = row.month || THIS_MONTH();
  if (hook === 'offerAccepted') {
    const offer = (await list('offers')).find(o => o.id === row.id ||
      (row.email && (o.email||'').toLowerCase() === String(row.email).toLowerCase()) ||
      o.candidateName === person);
    const pol = await assignPolicies(person, offer || row);
    const year = String(offer?.joiningDate || TODAY()).slice(0, 4);
    await ensureLeaveCycles(person, year, 'Offer Accepted');
    /* Offer accept karte hi employee record (agar na ho) ready ho jaye taaki Attendance & Leaves turant chalein */
    const key = slug(offer?.email || person);
    const existingStaff = staffs.find(s => String(s.staffName||'').trim() === String(person).trim()
      || (offer?.email && (s.email||'').toLowerCase() === String(offer.email).toLowerCase()));
    if (!existingStaff) {
      const empCode = offer?.empCode || nextEmpCode(staffs);
      await upsert('staffs', 'offer_staff_' + key, {
        staffName: person, empCode, role: offer?.role || 'EMPLOYEE',
        manager: offer?.manager || '',
        essPassword: offer?.essPassword || 'Emp@123',
        email: offer?.email || row.email || '', phone: offer?.phone || row.phone || '',
        photo: offer?.photo || row.photo || '',
        department: offer?.department || row.department || '',
        position: offer?.position || row.position || '',
        joiningDate: offer?.joiningDate || TODAY(),
        monthlyBasic: Number(offer?.offeredSalary) || 0,
        allowances: Number(offer?.allowances) || 0,
        deductions: Number(offer?.deductions) || 0,
        status: 'Active', source: 'Offer Accepted'
      });
    } else if (offer && (offer.role || offer.manager || offer.photo)) {
      /* Offer me select kiya gaya role/manager/photo staff master par bhi apply karein */
      const patch = {};
      if (offer.role) patch.role = offer.role;
      if (offer.manager) patch.manager = offer.manager;
      if (offer.photo && existingStaff.photo !== offer.photo) patch.photo = offer.photo;
      if (Object.keys(patch).length) await update('staffs', existingStaff.id, patch);
    }
    if (offer) await update('offers', offer.id, {
      acceptedOn: TODAY(), policyStatus: pol.total + ' offer policies accepted'
    });
    const signedAccept = !!(row.candidateSignature || row.candidateSignatureText);
    await notifyHR('Offer accepted — ' + person,
      person + (signedAccept ? ' ne sign karke offer accept kiya.' : ' ne offer accept kiya.') + ' Leave balances aur Attendance ready hain.',
      'Success', 'offer_accept_' + (row.id || person));
    toast('✅ ' + person + ' — Offer signed & accepted! Leaves, Attendance aur Policies ready hain.');
  } else if (hook === 'applyLeaveCycle') {
    const done = await syncLeaveCycle(person, { ...row, status:'Approved' });
    await notifyHR('Leave approved — ' + person,
      (row.leaveType||'Leave') + ' ' + (row.fromDate||'') + ' → ' + (row.toDate||'') +
      ' (' + leaveDays(row) + ' din) — ' + done + ' leave cycle update ho gaya.',
      'Success', 'leave_approve_' + (row.id || slug(person) + '_' + slug(row.leaveType) + '_' + String(row.fromDate||'')));
    toast('✅ ' + person + ' — ' + leaveDays(row) + ' din ka leave cycle update ho gaya.');
  } else if (hook === 'ackPolicy') {
    const ack = (await list('policy_acknowledgements')).find(a =>
      a.id === row.id || (a.staffName === person && a.policyTitle === (row.policyTitle || row.title)));
    const ackId = ack?.id || 'policy_' + slug(person) + '_' + slug(row.policyTitle || row.title);
    await upsert('policy_acknowledgements', ackId, {
      staffName:person, policyTitle:row.policyTitle || row.title || 'Company Policy',
      status:'Acknowledged', acknowledgedDate:TODAY(), source:'HR', updatedBy:S.user?.name||'system'
    });
    await notifyHR('Policy acknowledged — ' + person,
      (row.policyTitle || row.title || 'Company Policy') + ' ko ' + person + ' ne acknowledge kiya.',
      'Success', 'policy_ack_' + slug(person) + '_' + slug(row.policyTitle || row.title));
    toast('✅ Policy acknowledge ho gayi — date record ho gayi.');
  } else if (hook === 'applyProfileChange') {
    if (emp) {
      const patch = {};
      ['phone','email','address','bankAccount'].forEach(k => { if (row[k]) patch[k] = row[k]; });
      if (Object.keys(patch).length) await update('staffs', emp.id, patch);
      await upsert('employment_log', employmentLogId(person,'Profile Update',TODAY()), {
        staffName:person, changeType:'Profile Update',
        effectiveDate:TODAY(), remark:'ESS profile request approved — ' + Object.keys(patch).join(', '),
        status:'Approved', updatedBy:S.user?.name||'system' });
    }
    toast('✅ ' + person + ' — profile request approve, Employee master update + log add.');
  } else if (hook === 'verifyEmployee' || hook === 'rejectEmployee' || hook === 'verifyDocument') {
    const isDoc = hook === 'verifyDocument';
    const status = ['Verified','Rejected'].includes(row.status) ? row.status : (hook === 'rejectEmployee' ? 'Rejected' : 'Verified');
    const by = row.verifiedBy || row.approvedBy || S.user?.name || 'HR';
    const col = isDoc ? 'employee_documents' : 'verification_records';
    /* Approval Inbox / form se aaye ho to verifiedBy + verifiedOn stamp karo */
    if (row.id) await update(col, row.id, { verifiedBy: by, verifiedOn: TODAY() });
    const label = isDoc ? ((row.docType||'Document') + ' ' + status)
      : ((row.verificationType||'Record Verification') + ' ' + status);
    if (isDoc) await syncDocVerificationRecord({ ...row, status, verifiedBy: by }, status);
    const final = await syncEmployeeVerification(person, {
      verifiedBy: by, verifiedOn: TODAY(), label, collection: col, id: row.id
    });
    toast('✅ ' + label + ' — ' + person + ' verification: ' + final + '.');
  } else if (hook === 'applyTransfer') {
    if (emp) await update('staffs', emp.id, { department: row.toBranch || emp.department, branch: row.toBranch || '' });
    await upsert('employment_log', employmentLogId(person,'Transfer',row.effectiveDate), {
      staffName:person, changeType:'Transfer',
      effectiveDate:row.effectiveDate || TODAY(), remark:(row.fromBranch||'—') + ' → ' + (row.toBranch||'—'),
      status:'Approved', updatedBy:S.user?.name||'system' });
    toast('✅ ' + person + ' — Transfer applied, Employee department + Log update.');
  } else if (hook === 'markExited') {
    if (emp) await update('staffs', emp.id, { status:'Exited', exitDate: row.exitDate || TODAY() });
    await upsert('employment_log', employmentLogId(person,'Status',row.exitDate), {
      staffName:person, changeType:'Status', effectiveDate:row.exitDate || TODAY(),
      remark:'Exit interview completed — ' + String(row.reason||'').slice(0,60), status:'Approved',
      updatedBy:S.user?.name||'system' });
    /* Offboarding clearance + Full & Final — exit interview complete hote hi auto */
    const key = slug(person);
    for (const [task, owner] of [
      ['IT clearance — laptop / accounts','IT'], ['Finance clearance — loans / advances','Finance'],
      ['Admin clearance — ID card / assets','Admin'], ['Manager sign-off','Manager'],
      ['Full & Final Settlement','HR']
    ]) await upsert('offboarding_tasks', 'offb_' + key + '_' + slug(task), {
      staffName:person, task, owner, dueDate:row.exitDate || TODAY(), amount:0,
      status:'Pending', source:'Auto · Exit Interview'
    });
    await notifyHR('Exit checklist created — ' + person,
      person + ' ke liye IT/Finance/Admin/Manager clearance aur Full & Final settlement task ban gaye.',
      'Info', 'exit_checklist_' + key);
    toast('⚠ ' + person + ' — Exited + offboarding checklist (FnF) add ho gaya.');
  } else if (hook === 'snapshotPayslip') {
    /* Immutable snapshot — approve/paid ke baad master salary badle to ye nahi badlega */
    const pay = (await list('payroll')).find(p => p.id === row.id || (p.staffName === person && p.month === month));
    if (!pay) return;
    const fields = ['staffName','month','basicSalary','paidDays','earnedBasic','overtimePay',
      'allowances','deductions','loanDeduction','adjustment','netSalary'];
    const snap = Object.fromEntries(fields.map(k => [k, pay[k]]));
    await upsert('payslips', 'payslip_' + slug(person) + '_' + String(pay.month || month), {
      ...snap, frozenOn:new Date().toLocaleString('en-IN'),
      source:'Payroll ' + (row.status || pay.status || 'Approved'), status:'Frozen'
    });
    toast('🔒 ' + person + ' · ' + (pay.month||month) + ' — payslip freeze ho gaya (immutable snapshot).');
  } else if (hook === 'expenseApproved') {
    await notifyHR('Expense approved — ' + person,
      (row.claimType||'Expense') + ' ' + money(row.amount) + ' — ' + person + ' ka claim approve ho gaya.',
      'Success', 'expense_' + slug(person) + '_' + slug(row.claimDate || TODAY()));
    toast('✅ ' + person + ' — expense claim approve ho gaya.');
  } else if (hook === 'payrollPaid') {
    /* Employee khali ho to usi month ke saare payment requests se log lein — silent no-op nahi */
    const reqs = await list('payment_requests');
    const people = person ? [person] : [...new Set(reqs
      .filter(r => r.month === month && (!row.department || r.department === row.department))
      .map(r => r.staffName).filter(Boolean))];
    if (!people.length) {
      toast('⚠ Is payment request me employee select nahi — payroll update nahi hua.', 'err');
      return;
    }
    const payRows = await list('payroll'), ledRows = await list('salary_ledger');
    let updated = 0;
    for (const who of people) {
      const pay = payRows.find(p => p.staffName === who && p.month === month);
      if (pay) { await update('payroll', pay.id, { status:'Paid' }); updated++; }
      const led = ledRows.find(x => x.staffName === who && x.month === month);
      if (led) await update('salary_ledger', led.id, { status:'Paid' });
    }
    const summary = (await list('payment_summary')).find(x => x.month === month &&
      (!row.department || x.department === row.department));
    if (summary) await update('payment_summary', summary.id, { status:'Paid' });
    toast('✅ ' + people.length + ' employee (' + month + ') — ' + updated + ' payroll record Paid.');
  }
}

function moduleCollection(k) { return MODULES[k]?.collection || null; }

/* Live dashboard-style ESS views — inka data kai collections se aata hai, isliye kisi bhi change par refresh */
const LIVE_VIEWS = ['employee360', 'approvals', 'teamview', 'notifcenter'];

/* Jab attendance / leave / timeadd / loans badlein to linked modules bhi refresh */
const DEPENDENTS = {
  attendance:['payroll','attendancesheet','myprofile'], timeadd:['payroll'], loans:['payroll'],
  leave_requests:['leavecycle','myprofile'],
  leavecycle:['myoffer','myprofile','leave','teamview','employee360'],
  employee_documents:['myoffer','myprofile','employee360','documents'],
  payroll:['salaryledger','tds','professionaltax','monthlybudget','paymentsummary'],
  staffs:['employees','employee360','myprofile'],
  offers:['myoffer','myprofile','employee360'],
  policies:['myprofile','employee360','policyacks'],
  policy_acknowledgements:['myprofile','employee360','policyacks']
};

function rowsFor(k) {
  const mod = MODULES[k];
  if (!mod) return [];
  let rows = S.data[mod.collection] || [];
  if (isEss()) rows = rows.filter(r => r.staffName === S.user?.name);
  return rows;
}

/* ---------- Render ---------- */
function render() {
  if (SECTION && !S.module) return renderSectionEmpty();
  if (S.module === 'dashboard') return renderDashboard();
  if (S.module === 'reports') return renderReports();
  if (S.module === 'notifcenter') return renderNotifCenter();
  if (S.module === 'myprofile') return renderMyProfile();
  if (S.module === 'myoffer') return renderMyOffer();
  if (S.module === 'approvals') return renderApprovals();
  if (S.module === 'employee360') return renderEmployee360();
  if (S.module === 'teamview') return renderTeamView();
  if (S.module === 'directory') return renderDirectory();
  if (S.module === 'notifications') return renderNotifications();
  if (S.module === 'settings') return renderSettings();
  return renderModule(S.module);
}

/* ---------- Quick Attendance Punch Helper (ESS & Offer-Accepted Employees) ---------- */
function currentHHMM() {
  const d = new Date();
  return String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}

function quickPunchHTML(who) {
  if (!who) return '';
  const today = TODAY();
  const log = (S.data.attendance || []).find(a =>
    String(a.staffName||'').trim() === String(who).trim() && String(a.date||'').slice(0,10) === today);
  const locked = periodLocked(today);
  return `<div class="punch-bar">
    <div>
      <div style="font-size:11px;font-weight:800;color:var(--muted);text-transform:uppercase">Today's Attendance (${esc(today)})</div>
      <div style="font-size:14px;font-weight:700;margin-top:2px">${log
        ? `In: <b>${esc(log.inTime || '—')}</b>${log.outTime ? ` · Out: <b>${esc(log.outTime)}</b>` : ' · Shift Active'} <span class="pill ${pillClass(log.status)}">${esc(log.status || 'Present')}</span>`
        : 'Aaj punch nahi laga hai — neeche se Punch In karein'}</div>
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${locked ? '<span class="pill amber">Payroll Cutoff Locked</span>' : (!log
        ? `<button class="btn btn-primary btn-sm" id="qpInOffice"><i class="fa-solid fa-right-to-bracket"></i> Punch In</button>
           <button class="btn btn-sm" id="qpInWfh"><i class="fa-solid fa-house-laptop"></i> Punch In (WFH)</button>`
        : (!log.outTime
          ? `<button class="btn btn-danger btn-sm" id="qpOut"><i class="fa-solid fa-right-from-bracket"></i> Punch Out</button>`
          : `<span class="pill green"><i class="fa-solid fa-check"></i> Day Logged</span>`))}
    </div>
  </div>`;
}

function bindQuickPunch(who) {
  if (!who) return;
  const today = TODAY();
  const doPunch = async (mode) => {
    if (periodLocked(today)) { toast('Ye month payroll lock ho chuka hai.', 'err'); return; }
    const time = currentHHMM();
    const cutoff = setting('lateCutoff', '');
    const status = (cutoff && time > cutoff) ? 'Late Mark' : 'Present';
    const id = 'att_' + slug(who) + '_' + today;
    const row = {
      id, staffName: who, date: today, inTime: time, outTime: '',
      shift: mode === 'WFH' ? 'WFH' : 'General',
      geoStatus: mode === 'WFH' ? 'Not Checked' : 'Inside',
      status, approval: 'Approved', remark: mode === 'WFH' ? 'ESS WFH Punch' : 'ESS Web Punch',
      updatedBy: S.user?.name || who
    };
    await upsert('attendance', id, row);
    await audit('Create', 'attendance', id, 'ESS Punch In (' + mode + ') · ' + who);
    /* Turant UI update — watcher snapshot ka wait kiye bina */
    S.data.attendance = [...(S.data.attendance || []).filter(a => a.id !== id), row];
    render();
    toast('✅ Punch In ho gaya (' + time + ')!');
  };
  $('#qpInOffice')?.addEventListener('click', () => doPunch('OFFICE'));
  $('#qpInWfh')?.addEventListener('click', () => doPunch('WFH'));
  $('#qpOut')?.addEventListener('click', async () => {
    const log = (S.data.attendance || []).find(a =>
      String(a.staffName||'').trim() === String(who).trim() && String(a.date||'').slice(0,10) === today);
    if (!log) return;
    const outTime = currentHHMM();
    await update('attendance', log.id, { outTime, updatedBy: S.user?.name || who });
    await audit('Update', 'attendance', log.id, 'ESS Punch Out (' + outTime + ') · ' + who);
    S.data.attendance = (S.data.attendance || []).map(a => a.id === log.id ? { ...a, outTime } : a);
    render();
    toast('✅ Punch Out ho gaya (' + outTime + ')!');
  });
}

/* ---------- Photo upload — center square crop + JPEG compress (topbar / profile / ID card) ---------- */
function compressImage(file, maxSize = 420, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('File nahi mili'));
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File read fail'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Image samajh nahi aayi'));
      img.onload = () => {
        try {
          const side = Math.min(img.width, img.height);
          const size = Math.max(64, Math.min(Number(maxSize) || 420, side || 420));
          const c = document.createElement('canvas');
          c.width = size; c.height = size;
          const ctx = c.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size);
          ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, size, size);
          resolve(c.toDataURL('image/jpeg', quality));
        } catch (err) { reject(err); }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------- Unified Document Upload & Viewer (Offer / Profile / Employee 360) ---------- */
function readFileSafe(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve({ fileName: '', fileData: '' });
    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read fail'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve({ fileName: file.name, fileData: String(reader.result || '').slice(0, 350000) });
        img.onload = () => {
          const maxW = 900;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const c = document.createElement('canvas');
          c.width = Math.round(img.width * scale);
          c.height = Math.round(img.height * scale);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          resolve({ fileName: file.name, fileData: c.toDataURL('image/jpeg', 0.72) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    } else if (file.size <= 350 * 1024) {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read fail'));
      reader.onload = () => resolve({ fileName: file.name, fileData: String(reader.result || '') });
      reader.readAsDataURL(file);
    } else {
      resolve({ fileName: file.name + ' (large file — ref only)', fileData: '' });
    }
  });
}

function onboardingDocsHTML(who, allowVerify = false) {
  if (!who) return '';
  const docs = (S.data.employee_documents || []).filter(d =>
    String(d.staffName||'').trim() === String(who).trim() && d.status !== 'Archived');
  const types = ['PAN Card','Aadhaar Card','Bank Proof','Photo','Passport','Education / Degree','Relieving / Experience','Other'];
  return `<div class="panel" id="unifiedDocsPanel">
    <div class="panel-head">
      <h2><i class="fa-solid fa-folder-open"></i> Onboarding &amp; KYC Documents — Upload &amp; View</h2>
      <span class="pill blue">${docs.length} uploaded</span>
    </div>
    <div class="doc-upload-grid">
      <div class="field"><label>Document Type</label>
        <select id="uDocType">${types.map(t=>`<option>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Document Number / Ref</label>
        <input id="uDocNum" placeholder="e.g. ABCDE1234F"></div>
      <div class="field"><label>Select File (Photo / PDF)</label>
        <input id="uDocFile" type="file" accept="image/*,.pdf"></div>
      <div class="field" style="display:flex;align-items:flex-end">
        <button type="button" class="btn btn-primary btn-sm btn-block" id="uDocSave">
          <i class="fa-solid fa-cloud-arrow-up"></i> Upload Document</button></div>
    </div>
    ${docs.length ? `<div class="doc-upload-grid">${docs.map(d => `<div class="doc-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <b style="font-size:12px">${esc(d.docType || 'Document')}</b>
        <span class="pill ${pillClass(d.status === 'Verified' ? 'Approved' : d.status === 'Rejected' ? 'Rejected' : 'Pending')}">${esc(d.status || 'Pending Verification')}</span>
      </div>
      <div style="font-size:11px;color:var(--muted)">No: <b>${esc(d.docNumber || '—')}</b><br>File: ${esc(d.fileName || '—')}</div>
      ${d.fileData && String(d.fileData).startsWith('data:image/')
        ? `<img class="doc-thumb" src="${esc(d.fileData)}" alt="${esc(d.docType)}">`
        : (d.fileData ? `<div style="font-size:11px;color:var(--primary)"><i class="fa-solid fa-file-pdf"></i> File attached</div>` : '')}
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:auto">
        ${d.fileData ? `<button type="button" class="btn btn-sm" data-doc-preview="${esc(d.id)}"><i class="fa-solid fa-eye"></i> View</button>
          <button type="button" class="btn btn-sm" data-doc-download="${esc(d.id)}"><i class="fa-solid fa-download"></i> Download</button>` : ''}
        ${allowVerify && d.status !== 'Verified' ? `<button type="button" class="btn btn-sm" style="background:var(--success-soft);color:var(--success)" data-doc-verify="${esc(d.id)}|Verified">Verify</button>` : ''}
        ${allowVerify && d.status !== 'Rejected' ? `<button type="button" class="btn btn-sm" style="background:var(--danger-soft);color:var(--danger)" data-doc-verify="${esc(d.id)}|Rejected">Reject</button>` : ''}
      </div>
    </div>`).join('')}</div>` : '<div class="empty">Abhi koi document upload nahi hua — upar se PAN / Aadhaar / Photo upload karein.</div>'}
  </div>`;
}

function bindOnboardingDocs(who) {
  if (!who) return;
  $('#uDocSave')?.addEventListener('click', async () => {
    const docType = $('#uDocType')?.value || 'PAN Card';
    const docNumber = ($('#uDocNum')?.value || '').trim();
    const file = $('#uDocFile')?.files?.[0];
    if (!docNumber && !file) { toast('Document number ya file select karein.', 'err'); return; }
    try {
      const { fileName, fileData } = await readFileSafe(file);
      const id = 'doc_' + slug(who) + '_' + slug(docType) + '_' + String(Date.now()).slice(-6);
      await upsert('employee_documents', id, {
        staffName: who, docType, docNumber, fileName: fileName || docNumber, fileData,
        issueDate: TODAY(), status: 'Pending Verification', uploadedBy: S.user?.name || who
      });
      await audit('Create', 'employee_documents', id, 'Document uploaded: ' + docType + ' · ' + who);
      toast('✅ ' + docType + ' upload ho gaya aur yahin list me show ho raha hai!');
    } catch (err) { toast('Upload fail: ' + err.message, 'err'); }
  });
  $$('[data-doc-preview]').forEach(b => b.addEventListener('click', () => {
    const doc = (S.data.employee_documents || []).find(d => d.id === b.dataset.docPreview);
    if (!doc?.fileData) return;
    const isImg = String(doc.fileData).startsWith('data:image/');
    docShell((doc.docType || 'Document') + ' · ' + (doc.staffName || ''),
      isImg
        ? `<div style="text-align:center"><img src="${esc(doc.fileData)}" style="max-width:100%;max-height:70vh;border-radius:10px"></div>`
        : `<iframe src="${esc(doc.fileData)}" style="width:100%;height:70vh;border:none;border-radius:10px"></iframe>`);
  }));
  $$('[data-doc-download]').forEach(b => b.addEventListener('click', () => {
    const doc = (S.data.employee_documents || []).find(d => d.id === b.dataset.docDownload);
    if (!doc?.fileData) { toast('File attached nahi hai.', 'err'); return; }
    const a = document.createElement('a');
    a.href = doc.fileData;
    a.download = doc.fileName || (doc.docType || 'document');
    document.body.appendChild(a); a.click(); a.remove();
    toast('Download ho gaya: ' + a.download);
  }));
  $$('[data-doc-verify]').forEach(b => b.addEventListener('click', async () => {
    const [id, status] = b.dataset.docVerify.split('|');
    try { await applyVerificationDecision('employee_documents', id, status); }
    catch (err) { toast('Verification fail: ' + err.message, 'err'); }
  }));
}

/* ---------- MSS · Manager Self-Service — direct reports ki Attendance dekh/laga sakte hain ---------- */
function renderTeamView() {
  const me = essIdentity(), who = me?.staffName || S.user?.name;
  const reports = (S.data.staffs || []).filter(s =>
    String(s.manager || '').trim() === String(who || '').trim() && s.id !== me?.id);
  const names = reports.map(r => String(r.staffName || '').trim());
  const scoped = col => (S.data[col] || []).filter(r => names.includes(String(r.staffName || '').trim()));
  const att = scoped('attendance'), lv = scoped('leave_requests'), exp = scoped('expense_claims');
  const balance = w => (S.data.leavecycle || []).filter(c => c.staffName === w)
    .reduce((n, c) => n + (Number(c.remainingBalance) || 0), 0);
  $('#content').innerHTML = `
    <div class="hero"><div class="glow"></div>
      <h1>My Team · ${esc(who || '—')} 🧑‍💼</h1>
      <p>Manager Self-Service — direct reports ki attendance dekhein, mark karein aur team leaves approve karein.</p></div>
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Direct Reports</div><div class="value">${reports.length}</div><i class="fa-solid fa-users ico"></i></div>
      <div class="stat" style="--c:#10B981"><div class="label">Present Today</div><div class="value">${att.filter(a => String(a.date||'').slice(0,10) === TODAY() && ['Present','Late Mark'].includes(a.status)).length}</div><i class="fa-solid fa-circle-check ico"></i></div>
      <div class="stat" style="--c:#F59E0B"><div class="label">Pending Leaves</div><div class="value">${lv.filter(l => l.status === 'Pending').length}</div><i class="fa-solid fa-hourglass-half ico"></i></div>
      <div class="stat" style="--c:#8B5CF6"><div class="label">Pending Claims</div><div class="value">${exp.filter(e => e.status === 'Pending').length}</div><i class="fa-solid fa-receipt ico"></i></div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-users-viewfinder"></i> Direct Reports (Attendance &amp; Leave)</h2>
      <button class="btn btn-sm" id="teamInbox"><i class="fa-solid fa-inbox"></i> Team Approvals</button></div>
      <div class="table-wrap"><table><thead><tr>
        <th>EMP Code</th><th>Employee</th><th>Department</th><th>Today Attendance</th><th>Leave Balance</th><th>Actions</th>
      </tr></thead><tbody>
      ${reports.length ? reports.map(r => {
        const today = att.find(a => a.staffName === r.staffName && String(a.date||'').slice(0,10) === TODAY());
        return `<tr><td class="muted">${esc(r.empCode || r.id)}</td>
          <td><b>${esc(r.staffName)}</b></td><td>${esc(r.department || '—')}</td>
          <td>${today ? `<span class="pill ${pillClass(today.status)}">${esc(today.status)}</span> (${esc(today.inTime||'—')})` : '<span class="pill">Not Marked</span>'}</td>
          <td>${balance(r.staffName)} days</td>
          <td><div class="row-actions">
            <button class="btn btn-sm" data-mgr-mark="${esc(r.staffName)}" title="Attendance lagayein"><i class="fa-solid fa-clock"></i> Mark Att.</button>
            <button class="icon-btn" data-mgr-360="${esc(r.staffName)}" title="Full Profile"><i class="fa-solid fa-user-gear"></i></button>
          </div></td></tr>`;
      }).join('') : `<tr><td colspan="6" class="empty"><i class="fa-solid fa-sitemap"></i>
        Koi direct report nahi. HR Employees me unka <b>Reporting Manager</b> "${esc(who || 'aapka naam')}" select karein.</td></tr>`}
      </tbody></table></div>
    </div>`;
  $('#teamInbox')?.addEventListener('click', () => go('approvals'));
  $$('[data-mgr-360]').forEach(b => b.addEventListener('click', () => { S.emp360 = b.dataset.mgr360; go('employee360'); }));
  $$('[data-mgr-mark]').forEach(b => b.addEventListener('click', () => {
    openForm(MODULES.attendance, null, { staffName: b.dataset.mgrMark, date: TODAY(), inTime: '09:30', approval: 'Approved', status: 'Present' });
  }));
}

/* ---------- Org Directory + hierarchy (Plan §2B7) ---------- */
function renderDirectory() {
  const fullView = !isEss();   /* Admin/HR ko email bhi dikhe; Manager ko limited view */
  const staffs = (S.data.staffs || []).filter(s => s.status !== 'Archived');
  const cards = staffs.map(s => {
    const reports = staffs.filter(r => String(r.manager || '').trim() === String(s.staffName || '').trim()).length;
    const searchKey = [s.staffName, s.department, s.position].join(' ');
    return `<tr data-dir="${esc(searchKey.toLowerCase())}">
      <td><div class="dir-person">${avatarHTML(s.staffName, s.photo)}<b>${esc(s.staffName || '—')}</b></div></td><td>${esc(s.position || '—')}</td>
      <td>${esc(s.department || '—')}</td><td>${esc(s.manager || '—')}</td>
      <td>${reports ? `<span class="pill blue">${reports} reports</span>` : '—'}</td>
      ${fullView ? `<td>${esc(s.email || '—')}</td>` : ''}</tr>`;
  }).join('');
  const colCount = fullView ? 6 : 5;
  $('#content').innerHTML = `
    <div class="hero"><div class="glow"></div>
      <h1>Org Directory 🏢</h1>
      <p>${fullView
        ? 'Organization directory aur reporting hierarchy — sirf Admin / HR ke liye (normal employees ko nahi dikhta).'
        : 'Team directory aur reporting hierarchy — Manager view (limited info, email hidden).'}</p></div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-address-book"></i> Employees</h2>
      <input id="dirSearch" class="picker" placeholder="Naam / department / position search karein" style="min-width:260px"></div>
      <div class="table-wrap"><table><thead><tr>
        <th>Employee</th><th>Position</th><th>Department</th><th>Reports To</th><th>Team</th>${fullView ? '<th>Email</th>' : ''}
      </tr></thead><tbody id="dirBody">${cards || `<tr><td colspan="${colCount}" class="empty">Koi employee record nahi.</td></tr>`}</tbody></table></div>
    </div>`;
  $('#dirSearch')?.addEventListener('input', e => {
    const q = e.target.value.toLowerCase().trim();
    $$('#dirBody tr[data-dir]').forEach(tr => tr.style.display = !q || tr.dataset.dir.includes(q) ? '' : 'none');
  });
}

function statHTML(stats, rows) {
  return `<div class="stat-grid">${stats.map(s => `
    <div class="stat" style="--c:${s.color}">
      <div class="label">${esc(s.label)}</div>
      <div class="value">${esc(s.fn(rows))}</div>
      <i class="fa-solid ${s.icon} ico"></i>
    </div>`).join('')}</div>`;
}

function renderDashboard() {
  const me = essIdentity(), who = me?.staffName || S.user?.name;
  const scoped = rows => isEss()
    ? (rows||[]).filter(r => String(r.staffName||'').trim() === String(who||'').trim())
    : (rows||[]);
  const staff = isEss() ? (me ? [me] : []) : (S.data.staffs || []);
  const att = scoped(S.data.attendance), lv = scoped(S.data.leave_requests), pay = scoped(S.data.payroll);
  const today = att.filter(a => String(a.date||'').slice(0,10) === TODAY());
  const stats = [
    { label:'Total Employees', icon:'fa-users', color:'#4F46E5', value:staff.length },
    { label:'Present Today', icon:'fa-circle-check', color:'#10B981', value:today.filter(a=>['Present','Late Mark'].includes(a.status)).length },
    { label:'Pending Leaves', icon:'fa-hourglass-half', color:'#F59E0B', value:lv.filter(l=>l.status==='Pending').length },
    { label:'Monthly Payroll', icon:'fa-coins', color:'#14B8A6', value:money(pay.filter(p=>p.month===THIS_MONTH()).reduce((s,p)=>s+(Number(p.netSalary)||0),0)) },
    { label:'New Joinees (6 Months)', icon:'fa-user-plus', color:'#8B5CF6',
      value:staff.filter(isNewEmp).length }
  ];
  const depts = {};
  staff.forEach(s => { const d = s.department || 'Unassigned'; depts[d] = (depts[d]||0)+1; });
  const max = Math.max(1, ...Object.values(depts));
  const bars = Object.entries(depts).sort((a,b)=>b[1]-a[1]).map(([d,n]) => `
    <div class="bar-row"><div class="name">${esc(d)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${n/max*100}%"></div></div>
      <div class="num">${n}</div></div>`).join('') || '<div class="empty">Abhi koi employee nahi.</div>';
  const recent = [...att].sort((a,b)=>String(b.date).localeCompare(String(a.date))).slice(0,6);
  /* Ek hi latest notice dashboard par — baaki saari notifications topbar bell + Notifications center me */
  const notices = visibleNotifications();
  const latestNotice = notices[0];
  const noticeBars = latestNotice ? `
    <div class="notice-bar ${esc(String(latestNotice.type||'Info').toLowerCase())}">
      <i class="fa-solid fa-bullhorn"></i>
      <div><b>${esc(latestNotice.title||'Notice')}</b><span>${esc(latestNotice.message||'')}</span></div>
      <button class="btn btn-sm" id="openNotifCenter" style="margin-left:auto;white-space:nowrap"><i class="fa-solid fa-bell"></i> All (${notices.length})</button>
    </div>` : '';
  const maintenanceBar = isOn('maintenanceMode')
    ? `<div class="notice-bar warning"><i class="fa-solid fa-triangle-exclamation"></i>
        <div><b>Maintenance Mode On</b><span>Kuch modules temporarily band ho sakte hain.</span></div></div>` : '';
  const newHires = staff.filter(isNewEmp);
  const newHireBar = newHires.length ? `<div class="notice-bar success">
      <i class="fa-solid fa-user-plus"></i><div><b>🆕 New Joinees (${newHires.length})</b>
      <span>${esc(newHires.map(s=>s.staffName).join(' · '))} — inline "NEW" badge se highlight.</span></div></div>` : '';
  const pendingApprovals = lv.filter(l=>l.status==='Pending').length
    + (S.data.backdate_requests||[]).filter(r=>r.status==='Pending').length
    + (S.data.timeadd||[]).filter(r=>r.status==='Pending').length
    + (S.data.profile_requests||[]).filter(r=>r.status==='Pending').length
    + pay.filter(p=>p.status==='Draft').length;
  const approvalBar = !isEss() && pendingApprovals ? `<div class="notice-bar warning">
    <i class="fa-solid fa-inbox"></i><div><b>${pendingApprovals} approvals pending</b>
    <span>Leave, regularisation, time add, profile change aur payroll drafts — sab ek jagah clear karein.</span></div>
    <button class="btn btn-sm" id="openApprovals">Open Inbox</button></div>` : '';
  $('#content').innerHTML = `
    ${maintenanceBar}${approvalBar}${noticeBars}${newHireBar}
    <div class="hero"><div class="glow"></div>
      <h1>Welcome, ${esc(S.user?.name||'User')} 👋</h1>
      <p>AAQ HRMS — People. Payroll. Performance. Aaj ka summary neeche hai.</p>
    </div>
    ${isEss() ? quickPunchHTML(who) : ''}
    <div class="stat-grid">${stats.map(s=>`<div class="stat" style="--c:${s.color}">
      <div class="label">${s.label}</div><div class="value">${esc(s.value)}</div>
      <i class="fa-solid ${s.icon} ico"></i></div>`).join('')}</div>
    <div class="two-col">
      <div class="panel"><div class="panel-head"><h2>Department Strength</h2></div>${bars}</div>
      <div class="panel"><div class="panel-head"><h2>Recent Attendance</h2></div>
        <div class="table-wrap"><table><thead><tr><th>Employee</th><th>Date</th><th>Status</th></tr></thead>
        <tbody>${recent.map(r=>`<tr><td>${esc(r.staffName)}</td><td>${esc(r.date)}</td>
          <td><span class="pill ${r.status==='Present'?'green':r.status==='Late Mark'?'amber':'red'}">${esc(r.status||'-')}</span></td></tr>`).join('')
          || '<tr><td colspan="3" class="empty">Koi attendance log nahi.</td></tr>'}</tbody></table></div>
      </div>
    </div>`;
  if (isEss()) bindQuickPunch(who);
  $('#openNotifCenter')?.addEventListener('click', () => go('notifcenter'));
}

function verificationQueueHTML() {
  const vPend = (S.data.verification_records||[]).filter(r =>
    r.status === 'Pending' && r.staffName && r.status !== 'Archived');
  const dPend = (S.data.employee_documents||[]).filter(r =>
    VERIF_DOC_PENDING.includes(r.status) && r.staffName && r.status !== 'Archived');
  const queue = [
    ...vPend.map(r => ({ ...r, __col:'verification_records', __kind:'Record', __label:r.verificationType||'Verification',
      __detail:r.remark||'', __date:r.createdAt||r.verifiedOn||'' })),
    ...dPend.map(r => ({ ...r, __col:'employee_documents', __kind:'Document', __label:r.docType||'Document',
      __detail:[r.docNumber,r.fileName].filter(Boolean).join(' • '), __date:r.issueDate||r.createdAt||'' }))
  ];
  return `<div class="panel" id="verifQueuePanel">
    <div class="panel-head"><h2><i class="fa-solid fa-list-check"></i> Pending Verification Queue</h2>
      <span class="pill amber">${queue.length} pending</span></div>
    <div class="calc-note">Verify / Reject dabate hi Employee master (recordVerified, KYC), Employment Log aur HR notification sync hote hain. Decision badalne ke liye dobara button dabayein.</div>
    ${queue.length ? `<div class="table-wrap"><table><thead><tr>
      <th>Source</th><th>Employee</th><th>Item</th><th>Details</th><th>Date</th><th>Action</th>
    </tr></thead><tbody>${queue.map(i => `<tr>
      <td><span class="pill blue">${esc(i.__kind)}</span></td>
      <td><b>${esc(i.staffName)}</b></td>
      <td>${esc(i.__label)}</td>
      <td>${esc(i.__detail || '—')}</td>
      <td>${esc(fmtWhen(i.__date))}</td>
      <td><div class="row-actions">
        <button type="button" class="icon-btn" title="Verify" data-vq-col="${esc(i.__col)}" data-vq-id="${esc(i.id)}" data-vq-val="Verified"><i class="fa-solid fa-check"></i></button>
        <button type="button" class="icon-btn del" title="Reject" data-vq-col="${esc(i.__col)}" data-vq-id="${esc(i.id)}" data-vq-val="Rejected"><i class="fa-solid fa-xmark"></i></button>
      </div></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty"><i class="fa-solid fa-circle-check"></i> Abhi koi pending verification nahi.</div>'}
  </div>`;
}

function bindVerificationQueue() {
  $$('[data-vq-col]').forEach(b => b.addEventListener('click', async () => {
    try { await applyVerificationDecision(b.dataset.vqCol, b.dataset.vqId, b.dataset.vqVal); }
    catch (err) { toast('Verification fail: ' + err.message, 'err'); }
  }));
}

function renderModule(k) {
  const mod = MODULES[k];
  if (!mod) return;
  const rows = rowsFor(k);
  const filtered = filterRows(rows, mod);
  const cols = mod.columns;
  $('#content').innerHTML = `
    <div class="page-head"><div><h1>${esc(mod.title)}</h1><p>${esc(mod.desc)}</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm" id="exportBtn"><i class="fa-solid fa-file-arrow-down"></i> Export CSV</button>
        ${k==='idcards' ? `<a class="btn btn-sm" href="${STANDALONE_BASE}${isEss()?'id-card.html':'id-card-management.html'}"><i class="fa-solid fa-id-card"></i> ${isEss()?'My ID Card':'Card Manager'}</a>` : ''}
        ${k==='leavecycle' && !isEss() ? `<button class="btn btn-sm" id="setupLeaveBtn"><i class="fa-solid fa-calendar-plus"></i> Setup All Employees</button>` : ''}
        ${!isEss() && !mod.readOnly || isEss() && ESS_CAN_ADD.includes(mod.collection)
          ? `<button class="btn btn-primary btn-sm" id="addBtn"><i class="fa-solid fa-plus"></i> ${isEss()?'Apply / Add':(mod.addLabel || 'Add New')}</button>` : ''}
      </div></div>
    ${statHTML(mod.stats, rows)}
    ${k==='verification' && !isEss() ? verificationQueueHTML() : ''}
    <div class="panel">
      <div class="toolbar">
        <div class="search"><i class="fa-solid fa-magnifying-glass"></i>
          <input id="searchInput" placeholder="Search ${esc(mod.title)}..." value="${esc(S.q)}"></div>
        ${mod.picker ? `<select id="namePicker" class="picker"><option value="">${esc(mod.picker.label)}</option>${
          (S.data[mod.picker.source]||[]).map(s=>`<option value="${esc(s.staffName)}">${esc(s.staffName)}</option>`).join('')
        }</select>` : ''}
        <span class="pill blue">${filtered.length} records</span>
      </div>
      ${k==='attendance' && setting('lateCutoff','') ? `<div class="calc-note">ℹ️ Late Cutoff: <b>${esc(setting('lateCutoff'))}</b> — is time ke baad punches "Late Mark" ho jate hain.</div>` : ''}
      ${mod.readOnly ? `<div class="calc-note">ℹ️ Ye read-only module hai — employee master se data aata hai. Card icon se print karein.</div>` : ''}
      <div class="table-wrap"><table>
        <thead><tr>${cols.map(c=>`<th>${esc(labelFor(mod,c))}</th>`).join('')}
          ${(!isEss() || mod.viewActions?.length) ? '<th>Actions</th>' : ''}</tr></thead>
        <tbody>${filtered.map(r=>rowHTML(mod,r)).join('') || `<tr><td colspan="${cols.length+1}" class="empty"><i class="fa-solid fa-inbox"></i>Koi record nahi — "${esc(mod.addLabel || 'Add New')}" dabayein.</td></tr>`}</tbody>
      </table></div>
    </div>`;
  $('#searchInput')?.addEventListener('input', e => {
    clearTimeout(S.searchTimer);
    S.searchTimer = setTimeout(() => {
      const pos = e.target.selectionStart;
      S.q = e.target.value; renderModule(k);
      const ni = $('#searchInput'); if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); }
    }, 220);
  });
  $('#addBtn')?.addEventListener('click', () => openForm(mod, null, isEss()?{staffName:S.user?.name}:{}));
  $('#exportBtn')?.addEventListener('click', () => exportCSV(mod, filtered));
  $('#setupLeaveBtn')?.addEventListener('click', async () => {
    const people=(S.data.staffs||[]).map(s=>s.staffName).filter(Boolean);
    const year=String(new Date().getFullYear());
    let added=0;
    for(const p of people) added += await ensureLeaveCycles(p, year, 'Bulk Setup');
    toast('✅ ' + people.length + ' employees ke liye 4 leave types ready — ' + added + ' naye banaye.');
    renderModule(k);
  });
  if (k === 'verification' && !isEss()) bindVerificationQueue();
  $('#namePicker')?.addEventListener('change', e => {
    const name = e.target.value; if (!name) return;
    const staff = (S.data[mod.picker.source]||[]).find(s => s.staffName === name);
    const offer = (S.data.offers||[]).find(o => o.candidateName === name ||
      (staff?.email && (o.email||'').toLowerCase() === staff.email.toLowerCase()));
    if (offer) openForm(mod, offer);
    else openForm(mod, null, {
      candidateName: staff?.staffName || name, email: staff?.email || '',
      phone: staff?.phone || '', position: staff?.position || '',
      department: staff?.department || '', offeredSalary: staff?.monthlyBasic || 0,
      joiningDate: staff?.joiningDate || TODAY()
    });
    e.target.value = '';
  });
  $$('[data-view]').forEach(b => b.addEventListener('click', () => {
    const row = rows.find(r => r.id === b.dataset.viewId);
    if (!row) return;
    if (b.dataset.view === 'employee360') { S.emp360 = row.staffName; go('employee360'); return; }
    if (b.dataset.view === 'offerletter' && mod.collection === 'staffs') {
      const offer = (S.data.offers||[]).find(o => o.candidateName === row.staffName ||
        (row.email && (o.email||'').toLowerCase() === String(row.email).toLowerCase()));
      openView('offerletter', offer || {
        candidateName: row.staffName, email: row.email, phone: row.phone,
        position: row.position, department: row.department,
        offeredSalary: row.monthlyBasic, joiningDate: row.joiningDate, issueDate: row.joiningDate
      });
      return;
    }
    openView(b.dataset.view, row);
  }));
  $$('[data-edit]').forEach(b => b.addEventListener('click', () => {
    const row = rows.find(r => r.id === b.dataset.edit); if (row) openForm(mod, row);
  }));
  $$('[data-archive]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Ye record Archive karna hai? Data delete nahi hoga.')) return;
    try {
      const old = rows.find(r => r.id === b.dataset.archive) || null;
      await update(mod.collection, b.dataset.archive, {
        status:'Archived', active:false, archivedOn:TODAY(), archivedBy:S.user?.name||'system'
      });
      await audit('Archive', mod.collection, b.dataset.archive,
        'Archived ' + mod.title + ' · ' + (old?.staffName || old?.name || ''), old, { status:'Archived' });
      toast('Record archive ho gaya — data Firestore me safe hai.');
    } catch(err) { toast('Archive fail: '+err.message, 'err'); }
  }));
  $$('[data-act]').forEach(b => b.addEventListener('click', async () => {
    const [key, val] = b.dataset.act.split('|');
    const row = rows.find(r => r.id === b.dataset.actId); if (!row) return;
    try {
      if ((mod.collection === 'verification_records' || mod.collection === 'employee_documents')
        && key === 'status' && ['Verified','Rejected'].includes(val)) {
        await applyVerificationDecision(mod.collection, row.id, val);
        return;
      }
      const patch = { [key]: val, updatedBy:S.user?.name||'system' };
      if (mod.collection === 'offers' && key === 'status' && val === 'Accepted') {
        const now = new Date();
        patch.acceptedOn = TODAY();
        patch.acceptedAt = now.toISOString();
        patch.acceptedAtDisplay = now.toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
      }
      await update(mod.collection, row.id, patch);
      await audit('Action', mod.collection, row.id, key + ' → ' + val + ' · ' + (row.staffName||''),
        { [key]:row[key] }, { [key]:val });
      const hook = mod.hooks?.[`${key}:${val}`];
      if (hook) await runHook(hook, { ...row, [key]: val });
      else toast(key + ' → ' + val + ' ho gaya.');
    }
    catch(err) { toast('Action fail: '+err.message, 'err'); }
  }));
}

function labelFor(mod, key) { return mod.fields.find(f=>f.key===key)?.label || key; }

function filterRows(rows, mod) {
  if (!S.q) return rows;
  const q = S.q.toLowerCase();
  return rows.filter(r => mod.columns.some(c => String(r[c]??'').toLowerCase().includes(q)));
}

function pillClass(v) {
  const s = String(v||'').toLowerCase();
  if (['active','approved','paid','valid','completed','issued','shortlisted','offered','present','submitted','reviewed'].includes(s)) return 'green';
  if (['pending','on notice','in-progress','ongoing','scheduled','expiring','draft','late mark','new','screened','interview'].includes(s)) return 'amber';
  if (['exited','inactive','rejected','expired','absent','retired','cancelled','declined'].includes(s)) return 'red';
  return '';
}

function displayVal(mod, key, v) {
  const f = mod.fields.find(x=>x.key===key);
  /* Field-level masking — bank/PAN/Aadhaar kabhi plain table me nahi dikhte */
  if (['bankAccount','pan','aadhaar','cnic'].includes(key) && !isAdminBase() && v) return esc(maskSecret(v));
  if (f?.money) return money(v);
  if (key === 'netSalary') return money(v);
  if (typeof v === 'string' && v.startsWith('data:image/')) return '<span class="pill blue">Photo</span>';
  if (typeof v === 'string' && v.startsWith('data:application/pdf')) return '<span class="pill blue">PDF</span>';
  if (typeof v === 'string' && v.startsWith('data:')) return '<span class="pill blue">File</span>';
  return esc(v ?? '—');
}

function rowHTML(mod, r) {
  const cols = mod.columns.map(c => {
    const v = r[c];
    const isStatus = mod.fields.find(f=>f.key===c)?.type === 'select';
    if (c === 'employeeStatus' && v) return `<td><span class="pill green">${esc(v)}</span></td>`;
    const newBadge = c === 'staffName' && isNewEmp(r)
      ? ' <span class="pill green" style="font-size:9px;padding:2px 6px">NEW</span>' : '';
    return `<td>${isStatus ? `<span class="pill ${pillClass(v)}">${esc(v||'—')}</span>` : displayVal(mod,c,v)}${newBadge}</td>`;
  }).join('');
  let acts = '';
  const views = (mod.viewActions||[]).map(a =>
    `<button class="icon-btn" title="${esc(a.title)}" data-view="${a.key}" data-view-id="${r.id}"><i class="fa-solid ${a.label}"></i></button>`).join('');
  if (isEss()) {
    if (views) return `<tr>${cols}<td><div class="row-actions">${views}</div></td></tr>`;
    return `<tr>${cols}</tr>`;
  }
  {
    if (mod.readOnly) return `<tr>${cols}<td><div class="row-actions">${views||'—'}</div></td></tr>`;
    const custom = (mod.rowActions||[]).filter(a => !(a.hideStatus||[]).includes(r.status)).map(a =>
      `<button class="icon-btn ${a.cls||''}" title="${esc(a.title)}" data-act="${a.key}|${esc(a.value)}" data-act-id="${r.id}"><i class="fa-solid ${a.label}"></i></button>`).join('');
    acts = `<td><div class="row-actions">${views}${custom}
      <button class="icon-btn" title="Edit" data-edit="${r.id}"><i class="fa-solid fa-pen"></i></button>
      <button class="icon-btn del" title="Archive (record delete nahi)" data-archive="${r.id}"><i class="fa-solid fa-box-archive"></i></button>
    </div></td>`;
  }
  return `<tr>${cols}${acts}</tr>`;
}

/* ---------- Printable documents ---------- */
function docShell(title, body, downloadFn = null) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" id="modalBack"><div class="modal">
    <div class="modal-head"><h3>${esc(title)}</h3>
      <button class="icon-btn" id="modalX"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body" id="printArea">
      <div class="doc-head"><b>AAQ HRMS</b><span>People. Payroll. Performance.</span></div>
      ${body}
    </div>
    <div class="modal-foot">
      <button class="btn" id="modalCancel">Close</button>
      ${downloadFn ? '<button class="btn" id="modalDownload"><i class="fa-solid fa-download"></i> Download</button>' : ''}
      <button class="btn btn-primary" id="printBtn"><i class="fa-solid fa-print"></i> Print / Save PDF</button>
    </div>
  </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $('#modalBack').onclick = e => { if (e.target.id === 'modalBack') close(); };
  $('#modalX').onclick = close; $('#modalCancel').onclick = close;
  $('#printBtn').onclick = () => window.print();
  if (downloadFn) $('#modalDownload').onclick = downloadFn;
}
const docLine = (k, v) => `<div class="doc-line"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;

/* ---------- Shared official documents — Offer Letter + Policy ---------- */
const docList = v => String(v || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const docFileName = v => slug(v) || 'document';
const refCode = seed => Array.from(String(seed || 'AAQ'))
  .reduce((h, c) => ((h * 31) + c.charCodeAt(0)) >>> 0, 7)
  .toString().padStart(6, '0').slice(-6);

function offerDoc(row = {}) {
  const name = (row.candidateName || row.staffName || 'Candidate').trim();
  const position = row.position || 'the offered position';
  const department = row.department || 'AAQ Solutions';
  const joining = row.joiningDate || 'the notified joining date';
  const year = String(row.joiningDate || TODAY()).slice(0, 4);
  const ref = 'AAQ/HR/OFF/' + year + '/' + refCode(name + joining);
  const customTerms = docList(row.terms || row.notes);
  const selectedPolicies = Array.isArray(row.policyRefs) ? row.policyRefs : docList(row.policyRefs);
  const attachedTitles = selectedPolicies.length ? selectedPolicies
    : (S.data.policies || []).filter(p => p.status !== 'Archived').map(p => p.title);
  const policyLines = attachedTitles.map(t => {
    const p = (S.data.policies || []).find(x => x.title === t);
    return p ? `${p.title} (${p.category || 'Policy'} · effective ${p.effectiveDate || '—'})` : t;
  });
  const hours = row.workingHours || `${setting('officeStartTime','09:00')} – ${setting('officeEndTime','18:00')}`;
  const workingDays = row.weeklyOff || setting('workingDays','Monday – Friday');
  const basic = Number(row.offeredSalary) || 0;
  const allowances = Number(row.allowances) || 0;
  const deductions = Number(row.deductions) || 0;
  const gross = basic + allowances;
  const estimatedNet = Math.max(0, gross - deductions);
  const terms = [
    `You will report to the concerned department head and observe the working hours, attendance and leave rules of the Company.`,
    `Salary will be processed through the monthly payroll based on attendance and approved deductions.`,
    `You will comply with the Company policies, Code of Conduct and confidentiality obligations in force from time to time.`,
    `Any change in role, reporting line or compensation will be communicated to you in writing by the HR Department.`
  ].concat(customTerms);
  return {
    kind: 'offer',
    ref,
    eyebrow: 'Human Resources · Official Correspondence',
    title: 'Offer of Employment',
    date: TODAY(),
    meta: [
      ['Candidate Name', name],
      ['Designation', position],
      ['Department', department],
      ['Monthly Basic Salary', money(row.offeredSalary)],
      ['Working Hours', hours],
      ['Working Days / Weekly Off', workingDays],
      ['Date of Joining', joining],
      ['Offer Issued On', row.issueDate || TODAY()],
      ['Offer Accepted (date & time)', row.acceptedAtDisplay || fmtWhen(row.acceptedAt) || row.acceptedOn || '—'],
      ['Offer Status', row.status || 'Draft'],
      ['Employment Status', row.employeeStatus || 'Pending joining']
    ],
    letter: {
      kicker: 'Human Resources · Official Correspondence',
      title: 'Offer of Employment',
      subject: `Offer of Employment — ${position}`,
      salutation: `Dear ${name},`,
      summaryTitle: 'Employment Details',
      opening: [
        `We are pleased to offer you the position of ${position} in the ${department} department at AAQ Solutions. Your employment will commence on ${joining}, subject to the terms and conditions set out in this letter.`,
        `The key details of this offer are summarized below for your record.`
      ],
      closing: [
        `We look forward to welcoming you to AAQ Solutions and wish you a successful and rewarding tenure with us.`
      ],
      issuer: 'AAQ Solutions'
    },
    sections: [
      { title: 'Working Hours & Annual Leave', paragraphs: [
        `Your normal duty timing will be ${hours}, ${workingDays}. Attendance, late marks and approved overtime will be recorded through the Company's Attendance and Time Add records.`
      ], table: {
        head: ['Leave Type', 'Yearly Entitlement', 'Applicable Rule'],
        rows: DEFAULT_LEAVE_TYPES.map(t => {
          const type = t.name, days = Number(t.annualQuota)||0;
          return [
            type + ' Leave',
            days ? days + ' days per year' : '0 days',
            type === 'Unpaid' ? 'Only with prior approval, without pay' : 'As per Company leave rules'
          ];
        })
      }, note: 'Leave balance for the current year is maintained in your ESS Leave Cycle and updated as leave is approved.' },
      { title: 'Salary Structure', paragraphs: [
        `Your monthly compensation will be processed through payroll as per the structure below.`
      ], table: {
        head: ['Component', 'Basis', 'Amount'],
        rows: [
          ['Monthly Basic Salary', 'Fixed monthly basic', money(basic)],
          ['Monthly Allowances', 'Approved allowances', money(allowances)],
          ['Gross Monthly Salary', 'Basic + Allowances', money(gross)],
          ['Monthly Deductions', 'Approved deductions / loan EMI', money(deductions)],
          ['Estimated Net Salary', 'Gross − Deductions (before attendance adjustment)', money(estimatedNet)]
        ]
      }, note: 'Paid Days = Present + Late + (Half × 0.5). Earned Basic = Monthly Basic ÷ Month Days × Paid Days. Final net salary also includes overtime and approved adjustments.' },
      { title: 'Terms and Conditions', items: terms },
      { title: 'Company Policies & Rules', paragraphs: [
        `The policies listed below form part of this offer. Accepting this offer means you have read and accepted these policies as well. Copies remain available in the Employee Self-Service portal for your reference.`
      ], items: policyLines.length ? policyLines : ['Company policies issued by AAQ Solutions from time to time.'] },
      { title: 'Acceptance', paragraphs: [
        row.acceptedAtDisplay
          ? `The candidate accepted this offer through the Employee Self-Service portal on ${row.acceptedAtDisplay}. This acceptance also confirms acceptance of the policies listed above.`
          : `Please confirm your acceptance by signing this letter through the Employee Self-Service portal. Your acceptance of this offer also confirms acceptance of the policies listed above.`
      ], note: 'Kindly contact the HR Department in case any point in this letter needs clarification.' }
    ],
    preparedBy: setting('hrSignatoryName', 'HR Manager'),
    receivedBy: name,
    /* Offer me do signatures — Admin Settings wala HR signature aur Candidate ka digital signature */
    signatures: [
      { role:'For AAQ Solutions', name: row.hrSignatory || setting('hrSignatoryName', 'HR Manager'),
        sigData: setting('hrSignatureData', ''), sigText: setting('hrSignatureText', ''), cap:'Authorized Signature' },
      { role:'Received & Accepted By', name: row.candidateSignedName || name,
        sigData: row.candidateSignature || '', sigText: row.candidateSignatureText || '',
        cap: row.acceptedAtDisplay
          ? ((row.candidateSignature || row.candidateSignatureText)
              ? ('Accepted ' + row.acceptedAtDisplay + ' · Signature')
              : ('Accepted ' + row.acceptedAtDisplay))
          : 'Name, Date & Signature' }
    ],
    footer: 'AAQ Solutions · Human Resources Department',
    filename: 'AAQ_Offer_Letter_' + docFileName(name) + '.html'
  };
}

/* Salary slip — ESS me print/download ke liye official doc */
function payslipDoc(row = {}) {
  const emp = (S.data.staffs||[]).find(s => s.staffName === row.staffName);
  const name = row.staffName || 'Employee';
  const month = row.month || String(TODAY()).slice(0,7);
  const year = String(month).slice(0,4);
  const moneyV = v => money(v);
  const signed = Number(row.adjustment) >= 0 ? '+ ' : '− ';
  return {
    kind: 'payslip',
    ref: 'AAQ/HR/SLIP/' + year + '/' + refCode(name + month),
    eyebrow: 'Human Resources · Salary Record',
    title: 'Salary Slip — ' + month,
    date: TODAY(),
    meta: [
      ['Employee', name],
      ['Department / Position', (emp?.department||'—') + ' / ' + (emp?.position||'—')],
      ['Month', month],
      ['Status', row.status || 'Draft'],
      ['Paid Days', (row.paidDays||0) + ' / ' + (row.workingDays||0)]
    ],
    letter: {
      kicker: 'Human Resources · Salary Record',
      title: 'Salary Slip — ' + month,
      subject: `Salary Slip — ${name} — ${month}`,
      salutation: `Dear ${name},`,
      summaryTitle: 'Salary Summary',
      opening: [`This salary slip is generated from the attendance and payroll record maintained in the AAQ HRMS for ${month}.`],
      closing: [`Please contact the HR Department in case of any discrepancy in this record.`],
      issuer: 'AAQ Solutions'
    },
    sections: [
      { title: 'Attendance', paragraphs: [
        `Present ${row.presentDays||0} · Late ${row.lateDays||0} · Half ${row.halfDays||0} · Absent ${row.absentDays||0}.`
      ], table: {
        head: ['Component', 'Basis', 'Days'],
        rows: [
          ['Present Days', 'Full working days', String(row.presentDays||0)],
          ['Late Days', 'Counted as full paid day', String(row.lateDays||0)],
          ['Half Days', 'Counted as 0.5 paid day', String(row.halfDays||0)],
          ['Paid Days', 'Present + Late + (Half × 0.5)', String(row.paidDays||0)]
        ]
      }},
      { title: 'Earnings & Deductions', paragraphs: [
        `Earned Basic is calculated as Monthly Basic ÷ Month Days × Paid Days.`
      ], table: {
        head: ['Component', 'Basis', 'Amount'],
        rows: [
          ['Earned Basic', 'Monthly Basic ÷ Month Days × Paid Days', moneyV(row.earnedBasic)],
          ['Overtime (' + (row.overtimeMinutes||0) + ' min)', 'Approved overtime', '+ ' + moneyV(row.overtimePay)],
          ['Allowances', 'Approved allowances', '+ ' + moneyV(row.allowances)],
          ['Deductions', 'Approved deductions', '− ' + moneyV(row.deductions)],
          ['Loan EMI', 'Loan recovery', '− ' + moneyV(row.loanDeduction)],
          ['Adjustment (+ / −)', 'Monthly adjustment', signed + moneyV(Math.abs(Number(row.adjustment)||0))],
          ['NET SALARY', 'Total earnings − deductions', moneyV(row.netSalary)]
        ]
      }, note: 'Paid Days = Present + Late + (Half × 0.5). This is an immutable payroll snapshot.' }
    ],
    preparedBy: setting('hrSignatoryName', 'HR Head'),
    receivedBy: name,
    signatures: [
      { role:'For AAQ Solutions', name: setting('hrSignatoryName', 'HR Head'),
        sigData: setting('hrSignatureData', ''), sigText: setting('hrSignatureText', ''), cap:'Authorized Signature' }
    ],
    footer: 'AAQ Solutions · Human Resources Department',
    filename: 'AAQ_Salary_Slip_' + docFileName(name + '_' + month) + '.html'
  };
}

function policyDoc(row = {}) {
  const title = (row.title || row.policyTitle || 'Company Policy').trim();
  const category = row.category || 'General';
  const year = String(row.effectiveDate || TODAY()).slice(0, 4);
  const ref = row.policyNo || 'AAQ/HR/POL/' + year + '/' + refCode(title);
  const details = docList(row.terms);
  const purpose = row.description || `This policy defines the standards and responsibilities relating to ${title} at AAQ Solutions.`;
  const authority = row.authority || 'HR Department';
  const who = row.staffName || 'All Employees';
  return {
    kind: 'policy',
    ref,
    eyebrow: 'Company Policy · Official Document',
    title,
    date: TODAY(),
    meta: [
      ['Policy No', ref],
      ['Category', category],
      ['Version', row.version || '1.0'],
      ['Effective Date', row.effectiveDate || TODAY()],
      ['Applicable To', row.applicableTo || 'All Employees'],
      ['Status', row.status || 'Active'],
      ...(row.reviewDate ? [['Review Date', row.reviewDate]] : [])
    ],
    letter: {
      kicker: 'Company Policy · Official Document',
      title,
      subject: `${title} — ${category} Policy`,
      salutation: row.staffName ? `Dear ${row.staffName},` : 'To All Employees,',
      summaryTitle: 'Policy Information',
      opening: [
        `This policy is issued by AAQ Solutions to define the standards, responsibilities and expectations relating to ${title}. It is effective from ${row.effectiveDate || TODAY()} and applies to ${row.applicableTo || 'all employees'}.`,
        `The purpose of this document is to keep workplace practices clear, consistent and aligned with Company values.`
      ],
      closing: [
        `This policy was accepted by you when you accepted your offer letter. A copy is available in the Employee Self-Service portal for reference.`
      ],
      issuer: 'AAQ Solutions'
    },
    sections: [
      { title: 'Purpose and Scope', paragraphs: [purpose] },
      { title: 'Policy Provisions', items: details.length ? details : [
        `Employees shall perform their duties in accordance with this policy and the applicable departmental procedures.`,
        `Any exception or clarification must be approved in writing by the ${authority}.`,
        `Breach of this policy will be handled under the Company's disciplinary framework.`
      ]},
      { title: 'Review and Ownership', paragraphs: [
        `Policy owner: ${authority}. Version ${row.version || '1.0'}${row.reviewDate ? '. Next scheduled review: ' + row.reviewDate : ''}.`,
        `The HR Department may revise this policy from time to time. The latest version available in the HRMS will be treated as authoritative.`
      ]}
    ],
    preparedBy: setting('hrSignatoryName', 'HR Head'),
    receivedBy: who,
    /* Policy me sirf Head/HR ka signature — employee signature nahi */
    signatures: [
      { role:'For AAQ Solutions', name: setting('hrSignatoryName', 'HR Head'),
        sigData: setting('hrSignatureData', ''), sigText: setting('hrSignatureText', ''), cap:'Authorized Signature' }
    ],
    footer: 'AAQ Solutions · Human Resources Department',
    filename: 'AAQ_Policy_' + docFileName(title) + '.html'
  };
}

function policyFromAck(ack = {}) {
  const found = (S.data.policies || []).find(p =>
    p.title === ack.policyTitle || slug(p.title) === slug(ack.policyTitle));
  return found || {
    id: ack.id,
    title: ack.policyTitle || 'Company Policy',
    category: 'HR',
    description: 'This company policy was assigned to you after offer acceptance. This official document contains the policy summary and acknowledgement details.',
    effectiveDate: ack.assignedDate || TODAY(),
    status: 'Active',
    staffName: ack.staffName
  };
}

function openOfficialDoc(doc) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" id="modalBack"><div class="modal modal-doc">
    <div class="modal-head"><h3><i class="fa-solid fa-file-lines"></i> ${esc(doc.title || 'Document')}</h3>
      <button class="icon-btn" id="modalX"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body" id="printArea">${officialDocHTML(doc, true)}</div>
    <div class="modal-foot">
      <button class="btn" id="modalCancel">Close</button>
      <button class="btn" id="downloadDoc"><i class="fa-solid fa-download"></i> Download</button>
      <button class="btn btn-primary" id="printBtn"><i class="fa-solid fa-print"></i> Print / Save PDF</button>
    </div>
  </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $('#modalBack').onclick = e => { if (e.target.id === 'modalBack') close(); };
  $('#modalX').onclick = close;
  $('#modalCancel').onclick = close;
  $('#printBtn').onclick = () => window.print();
  $('#downloadDoc').onclick = () => {
    const name = downloadOfficialDoc(doc, doc.filename);
    toast('Download ho gaya: ' + name);
  };
}

function openView(kind, row) {
  if (kind === 'idcard') {
    const emp = (S.data.staffs||[]).find(s => s.id === row.id || s.staffName === row.staffName) || row;
    docShell('ID Card · ' + (emp.staffName||'Employee'), `
      ${cardMarkup(emp)}
      <div class="doc-foot">AAQ HRMS — ${TODAY()}</div>`);
  } else if (kind === 'payslip') {
    const emp = (S.data.staffs||[]).find(s => s.staffName === row.staffName);
    docShell('Payslip · ' + row.month, `
      <div class="doc-title">SALARY SLIP — ${esc(row.month)}</div>
      ${docLine('Employee', row.staffName)}
      ${docLine('Department / Position', (emp?.department||'—') + ' / ' + (emp?.position||'—'))}
      ${docLine('Status', row.status||'Draft')}
      <div class="doc-sub">Attendance</div>
      ${docLine('Present / Late / Half / Absent', (row.presentDays||0)+' / '+(row.lateDays||0)+' / '+(row.halfDays||0)+' / '+(row.absentDays||0))}
      ${docLine('Paid Days', (row.paidDays||0)+' / '+(row.workingDays||0))}
      <div class="doc-sub">Earnings & Deductions</div>
      ${docLine('Earned Basic', money(row.earnedBasic))}
      ${docLine('Overtime ('+(row.overtimeMinutes||0)+' min)', '+ '+money(row.overtimePay))}
      ${docLine('Allowances', '+ '+money(row.allowances))}
      ${docLine('Deductions', '− '+money(row.deductions))}
      ${docLine('Loan EMI', '− '+money(row.loanDeduction))}
      ${docLine('Adjustment', (Number(row.adjustment)>=0?'+ ':'− ')+money(Math.abs(Number(row.adjustment)||0)))}
      <div class="doc-total"><span>NET SALARY</span><b>${money(row.netSalary)}</b></div>
      <div class="doc-foot">Generated by AAQ HRMS · ${TODAY()}</div>`,
      () => { const doc = payslipDoc(row); toast('Download ho gaya: ' + downloadOfficialDoc(doc, doc.filename)); });
  } else if (kind === 'downloadpayslip') {
    const doc = payslipDoc(row);
    toast('Download ho gaya: ' + downloadOfficialDoc(doc, doc.filename));
  } else if (kind === 'offerletter') {
    openOfficialDoc(offerDoc(row));
  } else if (kind === 'policy') {
    openOfficialDoc(policyDoc(row));
  } else if (kind === 'downloadoffer') {
    const doc = offerDoc(row);
    toast('Download ho gaya: ' + downloadOfficialDoc(doc, doc.filename));
  } else if (kind === 'downloadpolicy') {
    const doc = policyDoc(row);
    toast('Download ho gaya: ' + downloadOfficialDoc(doc, doc.filename));
  }
}

/* ---------- Form modal ---------- */
function fieldHTML(f, val, mod) {
  const v = val ?? f.default ?? '';
  const req = f.required ? 'req' : '';
  let input;
  if (f.type === 'select') {
    /* Leave type dropdown master se — company ne naya type banaya to turant dikhega */
    let options = f.options || [];
    if (f.key === 'leaveType' && ['leave_requests','leavecycle'].includes(mod?.collection || '')) {
      const dynamic = (S.data.leave_types || [])
        .filter(t => t.name && t.status !== 'Inactive' && t.status !== 'Archived').map(t => t.name);
      if (dynamic.length) options = [...new Set([...dynamic, ...options])];
    }
    input = `<select id="f_${f.key}">${options.map(o=>`<option value="${esc(o)}" ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select>`;
  } else if (f.type === 'staff') {
    /* Manager apni team ke liye attendance select kar sakta hai; normal ESS sirf apne liye; Admin sab ke liye */
    const me = essIdentity();
    const own = isEss() ? (me?.staffName || S.user?.name || '') : '';
    const canMgrPick = isEss() && isManager() && mod?.collection === 'attendance' && f.key === 'staffName';
    const teamNames = canMgrPick
      ? [...new Set([own, ...(S.data.staffs || []).filter(s => String(s.manager||'').trim() === String(own).trim()).map(s => s.staffName)].filter(Boolean))]
      : [];
    const names = canMgrPick ? teamNames : (isEss() ? (own ? [own] : []) : S.staff);
    const chosenName = canMgrPick ? (v || own) : (isEss() && own ? own : v);
    const lockSelect = isEss() && !canMgrPick;
    input = `<select id="f_${f.key}" ${lockSelect?'disabled style="background:var(--accent-soft);color:var(--accent)"':''}>
      <option value="">${f.key==='manager' ? 'None / Top Level' : (lockSelect?'Aapka naam':'Select employee')}</option>${names.map(n=>`<option value="${esc(n)}" ${n===chosenName?'selected':''}>${esc(n)}</option>`).join('')}</select>`;
  } else if (f.type === 'textarea') {
    input = `<textarea id="f_${f.key}" rows="3" placeholder="${esc(f.placeholder||'')}">${esc(v)}</textarea>`;
  } else if (f.type === 'policychecks') {
    const chosen = Array.isArray(v) ? v.map(String) : String(v || '').split(',').map(s=>s.trim()).filter(Boolean);
    const policies = (S.data.policies || []).filter(p => p.status !== 'Archived');
    input = `<div class="check-list" id="f_${f.key}">
      ${policies.length ? policies.map(p => `<label class="check-item">
        <input type="checkbox" value="${esc(p.title)}" ${chosen.includes(p.title)?'checked':''}>
        <span><b>${esc(p.title)}</b><small>${esc(p.category||'Policy')} · ${esc(p.effectiveDate||'')}</small></span>
      </label>`).join('') : '<span class="muted">Koi active policy nahi — pehle Policies module me banayein.</span>'}
      <div class="calc-note">Koi select na kiya to sab active policies offer letter me automatically show hon gi.</div>
    </div>`;
  } else if (f.type === 'photo') {
    const data = String(v || '');
    input = `<div class="photo-field">
      <input type="hidden" id="f_${esc(f.key)}_data" value="${esc(data)}">
      <div class="photo-prev ${data ? 'has-photo' : ''}" id="photoPrev_${esc(f.key)}">${data ? `<img src="${esc(data)}" alt="Photo">` : '<i class="fa-solid fa-user"></i>'}</div>
      <div class="photo-actions">
        <label class="btn btn-soft btn-sm" for="f_${esc(f.key)}"><i class="fa-solid fa-camera"></i> ${data ? 'Photo badlein' : 'Photo upload karein'}</label>
        <input type="file" id="f_${esc(f.key)}" accept="image/*" class="photo-input">
        <button type="button" class="btn btn-sm" data-photo-clear="${esc(f.key)}" ${data ? '' : 'disabled'}><i class="fa-solid fa-xmark"></i> Hatayein</button>
        <span class="photo-hint">JPG / PNG — square crop + auto compress. Save dabane par hi lagti hai.</span>
      </div>
    </div>`;
  } else if (f.type === 'file') {
    const data = String(v || '');
    const isImg = /^data:image\//.test(data);
    const has = !!data;
    input = `<div class="doc-file-field">
      <input type="hidden" id="f_${esc(f.key)}_data" value="${esc(data)}">
      <div class="doc-file-preview ${has ? 'has-file' : ''}" id="filePrev_${esc(f.key)}">
        ${has ? (isImg ? `<img src="${esc(data)}" alt="Document">` : `<div class="doc-file-pill"><i class="fa-solid fa-file-pdf"></i><span>PDF/Document uploaded</span></div>`) : '<div class="doc-file-pill muted"><i class="fa-solid fa-paperclip"></i><span>Koi file upload nahi</span></div>'}
      </div>
      <div class="photo-actions">
        <label class="btn btn-soft btn-sm" for="f_${esc(f.key)}"><i class="fa-solid fa-upload"></i> ${has ? 'File badlein' : 'Document upload karein'}</label>
        <input type="file" id="f_${esc(f.key)}" accept="${esc(f.accept || 'image/*,.pdf')}" class="photo-input">
        ${has ? `<a class="btn btn-sm" id="fileOpen_${esc(f.key)}" href="${esc(data)}" download="document" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> Kholein</a>` : `<a class="btn btn-sm hidden" id="fileOpen_${esc(f.key)}" href="#" download="document" target="_blank" rel="noopener"><i class="fa-solid fa-arrow-up-right-from-square"></i> Kholein</a>`}
        <button type="button" class="btn btn-sm" data-file-clear="${esc(f.key)}" ${has ? '' : 'disabled'}><i class="fa-solid fa-xmark"></i> Hatayein</button>
        <span class="photo-hint">Image ya PDF (max 700KB). Save dabane par record ke saath lagegi.</span>
      </div>
    </div>`;
  } else if (f.type === 'readonly') {
    input = `<input id="f_${f.key}" value="${esc(v)}" readonly style="background:var(--accent-soft);color:var(--accent);font-weight:800">`;
  } else {
    const type = f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : f.type === 'month' ? 'month' : f.type === 'number' ? 'number' : f.type === 'email' ? 'email' : 'text';
    /* values openForm me pehle hi resolve ho chuke hain — edit par stored date hi aaye */
    input = `<input id="f_${f.key}" type="${type}" value="${esc(v)}" placeholder="${esc(f.placeholder||'')}" ${f.type==='number'?'step="any"':''}>`;
  }
  return `<div class="field ${f.wide?'wide':''}"><label class="${req}">${esc(f.label)}</label>${input}</div>`;
}

/* Ek ya multiple computed fields — sab modules ke liye ek hi engine */
function computedDefs(mod) {
  if (mod.computedFields?.length) return mod.computedFields;
  if (mod.computed) return [{ field:mod.computed.field, deps:mod.computed.deps, fn:mod.computed.fn }];
  return [];
}
function computeValues(mod, values) {
  const out = { ...values };
  computedDefs(mod).forEach(c => { out[c.field] = c.fn(out); });
  return out;
}
function previewHTML(mod, v) {
  if (mod.autoRefresh === 'payroll') {
    return `<div class="pv-line"><span>Attendance</span><b>Present ${v.presentDays||0} · Late ${v.lateDays||0} · Half ${v.halfDays||0} · Absent ${v.absentDays||0}</b></div>
      <div class="pv-line"><span>Paid Days</span><b>${v.paidDays||0} / ${v.workingDays||30}</b></div>
      <div class="pv-line"><span>Earned Basic</span><b>${money(v.earnedBasic)}</b></div>
      ${Number(v.overtimeMinutes)>0 ? `<div class="pv-line"><span>Overtime (${v.overtimeMinutes} min)</span><b>+ ${money(v.overtimePay)}</b></div>` : ''}
      ${Number(v.loanDeduction)>0 ? `<div class="pv-line"><span>Loan EMI</span><b>− ${money(v.loanDeduction)}</b></div>` : ''}
      <div class="pv-line net"><span>Net Salary</span><b>${money(v.netSalary)}</b></div>`;
  }
  if (mod.autoRefresh === 'leavecycle') {
    return `<div class="pv-line"><span>Opening ${v.openingBalance||0} days · Used ${v.usedDays||0} days</span>
      <b>${v.remainingBalance||0} days left</b></div>`;
  }
  return `Net Salary: ${money(v.netSalary)}`;
}

function openForm(mod, row=null, preset={}) {
  const values = {};
  mod.fields.forEach(f => {
    let v = row?.[f.key] ?? preset[f.key] ?? f.default ?? '';
    if (f.default === 'today') v = row?.[f.key] || preset[f.key] || TODAY();
    if (f.default === 'month') v = row?.[f.key] || preset[f.key] || THIS_MONTH();
    if (f.default === 'year') v = row?.[f.key] || preset[f.key] || String(new Date().getFullYear());
    values[f.key] = v;
  });
  const computed = computeValues(mod, values);
  Object.assign(values, computed);

  const defs = computedDefs(mod);
  const allDeps = [...new Set(defs.flatMap(d => d.deps))];
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" id="modalBack"><div class="modal">
    <div class="modal-head"><h3>${row ? 'Edit ' + esc(mod.title) : esc(mod.addLabel || ('Add ' + mod.title))}</h3>
      <button class="icon-btn" id="modalX"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body">
      <div class="form-grid">${mod.fields.map(f =>
        `${f.section ? `<div class="form-section wide">${esc(f.section)}</div>` : ''}${fieldHTML(f,values[f.key],mod)}`
      ).join('')}</div>
      ${mod.autoRefresh === 'payroll' ? '<div class="calc-note" id="joiningNote"></div>' : ''}
      ${mod.autoRefresh ? `<button class="btn btn-soft btn-sm" id="autoRefreshBtn" style="margin-top:16px">
        <i class="fa-solid fa-rotate"></i> ${esc(mod.refreshLabel || 'Auto refresh')}</button>` : ''}
      ${(mod.preview || mod.netPreview) ? `<div class="net-preview" id="netPreview">${previewHTML(mod, values)}</div>` : ''}
      <div class="alert error hidden" id="formErr"></div>
    </div>
    <div class="modal-foot">
      <button class="btn" id="modalCancel">Cancel</button>
      ${mod.formPreview ? `<button class="btn" id="modalSaveDownload"><i class="fa-solid fa-download"></i> Save &amp; Download</button>
      <button class="btn" id="modalPreview"><i class="fa-solid fa-eye"></i> Save &amp; Preview</button>` : ''}
      <button class="btn btn-primary" id="modalSave"><i class="fa-solid fa-floppy-disk"></i> Save</button>
    </div>
  </div></div>`;

  const close = () => { root.innerHTML=''; };
  $('#modalBack').addEventListener('click', e => { if (e.target.id==='modalBack') close(); });
  $('#modalX').onclick = close; $('#modalCancel').onclick = close;

  const setVal = (k, v) => { const el = $('#f_'+k); if (el) el.value = v ?? ''; };

  /* Photo fields — file select par square crop + compress + preview; save "Save" par */
  mod.fields.filter(f => f.type === 'photo').forEach(f => {
    const fileEl = $('#f_' + f.key), hidden = $('#f_' + f.key + '_data');
    const prev = $('#photoPrev_' + f.key);
    const clearBtn = root.querySelector(`[data-photo-clear="${f.key}"]`);
    const paint = data => {
      if (hidden) hidden.value = data || '';
      if (prev) {
        prev.classList.toggle('has-photo', !!data);
        prev.innerHTML = data ? `<img src="${esc(data)}" alt="Photo">` : '<i class="fa-solid fa-user"></i>';
      }
      if (clearBtn) clearBtn.disabled = !data;
      const lab = root.querySelector(`label[for="f_${f.key}"]`);
      if (lab) lab.innerHTML = `<i class="fa-solid fa-camera"></i> ${data ? 'Photo badlein' : 'Photo upload karein'}`;
    };
    fileEl?.addEventListener('change', async () => {
      const file = fileEl.files?.[0]; if (!file) return;
      if (!/^image\//.test(file.type)) { toast('Sirf image file (JPG / PNG) chalegi.', 'err'); fileEl.value = ''; return; }
      try {
        toast('Photo crop / compress ho rahi hai...');
        paint(await compressImage(file));
        toast('✅ Photo preview lag gayi — Save dabayein.');
      } catch (err) { toast('Photo upload fail: ' + err.message, 'err'); }
      fileEl.value = '';
    });
    clearBtn?.addEventListener('click', () => paint(''));
  });

  /* Document file fields — image/PDF as data URL (size-limited for Firestore) */
  mod.fields.filter(f => f.type === 'file').forEach(f => {
    const fileEl = $('#f_' + f.key), hidden = $('#f_' + f.key + '_data');
    const prev = $('#filePrev_' + f.key);
    const clearBtn = root.querySelector(`[data-file-clear="${f.key}"]`);
    const openBtn = $('#fileOpen_' + f.key);
    const paint = (data, name='document') => {
      if (hidden) hidden.value = data || '';
      const isImg = /^data:image\//.test(data || '');
      if (prev) {
        prev.classList.toggle('has-file', !!data);
        prev.innerHTML = data
          ? (isImg ? `<img src="${esc(data)}" alt="Document">` : `<div class="doc-file-pill"><i class="fa-solid fa-file-pdf"></i><span>${esc(name || 'Document uploaded')}</span></div>`)
          : '<div class="doc-file-pill muted"><i class="fa-solid fa-paperclip"></i><span>Koi file upload nahi</span></div>';
      }
      if (clearBtn) clearBtn.disabled = !data;
      if (openBtn) { openBtn.classList.toggle('hidden', !data); openBtn.href = data || '#'; openBtn.download = name || 'document'; }
      const lab = root.querySelector(`label[for="f_${f.key}"]`);
      if (lab) lab.innerHTML = `<i class="fa-solid fa-upload"></i> ${data ? 'File badlein' : 'Document upload karein'}`;
    };
    fileEl?.addEventListener('change', async () => {
      const file = fileEl.files?.[0]; if (!file) return;
      const okType = /^image\//.test(file.type) || file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!okType) { toast('Sirf image ya PDF file chalegi.', 'err'); fileEl.value = ''; return; }
      if (file.size > 700 * 1024) { toast('File badi hai (max 700KB). Chhoti PDF/image upload karein.', 'err'); fileEl.value = ''; return; }
      try {
        const data = await readFileSafe(file);
        paint(data, file.name);
        // File name field ho to auto bhar do (khali ho tab)
        const nameEl = $('#f_fileName');
        if (nameEl && !String(nameEl.value || '').trim()) nameEl.value = file.name;
        toast('✅ Document attach ho gaya — Save dabayein.');
      } catch (err) { toast('Document upload fail: ' + err.message, 'err'); }
      fileEl.value = '';
    });
    clearBtn?.addEventListener('click', () => paint(''));
  });

  /* Geo punch — browser location lat/long bhar deta hai, save par radius verify */
  if (mod.collection === 'attendance') {
    const geoBtn = document.createElement('button');
    geoBtn.className = 'btn btn-soft btn-sm';
    geoBtn.id = 'geoPunchBtn';
    geoBtn.style.marginTop = '10px';
    geoBtn.innerHTML = '<i class="fa-solid fa-location-dot"></i> Geo Punch · location fill karein';
    geoBtn.onclick = () => {
      if (!navigator.geolocation) { toast('Browser geolocation support nahi karta.', 'err'); return; }
      navigator.geolocation.getCurrentPosition(pos => {
        setVal('latitude', Number(pos.coords.latitude).toFixed(6));
        setVal('longitude', Number(pos.coords.longitude).toFixed(6));
        setVal('geoStatus', 'Inside');
        toast('Location fill ho gaya — save par office radius check hoga.');
      }, () => toast('Location nahi mila — browser permission check karein.', 'err'));
    };
    $('.modal-body', root)?.appendChild(geoBtn);
  }

  /* Salary joining month se pehle nahi — offer/joining date se rule */
  const applyJoiningMonth = () => {
    if (mod.autoRefresh !== 'payroll') return;
    const input = $('#f_month'); if (!input) return;
    const emp = (S.data.staffs||[]).find(s => s.staffName === $('#f_staffName')?.value);
    const joining = emp?.joiningDate || '';
    const min = joining ? String(joining).slice(0, 7) : '';
    input.min = min || '';
    if (min && String(input.value || '') < min) input.value = min;
    const note = $('#joiningNote');
    if (note) note.textContent = min
      ? `ℹ️ Joining ${joining} — salary ${min} se shuru. Isse pehle ka month select nahi ho sakta.`
      : '';
  };

  const recalc = () => {
    if (!defs.length) return;
    const cur = {};
    allDeps.forEach(k => cur[k] = $('#f_'+k)?.value || 0);
    /* Preview ke liye saare readonly (auto) fields bhi include — jaise absentDays */
    mod.fields.filter(f => f.type==='readonly').forEach(f => {
      const el = $('#f_'+f.key); if (el) cur[f.key] = el.value;
    });
    const out = computeValues(mod, cur);
    defs.forEach(c => {
      const el = $('#f_'+c.field);
      if (el && Number.isFinite(Number(out[c.field]))) el.value = String(out[c.field]);
    });
    const pv = $('#netPreview');
    if (pv) pv.innerHTML = previewHTML(mod, out);
  };

  /* Attendance / Time Add / Loan / Leave se auto prefill */
  const refreshAuto = (silent=true) => {
    const kind = mod.autoRefresh;
    if (!kind) return;
    if (kind === 'payroll') {
      applyJoiningMonth();
      const name = $('#f_staffName')?.value, month = $('#f_month')?.value;
      if (!name || !month) return;
      const inMonth = r => dateKey(r.date).startsWith(month);
      /* Rejected attendance logs salary me count nahi honge */
      const logs = (S.data.attendance||[]).filter(a =>
        String(a.staffName||'').trim() === String(name).trim() && inMonth(a) && a.approval !== 'Rejected');
      const count = st => logs.filter(a => a.status===st).length;
      const [yy, mm] = month.split('-').map(Number);
      const days = new Date(yy, mm, 0).getDate();
      /* Approved Paid Leaves bhi paid days me count honge */
      const paidLeaveDays = (S.data.leave_requests||[]).filter(l =>
        String(l.staffName||'').trim() === String(name).trim() && l.status === 'Approved' &&
        String(l.leaveType||'').toLowerCase() !== 'unpaid' &&
        (String(l.fromDate||'').startsWith(month) || String(l.toDate||'').startsWith(month))
      ).reduce((s, l) => s + leaveDays(l), 0);
      setVal('workingDays', days);
      setVal('presentDays', count('Present') + paidLeaveDays);
      setVal('lateDays', count('Late Mark'));
      setVal('halfDays', count('Half Day'));
      setVal('absentDays', count('Absent'));
      const ot = (S.data.timeadd||[]).filter(t=>t.staffName===name && t.status==='Approved' && inMonth(t))
        .reduce((s,t)=>s+(Number(t.minutes)||0),0);
      const loan = (S.data.loans||[]).filter(l=>l.staffName===name && l.status==='Active')
        .reduce((s,l)=>s+(Number(l.monthlyDeduction)||0),0);
      setVal('overtimeMinutes', ot);
      setVal('loanDeduction', loan);
      if (!row) {
        const emp = (S.data.staffs||[]).find(s => s.staffName===name);
        if (emp && Number(emp.monthlyBasic)>0) setVal('basicSalary', emp.monthlyBasic);
        if (emp && Number(emp.allowances)>0) setVal('allowances', emp.allowances);
        if (emp && Number(emp.deductions)>0) setVal('deductions', emp.deductions);
      }
    } else if (kind === 'leavecycle') {
      const name = $('#f_staffName')?.value, type = $('#f_leaveType')?.value, year = $('#f_cycleYear')?.value;
      if (!name || !year) return;
      const used = (S.data.leave_requests||[]).filter(l =>
        String(l.staffName||'').trim() === String(name||'').trim() &&
        l.leaveType===type && l.status==='Approved' && String(l.fromDate||'').startsWith(String(year))
      ).reduce((s,l) => s + leaveDays(l), 0);
      setVal('usedDays', used);
    } else if (kind === 'attendancesheet') {
      const name = $('#f_staffName')?.value, month = $('#f_month')?.value;
      if (!name || !month) return;
      const logs = (S.data.attendance||[]).filter(a =>
        String(a.staffName||'').trim() === String(name).trim() && dateKey(a.date).startsWith(month));
      const [yy, mm] = month.split('-').map(Number);
      setVal('workingDays', new Date(yy, mm, 0).getDate());
      setVal('presentDays', logs.filter(a=>a.status==='Present').length);
      setVal('lateDays', logs.filter(a=>a.status==='Late Mark').length);
      setVal('halfDays', logs.filter(a=>a.status==='Half Day').length);
      setVal('absentDays', logs.filter(a=>a.status==='Absent').length);
    } else if (kind === 'salaryledger') {
      const name = $('#f_staffName')?.value, month = $('#f_month')?.value;
      const p = (S.data.payroll||[]).find(x => String(x.staffName||'').trim() === String(name).trim() && x.month===month);
      if (!p) return;
      const adj = Number(p.adjustment)||0;
      setVal('grossSalary', (Number(p.earnedBasic)||0)+(Number(p.overtimePay)||0)+(Number(p.allowances)||0)+(adj>0?adj:0));
      setVal('deductions', (Number(p.deductions)||0)+(Number(p.loanDeduction)||0)+(adj<0?Math.abs(adj):0));
      setVal('netPay', Number(p.netSalary)||0);
    } else if (kind === 'tds') {
      const name = $('#f_staffName')?.value, fy = String($('#f_financialYear')?.value||'');
      const parts = fy.split('-').map(x => Number(x) <= 99 ? 2000 + Number(x) : Number(x));
      if (parts.length < 2 || !Number(parts[0])) return;
      const inFY = m => { const [y,mo]=String(m||'').split('-').map(Number);
        return (y===parts[0] && mo>=4) || (y===parts[1] && mo<=3); };
      const rows = (S.data.payroll||[]).filter(p =>
        String(p.staffName||'').trim() === String(name).trim() && inFY(p.month));
      const annual = rows.reduce((s,p)=>s+(Number(p.earnedBasic)||0)+(Number(p.overtimePay)||0)+(Number(p.allowances)||0),0);
      setVal('taxableIncome', annual);
      setVal('tdsAmount', Math.round(Math.max(0, annual-250000)*0.10));
    } else if (kind === 'professionaltax') {
      const name = $('#f_staffName')?.value, month = $('#f_month')?.value;
      const p = (S.data.payroll||[]).find(x => String(x.staffName||'').trim() === String(name).trim() && x.month===month);
      if (!p) return;
      setVal('amount', (Number(p.earnedBasic)||0) > 15000 ? 200 : 0);
    } else if (kind === 'monthlybudget' || kind === 'paymentsummary') {
      const month = $('#f_month')?.value, dep = $('#f_department')?.value;
      if (!month) return;
      const deptOf = n => (S.data.staffs||[]).find(s=>String(s.staffName||'').trim()===String(n).trim())?.department||'';
      const rows = (S.data.payroll||[]).filter(p => p.month===month &&
        (kind==='monthlybudget' ? true : (!dep || deptOf(p.staffName)===dep)));
      if (kind === 'monthlybudget') {
        const scoped = dep ? rows.filter(p=>deptOf(p.staffName)===dep) : rows;
        setVal('actualAmount', scoped.reduce((s,p)=>s+(Number(p.netSalary)||0),0));
      } else {
        setVal('employees', rows.length);
        setVal('amount', rows.reduce((s,p)=>s+(Number(p.netSalary)||0),0));
      }
    }
    recalc();
    if (!silent) toast(kind==='payroll'
      ? 'Attendance, Time Add aur Loan se salary recalculate ho gayi.'
      : kind==='leavecycle' ? 'Approved Leave Requests se balance refresh ho gaya.'
      : 'Linked modules se data refresh ho gaya.');
  };

  /* Leave apply karte waqt employee ke apne leave cycle ke types + balance dikhaye */
  const syncLeaveTypes = () => {
    if (mod.collection !== 'leave_requests') return;
    const sel = $('#f_leaveType'); if (!sel) return;
    const name = $('#f_staffName')?.value || '';
    const cycles = (S.data.leavecycle||[]).filter(c => c.status!=='Closed' &&
      (!name || String(c.staffName||'').trim() === String(name).trim()));
    const byType = new Map(cycles.map(c => [c.leaveType, c]));
    const types = byType.size ? [...byType.keys()]
      : (S.data.leave_types||[]).filter(t=>t.name).map(t=>t.name)
        .concat(DEFAULT_LEAVE_TYPES.map(t=>t.name));
    const current = sel.value;
    sel.innerHTML = types.map(t => {
      const c = byType.get(t);
      const bal = c ? (c.remainingBalance != null
        ? (Number(c.remainingBalance) || 0)
        : ((Number(c.openingBalance) || 0) - (Number(c.usedDays) || 0))) : null;
      return `<option value="${esc(t)}">${esc(t)}${bal!==null?' — '+bal+' days left':''}</option>`;
    }).join('') + (types.includes('Other') ? '' : '<option value="Other">Other</option>');
    if (types.includes(current)) sel.value = current;
  };
  syncLeaveTypes();
  $('#f_staffName')?.addEventListener('change', syncLeaveTypes);

  allDeps.forEach(k => ['input','change','keyup'].forEach(ev =>
    $('#f_'+k)?.addEventListener(ev, recalc)));
  if (mod.autoRefresh) {
    applyJoiningMonth();
    $('#f_staffName')?.addEventListener('change', applyJoiningMonth);
    ['staffName','month','leaveType','cycleYear','financialYear','department'].forEach(k =>
      $('#f_'+k)?.addEventListener('change', () => refreshAuto(true)));
    $('#autoRefreshBtn').onclick = () => refreshAuto(false);
    if (!row) refreshAuto(true);
  }
  recalc();

  const saveForm = async (after) => {
    const payload = {};
    for (const f of mod.fields) {
      const el = $('#f_'+f.key);
      if (f.type === 'photo') {
        /* hidden input me compress ki hui data URL — khali = photo nahi */
        payload[f.key] = $('#f_' + f.key + '_data')?.value || '';
        continue;
      }
      if (f.type === 'file') {
        payload[f.key] = $('#f_' + f.key + '_data')?.value || '';
        continue;
      }
      if (f.type === 'policychecks') {
        payload[f.key] = [...(el?.querySelectorAll('input:checked') || [])].map(x => x.value);
        continue;
      }
      const val = el?.value ?? '';
      if (f.required && !String(val).trim()) {
        const box=$('#formErr'); box.classList.remove('hidden');
        box.textContent = f.label + ' zaroori hai.'; return;
      }
      payload[f.key] = (f.type==='number' || f.type==='readonly') ? (Number(val)||0) : val;
    }
    if (isEss() && 'staffName' in payload) {
      const own = essIdentity()?.staffName || S.user?.name || '';
      const isDirectReport = isManager() && mod.collection === 'attendance' && (S.data.staffs || [])
        .some(s => String(s.staffName||'').trim() === String(payload.staffName||'').trim() && String(s.manager||'').trim() === String(own).trim());
      if (!isDirectReport) payload.staffName = own || payload.staffName;
    }
    Object.assign(payload, computeValues(mod, payload));

    /* EMP Code khali chhodne par auto — Firestore se fresh check, duplicate kabhi nahi */
    if ((mod.collection === 'staffs' || mod.collection === 'offers') && !String(payload.empCode || '').trim()) {
      const fresh = await list('staffs');
      const pool = mod.collection === 'offers' ? [...fresh, ...(await list('offers'))] : fresh;
      payload.empCode = nextEmpCode(pool);
    }

    /* Leave Balance & Overlap Validation — Paid Leave balance se zyada apply block */
    if (mod.collection === 'leave_requests' && !row) {
      const reqDays = leaveDays(payload);
      const lt = String(payload.leaveType || '');
      const year = String(payload.fromDate || TODAY()).slice(0, 4);
      const overlap = (S.data.leave_requests || []).some(l =>
        String(l.staffName||'').trim() === String(payload.staffName||'').trim() &&
        ['Pending','Approved'].includes(l.status) &&
        String(payload.fromDate||'') <= String(l.toDate||l.fromDate||'') &&
        String(payload.toDate||payload.fromDate||'') >= String(l.fromDate||'')
      );
      if (overlap) {
        const box=$('#formErr'); box.classList.remove('hidden');
        box.textContent = 'In dates par pehle se ek leave request maujood hai.'; return;
      }
      if (lt && lt.toLowerCase() !== 'unpaid') {
        const cyc = (S.data.leavecycle || []).find(c =>
          String(c.staffName||'').trim() === String(payload.staffName||'').trim() &&
          c.leaveType === lt && String(c.cycleYear) === year && c.status !== 'Closed');
        if (cyc) {
          const avail = cyc.remainingBalance != null
            ? (Number(cyc.remainingBalance) || 0)
            : ((Number(cyc.openingBalance)||0) - (Number(cyc.usedDays)||0));
          if (reqDays > avail) {
            const box=$('#formErr'); box.classList.remove('hidden');
            box.textContent = `${lt} balance kam hai — available: ${avail} din, requested: ${reqDays} din.`; return;
          }
        }
      }
    }

    /* Attendance cutoff — lock hone ke baad purana period change nahi */
    const lockField = { leave_requests:'fromDate', backdate_requests:'date', timeadd:'date', attendance:'date' }[mod.collection];
    const lockDate = lockField ? (payload[lockField] || row?.[lockField]) : null;
    if (lockDate && periodLocked(lockDate)) {
      const box=$('#formErr'); box.classList.remove('hidden');
      box.textContent = 'Ye period (' + String(lockDate).slice(0,7) + ') payroll lock ho chuka hai — backdated record save nahi ho sakta.';
      return;
    }
    if (mod.collection === 'attendance' && payload.inTime && setting('lateCutoff','')) {
      if (payload.status === 'Present' && String(payload.inTime) > String(setting('lateCutoff')))
        payload.status = 'Late Mark';
    }
    /* Geo-fence — settings me office lat/long ho to radius se bahar punch reject */
    if (mod.collection === 'attendance' && isOn('geoFence')) {
      const lat = Number(payload.latitude), lng = Number(payload.longitude);
      const oLat = Number(setting('officeLat','')), oLng = Number(setting('officeLng',''));
      const radius = Number(setting('geoRadius',500)) || 500;
      const fail = msg => { const box=$('#formErr'); box.classList.remove('hidden'); box.textContent = msg; };
      if (!lat || !lng || !oLat || !oLng) {
        fail('Geo-Fence chalu hai — pehle Geo Punch se location fill karein aur Settings me office lat/long set karein.'); return;
      }
      const km = haversineKm(lat, lng, oLat, oLng);
      payload.geoStatus = km * 1000 <= radius ? 'Inside' : 'Outside';
      if (payload.geoStatus === 'Outside') {
        fail('Aap office ke ' + radius + 'm radius se bahar hain (' + Math.round(km*1000) + 'm) — attendance reject.'); return;
      }
    }
    if (['verification_records','employee_documents'].includes(mod.collection)
      && ['Verified','Rejected'].includes(payload.status)) {
      payload.verifiedBy = String(payload.verifiedBy||'').trim() || S.user?.name || 'HR';
      payload.verifiedOn = TODAY();
    }
    payload.updatedBy = S.user?.name || 'system';
    try {
      let savedId = row?.id;
      if (row) { await update(mod.collection, row.id, payload); toast('Record update ho gaya.'); }
      else {
        const match = mod.autoRefresh ? (S.data[mod.collection]||[]).find(x =>
          (payload.staffName ? String(x.staffName||'').trim()===String(payload.staffName).trim() : true) &&
          (payload.month ? x.month===payload.month : true) &&
          (payload.financialYear ? x.financialYear===payload.financialYear : true) &&
          (payload.department ? x.department===payload.department : true)) : null;
        if (match) { await update(mod.collection, match.id, payload); savedId = match.id; }
        else if (mod.autoRefresh) {
          const key = String(payload.staffName || payload.department || 'row')
            .toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
          const period = payload.month || payload.cycleYear || payload.financialYear || '';
          savedId = await upsert(mod.collection, mod.autoRefresh + '_' + key + (period ? '_' + period : ''), payload);
        } else {
          const fixed = deterministicId(mod, payload);
          savedId = fixed
            ? await upsert(mod.collection, fixed, payload)
            : await create(mod.collection, payload);
        }
        toast(mod.addLabel ? mod.addLabel + ' ban gaya.' : 'Record save ho gaya.');
      }
      const hook = mod.hooks?.[`status:${payload.status}`];
      if (hook) await runHook(hook, { ...payload, id: savedId });
      if (mod.afterSave) await runHook(mod.afterSave, { ...payload, id: savedId });
      await audit(row ? 'Update' : 'Create', mod.collection, savedId,
        (row ? 'Updated ' : 'Created ') + mod.title + ' · ' + (payload.staffName || payload.name || ''),
        row || null, payload);
      close();
      if (after === 'preview' && mod.formDocKind)
        openView(mod.formDocKind, { ...payload, id: savedId });
      if (after === 'download' && mod.formDownloadKind)
        openView(mod.formDownloadKind, { ...payload, id: savedId });
    } catch(err) {
      const box=$('#formErr'); box.classList.remove('hidden');
      box.textContent = 'Save fail: ' + err.message;
    }
  };
  $('#modalSave').onclick = () => saveForm();
  $('#modalPreview')?.addEventListener('click', () => saveForm('preview'));
  $('#modalSaveDownload')?.addEventListener('click', () => saveForm('download'));
}

/* ---------- Employee 360 — sab modules ka data ek employee ke liye ---------- */
function renderEmployee360() {
  const allStaffs = S.data.staffs || [];
  const self = essIdentity();
  /* ESS (Manager) sirf apna + direct reports ka 360 dekh sakta hai; Admin/HR sab ka */
  const staffs = isEss()
    ? allStaffs.filter(s => s.id === self?.id || String(s.manager || '').trim() === String(self?.staffName || '').trim())
    : allStaffs;
  const me = (S.emp360 ? staffs.find(s => s.staffName === S.emp360) : null)
    || (isEss() ? staffs.find(s => s.id === self?.id) : null)
    || staffs.find(s => String(s.staffName||'').trim())
    || staffs[0];
  const name = me?.staffName || '';
  const matches = c => (S.data[c]||[]).filter(r =>
    name && String(r.staffName||'').trim() === String(name).trim());
  const sections = [
    ['attendance','Attendance','fa-clock'], ['attendance_sheets','Attendance Sheet','fa-calendar-days'],
    ['leave_requests','Leave Requests','fa-calendar-day'], ['leavecycle','Leave Cycle','fa-calendar-range'],
    ['timeadd','Time Add','fa-stopwatch'], ['payroll','Payroll','fa-money-bill-wave'],
    ['loans','Loans','fa-hand-holding-dollar'], ['salary_ledger','Salary Ledger','fa-book-open'],
    ['tds_records','TDS','fa-percent'], ['professional_tax','Professional Tax','fa-receipt'],
    ['payment_requests','Payment Requests','fa-hand-holding-droplet'],
    ['verification_records','Verification','fa-shield-check'], ['employment_log','Employment Log','fa-clock-rotate-left'],
    ['transfers','Transfers','fa-arrows-left-right'], ['show_cause','Show Cause','fa-triangle-exclamation'],
    ['pcc_records','PCC','fa-file-shield'], ['exit_interviews','Exit Interview','fa-door-open'],
    ['feedback','Feedback','fa-comment-dots'], ['employee_documents','Documents','fa-folder-open'],
    ['charity_fund','Charity Fund','fa-hand-heart'], ['medical_treatment','Medical','fa-heart-pulse'],
    ['offers','Offer Letter','fa-file-signature'],
    ['policy_acknowledgements','Policy Acknowledgements','fa-file-check'],
    ['punch_logs','Raw Punch Logs','fa-fingerprint'], ['onboarding_tasks','Onboarding','fa-list-check'],
    ['offboarding_tasks','Offboarding / FnF','fa-arrow-right-from-bracket'],
    ['salary_structures','Salary Structure','fa-sitemap'], ['payslips','Payslip Snapshots','fa-file-invoice-dollar'],
    ['expense_claims','Expense Claims','fa-receipt'], ['helpdesk_tickets','Helpdesk Tickets','fa-ticket'],
    ['profile_requests','Profile Changes','fa-user-pen']
  ];
  const cards = sections.map(([col,title,icon]) => {
    const rows = matches(col);
    const cols = Object.values(MODULES).find(m=>m.collection===col)?.columns || ['status'];
    const head = cols.filter(c=>!['staffName','status'].includes(c)).slice(0,4);
    return `<div class="setting-item" style="margin-bottom:12px">
      <label><i class="fa-solid ${icon}"></i> ${esc(title)} <span class="pill blue">${rows.length}</span></label>
      ${rows.length ? `<div class="table-wrap"><table><thead><tr>${head.map(c=>`<th>${esc(c)}</th>`).join('')}<th>Status</th></tr></thead>
        <tbody>${rows.slice(-3).reverse().map(r=>`<tr>${head.map(c=>`<td>${c==='netSalary'||c==='netPay'||c==='amount'||c==='grossSalary'||c==='basicSalary'?money(r[c]):esc(r[c]??'—')}</td>`).join('')}
          <td><span class="pill ${pillClass(r.status)}">${esc(r.status||'—')}</span></td></tr>`).join('')}</tbody></table></div>`
        : '<span>Koi record nahi.</span>'}
    </div>`;
  }).join('');
  const empOffer = (S.data.offers||[]).find(o =>
    (me?.email && (o.email||'').toLowerCase() === String(me.email).toLowerCase()) ||
    o.candidateName === name);
  $('#content').innerHTML = `
    <div class="page-head"><div><h1>Employee 360 · ${esc(name||'—')}</h1>
      <p>Ek employee ka poora trail — profile, offer signature, documents, attendance, leave aur salary ek jagah.</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${me ? `<button class="btn btn-sm" id="e360Offer"><i class="fa-solid fa-file-signature"></i> Offer Letter</button>
          <button class="btn btn-sm" id="e360Card"><i class="fa-solid fa-id-card"></i> ID Card</button>` : ''}
        <select id="emp360Picker" class="picker"><option value="">Employee select karein</option>${
          staffs.map(s=>`<option value="${esc(s.staffName)}" ${s.staffName===name?'selected':''}>${esc((s.empCode ? s.empCode + ' · ' : '') + (s.staffName||'(no name)'))}</option>`).join('')
        }</select>
      </div></div>
    ${me ? `<div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-user"></i> Master Profile</h2>
      ${isNewEmp(me)?'<span class="pill green">🆕 NEW JOINEE</span>':''}</div>
      <div class="person-card">${avatarHTML(me.staffName, me.photo, 'xl')}
        <div><b>${esc(me.staffName || '—')}</b><span>${esc(me.position || me.role || 'Employee')} · ${esc(me.department || '—')}${me.photo ? '' : ' · photo nahi lagi (Employees form se upload karein)'}</span></div>
      </div>
      <div class="setting-grid">${[['EMP Code',me.empCode || me.id],['Role',me.role || 'EMPLOYEE'],['Reporting Manager',me.manager || '—'],
        ['Department',me.department],['Position',me.position],['Email',me.email],['Phone',me.phone],
        ['Joining Date',me.joiningDate],['Basic',money(me.monthlyBasic)],['PAN', isAdminBase() ? (me.pan || '-') : maskSecret(me.pan)],
        ['Status',me.status],['KYC Status',me.kycStatus||'Pending'],['Record Verified',me.recordVerified||'Pending']]
        .map(([k,v])=>`<div class="setting-item"><label>${esc(k)}</label><div style="font-weight:700">${esc(v||'-')}</div></div>`).join('')}
      </div>
      ${empOffer?.candidateSignature || empOffer?.candidateSignatureText ? `<div class="calc-note" style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
        <span>✍️ Candidate Offer Signature (${esc(empOffer.acceptedAtDisplay || empOffer.acceptedOn || '')}):</span>
        ${empOffer.candidateSignature ? `<img class="sig-preview-img" src="${esc(empOffer.candidateSignature)}" alt="Candidate Signature">` : `<b>${esc(empOffer.candidateSignatureText)}</b>`}
      </div>` : ''}
      </div>
      ${onboardingDocsHTML(name, isAdminBase())}
      <div class="settings-grid">${cards}</div>`
      : '<div class="empty">Pehle Employees me employee add karein.</div>'}`;
  $('#emp360Picker')?.addEventListener('change', e => { S.emp360 = e.target.value; renderEmployee360(); });
  $('#e360Offer')?.addEventListener('click', () => {
    if (empOffer) openView('offerletter', empOffer);
    else if (me) openView('offerletter', { candidateName: me.staffName, email: me.email, phone: me.phone, position: me.position, department: me.department, offeredSalary: me.monthlyBasic, joiningDate: me.joiningDate });
  });
  $('#e360Card')?.addEventListener('click', () => { if (me) openView('idcard', me); });
  if (name) bindOnboardingDocs(name);
}

/* ---------- Admin · Approval Inbox (online HRMS style unified approvals) ---------- */
function renderApprovals() {
  const sources = [
    { collection:'leave_requests', label:'Leave Request', icon:'fa-calendar-day', module:'leave',
      pending:r=>r.status==='Pending', detail:r=>`${r.leaveType||'Leave'} · ${r.fromDate||'—'} → ${r.toDate||'—'}` },
    { collection:'backdate_requests', label:'Regularisation', icon:'fa-rotate-left', module:'backdates',
      pending:r=>r.status==='Pending', detail:r=>`${r.date||'—'} · ${String(r.reason||'').slice(0,60)}` },
    { collection:'timeadd', label:'Time Add', icon:'fa-stopwatch', module:'timeadd',
      pending:r=>r.status==='Pending', detail:r=>`${r.timeType||'Time'} · ${Number(r.minutes)||0} min · ${r.date||'—'}` },
    { collection:'profile_requests', label:'Profile Change', icon:'fa-user-pen', module:'profile_requests',
      pending:r=>r.status==='Pending', detail:r=>`${[r.phone,r.email,r.bankAccount].filter(Boolean).join(' · ')||'Profile update'}` },
    { collection:'expense_claims', label:'Expense Claim', icon:'fa-receipt', module:'expenses',
      pending:r=>r.status==='Pending', detail:r=>`${r.claimType||'Claim'} · ${money(r.amount)} · ${r.claimDate||'—'}` },
    { collection:'payroll', label:'Payroll Approval', icon:'fa-money-bill-wave', module:'payroll',
      pending:r=>r.status==='Draft', approveOnly:true, detail:r=>`${r.month||'—'} · Net ${money(r.netSalary)}` },
    { collection:'verification_records', label:'Record Verification', icon:'fa-shield-check', module:'verification',
      pending:r=>r.status==='Pending', approveVal:'Verified', rejectVal:'Rejected',
      detail:r=>`${r.verificationType||'Verification'}${r.remark ? ' · ' + String(r.remark).slice(0,60) : ''}` },
    { collection:'employee_documents', label:'Document Verification', icon:'fa-file-circle-check', module:'documents',
      pending:r=>VERIF_DOC_PENDING.includes(r.status), approveVal:'Verified', rejectVal:'Rejected',
      detail:r=>`${r.docType||'Document'} · ${r.docNumber||r.fileName||'—'}` }
  ];
  const me = essIdentity(), who = me?.staffName || S.user?.name;
  const directReportNames = (S.data.staffs || [])
    .filter(s => String(s.manager||'').trim() === String(who||'').trim() && s.id !== me?.id)
    .map(s => String(s.staffName||'').trim());
  const items = [];
  sources.forEach(src => {
    /* Manager ESS view sirf direct reports ke requests dekhega — company payroll aur verification nahi */
    if (isEss() && (src.collection === 'payroll' || src.collection === 'verification_records' || src.collection === 'employee_documents')) return;
    (S.data[src.collection]||[]).filter(src.pending).forEach(r => {
      if (isEss() && !directReportNames.includes(String(r.staffName||'').trim())) return;
      items.push({ ...r, __src:src });
    });
  });
  const expDocs = (S.data.employee_documents||[]).filter(d => ['Expiring','Expired'].includes(d.status));
  const byType = sources.map(s => ({ label:s.label, n:items.filter(i=>i.__src.collection===s.collection).length }));
  /* Multi-level approval — Approval Workflows master se stage nikalte hain */
  const flows = (S.data.approval_flows || []).filter(f => f.status !== 'Inactive');
  const chainFor = col => flows.filter(f => f.module === col)
    .sort((a,b) => Number(a.level||0) - Number(b.level||0));
  const stageFor = (col, item) => {
    const chain = chainFor(col);
    if (!chain.length) return null;
    return chain[Number(item?.approvalLevel) || 0] || chain[chain.length - 1];
  };

  $('#content').innerHTML = `
    <div class="hero"><div class="glow"></div>
      <h1>Approval Inbox 📥</h1>
      <p>Saare pending leaves, regularisation, time add, profile changes aur payroll — ek hi jagah approve karein.</p></div>
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Total Pending</div><div class="value">${items.length}</div><i class="fa-solid fa-inbox ico"></i></div>
      <div class="stat" style="--c:#F59E0B"><div class="label">Leave Requests</div><div class="value">${byType[0].n}</div><i class="fa-solid fa-calendar-day ico"></i></div>
      <div class="stat" style="--c:#8B5CF6"><div class="label">Employee Requests</div><div class="value">${byType[1].n+byType[2].n+byType[3].n+byType[4].n}</div><i class="fa-solid fa-user-pen ico"></i></div>
      <div class="stat" style="--c:#14B8A6"><div class="label">Payroll Drafts</div><div class="value">${byType[5].n}</div><i class="fa-solid fa-coins ico"></i></div>
      <div class="stat" style="--c:#10B981"><div class="label">Verifications</div><div class="value">${byType[6].n+byType[7].n}</div><i class="fa-solid fa-shield-check ico"></i></div>
    </div>
    ${expDocs.length ? `<div class="notice-bar warning"><i class="fa-solid fa-file-circle-exclamation"></i>
      <div><b>${expDocs.length} documents expiring / expired</b>
      <span>${esc(expDocs.slice(0,4).map(d=>`${d.staffName} · ${d.docType}`).join(' · '))} — Documents module me review karein.</span></div>
      <button class="btn btn-sm" id="openDocs">Open</button></div>` : ''}
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-list-check"></i> Awaiting Action</h2>
      <span class="pill amber">${items.length} pending</span></div>
      <div class="table-wrap"><table><thead><tr>
        <th>Type</th><th>Employee</th><th>Details</th><th>Stage</th><th>Requested</th><th>Action</th>
      </tr></thead><tbody>
      ${items.length ? items.map(i => {
        const chain = chainFor(i.__src.collection), stage = stageFor(i.__src.collection, i);
        const level = Number(i.approvalLevel) || 0;
        const allowed = isAdminBase() || (isEss() && isManager() && directReportNames.includes(String(i.staffName||'').trim()))
          || (stage && (String(stage.role) === String(S.user?.role)
          || String(stage.approver || '').toLowerCase() === String(S.user?.name || '').toLowerCase()));
        return `<tr>
          <td><span class="pill blue"><i class="fa-solid ${i.__src.icon}"></i> ${esc(i.__src.label)}</span></td>
          <td><b>${esc(i.staffName||i.candidateName||'—')}</b></td>
          <td>${esc(i.detail || i.__src.detail(i))}</td>
          <td>${chain.length ? `<span class="pill amber">L${level+1}/${chain.length} · ${esc(stage?.role||'')}</span>` : '<span class="pill">Single step</span>'}</td>
          <td>${esc(fmtWhen(i.requestedOn||i.fromDate||i.date||i.month||i.createdAt))}</td>
          <td>${allowed ? `<div class="row-actions">
            <button class="icon-btn" title="${esc(i.__src.approveVal ? 'Verify' : 'Approve')}" data-appr-col="${esc(i.__src.collection)}" data-appr-id="${esc(i.id)}" data-appr-val="${esc(i.__src.approveVal || 'Approved')}"><i class="fa-solid fa-check"></i></button>
            ${i.__src.approveOnly ? '' : `<button class="icon-btn del" title="${esc(i.__src.rejectVal ? 'Reject Verification' : 'Reject')}" data-appr-col="${esc(i.__src.collection)}" data-appr-id="${esc(i.id)}" data-appr-val="${esc(i.__src.rejectVal || 'Rejected')}"><i class="fa-solid fa-xmark"></i></button>`}
          </div>` : `<span class="muted">${esc(stage?.role||'Approver')} ka level</span>`}</td></tr>`;
      }).join('') : `<tr><td colspan="6" class="empty"><i class="fa-solid fa-circle-check"></i>Sab kaam clear hai — koi pending approval nahi.</td></tr>`}
      </tbody></table></div>
    </div>`;

  $('#openDocs')?.addEventListener('click', () => go('documents'));
  $$('[data-appr-col]').forEach(b => b.addEventListener('click', async () => {
    const col = b.dataset.apprCol, id = b.dataset.apprId, val = b.dataset.apprVal;
    const src = sources.find(s => s.collection === col);
    try {
      if (col === 'verification_records' || col === 'employee_documents') {
        await applyVerificationDecision(col, id, val);
        renderApprovals();
        return;
      }
      const item = items.find(i => i.id === id) || {};
      const chain = chainFor(col), level = Number(item.approvalLevel) || 0;
      const old = { status:item.status, approvalLevel:level };
      const patch = { approvedBy:S.user?.name||'', approvedOn:TODAY() };
      let final = true;
      if (chain.length > 1 && val === 'Approved') {
        patch.approvalLevel = level + 1;
        if (level + 1 < chain.length) {
          patch.status = 'Pending';
          patch.stageNote = 'L' + (level+1) + ' clear · ab ' + (chain[level+1]?.role||'next approver') + ' ka level';
          final = false;
        }
      }
      if (final) patch.status = val;
      await update(col, id, patch);
      await audit('Approval', col, id, (val === 'Approved' ? 'Approved' : 'Rejected')
        + ' ' + (src?.label||col) + (final ? '' : ' · L' + (level+1)), old, patch);
      const hook = MODULES[src?.module]?.hooks?.[`status:${val}`];
      if (final && hook) await runHook(hook, { ...item, status:val });
      toast(!final ? '✅ Level ' + (level+1) + ' clear — agle approver ke paas chala gaya.'
        : (val === 'Approved' ? '✅ Item approve ho gaya.' : 'Item reject kar diya.'));
      renderApprovals();
    } catch(err) { toast('Approval fail: '+err.message,'err'); }
  }));
}

/* ---------- ESS · My Offer Letter (employee khud dekh ke accept kare) ---------- */
function renderMyOffer() {
  const me = essIdentity();
  const login = String(S.user?.loginId || '').toLowerCase();
  const offer = (S.data.offers||[]).find(o =>
    (S.user?.email && (o.email||'').toLowerCase()===S.user.email.toLowerCase()) ||
    (login && empCodes(o).includes(login)) ||
    o.candidateName===me?.staffName || o.candidateName===S.user?.name);
  if (!offer) {
    $('#content').innerHTML = `<div class="hero"><div class="glow"></div>
      <h1>My Offer Letter 📄</h1><p>HR se offer letter aate hi yahan dikh jayega.</p></div>
      <div class="panel"><div class="empty">Aapke naam ka abhi koi offer nahi mila.</div></div>`;
    return;
  }
  const st = offer.status||'Draft';
  const stage = i => ['Draft','Sent','Accepted','Joined'].indexOf(st) >= i;
  const acceptedStamp = offer.acceptedAtDisplay || (offer.acceptedAt ? fmtWhen(offer.acceptedAt) : '')
    || offer.acceptedOn || '—';
  const statusDates = [offer.issueDate || '—', offer.issueDate || '—',
    acceptedStamp, offer.joiningDate || '—'];
  const timeline = [['1','Offer Banaya'],['2','Aapko Bheja Gaya'],['3','Aapne Accept Kiya'],['4','HR Joining Complete']]
    .map(([n,label],i)=>`<div class="setting-item" style="text-align:center">
      <div style="font-size:20px">${stage(i)?'✅':'⚪'}</div><b style="font-size:11px">${label}</b>
      <div style="font-size:10px;color:var(--muted);margin-top:3px">${esc(statusDates[i])}</div></div>`).join('');
  const canAccept = ['Draft','Sent'].includes(st);
  const sigRequired = isOn('requireOfferSignature', true);
  const whoName = offer.candidateName || me?.staffName || S.user?.name || '';
  const hasOfferSig = !!(offer.candidateSignature || offer.candidateSignatureText);
  const offerCycles = (S.data.leavecycle || []).filter(c =>
    String(c.staffName||'').trim() === String(whoName).trim() && c.status !== 'Closed');
  $('#content').innerHTML=`
    <div class="hero"><div class="glow"></div>
      <h1>My Offer Letter 📄</h1><p>Offer padhein, digital signature karke accept karein — neeche leaves, attendance aur documents bhi yahin milenge.</p></div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-list-check"></i> Offer Status
      <span class="pill green" style="margin-left:6px"><span class="live-dot"></span>Live</span></h2>
      <span data-offer-status="${esc(st)}" class="pill ${st==='Joined'?'green':st==='Accepted'?'green':st==='Declined'?'red':'amber'}">${esc(st)}</span></div>
      <div class="setting-grid">${timeline}</div>
      <div class="calc-note">⚡ Ye status Firestore se live update hoti hai — HR action ke saath hi yahan badal jayegi.</div>
      ${(offer.acceptedOn||offer.acceptedAt)?`<div class="calc-note">✔ Aapne offer ${esc(acceptedStamp)} ko ${hasOfferSig?'sign karke ':''}accept kiya.</div>`:''}
      ${offer.policyStatus?`<div class="calc-note">📘 ${esc(offer.policyStatus)} — list My Profile me hai.</div>`:''}
      ${offer.employeeStatus?`<div class="calc-note">🏢 ${esc(offer.employeeStatus)}</div>`:''}
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-file-signature"></i>
      Your Official Offer Letter</h2>
      <div class="doc-actions">
        <button class="btn btn-sm" id="printOffer"><i class="fa-solid fa-print"></i> Print / Save PDF</button>
        <button class="btn btn-sm" id="downloadOffer"><i class="fa-solid fa-download"></i> Download</button>
      </div></div>
      <div class="offdoc-inline">${officialDocHTML(offerDoc(offer))}</div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-handshake"></i> Aapka Faisla &amp; Signature</h2></div>
      ${canAccept ? `<p style="font-size:12px;color:var(--muted)">Offer letter accept karne ke liye neeche apna <b>Digital Signature</b> karein${sigRequired ? ' (signature zaroori hai)' : ' — signature optional hai, chahein to bina sign ke bhi accept kar sakte hain'}. Accept karte hi policies, leave balance aur attendance chalu ho jayegi.</p>
        ${sigPadHTML('candSig', '', whoName)}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn btn-primary" id="acceptOffer"><i class="fa-solid fa-signature"></i> ${sigRequired ? 'Sign &amp; Accept Offer' : 'Accept Offer'}</button>
          <button class="btn" id="declineOffer"><i class="fa-solid fa-xmark"></i> Decline</button>
        </div>` : `<div class="notice-bar ${st==='Declined'?'warning':'success'}"><i class="fa-solid fa-circle-info"></i>
          <div><b>${st==='Joined'?'Joining complete 🎉':st==='Declined'?'Offer decline ho gaya':(hasOfferSig?'Offer signed &amp; accepted ✅':'Offer accepted ✅')}</b>
          <span>${st==='Joined'?'Aap ab active employee hain — attendance, leaves, payslips aur documents neeche available hain.':'Leave entitlements aur attendance punch neeche ready hain.'}</span></div></div>`}
    </div>
    ${['Accepted','Joined'].includes(st) ? `
      <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-calendar-check"></i> Aapki Leave Entitlements</h2>
        <button class="btn btn-sm" id="offerApplyLeave"><i class="fa-solid fa-plus"></i> Apply Leave</button></div>
        ${offerCycles.length ? `<div class="setting-grid">${offerCycles.map(c => {
          const left = c.remainingBalance != null
            ? (Number(c.remainingBalance) || 0)
            : Math.max(0, (Number(c.openingBalance) || 0) - (Number(c.usedDays) || 0));
          return `<div class="setting-item">
          <label>${esc(c.leaveType)} · ${esc(c.cycleYear)}</label>
          <div style="font-size:20px;font-weight:800;color:var(--primary)">${left} <span style="font-size:11px;color:var(--muted)">days left</span></div>
          <span>Opening ${c.openingBalance} · Used ${c.usedDays || 0}</span></div>`;
        }).join('')}</div>`
          : `<div class="calc-note">Yearly Leave Entitlements: Casual 12 · Sick 10 · Earned 15 · Unpaid 0</div>`}
      </div>
      ${quickPunchHTML(whoName)}
    ` : ''}
    ${onboardingDocsHTML(whoName, false)}`;
  const candSigPad = canAccept ? mountSigPad('candSig') : null;
  $('#printOffer')?.addEventListener('click',()=>openView('offerletter',offer));
  $('#downloadOffer')?.addEventListener('click',()=>openView('downloadoffer',offer));
  $('#offerApplyLeave')?.addEventListener('click',()=>go('leave'));
  if (['Accepted','Joined'].includes(st)) bindQuickPunch(whoName);
  bindOnboardingDocs(whoName);
  $('#acceptOffer')?.addEventListener('click', async () => {
    const sig = candSigPad ? candSigPad.getSignature() : { data:'', text:'' };
    if (sigRequired && !sig.data && !sig.text) {
      toast('Accept karne se pehle apna signature (Draw ya Type) zaroor karein!', 'err');
      return;
    }
    try {
      const now = new Date();
      const acceptedAtDisplay = now.toLocaleString('en-IN', { dateStyle:'medium', timeStyle:'short' });
      const acceptedPatch = { status:'Accepted', acceptedOn:TODAY(),
        acceptedAt: now.toISOString(), acceptedAtDisplay,
        candidateSignature: sig.data || '', candidateSignatureText: sig.text || '',
        candidateSignedName: sig.text || offer.candidateName || '' };
      await update('offers', offer.id, acceptedPatch);
      await runHook('offerAccepted', { ...offer, ...acceptedPatch });
      toast(sigRequired
        ? '✅ Offer sign & accept ho gaya! Leaves, Attendance aur Policies ready hain.'
        : '✅ Offer accept ho gaya! Leaves, Attendance aur Policies ready hain.');
      renderMyOffer();
    } catch(err) { toast('Accept fail: '+err.message,'err'); }
  });
  $('#declineOffer')?.addEventListener('click', async () => {
    try { await update('offers', offer.id, { status:'Declined' }); toast('Offer decline kar diya.'); renderMyOffer(); }
    catch(err) { toast('Decline fail: '+err.message,'err'); }
  });
}

/* ---------- ESS · Profile change request (HR approve par master update) ---------- */
function profileRequestForm(who) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" id="modalBack"><div class="modal">
    <div class="modal-head"><h3>Profile Change Request · ${esc(who||'')}</h3>
      <button class="icon-btn" id="modalX"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body"><div class="form-grid">
      <div class="field"><label>New Phone</label><input id="pr_phone"></div>
      <div class="field"><label>New Email</label><input id="pr_email" type="email"></div>
      <div class="field wide"><label>New Address</label><textarea id="pr_address" rows="2"></textarea></div>
      <div class="field wide"><label>New Bank Account</label><input id="pr_bank"></div>
      <div class="field wide"><label>Reason</label><textarea id="pr_reason" rows="2" placeholder="Kya badalna hai aur kyun?"></textarea></div>
    </div><div class="calc-note">HR approve karte hi Employee master me ye badlaav apply ho jayega aur Employment Log me entry banegi.</div></div>
    <div class="modal-foot"><button class="btn" id="modalCancel">Cancel</button>
      <button class="btn btn-primary" id="prSave"><i class="fa-solid fa-paper-plane"></i> Send Request</button></div>
  </div></div>`;
  const close = () => { root.innerHTML=''; };
  $('#modalBack').onclick = e => { if (e.target.id==='modalBack') close(); };
  $('#modalX').onclick = close; $('#modalCancel').onclick = close;
  $('#prSave').onclick = async () => {
    const data = { staffName:who, phone:$('#pr_phone').value.trim(), email:$('#pr_email').value.trim(),
      address:$('#pr_address').value.trim(), bankAccount:$('#pr_bank').value.trim(),
      reason:$('#pr_reason').value.trim(), requestedOn:TODAY(), status:'Pending' };
    if (!data.phone && !data.email && !data.address && !data.bankAccount) {
      toast('Kam se kam ek field to bharein.', 'err'); return;
    }
    try { await create('profile_requests', data); close(); toast('✅ Profile change request HR ko bhej diya.'); }
    catch(err) { toast('Request fail: '+err.message,'err'); }
  };
}

/* ---------- ESS · My Profile Photo (staffs record, na ho to offer record par) ---------- */
function myPhotoTarget() {
  const me = essIdentity();
  const name = me?.staffName || S.user?.name || '';
  const eu = String(S.user?.email || '').toLowerCase();
  const staff = (S.data.staffs || []).find(s =>
    (me?.id && s.id === me.id) ||
    (eu && String(s.email || '').toLowerCase() === eu) ||
    s.staffName === name);
  if (staff && !staff.__synthetic) return { collection:'staffs', row:staff };
  const offer = (S.data.offers || []).find(o =>
    (eu && String(o.email || '').toLowerCase() === eu) || o.candidateName === name);
  if (offer) return { collection:'offers', row:offer, isOffer:true };
  return null;
}
async function saveMyPhoto(data) {
  const t = myPhotoTarget();
  if (!t) { toast('Aapka employee record abhi nahi bana — pehle HR se sampark karein.', 'err'); return false; }
  await update(t.collection, t.row.id, { photo: data || '' });
  /* Local cache turant update — watcher snapshot ka wait kiye bina */
  S.data[t.collection] = (S.data[t.collection] || []).map(r => r.id === t.row.id ? { ...r, photo: data || '' } : r);
  await audit('Update', t.collection, t.row.id, data ? 'Profile photo upload / update' : 'Profile photo hatayi');
  updateAvatar();
  toast(data ? '✅ Profile photo save ho gayi.' : 'Profile photo hata di gayi.');
  return true;
}

/* ---------- ESS · My Profile ---------- */
function renderMyProfile() {
  const me = essIdentity();
  const who = me?.staffName || S.user?.name;
  const mine = c => (S.data[c]||[]).filter(r=>
    String(r.staffName||'').trim() === String(who||'').trim());
  const att=mine('attendance'), lv=mine('leave_requests'), pay=mine('payroll');
  const activePol=(S.data.policies||[]).filter(p=>p.status!=='Archived');
  const savedAcks=mine('policy_acknowledgements');
  /* ESS me naya policy assign nahi — sirf wahi dikhein jo offer letter me di gayi thin.
     Offer me koi select na ho to wahi rule jo offer letter me hai: sab active policies. */
  const myOffer=(S.data.offers||[]).find(o =>
    (S.user?.email && (o.email||'').toLowerCase()===S.user.email.toLowerCase()) ||
    o.candidateName===who);
  /* Offer accept/join hone se pehle policies "accepted" nahi dikhengi */
  const offerAccepted = ['Accepted','Joined'].includes(String(myOffer?.status||''));
  const offerRefs = offerAccepted
    ? (Array.isArray(myOffer.policyRefs) ? myOffer.policyRefs : docList(myOffer.policyRefs))
    : [];
  const offerTitles = offerAccepted
    ? (offerRefs.length ? offerRefs : activePol.map(p=>p.title))
    : [];
  const acks=offerTitles.map(t => {
    const p=activePol.find(x=>x.title===t || slug(x.title)===slug(t));
    const ack=savedAcks.find(a=>slug(a.policyTitle)===slug(t));
    return {
      id:p?.id || 'pol_'+slug(t), policyTitle:p?.title || t,
      category:p?.category || 'Policy', assignedDate:myOffer?.issueDate || '—',
      accepted:true,
      status:ack?.status==='Acknowledged' ? 'Acknowledged' : 'Accepted with Offer',
      acknowledgedDate:ack?.acknowledgedDate || myOffer?.acceptedOn || ''
    };
  });
  const cycles = mine('leavecycle').filter(c=>c.status!=='Closed');
  const upcoming = lv.filter(l=>l.status==='Approved' && String(l.toDate||'') >= TODAY())
    .sort((a,b)=>String(a.fromDate).localeCompare(String(b.fromDate))).slice(0,5);
  const payslips = [...pay].sort((a,b)=>String(b.month||'').localeCompare(String(a.month||''))).slice(0,8);
  const salary = pay.filter(p=>p.month===THIS_MONTH()).reduce((s,p)=>s+(Number(p.netSalary)||0),0);
  const myPhoto = myPhotoTarget()?.row?.photo || '';
  $('#content').innerHTML=`
    <div class="hero"><div class="glow"></div>
      <h1>Welcome, ${esc(me?.staffName||S.user?.name||'Employee')} 👋</h1>
      <p>ESS Portal — aapki profile, attendance punch, leave, salary aur documents ek hi jagah.</p></div>
    ${quickPunchHTML(who)}
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Attendance Logs</div><div class="value">${att.length}</div><i class="fa-solid fa-clock ico"></i></div>
      <div class="stat" style="--c:#F59E0B"><div class="label">Pending Leaves</div><div class="value">${lv.filter(l=>l.status==='Pending').length}</div><i class="fa-solid fa-hourglass-half ico"></i></div>
      <div class="stat" style="--c:#14B8A6"><div class="label">This Month Salary</div><div class="value">${money(salary)}</div><i class="fa-solid fa-coins ico"></i></div>
      <div class="stat" style="--c:#8B5CF6"><div class="label">Policies (Offer)</div><div class="value">${acks.length}</div><i class="fa-solid fa-file-check ico"></i></div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-calendar-check"></i> Leave Balance &amp; Calendar</h2>
      <span class="pill blue">${cycles.length} cycles</span></div>
      ${cycles.length ? `<div class="setting-grid">${cycles.map(c=>{
        const open=Number(c.openingBalance)||0, used=Number(c.usedDays)||0;
        const left=Number(c.remainingBalance)||Math.max(0,open-used);
        const pct=open?Math.min(100,Math.round(used/open*100)):0;
        return `<div class="setting-item"><label>${esc(c.leaveType||'Leave')} · ${esc(c.cycleYear||'')}</label>
          <div style="font-size:22px;font-weight:800;color:var(--primary)">${left} <span style="font-size:11px;color:var(--muted)">days left</span></div>
          <div class="bar-track" style="margin-top:8px"><div class="bar-fill" style="width:${pct}%"></div></div>
          <span>Used ${used} of ${open} · ${esc(c.status||'Active')}</span></div>`;
      }).join('')}</div>` : '<div class="empty">Abhi koi leave cycle assign nahi hua.</div>'}
      ${upcoming.length ? `<div class="calc-note">📅 Upcoming approved leave: ${upcoming.map(l=>
        `${esc(l.leaveType||'Leave')} ${esc(l.fromDate)}→${esc(l.toDate)}`).join(' · ')}</div>` : ''}
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-file-invoice-dollar"></i> Salary / Payslip History</h2>
      <span class="pill blue">${payslips.length} slips</span></div>
      ${payslips.length ? `<div class="table-wrap"><table><thead><tr><th>Month</th><th>Paid Days</th><th>Net Salary</th><th>Status</th><th></th></tr></thead><tbody>
        ${payslips.map(p=>`<tr><td>${esc(p.month)}</td><td>${esc(p.paidDays||0)}/${esc(p.workingDays||0)}</td>
          <td>${money(p.netSalary)}</td><td><span class="pill ${p.status==='Paid'?'green':'amber'}">${esc(p.status||'Draft')}</span></td>
          <td><div class="row-actions">
            <button class="icon-btn" title="Payslip dekhein / print" data-payslip="${esc(p.id)}"><i class="fa-solid fa-receipt"></i></button>
            <button class="icon-btn" title="Payslip download" data-payslip-download="${esc(p.id)}"><i class="fa-solid fa-download"></i></button>
          </div></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">Abhi koi payslip nahi bana.</div>'}
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-file-check"></i> Company Policies
      <span class="pill blue">${acks.length} from offer</span></h2></div>
      ${acks.length ? `<div class="setting-grid">${acks.map(a=>`
        <div class="setting-item"><label>${esc(a.policyTitle)}</label>
          <div style="font-size:11px;color:var(--muted)">${esc(a.category)} · Offer se shamil${a.assignedDate!=='—'?' · '+esc(a.assignedDate):''}</div>
          <div style="margin-top:9px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            <span class="pill ${a.accepted?'green':'amber'}">✓ ${a.status==='Acknowledged'?'Acknowledged':'Accepted with Offer'}</span>
            ${a.accepted ? `
            <button class="btn btn-sm" data-viewpolicy="${esc(a.id)}"><i class="fa-solid fa-eye"></i> View / Print</button>
            <button class="btn btn-sm" data-dlpolicy="${esc(a.id)}"><i class="fa-solid fa-download"></i> Download</button>`
            : '<span class="muted">Offer accept karne ke baad available hogi.</span>'}
          </div>
        </div>`).join('')}</div>`
        : `<div class="empty">${myOffer && !offerAccepted
            ? 'Offer letter abhi pending hai — accept karte hi policies yahan dikh jayengi.'
            : activePol.length
              ? 'Is offer letter me koi policy select nahi ki gayi — HR se confirm karein.'
              : 'HR ne abhi koi active policy add nahi ki — Policies module me banate hi yahan dikh jayengi.'}</div>`}
      <div class="calc-note">${offerAccepted
        ? 'Offer letter accept karte hi ye policies bhi accept ho gayi — alag se assign ya acknowledge karne ki zarurat nahi.'
        : 'Offer letter accept karte hi policies automatically accept ho jayengi — abhi wait kar raha hai.'}</div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-camera"></i> Profile Photo</h2>
      <span class="pill ${myPhoto ? 'green' : 'amber'}">${myPhoto ? 'Photo lagi hai' : 'Photo nahi hai'}</span></div>
      <div class="photo-profile">
        <div class="photo-prev big ${myPhoto ? 'has-photo' : ''}" id="myPhotoPrev">${myPhoto ? `<img src="${esc(myPhoto)}" alt="Profile photo">` : '<i class="fa-solid fa-user"></i>'}</div>
        <div class="photo-actions" style="max-width:420px">
          <label class="btn btn-soft btn-sm" for="myPhotoFile"><i class="fa-solid fa-camera"></i> ${myPhoto ? 'Photo badlein' : 'Photo upload karein'}</label>
          <input type="file" id="myPhotoFile" accept="image/*" class="photo-input">
          ${myPhoto ? '<button class="btn btn-sm" id="myPhotoRemove"><i class="fa-solid fa-xmark"></i> Photo hatayein</button>' : ''}
          <span class="photo-hint">Square crop + auto compress hoti hai. Photo topbar avatar, profile, Org Directory, Employee 360 aur ID Card par dikhegi.</span>
        </div>
      </div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-id-card"></i> Employee Details</h2>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm" id="myOfferLink"><i class="fa-solid fa-file-signature"></i> My Offer</button>
        <button class="btn btn-sm" id="myIdCard"><i class="fa-solid fa-print"></i> ID Card</button>
        <button class="btn btn-sm" id="profileReqBtn"><i class="fa-solid fa-user-pen"></i> Change Request</button></div></div>
      ${me ? `<div class="setting-grid">
        ${[['EMP Code',me.empCode || me.id],['Role',me.role || 'EMPLOYEE'],['Reporting Manager',me.manager || '—'],
           ['Department',me.department],['Position',me.position],['Email',me.email],
           ['Phone',me.phone],['Joining Date',me.joiningDate],['Monthly Basic',money(me.monthlyBasic)],['Status',me.status]]
          .map(([k,v])=>`<div class="setting-item"><label>${esc(k)}</label><div style="font-weight:700">${esc(v||'—')}</div></div>`).join('')}
      </div>` : '<div class="empty">Employee record abhi available nahi.</div>'}
    </div>
    ${onboardingDocsHTML(who, false)}`;
  bindQuickPunch(who);
  bindOnboardingDocs(who);
  $('#myPhotoFile')?.addEventListener('change', async e => {
    const file = e.target.files?.[0]; if (!file) return;
    if (!/^image\//.test(file.type)) { toast('Sirf image file (JPG / PNG) chalegi.', 'err'); e.target.value = ''; return; }
    try {
      toast('Photo crop / compress ho rahi hai...');
      const data = await compressImage(file);
      if (await saveMyPhoto(data)) renderMyProfile();
    } catch (err) { toast('Photo upload fail: ' + err.message, 'err'); }
    e.target.value = '';
  });
  $('#myPhotoRemove')?.addEventListener('click', async () => {
    if (!confirm('Profile photo hatani hai? Baaki data safe rahega.')) return;
    try { if (await saveMyPhoto('')) renderMyProfile(); }
    catch (err) { toast('Photo hatane me error: ' + err.message, 'err'); }
  });
  $('#myIdCard')?.addEventListener('click',()=>{ if(me) openView('idcard',me); });
  $('#myOfferLink')?.addEventListener('click',()=>go('myoffer'));
  $('#profileReqBtn')?.addEventListener('click',()=>profileRequestForm(who));
  $$('[data-payslip]').forEach(b => b.addEventListener('click', () => {
    const row = pay.find(p => p.id === b.dataset.payslip); if (row) openView('payslip', row);
  }));
  $$('[data-payslip-download]').forEach(b => b.addEventListener('click', () => {
    const row = pay.find(p => p.id === b.dataset.payslipDownload); if (row) openView('downloadpayslip', row);
  }));
  $$('[data-viewpolicy]').forEach(b => b.addEventListener('click', () => {
    const ack = acks.find(a => a.id === b.dataset.viewpolicy);
    if (ack) openView('policy', policyFromAck(ack));
  }));
  $$('[data-dlpolicy]').forEach(b => b.addEventListener('click', () => {
    const ack = acks.find(a => a.id === b.dataset.dlpolicy);
    if (ack) openView('downloadpolicy', policyFromAck(ack));
  }));
}

/* ---------- Broadcast Notices ---------- */
function noticeForm(row=null) {
  const n = row || {};
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" id="modalBack"><div class="modal">
    <div class="modal-head"><h3>${row?'Edit':'Add'} Notice</h3>
      <button class="icon-btn" id="modalX"><i class="fa-solid fa-xmark"></i></button></div>
    <div class="modal-body"><div class="form-grid">
      <div class="field wide"><label class="req">Title</label><input id="n_title" value="${esc(n.title||'')}"></div>
      <div class="field wide"><label class="req">Message</label><textarea id="n_message" rows="3">${esc(n.message||'')}</textarea></div>
      <div class="field"><label>Type</label><select id="n_type">
        ${['Info','Warning','Success'].map(t=>`<option ${n.type===t?'selected':''}>${t}</option>`).join('')}</select></div>
      <div class="field"><label>Status</label><select id="n_active">
        <option value="yes" ${n.active!==false?'selected':''}>Active</option>
        <option value="no" ${n.active===false?'selected':''}>Inactive</option></select></div>
    </div><div class="alert error hidden" id="formErr"></div></div>
    <div class="modal-foot"><button class="btn" id="modalCancel">Cancel</button>
      <button class="btn btn-primary" id="modalSave"><i class="fa-solid fa-floppy-disk"></i> Save</button></div>
  </div></div>`;
  const close=()=>{root.innerHTML='';};
  $('#modalBack').onclick=e=>{if(e.target.id==='modalBack')close();};
  $('#modalX').onclick=close; $('#modalCancel').onclick=close;
  $('#modalSave').onclick=async()=>{
    const title=$('#n_title').value.trim(), message=$('#n_message').value.trim();
    if(!title||!message){const b=$('#formErr');b.classList.remove('hidden');b.textContent='Title aur message zaroori hain.';return;}
    const payload={title,message,type:$('#n_type').value,active:$('#n_active').value==='yes',
      dateStr:new Date().toLocaleString('en-IN'),updatedBy:S.user?.name||'system'};
    try{
      if(row) await update('notifications',row.id,payload);
      else await upsert('notifications','notice_'+slug(title+'_'+TODAY()),payload);
      close(); toast(row?'Notice update ho gayi.':'Notice broadcast ho gayi.');
    }catch(err){const b=$('#formErr');b.classList.remove('hidden');b.textContent='Save fail: '+err.message;}
  };
}

/* ---------- Notifications flow — topbar bell + panel + Notifications center ---------- */
const NOTIF_READ_PREFIX = 'aaq_hrms_notif_read_';
const notifReadKey = () => NOTIF_READ_PREFIX + slug(S.user?.email || S.user?.name || 'guest');
function notifReadIds() {
  try {
    const a = JSON.parse(localStorage.getItem(notifReadKey()) || '[]');
    return Array.isArray(a) ? a.filter(Boolean).map(String) : [];
  } catch (e) { return []; }
}
function saveNotifRead(ids) {
  try { localStorage.setItem(notifReadKey(), JSON.stringify([...new Set(ids.map(String))].slice(-300))); } catch (e) {}
}
const nfTime = n => {
  const t = n?.updatedAt || n?.createdAt || n?.at;
  if (t && typeof t.toDate === 'function') { try { return t.toDate().getTime(); } catch (e) {} }
  if (typeof t === 'number') return t;
  if (t && typeof t.seconds === 'number') return t.seconds * 1000;
  const p = Date.parse(n?.dateStr || '');
  return isNaN(p) ? 0 : p;
};
/* Active notifications; ESS ko HR-internal (audience:'HR') alerts nahi dikhte; latest sabse upar */
function visibleNotifications() {
  return (S.data.notifications || [])
    .filter(n => n && n.active !== false && (!isEss() || n.audience !== 'HR'))
    .sort((a, b) => {
      const diff = nfTime(b) - nfTime(a);
      if (diff) return diff;
      return String(b.dateStr || '').localeCompare(String(a.dateStr || ''));
    });
}
function notifItemHTML(n, ids) {
  const read = ids.includes(String(n.id));
  const tone = String(n.type || 'Info').toLowerCase();
  return `<div class="notif-item ${read ? 'read' : 'unread'} tone-${esc(tone)}" data-notif-read="${esc(n.id)}"
    role="button" tabindex="0" title="${read ? 'Read' : 'Click karke read mark karein'}">
    <span class="notif-dot"></span>
    <div class="notif-body">
      <b>${esc(n.title || 'Notification')}</b>
      <p>${esc(n.message || '')}</p>
      <small>${esc(n.dateStr || '')}${n.updatedBy ? ' · ' + esc(n.updatedBy) : ''}${read ? ' · ✓ Read' : ' · ● Unread'}</small>
    </div>
  </div>`;
}
function updateNotifUI() {
  const wrap = $('#notifWrap'); if (!wrap) return;
  const all = visibleNotifications();
  const ids = notifReadIds();
  const unread = all.filter(n => !ids.includes(String(n.id)));
  const badge = $('#notifBadge');
  if (badge) {
    badge.textContent = unread.length > 99 ? '99+' : String(unread.length);
    badge.classList.toggle('hidden', unread.length === 0);
  }
  $('#notifBtn')?.classList.toggle('has-unread', unread.length > 0);
  const list = $('#notifList');
  if (list) list.innerHTML = all.length
    ? all.slice(0, 8).map(n => notifItemHTML(n, ids)).join('')
    : '<div class="notif-empty"><i class="fa-regular fa-bell-slash"></i><span>Abhi koi notification nahi hai.</span></div>';
  const markAll = $('#notifMarkAll');
  if (markAll) { markAll.disabled = !unread.length; markAll.classList.toggle('disabled', !unread.length); }
  const viewAll = $('#notifViewAll');
  if (viewAll) viewAll.textContent = all.length ? `View all (${all.length}) →` : 'Open Notifications →';
}
function toggleNotifPanel(force) {
  const panel = $('#notifPanel'); if (!panel) return;
  const show = typeof force === 'boolean' ? force : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  if (show) updateNotifUI();
}
function markNotifRead(id) {
  if (!id) return;
  const ids = notifReadIds();
  if (!ids.includes(String(id))) { ids.push(String(id)); saveNotifRead(ids); }
  updateNotifUI();
  if (S.module === 'notifcenter') renderNotifCenter();
}
function markAllNotifsRead() {
  const all = new Set(notifReadIds());
  visibleNotifications().forEach(n => all.add(String(n.id)));
  saveNotifRead([...all]);
  updateNotifUI();
  if (S.module === 'notifcenter') renderNotifCenter();
  toast('✅ Saari notifications read mark ho gayi.');
}

function renderNotifCenter() {
  const all = visibleNotifications();
  const ids = notifReadIds();
  const unread = all.filter(n => !ids.includes(String(n.id)));
  $('#content').innerHTML = `
    <div class="page-head"><div><h1>Notifications <span class="pill ${unread.length ? 'amber' : 'green'}">${unread.length} unread</span></h1>
      <p>Saari updates ek hi jagah — item par click karte hi read mark ho jayegi. Topbar ke bell se latest 8 turant dikhti hain.</p></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-sm" id="notifCenterRefresh"><i class="fa-solid fa-rotate"></i> Refresh</button>
        <button class="btn btn-primary btn-sm" id="notifCenterReadAll" ${unread.length ? '' : 'disabled'}><i class="fa-solid fa-check-double"></i> Mark all read</button>
        ${!isEss() ? (canOpen('notifications')
          ? `<button class="btn btn-sm" id="notifManage"><i class="fa-solid fa-bullhorn"></i> Broadcast Notices</button>`
          : `<a class="btn btn-sm" href="${STANDALONE_BASE}insights.html#notifications"><i class="fa-solid fa-bullhorn"></i> Broadcast Notices</a>`) : ''}
      </div></div>
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Total Notifications</div><div class="value">${all.length}</div><i class="fa-solid fa-bell ico"></i></div>
      <div class="stat" style="--c:#F59E0B"><div class="label">Unread</div><div class="value">${unread.length}</div><i class="fa-solid fa-circle-dot ico"></i></div>
      <div class="stat" style="--c:#10B981"><div class="label">Read</div><div class="value">${all.length - unread.length}</div><i class="fa-solid fa-circle-check ico"></i></div>
    </div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-bell"></i> All Notifications</h2>
      <span class="pill blue">${all.length} items</span></div>
      ${all.length
        ? `<div class="notif-list center">${all.map(n => notifItemHTML(n, ids)).join('')}</div>`
        : `<div class="notif-empty big"><i class="fa-regular fa-bell-slash"></i><span>Abhi koi notification nahi hai. Offer, leave, approval ya broadcast hone par yahan dikhegi.</span></div>`}
    </div>`;
  $('#notifCenterReadAll')?.addEventListener('click', markAllNotifsRead);
  $('#notifCenterRefresh')?.addEventListener('click', () => { updateNotifUI(); renderNotifCenter(); toast('Notifications refresh ho gayi.'); });
  $('#notifManage')?.addEventListener('click', () => go('notifications'));
}

function renderNotifications() {
  const notices=[...(S.data.notifications||[])].filter(n=>!String(n.id||'').startsWith('hr_')).sort((a,b)=>String(b.dateStr||'').localeCompare(String(a.dateStr||'')));
  $('#content').innerHTML=`
    <div class="page-head"><div><h1>Broadcast Notices</h1><p>Poore staff ko dashboard par notice bhejein.</p></div>
      <button class="btn btn-primary btn-sm" id="addNotice"><i class="fa-solid fa-plus"></i> New Notice</button></div>
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Total Notices</div><div class="value">${notices.length}</div><i class="fa-solid fa-bullhorn ico"></i></div>
      <div class="stat" style="--c:#10B981"><div class="label">Active</div><div class="value">${notices.filter(n=>n.active!==false).length}</div><i class="fa-solid fa-circle-check ico"></i></div>
      <div class="stat" style="--c:#64748B"><div class="label">Inactive</div><div class="value">${notices.filter(n=>n.active===false).length}</div><i class="fa-solid fa-eye-slash ico"></i></div>
    </div>
    <div class="panel"><div class="table-wrap"><table><thead><tr>
      <th>Title</th><th>Message</th><th>Type</th><th>Status</th><th>Date</th><th>Actions</th>
    </tr></thead><tbody>${notices.map(n=>`<tr>
      <td><b>${esc(n.title)}</b></td><td>${esc(n.message)}</td>
      <td><span class="pill ${n.type==='Warning'?'amber':n.type==='Success'?'green':'blue'}">${esc(n.type||'Info')}</span></td>
      <td><span class="pill ${n.active===false?'':'green'}">${n.active===false?'Inactive':'Active'}</span></td>
      <td>${esc(n.dateStr||'—')}</td>
      <td><div class="row-actions"><button class="icon-btn" data-nedit="${n.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
        <button class="icon-btn del" data-narchive="${n.id}" title="Inactive karein (delete nahi)"><i class="fa-solid fa-eye-slash"></i></button></div></td>
    </tr>`).join('')||'<tr><td colspan="6" class="empty">Koi notice nahi — "New Notice" dabayein.</td></tr>'}</tbody></table></div></div>`;
  $('#addNotice').onclick=()=>noticeForm();
  $$('[data-nedit]').forEach(b=>b.onclick=()=>noticeForm(notices.find(n=>n.id===b.dataset.nedit)));
  $$('[data-narchive]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Ye notice inactive karni hai? Data delete nahi hoga.'))return;
    try{await update('notifications',b.dataset.narchive,{active:false,inactiveOn:TODAY()});toast('Notice inactive ho gayi — data safe hai.');}catch(err){toast('Update fail: '+err.message,'err');}
  });
}

/* ---------- Settings / Control Center ---------- */
const SETTING_DEFS=[
  {key:'maintenanceMode',label:'Maintenance Mode',type:'YesNo',desc:'Chalu hone par dashboard par maintenance banner dikhega.',def:'No'},
  {key:'lateCutoff',label:'Late Cutoff Time',type:'time',desc:'Is time ke baad attendance "Late Mark" ho jayegi.',def:''},
  {key:'officeStartTime',label:'Office Start Time',type:'time',desc:'Offer letter me normal working hours ke liye use hoga.',def:'09:00'},
  {key:'officeEndTime',label:'Office End Time',type:'time',desc:'Offer letter me normal working hours ke liye use hoga.',def:'18:00'},
  {key:'workingDays',label:'Working Days',type:'text',desc:'Offer letter me working days / weekly off ke liye use hoga.',def:'Monday – Friday'},
  {key:'geoFence',label:'Geo-Fence Attendance',type:'YesNo',desc:'Chalu hone par attendance form me Geo Punch button aayega aur radius se bahar punch reject hoga.',def:'No'},
  {key:'officeLat',label:'Office Latitude',type:'number',desc:'Office ki latitude — Geo-Fence center.',def:''},
  {key:'officeLng',label:'Office Longitude',type:'number',desc:'Office ki longitude — Geo-Fence center.',def:''},
  {key:'geoRadius',label:'Geo-Fence Radius (meters)',type:'number',desc:'Office ke around allowed radius.',def:'500'},
  {key:'showOffers',label:'Show Offers Module',type:'YesNo',desc:'Offers nav item dikhana ya chhupana.',def:'Yes'},
  {key:'showIdCards',label:'Show ID Cards Module',type:'YesNo',desc:'ID Cards nav item dikhana ya chhupana.',def:'Yes'},
  {key:'hrSignatoryName',label:'HR Authorized Signatory Name',type:'text',desc:'Offer Letter, Policy aur Payslip par HR ka naam.',def:'HR Manager'},
  {key:'requireOfferSignature',label:'Offer Acceptance Signature Required?',type:'YesNo',desc:'Yes = candidate ko offer accept karte waqt draw/type signature dena zaroori. No = signature optional, bina sign ke bhi accept ho jayega.',def:'Yes'}
];

function renderSettings() {
  const val=k=>{const r=(S.data.settings||[]).find(x=>x.id===k);return r?r.value:SETTING_DEFS.find(d=>d.key===k)?.def||'';};
  const hrSigData = val('hrSignatureData');
  const hrSigText = val('hrSignatureText');
  $('#content').innerHTML=`
    <div class="hero"><div class="glow"></div>
      <h1>Setup / Control Center ⚙️</h1>
      <p>System controls, attendance rules, HR Digital Signature aur module visibility — ek hi jagah se manage karein.</p></div>
    <div class="panel"><div class="panel-head"><h2><i class="fa-solid fa-gears"></i> General Controls</h2></div>
      <div class="settings-grid">${SETTING_DEFS.map(d=>`
        <div class="setting-item"><label>${esc(d.label)}</label>
        ${d.type==='YesNo'
          ? `<select id="set_${d.key}"><option ${String(val(d.key))==='Yes'?'selected':''}>Yes</option><option ${String(val(d.key))==='No'?'selected':''}>No</option></select>`
          : `<input id="set_${d.key}" type="${d.type}" value="${esc(val(d.key))}">`}
        <span>${esc(d.desc)}</span></div>`).join('')}</div>
      <div style="padding:0 20px 18px">
        <div class="setting-item">
          <label><i class="fa-solid fa-signature"></i> HR Digital Signature (Offer Letter, Policy &amp; Payslip par print hoga)</label>
          ${sigPadHTML('hrSig', hrSigData, hrSigText)}
          <span>Naya signature draw/type karein ya purana saved signature rakhein.</span>
        </div>
      </div>
      <div class="settings-foot"><button class="btn btn-primary" id="saveSettings"><i class="fa-solid fa-floppy-disk"></i> Save Settings &amp; Signature</button></div>
    </div>`;
  const hrSigPad = mountSigPad('hrSig');
  $('#saveSettings').onclick=async()=>{
    /* Pehle saari values capture — warna watcher form re-render karke baaki values reset kar deta hai */
    const vals = Object.fromEntries(SETTING_DEFS.map(d =>
      [d.key, $('#set_'+d.key)?.value ?? d.def]));
    const sig = hrSigPad.getSignature();
    const finalSigData = sig.data || (sig.text ? '' : hrSigData);
    const finalSigText = sig.text || (sig.data ? '' : hrSigText);
    S.saving = true;
    try{
      for(const d of SETTING_DEFS){
        await upsert('settings',d.key,{key:d.key,label:d.label,value:vals[d.key],updatedBy:S.user?.name||'system'});
      }
      await upsert('settings','hrSignatureData',{key:'hrSignatureData',label:'HR Signature Data',value:finalSigData,updatedBy:S.user?.name||'system'});
      await upsert('settings','hrSignatureText',{key:'hrSignatureText',label:'HR Signature Text',value:finalSigText,updatedBy:S.user?.name||'system'});
      S.data.settings = [
        ...SETTING_DEFS.map(d => ({ id:d.key, key:d.key, label:d.label, value:vals[d.key] })),
        { id:'hrSignatureData', key:'hrSignatureData', label:'HR Signature Data', value:finalSigData },
        { id:'hrSignatureText', key:'hrSignatureText', label:'HR Signature Text', value:finalSigText }
      ];
      S.saving = false;
      buildShell(); render();
      toast('Settings aur HR Signature save ho gaye — documents par ab update ho gaya.');
    }catch(err){
      S.saving = false;
      toast('Save fail: '+err.message,'err');
    }
  };
}

/* ---------- Reports ---------- */
function renderReports() {
  const all = {
    'Employees': (S.data.staffs||[]).length,
    'Attendance': (S.data.attendance||[]).length,
    'Leave Requests': (S.data.leave_requests||[]).length,
    'Payroll Records': (S.data.payroll||[]).length,
    'Time Add': (S.data.timeadd||[]).length,
    'Leave Cycle': (S.data.leavecycle||[]).length,
    'Loans': (S.data.loans||[]).length,
    'Offer Letters': (S.data.offers||[]).length,
    'Recruitment': (S.data.recruitment||[]).length,
    'Documents': (S.data.employee_documents||[]).length
  };
  const max = Math.max(1, ...Object.values(all));
  const bars = Object.entries(all).map(([k,v]) => `
    <div class="bar-row"><div class="name">${k}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${v/max*100}%"></div></div>
      <div class="num">${v}</div></div>`).join('');
  const totalPay = (S.data.payroll||[]).reduce((s,p)=>s+(Number(p.netSalary)||0),0);
  $('#content').innerHTML = `
    <div class="page-head"><div><h1>Reports & Analytics</h1><p>Live collection summary — Firebase se direct.</p></div>
      <button class="btn btn-sm" id="reportExport"><i class="fa-solid fa-file-arrow-down"></i> Export Summary</button></div>
    <div class="stat-grid">
      <div class="stat" style="--c:#4F46E5"><div class="label">Total Records</div><div class="value">${Object.values(all).reduce((a,b)=>a+b,0)}</div><i class="fa-solid fa-database ico"></i></div>
      <div class="stat" style="--c:#14B8A6"><div class="label">Total Payroll Value</div><div class="value">${money(totalPay)}</div><i class="fa-solid fa-coins ico"></i></div>
      <div class="stat" style="--c:#F59E0B"><div class="label">Pending Approvals</div><div class="value">${(S.data.leave_requests||[]).filter(x=>x.status==='Pending').length+(S.data.attendance||[]).filter(x=>x.approval==='Pending').length}</div><i class="fa-solid fa-hourglass-half ico"></i></div>
    </div>
    <div class="panel"><div class="panel-head"><h2>Records by Module</h2></div>${bars}</div>`;
  $('#reportExport').onclick = () => {
    downloadCSV('aaq-hrms-summary.csv', [['Module','Records'], ...Object.entries(all)]);
    toast('Summary CSV download ho gaya.');
  };
}

function exportCSV(mod, rows) {
  const head = mod.columns.map(c=>labelFor(mod,c));
  const body = rows.map(r => mod.columns.map(c => {
    const v = r[c] ?? '';
    return (mod.fields.find(f=>f.key===c)?.money || c==='netSalary') ? String(v) : v;
  }));
  downloadCSV(`aaq-hrms-${S.module}.csv`, [head, ...body]);
  toast('CSV download ho gaya.');
}

function downloadCSV(name, rows) {
  const csv = rows.map(r => r.map(v => `"${String(v??'').replace(/"/g,'""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8;'}));
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ---------- Theme ---------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  localStorage.setItem(THEME, t);
  const b = $('#themeBtn');
  if (b) b.innerHTML = `<i class="fa-solid ${t==='dark'?'fa-sun':'fa-moon'}"></i>`;
}

/* ---------- Init ---------- */
function init() {
  applyTheme(localStorage.getItem(THEME) || 'light');
  $('#themeBtn').addEventListener('click', () =>
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));
  $('#loginForm').addEventListener('submit', doLogin);
  $('#logoutBtn').addEventListener('click', logout);
  document.addEventListener('click', e => {
    if (e.target.closest('#openApprovals')) go('approvals');
    if (!e.target.closest('#notifWrap')) toggleNotifPanel(false);
    const item = e.target.closest('[data-notif-read]');
    if (item) markNotifRead(item.dataset.notifRead);
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest?.('[data-notif-read]');
    if (item) { e.preventDefault(); markNotifRead(item.dataset.notifRead); }
    if (e.key === 'Escape') toggleNotifPanel(false);
  });
  $('#notifBtn')?.addEventListener('click', () => toggleNotifPanel());
  $('#notifMarkAll')?.addEventListener('click', markAllNotifsRead);
  $('#notifViewAll')?.addEventListener('click', () => {
    toggleNotifPanel(false);
    /* Non-workspace section page par notifcenter nahi hota — workspace.html#notifcenter par le jayein */
    if (SECTION && !SECTION.groups.includes(pageMeta('notifcenter').group))
      location.href = `${STANDALONE_BASE}workspace.html#notifcenter`;
    else go('notifcenter');
  });
  $('#menuBtn').addEventListener('click', mobileOpen);
  $('#sidebarOverlay').addEventListener('click', mobileClose);
  $('#topEmpSearchBtn')?.addEventListener('click', () => openEmpByQuery($('#topEmpSearch')?.value));
  $('#topEmpSearch')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); openEmpByQuery(e.target.value); }
  });
  $('#topEmpSearch')?.addEventListener('change', e => openEmpByQuery(e.target.value));

  const u = loadSession();
  if (u) {
    ping().then(() => enterApp(u)).catch(() => {
      clearSession();
      $('#loginView').classList.remove('hidden');
      toast('Firestore se connection nahi hua — dobara sign in karein.', 'err');
    });
  } else {
    $('#loginView').classList.remove('hidden');
  }
}

init();
