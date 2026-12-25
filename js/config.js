/* AAQ HRMS — Single source of truth: Firebase + module definitions */

export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyC8oQaQ051U1lXafwdjjOo38t56WwsdBO4",
  authDomain: "aaq-event-erp.firebaseapp.com",
  projectId: "aaq-event-erp",
  storageBucket: "aaq-event-erp.firebasestorage.app",
  messagingSenderId: "985636664002",
  appId: "1:985636664002:web:4b941d3562609d2058815b"
};

export const LEGACY_ADMINS = ['admin@aaq.com', 'aaqsolutioninfoteam@gmail.com', 'hr.admin@aaq.com'];

/* Admin-only special pages (alag render, generic CRUD nahi) */
export const SPECIAL_PAGES = {
  notifcenter:   { title:'Notifications', icon:'fa-bell', group:'Workspace' },
  myprofile:     { title:'My Profile', icon:'fa-user', group:'Workspace' },
  myoffer:       { title:'My Offer Letter', icon:'fa-file-signature', group:'Workspace' },
  approvals:     { title:'Approval Inbox', icon:'fa-inbox', group:'Workspace' },
  employee360:   { title:'Employee 360', icon:'fa-user-gear', group:'Insights' },
  notifications: { title:'Broadcast Notices', icon:'fa-bullhorn', group:'Insights' },
  settings:      { title:'Setup / Control Center', icon:'fa-gears', group:'Insights' },
  teamview:      { title:'My Team (MSS)', icon:'fa-users-viewfinder', group:'Workspace' },
  directory:     { title:'Org Directory', icon:'fa-sitemap', group:'Workspace' }
};

const dept = ['IT', 'HR', 'Finance', 'Operations', 'Sales', 'Marketing', 'Admin'];
const yesNo = ['Yes', 'No'];
const simpleStats = [
  { label:'Records', icon:'fa-file-lines', color:'#4F46E5', fn:r=>r.length },
  { label:'Cleared / Approved', icon:'fa-circle-check', color:'#10B981',
    fn:r=>r.filter(x=>['Active','Approved','Paid','Completed','Verified','Issued','Deducted','Filed','Closed','Valid'].includes(x.status)).length },
  { label:'Pending', icon:'fa-hourglass-half', color:'#F59E0B',
    fn:r=>r.filter(x=>['Pending','Draft','Issued','Scheduled','New','Submitted'].includes(x.status)).length }
];

