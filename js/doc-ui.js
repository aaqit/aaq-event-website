/* AAQ HRMS — Shared official document engine
   Offer Letter aur Policies ek hi professional HR-letter style me render, print aur download. */

const STYLE_ID = 'aaq_official_doc_style';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c =>
  ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const text = v => esc(v || '—');
const para = v => text(v).replace(/\n+/g, '<br>');
const fileSlug = v => String(v || 'document')
  .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'document';

export const OFFICIAL_DOC_CSS = `
.offdoc {
  --od-navy:#1e3a8a; --od-ink:#0f172a; --od-muted:#64748b; --od-line:#cbd5e1; --od-soft:#f1f5f9;
  box-sizing:border-box; width:100%; max-width:800px; margin:0 auto; padding:34px 42px 26px;
  background:#fff; color:var(--od-ink); border-radius:6px;
  box-shadow:0 6px 22px rgba(15,23,42,.12); border:1px solid #e2e8f0;
  font-family:'Plus Jakarta Sans',Arial,sans-serif; font-size:12px; line-height:1.6;
}
.offdoc * { box-sizing:border-box; }
.offdoc-letterhead { display:flex; justify-content:center; align-items:center; gap:13px; }
.offdoc-emblem { width:46px; height:46px; flex:none; border:2px solid var(--od-navy); border-radius:50%;
  display:grid; place-items:center; color:var(--od-navy); font-family:Georgia,serif;
  font-weight:700; font-size:16px; letter-spacing:.5px; }
.offdoc-co b { display:block; font-family:Georgia,serif; font-size:19px; letter-spacing:2px;
  color:#15306a; line-height:1.2; }
.offdoc-co span { display:block; font-size:9px; font-weight:700; letter-spacing:1.4px;
  text-transform:uppercase; color:var(--od-navy); margin-top:2px; }
.offdoc-co small { display:block; font-size:8px; color:var(--od-muted); letter-spacing:.5px; margin-top:2px; }
.offdoc-double-rule { border-top:3px double var(--od-navy); margin:13px 0 12px; }
.offdoc-refrow { display:flex; justify-content:space-between; gap:12px; font-size:9.5px;
  color:var(--od-muted); margin-bottom:14px; letter-spacing:.2px; }
.offdoc-refrow b { color:#1e293b; font-weight:700; }
.offdoc-kicker { text-align:center; font-size:8px; font-weight:800; letter-spacing:1.6px;
  text-transform:uppercase; color:#0f766e; margin-bottom:5px; }
.offdoc-doctitle { text-align:center; font-family:Georgia,serif; font-size:17px; font-weight:700;
  letter-spacing:1.4px; text-transform:uppercase; color:#15306a; margin:0 0 13px;
  padding-bottom:8px; border-bottom:1px solid var(--od-line); }
.offdoc-subject { font-size:11px; margin:0 0 12px; }
.offdoc-subject b { color:var(--od-navy); }
.offdoc-salutation { margin:0 0 10px; font-weight:600; }
.offdoc-p { margin:0 0 9px; text-align:justify; font-size:11px; color:#263449; }
.offdoc-summary { margin:14px 0 16px; }
.offdoc-summary h4 { font-family:Georgia,serif; font-size:11px; text-transform:uppercase;
  letter-spacing:.8px; color:var(--od-navy); margin:0 0 6px; }
.offdoc-summary table { width:100%; border-collapse:collapse; font-size:10.5px; }
.offdoc-summary th, .offdoc-summary td { border:1px solid var(--od-line); padding:6px 9px;
  vertical-align:top; text-align:left; }
.offdoc-summary th { width:36%; background:var(--od-soft); color:#475569; font-weight:700;
  text-transform:uppercase; font-size:8.5px; letter-spacing:.6px; }
.offdoc-section { margin:0 0 13px; }
.offdoc-section h3 { font-family:Georgia,serif; font-size:11.5px; color:var(--od-navy);
  margin:0 0 6px; text-transform:uppercase; letter-spacing:.6px; }
.offdoc-ol { margin:0; padding-left:19px; }
.offdoc-ol li { margin-bottom:5px; text-align:justify; font-size:11px; color:#263449; }
.offdoc-table { width:100%; border-collapse:collapse; margin:8px 0 4px; font-size:10px; }
.offdoc-table th, .offdoc-table td { border:1px solid var(--od-line); padding:5px 8px; text-align:left; }
.offdoc-table th { background:var(--od-soft); color:#475569; font-size:8.5px;
  text-transform:uppercase; letter-spacing:.5px; }
.offdoc-table th:last-child, .offdoc-table td:last-child { text-align:right; font-weight:600; }
.offdoc-note { margin-top:8px; padding:8px 11px; border-left:3px solid #0f766e;
  background:#f0fdfa; color:#0f766e; font-size:10px; }
.offdoc-closing { margin:14px 0 20px; }
.offdoc-sign { display:grid; grid-template-columns:1fr 1fr; gap:30px; margin-top:24px; }
.offdoc-sign.single { grid-template-columns:1fr; max-width:320px; margin-left:auto; }
.offdoc-sign .od-party { min-height:76px; }
.offdoc-sign .od-role { font-size:8.5px; text-transform:uppercase; letter-spacing:1px;
  color:var(--od-muted); font-weight:700; }
.offdoc-sign .od-name { font-size:11px; font-weight:700; color:#1e293b; margin:5px 0 0; }
.offdoc-sign .od-sigwrap { min-height:42px; display:flex; align-items:flex-end; margin:6px 0 2px; }
.offdoc-sign .od-sigimg { max-height:46px; max-width:210px; object-fit:contain; display:block; }
.offdoc-sign .od-sigtext { font-family:'Brush Script MT','Segoe Script',cursive,Georgia,serif; font-size:20px; color:#1e3a8a; line-height:1.1; }
.offdoc-sign .od-line { border-top:1px solid #64748b; margin:4px 0 4px; }
.offdoc-sign .od-cap { font-size:8px; color:var(--od-muted); }
.offdoc-footer { display:flex; justify-content:space-between; gap:10px; margin-top:18px;
  padding-top:8px; border-top:1px solid var(--od-line); font-size:8px;
  color:var(--od-muted); letter-spacing:.3px; }
.offdoc-inline { background:#eef2f7; border-radius:12px; padding:14px; overflow:auto; }
.offdoc-inline .offdoc { box-shadow:0 4px 16px rgba(15,23,42,.08); }
.modal-doc { max-width:880px; }
.modal-doc .modal-body { background:#eef2f7; padding:16px; }
.doc-actions { display:flex; gap:8px; flex-wrap:wrap; }
@media (max-width:640px) {
  .offdoc { padding:22px 16px; }
  .offdoc-sign { grid-template-columns:1fr; gap:14px; }
  .offdoc-refrow { flex-direction:column; gap:2px; }
  .offdoc-summary th { width:42%; }
}
@media print {
  @page { size:A4; margin:14mm; }
  html, body { background:#fff !important; }
  body * { visibility:hidden !important; }
  .offdoc-print, .offdoc-print * { visibility:visible !important; }
  .offdoc-print { position:absolute !important; left:0; top:0; width:100% !important;
    max-width:none !important; margin:0 !important; padding:0 !important;
    border:none !important; box-shadow:none !important; border-radius:0 !important; }
  .modal-back, .modal { position:static !important; background:none !important;
    box-shadow:none !important; border:none !important; padding:0 !important; display:block !important; }
  .modal-head, .modal-foot, .doc-actions { display:none !important; }
}
`;

