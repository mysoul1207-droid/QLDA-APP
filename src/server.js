import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { importVersion, loadWorkbook, detectMapping, cellValue } from './importer.js';
import { createPackage, getPackage, versionTable, compareVersions, importPeriodQty, periodStatement, periodLedger, runChecks } from './core.js';
import { export03a } from './export03a.js';

const here = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(here, '..', 'data'), { recursive: true });
const db = openDb(process.env.QLDA_DB ?? path.join(here, '..', 'data', 'qlda.db'));
const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
app.use(express.json());
app.use(express.static(path.join(here, '..', 'public')));

const wrap = (fn) => async (req, res) => {
  try { await fn(req, res); } catch (e) { console.error(e); res.status(400).json({ error: e.message }); }
};
const ctr = (req) => (req.query.contractor ? Number(req.query.contractor) : undefined);
const fileName = (f) => (f ? Buffer.from(f.originalname, 'latin1').toString('utf8') : undefined);

app.get('/api/packages', wrap((req, res) => res.json(db.prepare('SELECT * FROM packages ORDER BY id').all())));
app.post('/api/packages', wrap((req, res) => res.json({ id: createPackage(db, req.body) })));
app.get('/api/packages/:id', wrap((req, res) => res.json(getPackage(db, Number(req.params.id)))));

// Xem cấu trúc file trước khi nhập: danh sách sheet, dòng tiêu đề nhận được, 15 dòng đầu
app.post('/api/inspect', upload.single('file'), wrap(async (req, res) => {
  const wb = await loadWorkbook(req.file.buffer);
  res.json(wb.worksheets.map((ws) => ({
    name: ws.name, rows: ws.rowCount, mapping: detectMapping(ws),
    preview: Array.from({ length: Math.min(15, ws.rowCount) }, (_, i) => {
      const row = ws.getRow(i + 1); const out = [];
      for (let c = 1; c <= Math.min(ws.columnCount, 20); c++) { const v = cellValue(row.getCell(c)); out.push(v && typeof v === 'object' ? v.error : v); }
      return out;
    }),
  })));
}));

app.post('/api/packages/:id/versions/import', upload.single('file'), wrap(async (req, res) => {
  const b = req.body;
  const r = await importVersion(db, {
    packageId: Number(req.params.id), versionCode: b.versionCode, versionName: b.versionName, decisionNo: b.decisionNo || null,
    decisionDate: b.decisionDate || null, status: b.status || 'nhap', buffer: req.file.buffer, fileName: fileName(req.file),
    sheet: b.sheet || undefined, mapping: b.mapping ? JSON.parse(b.mapping) : undefined, defaultContractor: b.defaultContractor || undefined,
  });
  res.json(r);
}));

app.get('/api/versions/:id', wrap((req, res) => res.json(versionTable(db, Number(req.params.id), ctr(req)))));
app.get('/api/compare', wrap((req, res) => res.json(compareVersions(db, Number(req.query.a), Number(req.query.b), ctr(req)))));

app.post('/api/packages/:id/periods/import', upload.single('file'), wrap(async (req, res) => {
  const b = req.body;
  res.json(await importPeriodQty(db, {
    packageId: Number(req.params.id), no: Number(b.no), date: b.date || null, versionId: Number(b.versionId),
    buffer: req.file.buffer, sheet: b.sheet || undefined, mapping: b.mapping ? JSON.parse(b.mapping) : undefined, contractorName: b.contractorName,
  }));
}));

app.get('/api/periods/:id/statement', wrap((req, res) => res.json(periodStatement(db, Number(req.params.id), ctr(req)))));
app.get('/api/periods/:id/03a.xlsx', wrap(async (req, res) => {
  const st = periodStatement(db, Number(req.params.id), ctr(req));
  const buf = await export03a(st);
  const name = `03a_${st.pkg.code}_dot${st.period.no}${st.contractor ? '_' + st.contractor.name : ''}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(Buffer.from(buf));
}));
app.get('/api/packages/:id/ledger', wrap((req, res) => res.json(periodLedger(db, Number(req.params.id), ctr(req)))));
app.get('/api/packages/:id/checks', wrap((req, res) => res.json(runChecks(db, Number(req.params.id)))));

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => console.log(`QLDA đang chạy: http://localhost:${port}`));
