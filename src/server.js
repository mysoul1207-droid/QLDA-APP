import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { importVersion, loadWorkbook, detectMapping, cellValue } from './importer.js';
import { createPackage, getPackage, versionTable, versionMatrix, compareVersions, importPeriodQty, periodStatement, periodLedger, runChecks } from './core.js';
import * as M from './manage.js';
import { paymentSchedule } from './finance.js';
import { export03a } from './export03a.js';
import { exportVersion, exportCompare, exportPayments } from './exports.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbFile = process.env.QLDA_DB ?? path.join(dataDir, 'qlda.db');
const db = openDb(dbFile);
export const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(here, '..', 'public')));

const wrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) { console.error(e.message); res.status(400).json({ error: e.message }); }
};
const id = (req, k = 'id') => Number(req.params[k]);
const ctr = (req) => (req.query.contractor ? Number(req.query.contractor) : undefined);
const fileName = (f) => (f ? Buffer.from(f.originalname, 'latin1').toString('utf8') : undefined);
const sendXlsx = (res, buf, name) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/[\\/:*?"<>|]/g, '_'))}`);
  res.send(Buffer.from(buf));
};
const ctrRow = (cid) => (cid ? db.prepare('SELECT * FROM contractors WHERE id = ?').get(cid) : null);

// Dự án, gói thầu, nhà thầu
app.get('/api/projects', wrap(() => M.listProjects(db)));
app.post('/api/projects', wrap((req) => ({ id: M.createProject(db, req.body) })));
app.put('/api/projects/:id', wrap((req) => { M.updateProject(db, id(req), req.body); return { ok: true }; }));
app.get('/api/packages', wrap((req) => M.listPackages(db, req.query.project ? Number(req.query.project) : undefined)));
app.post('/api/packages', wrap((req) => ({ id: createPackage(db, req.body) })));
app.get('/api/packages/:id', wrap((req) => getPackage(db, id(req))));
app.put('/api/packages/:id', wrap((req) => { M.updatePackage(db, id(req), req.body); return { ok: true }; }));
app.post('/api/packages/:id/contractors', wrap((req) => ({ id: M.addContractor(db, id(req), req.body) })));
app.put('/api/contractors/:id', wrap((req) => { M.updateContractor(db, id(req), req.body); return { ok: true }; }));
app.get('/api/packages/:id/groups', wrap((req) => M.listGroups(db, id(req))));
app.post('/api/packages/:id/items', wrap((req) => ({ id: M.addItem(db, id(req), req.body) })));

// Phiên bản khối lượng
app.post('/api/packages/:id/versions', wrap((req) => ({ id: M.createVersion(db, id(req), req.body) })));
app.get('/api/versions/:id', wrap((req) => versionTable(db, id(req), ctr(req))));
app.get('/api/versions/:id/matrix', wrap((req) => versionMatrix(db, id(req), { all: req.query.all === '1' })));
app.put('/api/versions/:id', wrap((req) => { M.updateVersion(db, id(req), req.body); return { ok: true }; }));
app.delete('/api/versions/:id', wrap((req) => { M.deleteVersion(db, id(req)); return { ok: true }; }));
app.put('/api/versions/:id/lines', wrap((req) => { M.setVersionLine(db, id(req), req.body); return { ok: true }; }));
app.get('/api/versions/:id/export.xlsx', wrap(async (req, res) => {
  const t = versionTable(db, id(req), ctr(req));
  const pkg = getPackage(db, t.version.package_id);
  sendXlsx(res, await exportVersion(t, pkg, ctrRow(ctr(req))), `KL_${pkg.code}_${t.version.code}.xlsx`);
}));
app.get('/api/compare', wrap((req) => compareVersions(db, Number(req.query.a), Number(req.query.b), ctr(req))));
app.get('/api/compare.xlsx', wrap(async (req, res) => {
  const c = compareVersions(db, Number(req.query.a), Number(req.query.b), ctr(req));
  const pkg = getPackage(db, c.a.package_id);
  sendXlsx(res, await exportCompare(c, pkg, ctrRow(ctr(req)), req.query.all !== '1'), `So_sanh_${c.a.code}_${c.b.code}.xlsx`);
}));