export function injectOfficialDocStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = OFFICIAL_DOC_CSS;
  document.head.appendChild(style);
}

export function officialDocHTML(doc = {}, printClass = false) {
  injectOfficialDocStyle();
  const letter = doc.letter || {};
  const meta = (doc.meta || []).filter(x => Array.isArray(x) && x[0]);
  const sections = (doc.sections || []).filter(s => s && s.title);
  return `<article class="offdoc ${printClass ? 'offdoc-print' : ''}" data-doc-kind="${esc(doc.kind || 'document')}">
    <header class="offdoc-letterhead">
      <span class="offdoc-emblem">A</span>
      <div class="offdoc-co">
        <b>AAQ SOLUTIONS</b>
        <span>Human Resources Department</span>
        <small>People · Payroll · Performance</small>
      </div>
    </header>
    <div class="offdoc-double-rule"></div>
    <div class="offdoc-refrow">
      <span>Ref: <b>${text(doc.ref)}</b></span>
      <span>Dated: <b>${text(doc.date)}</b></span>
    </div>
    ${doc.eyebrow || letter.kicker ? `<div class="offdoc-kicker">${text(letter.kicker || doc.eyebrow)}</div>` : ''}
    <h2 class="offdoc-doctitle">${text(letter.title || doc.title)}</h2>
    ${letter.subject ? `<div class="offdoc-subject"><b>Subject:</b> ${para(letter.subject)}</div>` : ''}
    ${letter.salutation ? `<div class="offdoc-salutation">${para(letter.salutation)}</div>` : ''}
    ${(letter.opening || []).filter(Boolean).map(p => `<p class="offdoc-p">${para(p)}</p>`).join('')}
    ${meta.length ? `<section class="offdoc-summary">
      <h4>${text(letter.summaryTitle || 'Details')}</h4>
      <table><tbody>${meta.map(([label, value]) =>
        `<tr><th>${text(label)}</th><td>${para(value)}</td></tr>`).join('')}</tbody></table>
    </section>` : ''}
    ${sections.map(s => `<section class="offdoc-section">
      <h3>${text(s.title)}</h3>
      ${(s.paragraphs || []).filter(Boolean).map(p => `<p class="offdoc-p">${para(p)}</p>`).join('')}
      ${(s.items || []).filter(Boolean).length
        ? `<ol class="offdoc-ol">${s.items.filter(Boolean).map(x => `<li>${para(x)}</li>`).join('')}</ol>` : ''}
      ${s.table ? `<table class="offdoc-table"><thead><tr>${(s.table.head||[]).map(h=>`<th>${text(h)}</th>`).join('')}</tr></thead>
        <tbody>${(s.table.rows||[]).map(r=>`<tr>${(r||[]).map(c=>`<td>${para(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : ''}
      ${s.note ? `<div class="offdoc-note">${para(s.note)}</div>` : ''}
    </section>`).join('')}
    ${(letter.closing || []).filter(Boolean).map(p => `<p class="offdoc-p offdoc-closing">${para(p)}</p>`).join('')}
    <section class="offdoc-sign${(doc.signatures || []).length === 1 ? ' single' : ''}">
      ${(doc.signatures || [
        { role:'For ' + (letter.issuer || 'AAQ Solutions'), name:doc.preparedBy || 'HR Department', cap:'Authorized Signature' },
        { role:'Received & Accepted By', name:doc.receivedBy || 'Employee / Candidate', cap:'Name, Date & Signature' }
      ]).map(s => {
        const sigVisual = s.sigData && String(s.sigData).startsWith('data:image/')
          ? `<div class="od-sigwrap"><img class="od-sigimg" src="${esc(s.sigData)}" alt="Signature"></div>`
          : s.sigText
            ? `<div class="od-sigwrap"><span class="od-sigtext">${esc(s.sigText)}</span></div>`
            : `<div class="od-sigwrap"></div>`;
        return `<div class="od-party">
        <div class="od-role">${text(s.role || '')}</div>
        <div class="od-name">${text(s.name || '')}</div>
        ${sigVisual}
        <div class="od-line"></div>
        <div class="od-cap">${text(s.cap || 'Signature')}</div>
      </div>`;
      }).join('')}
    </section>
    <footer class="offdoc-footer">
      <span>${text(doc.footer || 'AAQ Solutions · Private & Confidential')}</span>
      <span>Page 1 of 1</span>
    </footer>
  </article>`;
}

export function officialDocStandaloneHTML(doc = {}) {
  const title = doc.title || doc.eyebrow || 'AAQ Official Document';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${OFFICIAL_DOC_CSS}
html,body{margin:0;padding:18px;background:#eef2f7;}
</style></head>
<body>${officialDocHTML(doc, true)}</body></html>`;
}

export function downloadOfficialDoc(doc = {}, filename) {
  const name = filename || fileSlug(doc.title || doc.kind || 'document') + '.html';
  const blob = new Blob([officialDocStandaloneHTML(doc)], { type:'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}