/* Generic CRUD modules. Each field: {key,label,type,options,required,default,wide} */
export const MODULES = {
  employees: {
    title: 'Employees', icon: 'fa-users', group: 'Core HR', collection: 'staffs',
    desc: 'Employee master — onboarding, profiles and lifecycle status.',
    fields: [
      { key:'staffName', label:'Full Name', type:'text', required:true, wide:true },
      { key:'photo', label:'Employee Photo (topbar, profile, directory, 360 & ID card par dikhegi)', type:'photo', wide:true },
      { key:'empCode', label:'EMP Code (ESS login ke liye)', type:'text', placeholder:'EMP-0001 — khali chhodein to auto ban jayega' },
      { key:'role', label:'Role (ESS / Manager / HR)', type:'select', options:['EMPLOYEE','MANAGER','HR_ADMIN','PAYROLL_ADMIN','FINANCE'], default:'EMPLOYEE' },
      { key:'email', label:'Email', type:'email' },
      { key:'phone', label:'Phone', type:'text' },
      { key:'essPassword', label:'ESS Login Password', type:'text', placeholder:'Default: Emp@123', default:'Emp@123' },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'position', label:'Position', type:'text' },
      { key:'monthlyBasic', label:'Monthly Basic Salary (₹)', type:'number', money:true, default:0 },
      { key:'joiningDate', label:'Joining Date', type:'date', default:'today' },
      { key:'branch', label:'Branch / Location', type:'text', section:'2 · Organization & Reporting' },
      { key:'designation', label:'Designation', type:'text' },
      { key:'grade', label:'Grade', type:'text' },
      { key:'costCenter', label:'Cost Center', type:'text' },
      { key:'shift', label:'Shift', type:'text' },
      { key:'manager', label:'Reporting Manager (Attendance & Leaves dekh/laga sakega)', type:'staff', wide:true },
      { key:'bankName', label:'Bank Name', type:'text' },
      { key:'bankAccount', label:'Bank Account (sensitive)', type:'text' },
      { key:'pan', label:'PAN Number (sensitive)', type:'text' },
      { key:'aadhaar', label:'Aadhaar Number (sensitive)', type:'text' },
      { key:'uanNumber', label:'PF UAN Number', type:'text' },
      { key:'esicNumber', label:'ESIC IP Number', type:'text' },
      { key:'kycStatus', label:'KYC Status', type:'select', options:['Pending','Submitted','Verified'], default:'Pending' },
      { key:'workingHours', label:'Working Hours (optionally, offer me yahi jayega)', type:'text', wide:true, placeholder:'09:00 – 18:00', default:'09:00 – 18:00', section:'3 · Offer Timing & Pay' },
      { key:'weeklyOff', label:'Working Days / Weekly Off', type:'text', placeholder:'Monday – Friday', default:'Monday – Friday' },
      { key:'allowances', label:'Monthly Allowances (₹)', type:'number', money:true, default:0 },
      { key:'deductions', label:'Monthly Deductions (₹)', type:'number', money:true, default:0 },
      { key:'idCardNumber', label:'ID Card Number', type:'text', section:'4 · ID Card & Status' },
      { key:'issueDate', label:'Card Issue Date', type:'date' },
      { key:'returnDate', label:'Card Return Date', type:'date' },
      { key:'source', label:'Source', type:'readonly' },
      { key:'status', label:'Status', type:'select', options:['Active','On Notice','Exited','Inactive'], default:'Active' }
    ],
    columns: ['empCode','staffName','role','department','manager','monthlyBasic','status'],
    afterSave: 'employeeEntry',
    viewActions: [
      { key:'offerletter', label:'fa-file-circle-check', title:'Is employee ka offer letter dekhein' },
      { key:'employee360', label:'fa-user-gear', title:'Employee 360 — poora profile' },
      { key:'idcard', label:'fa-id-card', title:'ID Card print karein' }
    ],
    stats: [
      { label:'Total Employees', icon:'fa-users', color:'#4F46E5', fn:r=>r.length },
      { label:'Active', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Active').length },
      { label:'On Notice', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='On Notice').length },
      { label:'Exited', icon:'fa-arrow-right-from-bracket', color:'#EF4444', fn:r=>r.filter(x=>x.status==='Exited').length }
    ]
  },
  attendance: {
    title: 'Attendance', icon: 'fa-clock', group: 'Core HR', collection: 'attendance',
    desc: 'Daily punches, late marks and approval queue.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'date', label:'Date', type:'date', default:'today', required:true },
      { key:'inTime', label:'In Time', type:'time' },
      { key:'outTime', label:'Out Time', type:'time' },
      { key:'shift', label:'Shift', type:'text', section:'2 · Shift & Geo Punch' },
      { key:'latitude', label:'Latitude', type:'number' },
      { key:'longitude', label:'Longitude', type:'number' },
      { key:'geoStatus', label:'Geo Status', type:'select', options:['Not Checked','Inside','Outside'], default:'Not Checked' },
      { key:'status', label:'Punch Status', type:'select', options:['Present','Late Mark','Half Day','Absent'], default:'Present', section:'3 · Result' },
      { key:'approval', label:'Approval', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' },
      { key:'remark', label:'Remark', type:'text', wide:true }
    ],
    columns: ['staffName','date','inTime','outTime','shift','geoStatus','status','approval'],
    rowActions: [
      { key:'approval', value:'Approved', label:'fa-check', title:'Approve', cls:'' },
      { key:'approval', value:'Rejected', label:'fa-xmark', title:'Reject', cls:'del' }
    ],
    stats: [
      { label:'Total Logs', icon:'fa-clock', color:'#4F46E5', fn:r=>r.length },
      { label:'Present Today', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.date===TODAY()&&['Present','Late Mark'].includes(x.status)).length },
      { label:'Pending Approval', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.approval==='Pending').length },
      { label:'Absent / Late', icon:'fa-triangle-exclamation', color:'#EF4444', fn:r=>r.filter(x=>x.status==='Absent'||x.status==='Late Mark').length }
    ]
  },
  leave: {
    title: 'Leave', icon: 'fa-calendar-day', group: 'Core HR', collection: 'leave_requests',
    desc: 'Leave applications and approval workflow.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'leaveType', label:'Leave Type', type:'select', options:['Casual','Sick','Earned','Unpaid','Other'] },
      { key:'duration', label:'Duration', type:'select', options:['Full Day','Half Day'], default:'Full Day' },
      { key:'fromDate', label:'From', type:'date', default:'today' },
      { key:'toDate', label:'To', type:'date', default:'today' },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ],
    columns: ['staffName','leaveType','fromDate','toDate','status'],
    rowActions: [
      { key:'status', value:'Approved', label:'fa-check', title:'Approve', cls:'' },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject', cls:'del' }
    ],
    hooks:{ 'status:Approved':'applyLeaveCycle' },
    stats: [
      { label:'Total Requests', icon:'fa-calendar', color:'#4F46E5', fn:r=>r.length },
      { label:'Approved', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Approved').length },
      { label:'Pending', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Pending').length },
      { label:'Rejected', icon:'fa-xmark', color:'#EF4444', fn:r=>r.filter(x=>x.status==='Rejected').length }
    ]
  },
  payroll: {
    title: 'Payroll', icon: 'fa-money-bill-wave', group: 'Core HR', collection: 'payroll',
    desc: 'Per-employee monthly salary — attendance se auto-calculated, adjustment se fine-tune.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true, section:'1 · Employee & Month' },
      { key:'month', label:'Salary Month', type:'month', default:'month', required:true },
      { key:'basicSalary', label:'Monthly Basic (Rs)', type:'number', money:true, default:0, section:'2 · Salary Base' },
      { key:'workingDays', label:'Month Days', type:'readonly', default:0 },
      { key:'presentDays', label:'Present', type:'readonly', default:0, section:'3 · Attendance (Auto)' },
      { key:'lateDays', label:'Late Mark', type:'readonly', default:0 },
      { key:'halfDays', label:'Half Day', type:'readonly', default:0 },
      { key:'absentDays', label:'Absent', type:'readonly', default:0 },
      { key:'paidDays', label:'Paid Days (Auto)', type:'readonly', default:0 },
      { key:'earnedBasic', label:'Earned Basic (Auto)', type:'readonly', money:true, default:0 },
      { key:'overtimeMinutes', label:'Approved Time Add (min)', type:'readonly', default:0, section:'4 · Additions & Deductions' },
      { key:'overtimePay', label:'Overtime Pay (Auto)', type:'readonly', money:true, default:0 },
      { key:'allowances', label:'Allowances (Rs)', type:'number', money:true, default:0 },
      { key:'deductions', label:'Deductions (Rs)', type:'number', money:true, default:0 },
      { key:'loanDeduction', label:'Loan Deduction (Auto)', type:'readonly', money:true, default:0 },
      { key:'adjustment', label:'Monthly Adjustment (+ / −)', type:'number', money:true, default:0 },
      { key:'netSalary', label:'Net Salary (Auto)', type:'readonly', money:true, section:'5 · Final' },
      { key:'status', label:'Status', type:'select', options:['Draft','Approved','Paid'], default:'Draft' }
    ],
    columns: ['staffName','month','presentDays','paidDays','earnedBasic','allowances','overtimePay','loanDeduction','adjustment','netSalary','status'],
    computedFields: [
      { field:'paidDays', deps:['presentDays','lateDays','halfDays'],
        fn:v=>(Number(v.presentDays)||0)+(Number(v.lateDays)||0)+(Number(v.halfDays)||0)*0.5 },
      { field:'earnedBasic', deps:['basicSalary','workingDays','paidDays'],
        fn:v=>Math.round(((Number(v.basicSalary)||0)/(Number(v.workingDays)||1))*(Number(v.paidDays)||0)) },
      { field:'overtimePay', deps:['basicSalary','workingDays','overtimeMinutes'],
        fn:v=>Math.round(((Number(v.basicSalary)||0)/(Number(v.workingDays)||1)/8)*((Number(v.overtimeMinutes)||0)/60)) },
      { field:'netSalary', deps:['earnedBasic','overtimePay','allowances','deductions','loanDeduction','adjustment'],
        fn:v=>(Number(v.earnedBasic)||0)+(Number(v.overtimePay)||0)+(Number(v.allowances)||0)
             -(Number(v.deductions)||0)-(Number(v.loanDeduction)||0)+(Number(v.adjustment)||0) }
    ],
    autoRefresh:'payroll',
    refreshLabel:'Attendance se recalculate',
    preview:true,
    hooks:{ 'status:Approved':'snapshotPayslip', 'status:Paid':'snapshotPayslip' },
    rowActions: [
      { key:'status', value:'Approved', label:'fa-check', title:'Approve', cls:'' },
      { key:'status', value:'Paid', label:'fa-hand-holding-dollar', title:'Mark Paid', cls:'' }
    ],
    viewActions: [{ key:'payslip', label:'fa-receipt', title:'Payslip print karein' }],
    stats: [
      { label:'Records', icon:'fa-file-invoice', color:'#4F46E5', fn:r=>r.length },
      { label:'Monthly Payout', icon:'fa-coins', color:'#14B8A6', fn:r=>'₹'+r.reduce((s,x)=>s+(Number(x.netSalary)||0),0).toLocaleString('en-IN') },
      { label:'Paid', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Paid').length },
      { label:'Pending', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.status!=='Paid').length }
    ]
  },
  recruitment: {
    title: 'Recruitment', icon: 'fa-user-tie', group: 'Growth', collection: 'recruitment',
    desc: 'Applicant pipeline from screening to offer.',
    fields: [
      { key:'name', label:'Candidate Name', type:'text', required:true, wide:true },
      { key:'position', label:'Applied Position', type:'text' },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'email', label:'Email', type:'email' },
      { key:'phone', label:'Phone', type:'text' },
      { key:'interviewDate', label:'Interview Date', type:'date' },
      { key:'status', label:'Stage', type:'select', options:['New','Screened','Interview','Shortlisted','Offered','Rejected'], default:'New' }
    ],
    columns: ['name','position','department','email','interviewDate','status'],
    stats: [
      { label:'Applicants', icon:'fa-users', color:'#4F46E5', fn:r=>r.length },
      { label:'In Interview', icon:'fa-comments', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Interview').length },
      { label:'Shortlisted', icon:'fa-star', color:'#10B981', fn:r=>r.filter(x=>x.status==='Shortlisted').length },
      { label:'Offered', icon:'fa-handshake', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Offered').length }
    ]
  },
  performance: {
    title: 'Performance', icon: 'fa-chart-line', group: 'Growth', collection: 'performance',
    desc: 'Review cycles, ratings and feedback.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'period', label:'Review Period', type:'text', placeholder:'e.g. Q4 2026' },
      { key:'reviewer', label:'Reviewer', type:'text' },
      { key:'rating', label:'Rating', type:'select', options:['1','2','3','4','5'] },
      { key:'goals', label:'Goals', type:'textarea', wide:true },
      { key:'feedback', label:'Feedback', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Draft','Submitted','Reviewed'], default:'Draft' }
    ],
    columns: ['staffName','period','reviewer','rating','status'],
    stats: [
      { label:'Reviews', icon:'fa-clipboard', color:'#4F46E5', fn:r=>r.length },
      { label:'Reviewed', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Reviewed').length },
      { label:'Submitted', icon:'fa-paper-plane', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Submitted').length },
      { label:'Drafts', icon:'fa-pen', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Draft').length }
    ]
  },
  documents: {
    title: 'Documents', icon: 'fa-folder-open', group: 'Growth', collection: 'employee_documents',
    desc: 'Employee KYC aur onboarding documents — upload, verify aur expiry tracking.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'docType', label:'Document Type', type:'select', options:['PAN Card','Aadhaar Card','Bank Proof','Photo','Passport','Education / Degree','Relieving / Experience','Offer Letter','Medical','Other'] },
      { key:'docNumber', label:'Document Number / Ref', type:'text' },
      { key:'fileName', label:'File Name / Link', type:'text' },
      { key:'fileData', label:'Document Upload (image/PDF, max 700KB)', type:'file', wide:true, accept:'image/*,.pdf' },
      { key:'issueDate', label:'Issue Date', type:'date' },
      { key:'expiryDate', label:'Expiry Date', type:'date' },
      { key:'status', label:'Status', type:'select', options:['Pending Verification','Verified','Rejected','Expiring','Expired'], default:'Pending Verification' }
    ],
    columns: ['staffName','docType','docNumber','fileName','issueDate','status'],
    rowActions: [
      { key:'status', value:'Verified', label:'fa-check', title:'Verify Document', cls:'', hideStatus:['Verified','Valid'] },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject Document', cls:'del', hideStatus:['Rejected'] }
    ],
    hooks:{ 'status:Verified':'verifyDocument', 'status:Rejected':'verifyDocument' },
    stats: [
      { label:'Documents', icon:'fa-folder', color:'#4F46E5', fn:r=>r.length },
      { label:'Verified', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>['Verified','Valid'].includes(x.status)).length },
      { label:'Pending / Expiring', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>['Pending Verification','Expiring'].includes(x.status)).length },
      { label:'Rejected / Expired', icon:'fa-triangle-exclamation', color:'#EF4444', fn:r=>r.filter(x=>['Rejected','Expired'].includes(x.status)).length }
    ]
  },
  training: {
    title: 'Training', icon: 'fa-graduation-cap', group: 'Growth', collection: 'training',
    desc: 'Programs, trainers and completion tracking.',
    fields: [
      { key:'title', label:'Program Title', type:'text', required:true, wide:true },
      { key:'trainer', label:'Trainer', type:'text' },
      { key:'startDate', label:'Start Date', type:'date', default:'today' },
      { key:'endDate', label:'End Date', type:'date' },
      { key:'participants', label:'Participants', type:'number', default:0 },
      { key:'status', label:'Status', type:'select', options:['Scheduled','Ongoing','Completed','Cancelled'], default:'Scheduled' }
    ],
    columns: ['title','trainer','startDate','endDate','participants','status'],
    stats: [
      { label:'Programs', icon:'fa-graduation-cap', color:'#4F46E5', fn:r=>r.length },
      { label:'Ongoing', icon:'fa-spinner', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Ongoing').length },
      { label:'Completed', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Completed').length },
      { label:'Scheduled', icon:'fa-calendar', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Scheduled').length }
    ]
  },
  assets: {
    title: 'Assets', icon: 'fa-boxes-stacked', group: 'Growth', collection: 'assets',
    desc: 'Company assets and assignment history.',
    fields: [
      { key:'assetName', label:'Asset Name', type:'text', required:true },
      { key:'category', label:'Category', type:'select', options:['Laptop','Phone','Furniture','Software','Other'] },
      { key:'serial', label:'Serial / Tag', type:'text' },
      { key:'assignedTo', label:'Assigned To', type:'staff' },
      { key:'value', label:'Value (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Available','Assigned','Maintenance','Retired'], default:'Available' }
    ],
    columns: ['assetName','category','serial','assignedTo','value','status'],
    stats: [
      { label:'Total Assets', icon:'fa-boxes', color:'#4F46E5', fn:r=>r.length },
      { label:'Assigned', icon:'fa-hand-holding', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Assigned').length },
      { label:'Available', icon:'fa-warehouse', color:'#10B981', fn:r=>r.filter(x=>x.status==='Available').length },
      { label:'Maintenance', icon:'fa-wrench', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Maintenance').length }
    ]
  },
  policies: {
    title: 'Policies', icon: 'fa-book', group: 'Growth', collection: 'policies',
    desc: 'Admin se policy banayein — official format me view, print aur download.',
    addLabel: 'New Policy',
    formPreview: true, formDocKind: 'policy', formDownloadKind: 'downloadpolicy',
    fields: [
      { key:'title', label:'Policy Title', type:'text', required:true, wide:true },
      { key:'policyNo', label:'Policy No', type:'text', placeholder:'AAQ/HR/POL/001' },
      { key:'version', label:'Version', type:'text', default:'1.0' },
      { key:'category', label:'Category', type:'select', options:['HR','IT','Finance','Operations','Conduct'] },
      { key:'applicableTo', label:'Applicable To', type:'text', default:'All Employees' },
      { key:'description', label:'Purpose / Scope', type:'textarea', wide:true },
      { key:'terms', label:'Policy Terms (ek line me ek point)', type:'textarea', wide:true },
      { key:'effectiveDate', label:'Effective Date', type:'date', default:'today' },
      { key:'reviewDate', label:'Review Date', type:'date' },
      { key:'authority', label:'Issued By / Authority', type:'text', default:'HR Department' },
      { key:'status', label:'Status', type:'select', options:['Active','Draft','Archived'], default:'Active' }
    ],
    columns: ['title','category','version','effectiveDate','status'],
    viewActions: [
      { key:'policy', label:'fa-file-lines', title:'Policy official format me dekhein' },
      { key:'downloadpolicy', label:'fa-download', title:'Policy download karein' }
    ],
    stats: [
      { label:'Policies', icon:'fa-book', color:'#4F46E5', fn:r=>r.length },
      { label:'Active', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Active').length },
      { label:'Drafts', icon:'fa-pen', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Draft').length },
      { label:'Archived', icon:'fa-archive', color:'#64748B', fn:r=>r.filter(x=>x.status==='Archived').length }
    ]
  },
  backdates: {
    title: 'Regularisation', icon: 'fa-rotate-left', group: 'Core HR', collection: 'backdate_requests',
    desc: 'Attendance regularisation / backdate requests.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'date', label:'Attendance Date', type:'date', default:'today' },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ],
    columns: ['staffName','date','reason','status'],
    rowActions: [
      { key:'status', value:'Approved', label:'fa-check', title:'Approve', cls:'' },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject', cls:'del' }
    ],
    stats: [
      { label:'Requests', icon:'fa-rotate-left', color:'#4F46E5', fn:r=>r.length },
      { label:'Pending', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Pending').length },
      { label:'Approved', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Approved').length },
      { label:'Rejected', icon:'fa-xmark', color:'#EF4444', fn:r=>r.filter(x=>x.status==='Rejected').length }
    ]
  },
  timeadd: {
    title: 'Time Add', icon: 'fa-stopwatch', group: 'Core HR', collection: 'timeadd',
    desc: 'Duty time add karein — missing punches aur approved overtime ke minutes salary me automatic add hote hain.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'date', label:'Date', type:'date', default:'today', required:true },
      { key:'timeType', label:'Type', type:'select', options:['Overtime','Missing Punch','Late Correction'], default:'Overtime' },
      { key:'minutes', label:'Minutes', type:'number', default:0 },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ],
    columns: ['staffName','date','timeType','minutes','status'],
    rowActions: [
      { key:'status', value:'Approved', label:'fa-check', title:'Approve', cls:'' },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject', cls:'del' }
    ],
    stats: [
      { label:'Requests', icon:'fa-stopwatch', color:'#4F46E5', fn:r=>r.length },
      { label:'Approved', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Approved').length },
      { label:'Pending', icon:'fa-hourglass-half', color:'#F59E0B', fn:r=>r.filter(x=>x.status==='Pending').length },
      { label:'Total Minutes', icon:'fa-clock', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Approved').reduce((s,x)=>s+(Number(x.minutes)||0),0) }
    ]
  },
  leavecycle: {
    title: 'Leave Cycle', icon: 'fa-calendar-check', group: 'Core HR', collection: 'leavecycle',
    desc: 'Saalana leave balance — approved leave requests se used days auto update.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'leaveType', label:'Leave Type', type:'select', options:['Casual','Sick','Earned','Unpaid'], default:'Casual' },
      { key:'cycleYear', label:'Cycle Year', type:'text', default:'year', required:true },
      { key:'openingBalance', label:'Opening Balance (days)', type:'number', default:12 },
      { key:'usedDays', label:'Used Days (Auto)', type:'readonly', default:0 },
      { key:'remainingBalance', label:'Remaining (Auto)', type:'readonly', default:0, section:'Balance' },
      { key:'cycleStart', label:'Cycle Start', type:'date' },
      { key:'cycleEnd', label:'Cycle End', type:'date' },
      { key:'status', label:'Status', type:'select', options:['Active','Closed'], default:'Active' }
    ],
    columns: ['staffName','leaveType','cycleYear','openingBalance','usedDays','remainingBalance','status'],
    computedFields: [
      { field:'remainingBalance', deps:['openingBalance','usedDays'],
        fn:v=>(Number(v.openingBalance)||0)-(Number(v.usedDays)||0) }
    ],
    autoRefresh:'leavecycle',
    refreshLabel:'Leave Requests se refresh',
    preview:true,
    stats: [
      { label:'Active Cycles', icon:'fa-calendar-check', color:'#4F46E5', fn:r=>r.filter(x=>x.status==='Active').length },
      { label:'Total Allocated', icon:'fa-calendar-plus', color:'#14B8A6', fn:r=>r.reduce((s,x)=>s+(Number(x.openingBalance)||0),0) },
      { label:'Days Used', icon:'fa-calendar-minus', color:'#F59E0B', fn:r=>r.reduce((s,x)=>s+(Number(x.usedDays)||0),0) },
      { label:'Remaining', icon:'fa-calendar-day', color:'#10B981', fn:r=>r.reduce((s,x)=>s+(Number(x.remainingBalance)||0),0) }
    ]
  },
  loans: {
    title: 'Loans', icon: 'fa-hand-holding-dollar', group: 'Core HR', collection: 'loans',
    desc: 'Employee advances aur EMIs — active loan ki EMI payroll me auto deduct.',
    fields: [
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'loanType', label:'Loan Type', type:'select', options:['Advance','Emergency','Salary Loan','Other'], default:'Advance' },
      { key:'amount', label:'Loan Amount (Rs)', type:'number', money:true, default:0 },
      { key:'installmentsTotal', label:'Total Installments', type:'number', default:0 },
      { key:'installmentsPaid', label:'Installments Paid', type:'number', default:0 },
      { key:'monthlyDeduction', label:'Monthly EMI (Rs)', type:'number', money:true, default:0 },
      { key:'balance', label:'Balance (Auto)', type:'readonly', money:true, default:0, section:'Summary' },
      { key:'startDate', label:'Start Date', type:'date', default:'today' },
      { key:'status', label:'Status', type:'select', options:['Active','Completed','Closed'], default:'Active' }
    ],
    columns: ['staffName','loanType','amount','monthlyDeduction','installmentsPaid','balance','status'],
    computedFields: [
      { field:'balance', deps:['amount','monthlyDeduction','installmentsPaid'],
        fn:v=>Math.max(0,(Number(v.amount)||0)-(Number(v.monthlyDeduction)||0)*(Number(v.installmentsPaid)||0)) }
    ],
    rowActions: [
      { key:'status', value:'Completed', label:'fa-check', title:'Mark Completed', cls:'' }
    ],
    stats: [
      { label:'Active Loans', icon:'fa-hand-holding-dollar', color:'#4F46E5', fn:r=>r.filter(x=>x.status==='Active').length },
      { label:'Total Disbursed', icon:'fa-coins', color:'#14B8A6', fn:r=>'₹'+r.reduce((s,x)=>s+(Number(x.amount)||0),0).toLocaleString('en-IN') },
      { label:'Monthly EMI', icon:'fa-calendar-day', color:'#F59E0B', fn:r=>'₹'+r.filter(x=>x.status==='Active').reduce((s,x)=>s+(Number(x.monthlyDeduction)||0),0).toLocaleString('en-IN') },
      { label:'Outstanding', icon:'fa-wallet', color:'#EF4444', fn:r=>'₹'+r.reduce((s,x)=>s+(Number(x.balance)||0),0).toLocaleString('en-IN') }
    ]
  },
  idcards: {
    title: 'ID Cards', icon: 'fa-id-card', group: 'Core HR', collection: 'staffs',
    desc: 'Har employee ka printable ID card — photo, position, department aur contact.',
    readOnly: true,
    fields: [
      { key:'staffName', label:'Employee', type:'staff' },
      { key:'position', label:'Position', type:'text' },
      { key:'department', label:'Department', type:'text' },
      { key:'email', label:'Email', type:'email' },
      { key:'phone', label:'Phone', type:'text' },
      { key:'joiningDate', label:'Joining Date', type:'date' },
      { key:'idCardNumber', label:'Card Number', type:'text' },
      { key:'issueDate', label:'Issued', type:'text' },
      { key:'returnDate', label:'Valid Till', type:'text' }
    ],
    columns: ['staffName','position','department','email','phone','joiningDate','idCardNumber'],
    viewActions: [{ key:'idcard', label:'fa-id-card', title:'ID Card print karein' }],
    stats: [
      { label:'Employees', icon:'fa-users', color:'#4F46E5', fn:r=>r.length },
      { label:'With Email', icon:'fa-envelope', color:'#14B8A6', fn:r=>r.filter(x=>x.email).length },
      { label:'With Phone', icon:'fa-phone', color:'#10B981', fn:r=>r.filter(x=>x.phone).length },
      { label:'New This Month', icon:'fa-user-plus', color:'#F59E0B', fn:r=>r.filter(x=>String(x.joiningDate||'').startsWith(THIS_MONTH())).length }
    ]
  },
  offers: {
    title: 'Offer Letters', icon: 'fa-file-circle-check', group: 'Growth', collection: 'offers',
    desc: 'Admin se offer letter banayein → Preview / Download → Candidate accept → Joined.',
    addLabel: 'New Offer Letter',
    formPreview: true, formDocKind: 'offerletter', formDownloadKind: 'downloadoffer',
    picker: { source:'staffs', label:'Employee name se offer kholein...' },
    fields: [
      { key:'candidateName', label:'Candidate Name', type:'text', required:true, wide:true, section:'1 · Candidate & Contact' },
      { key:'photo', label:'Candidate Photo (ID Card par dikhegi)', type:'photo', wide:true },
      { key:'empCode', label:'EMP Code (ESS login)', type:'text', placeholder:'EMP-0001 — khali chhodein to auto' },
      { key:'role', label:'Role (ESS / Manager / HR)', type:'select', options:['EMPLOYEE','MANAGER','HR_ADMIN','PAYROLL_ADMIN','FINANCE'], default:'EMPLOYEE' },
      { key:'manager', label:'Reporting Manager (Attendance & Leaves)', type:'staff', wide:true },
      { key:'email', label:'Email (Staff Login)', type:'email' },
      { key:'phone', label:'Phone', type:'text' },
      { key:'position', label:'Position / Designation', type:'text', section:'2 · Offer Details' },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'offeredSalary', label:'Offered Monthly Salary (Rs)', type:'number', money:true, default:0 },
      { key:'issueDate', label:'Issue Date', type:'date', default:'today' },
      { key:'joiningDate', label:'Joining Date', type:'date', default:'today', required:true },
      { key:'status', label:'Status', type:'select', options:['Draft','Sent','Accepted','Declined','Joined'], default:'Draft', section:'3 · Workflow' },
      { key:'employeeStatus', label:'Employee Status', type:'readonly' },
      { key:'workingHours', label:'Working Hours (khali chhodein to Settings se)', type:'text', wide:true, placeholder:'09:00 – 18:00', section:'4 · Timing, Leave & Pay' },
      { key:'weeklyOff', label:'Working Days / Weekly Off', type:'text', placeholder:'Monday – Friday' },
      { key:'allowances', label:'Monthly Allowances (Rs)', type:'number', money:true, default:0 },
      { key:'deductions', label:'Monthly Deductions (Rs)', type:'number', money:true, default:0 },
      { key:'terms', label:'Terms & Conditions (ek line me ek point)', type:'textarea', wide:true, section:'5 · Letter Content' },
      { key:'policyRefs', label:'Company Policies / Rules — offer letter me show karein', type:'policychecks', wide:true },
      { key:'notes', label:'Internal Notes (sirf HR ke liye, letter me nahi)', type:'textarea', wide:true }
    ],
    columns: ['candidateName','position','offeredSalary','joiningDate','status','employeeStatus'],
    rowActions: [
      { key:'status', value:'Accepted', label:'fa-check', title:'Accept', cls:'' },
      { key:'status', value:'Joined', label:'fa-user-check', title:'Mark Joined → Employee + Salary', cls:'' }
    ],
    viewActions: [
      { key:'offerletter', label:'fa-file-lines', title:'Offer Letter dekhein / print' },
      { key:'downloadoffer', label:'fa-download', title:'Offer Letter download karein' }
    ],
    hooks: { 'status:Accepted': 'offerAccepted', 'status:Joined': 'offerJoined' },
    stats: [
      { label:'Total Offers', icon:'fa-file-circle-check', color:'#4F46E5', fn:r=>r.length },
      { label:'Accepted', icon:'fa-circle-check', color:'#10B981', fn:r=>r.filter(x=>x.status==='Accepted').length },
      { label:'Sent', icon:'fa-paper-plane', color:'#14B8A6', fn:r=>r.filter(x=>x.status==='Sent').length },
      { label:'Offered Package', icon:'fa-coins', color:'#F59E0B', fn:r=>'₹'+r.reduce((s,x)=>s+(Number(x.offeredSalary)||0),0).toLocaleString('en-IN') }
    ]
  },

  /* ================= HR OPERATIONS (desktop HRMS se) ================= */
  attendancesheet: {
    title:'Attendance Sheet', icon:'fa-calendar-days', group:'HR Operations', collection:'attendance_sheets',
    desc:'Monthly attendance sheet — present, late, half day aur absent ka hisaab.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'month', label:'Month', type:'month', default:'month', required:true },
      { key:'workingDays', label:'Working Days', type:'number', default:0 },
      { key:'presentDays', label:'Present', type:'number', default:0 },
      { key:'lateDays', label:'Late Mark', type:'number', default:0 },
      { key:'halfDays', label:'Half Day', type:'number', default:0 },
      { key:'absentDays', label:'Absent', type:'number', default:0 },
      { key:'status', label:'Status', type:'select', options:['Draft','Submitted','Approved'], default:'Draft' }
    ],
    columns:['staffName','month','workingDays','presentDays','lateDays','halfDays','absentDays','status'],
    autoRefresh:'attendancesheet', refreshLabel:'Attendance Logs se refresh',
    stats:simpleStats
  },
  verification: {
    title:'Record Verification', icon:'fa-shield-check', group:'HR Operations', collection:'verification_records',
    desc:'Pending → Verify / Reject. Har decision Employee master, Documents aur Employment Log me sync hota hai.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'verificationType', label:'Verification Type', type:'select', options:['Important','Common','Documents','Final'], default:'Important' },
      { key:'verifiedBy', label:'Verified By (khali chhodein to aapka naam auto)', type:'text' },
      { key:'verifiedOn', label:'Verified On', type:'date' },
      { key:'remark', label:'Remark / Reason', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Verified','Rejected'], default:'Pending' }
    ],
    columns:['staffName','verificationType','verifiedBy','verifiedOn','status'], stats:simpleStats,
    rowActions:[
      { key:'status', value:'Verified', label:'fa-check', title:'Verify Record', cls:'', hideStatus:['Verified'] },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject Record', cls:'del', hideStatus:['Rejected'] }
    ],
    hooks:{ 'status:Verified':'verifyEmployee', 'status:Rejected':'rejectEmployee' }
  },
  employmentlog: {
    title:'Employment Log', icon:'fa-clock-rotate-left', group:'HR Operations', collection:'employment_log',
    desc:'Employment me hone wale changes ka complete log.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'changeType', label:'Change Type', type:'select', options:['Joining','Transfer','Designation','Salary','Branch','Status'] },
      { key:'effectiveDate', label:'Effective Date', type:'date', default:'today' },
      { key:'remark', label:'Remark', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Draft','Approved'], default:'Draft' }
    ], columns:['staffName','changeType','effectiveDate','status'], stats:simpleStats
  },
  showcause: {
    title:'Show Cause', icon:'fa-triangle-exclamation', group:'HR Operations', collection:'show_cause',
    desc:'Show cause notices aur unka response.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'issueDate', label:'Issue Date', type:'date', default:'today' },
      { key:'subject', label:'Subject', type:'text', wide:true },
      { key:'response', label:'Response', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Issued','Replied','Closed'], default:'Issued' }
    ], columns:['staffName','issueDate','subject','status'], stats:simpleStats
  },
  transfers: {
    title:'Transfer Form', icon:'fa-arrows-left-right', group:'HR Operations', collection:'transfers',
    desc:'Branch / department transfer requests.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'fromBranch', label:'From Branch', type:'text' },
      { key:'toBranch', label:'To Branch', type:'text' },
      { key:'effectiveDate', label:'Effective Date', type:'date', default:'today' },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ], columns:['staffName','fromBranch','toBranch','effectiveDate','status'], stats:simpleStats,
    rowActions:[{ key:'status', value:'Approved', label:'fa-check', title:'Approve Transfer' }],
    hooks:{ 'status:Approved':'applyTransfer' }
  },
  pcc: {
    title:'PCC / Character Certificate', icon:'fa-file-shield', group:'HR Operations', collection:'pcc_records',
    desc:'Police Character Certificate tracking.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'certificateNo', label:'Certificate No', type:'text' },
      { key:'issueDate', label:'Issue Date', type:'date', default:'today' },
      { key:'expiryDate', label:'Expiry Date', type:'date' },
      { key:'status', label:'Status', type:'select', options:['Valid','Expiring','Expired'], default:'Valid' }
    ], columns:['staffName','certificateNo','issueDate','expiryDate','status'], stats:simpleStats
  },
  exitinterviews: {
    title:'Exit Interview', icon:'fa-door-open', group:'HR Operations', collection:'exit_interviews',
    desc:'Exiting employees ke interviews aur feedback.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'exitDate', label:'Exit Date', type:'date', default:'today' },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'feedback', label:'Feedback', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Scheduled','Completed','Closed'], default:'Scheduled' }
    ], columns:['staffName','exitDate','status'], stats:simpleStats,
    rowActions:[{ key:'status', value:'Completed', label:'fa-check', title:'Complete Exit' }],
    hooks:{ 'status:Completed':'markExited' }
  },
  feedback: {
    title:'Feedback', icon:'fa-comment-dots', group:'HR Operations', collection:'feedback',
    desc:'Employee feedback aur suggestions.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'subject', label:'Subject', type:'text', wide:true },
      { key:'message', label:'Message', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['New','Reviewed','Closed'], default:'New' }
    ], columns:['staffName','subject','status'], stats:simpleStats
  },
  policyacks: {
    title:'Policy Acknowledgements', icon:'fa-file-check', group:'HR Operations', collection:'policy_acknowledgements',
    desc:'Offer accept hone par policy assign — employee EOF/ESS me dekh kar acknowledge karta hai.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'policyTitle', label:'Policy', type:'text', required:true, wide:true },
      { key:'assignedDate', label:'Assigned On', type:'date', default:'today' },
      { key:'acknowledgedDate', label:'Acknowledged On', type:'date' },
      { key:'status', label:'Status', type:'select', options:['Pending','Acknowledged'], default:'Pending' }
    ], columns:['staffName','policyTitle','assignedDate','acknowledgedDate','status'], stats:simpleStats,
    rowActions:[{ key:'status', value:'Acknowledged', label:'fa-check', title:'Acknowledge' }],
    hooks:{ 'status:Acknowledged':'ackPolicy' }
  },
  profile_requests: {
    title:'Profile Change Requests', icon:'fa-user-pen', group:'HR Operations', collection:'profile_requests',
    desc:'ESS se employee apna phone/email/address/bank badalne ka request bhejta hai — HR approve karte hi Employee master update.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'phone', label:'New Phone', type:'text' },
      { key:'email', label:'New Email', type:'email' },
      { key:'address', label:'New Address', type:'textarea', wide:true },
      { key:'bankAccount', label:'New Bank Account', type:'text' },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'requestedOn', label:'Requested On', type:'date', default:'today' },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ],
    columns:['staffName','phone','email','bankAccount','requestedOn','status'],
    rowActions:[
      { key:'status', value:'Approved', label:'fa-check', title:'Approve & apply to Employee' },
      { key:'status', value:'Rejected', label:'fa-xmark', title:'Reject', cls:'del' }
    ],
    hooks:{ 'status:Approved':'applyProfileChange' },
    stats:simpleStats
  },

  /* ================= FINANCE (desktop HRMS se) ================= */
  salaryledger: {
    title:'Salary Ledger', icon:'fa-book-open', group:'Finance', collection:'salary_ledger',
    desc:'Month-wise salary ledger — gross, deductions aur net pay.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'month', label:'Month', type:'month', default:'month', required:true },
      { key:'grossSalary', label:'Gross Salary (Rs)', type:'number', money:true, default:0 },
      { key:'deductions', label:'Deductions (Rs)', type:'number', money:true, default:0 },
      { key:'netPay', label:'Net Pay (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Draft','Approved','Paid'], default:'Draft' }
    ], columns:['staffName','month','grossSalary','deductions','netPay','status'],
    autoRefresh:'salaryledger', refreshLabel:'Payroll se import karein',
    stats:simpleStats
  },
  tds: {
    title:'TDS', icon:'fa-percent', group:'Finance', collection:'tds_records',
    desc:'Tax deducted at source — financial year wise.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'financialYear', label:'Financial Year', type:'text', placeholder:'2026-27', default:'2026-27' },
      { key:'taxableIncome', label:'Taxable Income (Rs)', type:'number', money:true, default:0 },
      { key:'tdsAmount', label:'TDS Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Pending','Deducted','Filed'], default:'Pending' }
    ], columns:['staffName','financialYear','taxableIncome','tdsAmount','status'],
    autoRefresh:'tds', refreshLabel:'Salary se TDS calculate karein',
    stats:simpleStats
  },
  professionaltax: {
    title:'Professional Tax', icon:'fa-receipt', group:'Finance', collection:'professional_tax',
    desc:'Monthly professional tax records.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'month', label:'Month', type:'month', default:'month' },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Pending','Deducted'], default:'Pending' }
    ], columns:['staffName','month','amount','status'],
    autoRefresh:'professionaltax', refreshLabel:'Salary se Professional Tax',
    stats:simpleStats
  },
  monthlybudget: {
    title:'Monthly Budget', icon:'fa-chart-column', group:'Finance', collection:'monthly_budget',
    desc:'Department-wise budget aur actual kharcha.',
    fields:[
      { key:'month', label:'Month', type:'month', default:'month', required:true },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'budgetAmount', label:'Budget (Rs)', type:'number', money:true, default:0 },
      { key:'actualAmount', label:'Actual (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Draft','Approved','Closed'], default:'Draft' }
    ], columns:['month','department','budgetAmount','actualAmount','status'],
    autoRefresh:'monthlybudget', refreshLabel:'Payroll se actual kharcha',
    stats:simpleStats
  },
  paymentrequests: {
    title:'Payment Requests', icon:'fa-hand-holding-droplet', group:'Finance', collection:'payment_requests',
    desc:'Payment transfer requests to finance / maliyat. Paid mark karte hi Payroll + Ledger update.',
    fields:[
      { key:'requestNo', label:'Request No', type:'text', required:true },
      { key:'month', label:'Month', type:'month', default:'month' },
      { key:'staffName', label:'Employee', type:'staff' },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'bankName', label:'Bank', type:'text' },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Paid','Rejected'], default:'Pending' }
    ], columns:['requestNo','month','staffName','amount','bankName','status'], stats:simpleStats,
    rowActions:[{ key:'status', value:'Paid', label:'fa-hand-holding-dollar', title:'Paid mark karein' }],
    hooks:{ 'status:Paid':'payrollPaid' }
  },
  paymentsummary: {
    title:'Disbursement Summary', icon:'fa-list-check', group:'Finance', collection:'payment_summary',
    desc:'Bank aur department wise salary disbursement summary.',
    fields:[
      { key:'month', label:'Month', type:'month', default:'month' },
      { key:'bankName', label:'Bank', type:'text' },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'employees', label:'Employees', type:'number', default:0 },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Draft','Approved','Paid'], default:'Draft' }
    ], columns:['month','bankName','department','employees','amount','status'],
    autoRefresh:'paymentsummary', refreshLabel:'Payroll se disbursement summary',
    stats:simpleStats
  },
  charityfund: {
    title:'Charity Fund (AKKF)', icon:'fa-hand-heart', group:'Finance', collection:'charity_fund',
    desc:'Employees welfare / charity fund contributions.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'month', label:'Month', type:'month', default:'month' },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Pending','Deducted','Paid'], default:'Pending' }
    ], columns:['staffName','month','amount','status'], stats:simpleStats
  },
  medicaltreatment: {
    title:'Medical Treatment', icon:'fa-heart-pulse', group:'Finance', collection:'medical_treatment',
    desc:'Medical claims aur treatment expenses.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'claimDate', label:'Claim Date', type:'date', default:'today' },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'remark', label:'Remark', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected'], default:'Pending' }
    ], columns:['staffName','claimDate','amount','status'], stats:simpleStats
  },
  tdscertificates: {
    title:'TDS Certificate', icon:'fa-file-certificate', group:'Finance', collection:'tds_certificates',
    desc:'TDS certificate issue tracking.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'financialYear', label:'Financial Year', type:'text', default:'2026-27' },
      { key:'amount', label:'TDS Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Pending','Issued'], default:'Pending' }
    ], columns:['staffName','financialYear','amount','status'], stats:simpleStats
  },

  /* ---------- Unified Core · Organization & Master Setup (Plan §2A1) ---------- */
  departments: {
    title:'Departments', icon:'fa-building', group:'Organization', collection:'org_departments',
    desc:'Company branches, departments aur unke heads — ek hi master se.',
    fields:[
      { key:'name', label:'Department Name', type:'text', required:true, wide:true },
      { key:'code', label:'Code', type:'text' },
      { key:'head', label:'Head / Manager', type:'text' },
      { key:'location', label:'Location / Branch', type:'text' },
      { key:'costCenter', label:'Cost Center', type:'text' },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['name','code','head','location','status'], stats:simpleStats
  },
  designations: {
    title:'Designations', icon:'fa-id-badge', group:'Organization', collection:'org_designations',
    desc:'Job titles, levels aur grade mapping — employee master isi se refer karta hai.',
    fields:[
      { key:'title', label:'Designation', type:'text', required:true, wide:true },
      { key:'level', label:'Level', type:'text' },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'grade', label:'Grade', type:'text' },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['title','level','department','grade','status'], stats:simpleStats
  },
  grades: {
    title:'Grades', icon:'fa-layer-group', group:'Organization', collection:'org_grades',
    desc:'Salary grades aur bands — increment/promotion ke liye.',
    fields:[
      { key:'gradeName', label:'Grade', type:'text', required:true, wide:true },
      { key:'level', label:'Level', type:'number', default:1 },
      { key:'minSalary', label:'Min Salary (Rs)', type:'number', money:true, default:0 },
      { key:'maxSalary', label:'Max Salary (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['gradeName','level','minSalary','maxSalary','status'], stats:simpleStats
  },
  costcenters: {
    title:'Cost Centers', icon:'fa-chart-simple', group:'Organization', collection:'org_costcenters',
    desc:'Department-wise budget aur cost allocation.',
    fields:[
      { key:'code', label:'Code', type:'text', required:true },
      { key:'name', label:'Name', type:'text', required:true, wide:true },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'budget', label:'Budget (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['code','name','department','budget','status'], stats:simpleStats
  },
  shifts: {
    title:'Shift Templates', icon:'fa-clock-rotate-left', group:'Organization', collection:'org_shifts',
    desc:'Start/end, grace time, half-day threshold aur weekly off — attendance engine isi se chalega.',
    fields:[
      { key:'shiftName', label:'Shift Name', type:'text', required:true, wide:true },
      { key:'startTime', label:'Start Time', type:'time', default:'09:00' },
      { key:'endTime', label:'End Time', type:'time', default:'18:00' },
      { key:'graceMinutes', label:'Grace Minutes', type:'number', default:15 },
      { key:'halfDayAfterMinutes', label:'Half Day After (min)', type:'number', default:240 },
      { key:'weeklyOff', label:'Weekly Off', type:'text', default:'Sunday' },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['shiftName','startTime','endTime','graceMinutes','weeklyOff','status'], stats:simpleStats
  },
  holidays: {
    title:'Holiday Calendar', icon:'fa-calendar-day', group:'Organization', collection:'org_holidays',
    desc:'ESS me upcoming holidays aur attendance exclusion ke liye.',
    fields:[
      { key:'name', label:'Holiday', type:'text', required:true, wide:true },
      { key:'date', label:'Date', type:'date', required:true },
      { key:'holidayType', label:'Type', type:'select', options:['Public','Company','Optional'], default:'Company' },
      { key:'recurring', label:'Recurring Yearly', type:'select', options:['Yes','No'], default:'No' },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['name','date','holidayType','recurring','status'], stats:simpleStats
  },
  leavetypes: {
    title:'Leave Types & Accrual', icon:'fa-calendar-range', group:'Organization', collection:'leave_types',
    desc:'Custom leave types, yearly/monthly accrual, carry-forward aur encashment rules.',
    fields:[
      { key:'name', label:'Leave Type', type:'text', required:true, wide:true },
      { key:'annualQuota', label:'Annual Quota (days)', type:'number', default:12 },
      { key:'accrual', label:'Accrual', type:'select', options:['Yearly','Monthly'], default:'Yearly' },
      { key:'carryForward', label:'Carry Forward', type:'select', options:['Yes','No'], default:'No' },
      { key:'maxCarryDays', label:'Max Carry Days', type:'number', default:0 },
      { key:'encashment', label:'Encashment Allowed', type:'select', options:['Yes','No'], default:'No' },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['name','annualQuota','accrual','carryForward','maxCarryDays','encashment','status'], stats:simpleStats
  },
  approvalflows: {
    title:'Approval Workflows', icon:'fa-diagram-project', group:'Organization', collection:'approval_flows',
    desc:'Multi-level approval chain — module, level, role aur approver.',
    fields:[
      { key:'module', label:'Module', type:'select', options:['leave_requests','backdate_requests','timeadd','expense_claims','profile_requests'], required:true },
      { key:'level', label:'Level (1 = first)', type:'number', default:1 },
      { key:'role', label:'Approver Role', type:'select', options:['MANAGER','HR','ADMIN','FINANCE'], default:'MANAGER' },
      { key:'approver', label:'Approver Name', type:'text', wide:true },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['module','level','role','approver','status'], stats:simpleStats
  },

  /* ---------- Talent · Recruitment → Onboarding → Exit (Plan §2A2/3) ---------- */
  requisitions: {
    title:'Job Requisitions', icon:'fa-file-circle-plus', group:'Talent', collection:'requisitions',
    desc:'Openings, budget aur approval — ATS ka pehla step.',
    fields:[
      { key:'title', label:'Job Title', type:'text', required:true, wide:true },
      { key:'department', label:'Department', type:'select', options:dept },
      { key:'openings', label:'Openings', type:'number', default:1 },
      { key:'budget', label:'Budget (Rs)', type:'number', money:true, default:0 },
      { key:'requestedBy', label:'Requested By', type:'text' },
      { key:'status', label:'Status', type:'select', options:['Draft','Open','Approved','Closed'], default:'Open' }
    ], columns:['title','department','openings','budget','status'], stats:simpleStats
  },
  interviews: {
    title:'Interview Feedback', icon:'fa-comments', group:'Talent', collection:'interviews',
    desc:'Candidate-wise interviews, rating aur recommendation.',
    fields:[
      { key:'candidateName', label:'Candidate', type:'text', required:true, wide:true },
      { key:'jobTitle', label:'Job Title', type:'text' },
      { key:'interviewer', label:'Interviewer', type:'text' },
      { key:'interviewDate', label:'Date', type:'date', default:'today' },
      { key:'rating', label:'Rating (1-5)', type:'number', default:3 },
      { key:'feedback', label:'Feedback', type:'textarea', wide:true },
      { key:'recommendation', label:'Recommendation', type:'select', options:['Strong Yes','Yes','No','Strong No'], default:'Yes' },
      { key:'status', label:'Status', type:'select', options:['Scheduled','Completed','Cancelled'], default:'Scheduled' }
    ], columns:['candidateName','jobTitle','interviewer','rating','recommendation','status'], stats:simpleStats
  },
  onboarding: {
    title:'Onboarding Checklist', icon:'fa-list-check', group:'Talent', collection:'onboarding_tasks',
    desc:'Hire ke baad KYC, bank, ID card aur orientation tasks — auto create hote hain.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'task', label:'Task', type:'text', required:true, wide:true },
      { key:'owner', label:'Owner', type:'text' },
      { key:'dueDate', label:'Due Date', type:'date', default:'today' },
      { key:'status', label:'Status', type:'select', options:['Pending','Completed','Overdue'], default:'Pending' }
    ], columns:['staffName','task','owner','dueDate','status'], stats:simpleStats
  },
  offboarding: {
    title:'Offboarding & FnF', icon:'fa-arrow-right-from-bracket', group:'Talent', collection:'offboarding_tasks',
    desc:'Exit clearance (IT/Finance/Admin/Manager) aur Full & Final settlement.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'task', label:'Task', type:'text', required:true, wide:true },
      { key:'owner', label:'Owner', type:'text' },
      { key:'dueDate', label:'Due Date', type:'date', default:'today' },
      { key:'amount', label:'Settlement Amount (Rs)', type:'number', money:true, default:0 },
      { key:'status', label:'Status', type:'select', options:['Pending','Completed'], default:'Pending' }
    ], columns:['staffName','task','owner','amount','status'], stats:simpleStats
  },

  /* ---------- Payroll & Compliance (Plan §2A6) ---------- */
  salarystructures: {
    title:'Salary Structures (CTC)', icon:'fa-sitemap', group:'Finance', collection:'salary_structures',
    desc:'Basic, HRA, allowances aur statutory components — employee-wise CTC builder.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'effectiveFrom', label:'Effective From', type:'date', default:'today', required:true },
      { key:'basic', label:'Basic (Rs)', type:'number', money:true, default:0, section:'2 · Earnings' },
      { key:'hra', label:'HRA (Rs)', type:'number', money:true, default:0 },
      { key:'allowances', label:'Allowances (Rs)', type:'number', money:true, default:0 },
      { key:'gross', label:'Gross (Auto)', type:'readonly', money:true, default:0, section:'3 · Deductions' },
      { key:'pf', label:'PF (Rs)', type:'number', money:true, default:0 },
      { key:'esic', label:'ESIC (Rs)', type:'number', money:true, default:0 },
      { key:'professionalTax', label:'Professional Tax (Rs)', type:'number', money:true, default:0 },
      { key:'tds', label:'TDS (Rs)', type:'number', money:true, default:0 },
      { key:'net', label:'Net (Auto)', type:'readonly', money:true, default:0, section:'4 · Final' },
      { key:'status', label:'Status', type:'select', options:['Draft','Active','Archived'], default:'Active' }
    ],
    columns:['staffName','effectiveFrom','basic','gross','tds','net','status'],
    computedFields:[
      { field:'gross', deps:['basic','hra','allowances'], fn:v=>(Number(v.basic)||0)+(Number(v.hra)||0)+(Number(v.allowances)||0) },
      { field:'net', deps:['gross','pf','esic','professionalTax','tds'],
        fn:v=>(Number(v.gross)||0)-(Number(v.pf)||0)-(Number(v.esic)||0)-(Number(v.professionalTax)||0)-(Number(v.tds)||0) }
    ], stats:simpleStats
  },
  payslips: {
    title:'Payslip Snapshots', icon:'fa-file-invoice-dollar', group:'Finance', collection:'payslips',
    desc:'Finalize hone par salary lines freeze ho jati hain — baad me salary badle to purana payslip nahi badalta.',
    readOnly:true,
    fields:[
      { key:'staffName', label:'Employee', type:'text', required:true },
      { key:'month', label:'Month', type:'text', required:true },
      { key:'basicSalary', label:'Basic', type:'number', money:true, default:0 },
      { key:'paidDays', label:'Paid Days', type:'number', default:0 },
      { key:'earnedBasic', label:'Earned Basic', type:'number', money:true, default:0 },
      { key:'overtimePay', label:'Overtime', type:'number', money:true, default:0 },
      { key:'allowances', label:'Allowances', type:'number', money:true, default:0 },
      { key:'deductions', label:'Deductions', type:'number', money:true, default:0 },
      { key:'loanDeduction', label:'Loan EMI', type:'number', money:true, default:0 },
      { key:'adjustment', label:'Adjustment', type:'number', money:true, default:0 },
      { key:'netSalary', label:'Net Salary', type:'number', money:true, default:0 },
      { key:'frozenOn', label:'Frozen On', type:'text' },
      { key:'source', label:'Source', type:'text' },
      { key:'status', label:'Status', type:'select', options:['Frozen'], default:'Frozen' }
    ], columns:['staffName','month','earnedBasic','deductions','netSalary','frozenOn','status'], stats:simpleStats
  },
  payrolllocks: {
    title:'Attendance Cutoff Lock', icon:'fa-lock', group:'Finance', collection:'payroll_locks',
    desc:'Month lock karte hi ESS/HR us period ki backdated leave, time add aur regularization nahi badal sakte.',
    fields:[
      { key:'month', label:'Salary Month (YYYY-MM)', type:'month', default:'month', required:true, wide:true },
      { key:'locked', label:'Locked', type:'select', options:['Yes','No'], default:'Yes' },
      { key:'lockedBy', label:'Locked By', type:'text' },
      { key:'remark', label:'Remark', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Active','Inactive'], default:'Active' }
    ], columns:['month','locked','lockedBy','lockedOn','status'], stats:simpleStats
  },
  punchlogs: {
    title:'Raw Punch Logs', icon:'fa-fingerprint', group:'HR Operations', collection:'punch_logs',
    desc:'Biometric / webhook / mobile se aaye raw punches — attendance engine ka input.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'punchTime', label:'Punch Time', type:'text', default:'today' },
      { key:'direction', label:'Direction', type:'select', options:['IN','OUT'], default:'IN' },
      { key:'deviceId', label:'Device / Source ID', type:'text' },
      { key:'source', label:'Source', type:'select', options:['Biometric','Web','Mobile','Webhook'], default:'Biometric' },
      { key:'latitude', label:'Latitude', type:'number' },
      { key:'longitude', label:'Longitude', type:'number' },
      { key:'status', label:'Status', type:'select', options:['Pending','Processed','Rejected'], default:'Pending' }
    ], columns:['staffName','punchTime','direction','deviceId','source','status'], stats:simpleStats
  },

  /* ---------- Expenses, Helpdesk & Governance (Plan §2A8 / §6) ---------- */
  expenses: {
    title:'Expense Claims', icon:'fa-receipt', group:'Finance', collection:'expense_claims',
    desc:'Reimbursement claims with receipt reference — manager/HR approval ke baad payroll me adjust.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'claimType', label:'Claim Type', type:'select', options:['Travel','Medical','Internet','Office','Other'], default:'Travel' },
      { key:'claimDate', label:'Claim Date', type:'date', default:'today' },
      { key:'amount', label:'Amount (Rs)', type:'number', money:true, default:0 },
      { key:'receiptRef', label:'Receipt / Document Ref', type:'text', wide:true },
      { key:'reason', label:'Reason', type:'textarea', wide:true },
      { key:'status', label:'Status', type:'select', options:['Pending','Approved','Rejected','Paid'], default:'Pending' }
    ], columns:['staffName','claimType','claimDate','amount','status'],
    hooks:{ 'status:Approved':'expenseApproved' }, stats:simpleStats
  },
  tickets: {
    title:'HR Helpdesk', icon:'fa-ticket', group:'HR Operations', collection:'helpdesk_tickets',
    desc:'HR / Payroll / IT tickets with priority aur SLA tracking.',
    fields:[
      { key:'staffName', label:'Employee', type:'staff', required:true },
      { key:'category', label:'Category', type:'select', options:['HR','Payroll','IT','Admin'], default:'HR' },
      { key:'subject', label:'Subject', type:'text', required:true, wide:true },
      { key:'description', label:'Description', type:'textarea', wide:true },
      { key:'priority', label:'Priority', type:'select', options:['Low','Medium','High','Urgent'], default:'Medium' },
      { key:'slaHours', label:'SLA (hours)', type:'number', default:48 },
      { key:'raisedOn', label:'Raised On', type:'date', default:'today' },
      { key:'status', label:'Status', type:'select', options:['Open','In Progress','Resolved','Closed'], default:'Open' }
    ], columns:['staffName','category','subject','priority','slaHours','status'], stats:simpleStats
  },
  auditlogs: {
    title:'Audit Trail', icon:'fa-shield-halved', group:'Insights', collection:'audit_logs',
    desc:'Har login, save, approve aur archive ka who/what/when record — badla nahi jata.',
    readOnly:true,
    fields:[
      { key:'actor', label:'Actor', type:'text', required:true },
      { key:'action', label:'Action', type:'text', required:true },
      { key:'collection', label:'Collection', type:'text' },
      { key:'recordId', label:'Record ID', type:'text', wide:true },
      { key:'summary', label:'Summary', type:'text', wide:true },
      { key:'before', label:'Before', type:'textarea', wide:true },
      { key:'after', label:'After', type:'textarea', wide:true },
      { key:'scope', label:'Scope', type:'text' },
      { key:'at', label:'At', type:'text' }
    ], columns:['actor','action','collection','recordId','summary','at'], stats:simpleStats
  }
};

export function TODAY() {
  const d = new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}

export function THIS_MONTH() {
  const d = new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');
}