// Nhập file
app.post('/api/inspect', upload.single('file'), wrap(async (req) => {
  const wb = await loadWorkbook(req.file.buffer);
  return wb.worksheets.map((ws) => ({
    name: ws.name, rows: ws.rowCount, hidden: ws.state !== 'visible', mapping: detectMapping(ws),
    preview: Array.from({ length: Math.min(40, ws.rowCount) }, (_, i) => {
      const row = ws.getRow(i + 1); const out = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 30); c++) { const v = cellValue(row.getCell(c)); out.push(v && typeof v === 'object' ? v.error : v); }
      return out;
    }),
  }));
}));
app.post('/api/packages/:id/versions/import', upload.single('file'), wrap(async (req) => {
  const b = req.body;
  return importVersion(db, {
    packageId: id(req), versionCode: b.versionCode, versionName: b.versionName, decisionNo: b.decisionNo || null,
    decisionDate: b.decisionDate || null, status: b.status || 'nhap', buffer: req.file.buffer, fileName: fileName(req.file),
    sheet: b.sheet || undefined, mapping: b.mapping ? JSON.parse(b.mapping) : undefined, defaultContractor: b.defaultContractor || undefined,
  });
}));
app.post('/api/packages/:id/periods/import', upload.single('file'), wrap(async (req) => {
  const b = req.body;
  return importPeriodQty(db, {
    packageId: id(req), no: Number(b.no), date: b.date || null, versionId: Number(b.versionId),
    buffer: req.file.buffer, sheet: b.sheet || undefined, mapping: b.mapping ? JSON.parse(b.mapping) : undefined, contractorName: b.contractorName,
    createMissing: b.createMissing === undefined ? undefined : b.createMissing !== '0',
  });
}));
app.get('/api/packages/:id/profiles', wrap((req) => M.listProfiles(db, id(req))));
app.post('/api/packages/:id/profiles', wrap((req) => ({ id: M.saveProfile(db, { ...req.body, packageId: req.body.shared ? null : id(req) }) })));
app.delete('/api/profiles/:id', wrap((req) => { M.deleteProfile(db, id(req)); return { ok: true }; }));

// Đợt thanh toán
app.post('/api/packages/:id/periods', wrap((req) => ({ id: M.createPeriod(db, id(req), req.body) })));
app.put('/api/periods/:id', wrap((req) => { M.updatePeriod(db, id(req), req.body); return { ok: true }; }));
app.delete('/api/periods/:id', wrap((req) => { M.deletePeriod(db, id(req)); return { ok: true }; }));
app.put('/api/periods/:id/lines', wrap((req) => { M.setPeriodLine(db, id(req), req.body); return { ok: true }; }));
app.get('/api/periods/:id/deductions', wrap((req) => M.listDeductions(db, id(req), ctr(req))));
app.post('/api/periods/:id/deductions', wrap((req) => ({ id: M.addDeduction(db, id(req), req.body) })));
app.delete('/api/deductions/:id', wrap((req) => { M.deleteDeduction(db, id(req)); return { ok: true }; }));
app.get('/api/periods/:id/statement', wrap((req) => periodStatement(db, id(req), ctr(req))));
app.get('/api/periods/:id/03a.xlsx', wrap(async (req, res) => {
  const st = periodStatement(db, id(req), ctr(req));
  sendXlsx(res, await export03a(st), `03a_${st.pkg.code}_dot${st.period.no}${st.contractor ? '_' + st.contractor.name : ''}.xlsx`);
}));
app.get('/api/packages/:id/ledger', wrap((req) => periodLedger(db, id(req), ctr(req))));
app.get('/api/packages/:id/payments', wrap((req) => paymentSchedule(db, id(req), Number(req.query.contractor), req.query.upto)));
app.get('/api/packages/:id/payments.xlsx', wrap(async (req, res) => {
  const s = paymentSchedule(db, id(req), Number(req.query.contractor), req.query.upto);
  sendXlsx(res, await exportPayments(s), `Thanh_toan_${s.package.code}_${s.contractor.name}.xlsx`);
}));
app.get('/api/packages/:id/checks', wrap((req) => runChecks(db, id(req))));

// Nhật ký, sao lưu
app.get('/api/audit', wrap(() => M.auditLog(db)));
app.get('/api/backup', wrap(async (req, res) => {
  const tmp = path.join(os.tmpdir(), `qlda-${Date.now()}.db`);
  await db.backup(tmp);
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  res.download(tmp, `qlda-saoluu-${stamp}.db`, () => fs.rmSync(tmp, { force: true }));
}));

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, () => console.log(`QLDA đang chạy: http://localhost:${port}  (dữ liệu: ${dbFile})`));
}
