// Cơ sở dữ liệu SQLite cho bản mẫu. Thiết kế bảng giữ được khi chuyển sang PostgreSQL.
// Quy ước: khối lượng (qty) và đơn giá (price) lưu dạng chuỗi số thập phân để không sai số;
// thành tiền (amount) lưu số nguyên đồng.
import { createRequire } from 'node:module';

// Dùng SQLite có sẵn trong Node.js (node:sqlite), không cần cài thư viện biên dịch.
// Ẩn cảnh báo "experimental" của node:sqlite để màn hình gọn.
const origEmit = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  const msg = typeof w === 'string' ? w : w?.message;
  if (/SQLite is an experimental feature/.test(msg ?? '')) return;
  return origEmit.call(this, w, ...rest);
};
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

// Lớp bọc nhỏ giữ cách gọi quen thuộc: prepare, exec, pragma, transaction, backup
class Db {
  constructor(file) { this.raw = new DatabaseSync(file); this.depth = 0; }
  prepare(sql) { return this.raw.prepare(sql); }
  exec(sql) { this.raw.exec(sql); }
  pragma(s) { this.raw.exec('PRAGMA ' + s); }
  transaction(fn) {
    return (...args) => {
      const d = ++this.depth;
      const sp = 'sp' + d;
      this.raw.exec(d === 1 ? 'BEGIN' : 'SAVEPOINT ' + sp);
      try {
        const r = fn(...args);
        this.raw.exec(d === 1 ? 'COMMIT' : 'RELEASE ' + sp);
        return r;
      } catch (e) {
        this.raw.exec(d === 1 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw e;
      } finally { this.depth--; }
    };
  }
  // Sao lưu nhất quán ra một file mới
  async backup(path) { this.raw.prepare('VACUUM INTO ?').run(path); }
  close() { this.raw.close(); }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS packages (
  id INTEGER PRIMARY KEY,
  project_name TEXT NOT NULL,
  project_code TEXT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  contract_no TEXT,
  owner TEXT,              -- Bên giao thầu
  savings_rate TEXT NOT NULL DEFAULT '0'  -- tỷ lệ tiết kiệm, ví dụ '0.05'
);

CREATE TABLE IF NOT EXISTS contractors (
  id INTEGER PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('chinh','phu')),
  scope TEXT,              -- ví dụ 'Km95+200 - Km101+500'
  UNIQUE (package_id, name)
);

-- Hạng mục và công việc dạng cây. Dòng lá (is_leaf=1) là công việc có khối lượng.
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES items(id) ON DELETE CASCADE,
  key TEXT NOT NULL,       -- khóa nhận diện ổn định giữa các phiên bản (đường dẫn STT + mã hiệu + tên)
  stt TEXT,
  code TEXT,               -- mã hiệu
  name TEXT NOT NULL,
  unit TEXT,
  is_leaf INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (package_id, key)
);

-- Phiên bản khối lượng: BVTC duyệt, ĐC1, ĐC2...
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  decision_no TEXT,
  decision_date TEXT,
  status TEXT NOT NULL DEFAULT 'nhap' CHECK (status IN ('nhap','trinh','duyet')),
  source_file TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (package_id, code)
);

CREATE TABLE IF NOT EXISTS version_lines (
  version_id INTEGER NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  qty TEXT NOT NULL,
  price TEXT NOT NULL,
  amount INTEGER NOT NULL,
  source_amount INTEGER,   -- thành tiền ghi trong file gốc (để đối chiếu)
  source_row INTEGER,
  PRIMARY KEY (version_id, item_id, contractor_id)
);

-- Đợt thanh toán
CREATE TABLE IF NOT EXISTS periods (
  id INTEGER PRIMARY KEY,
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  no INTEGER NOT NULL,
  date TEXT,
  version_id INTEGER NOT NULL REFERENCES versions(id),  -- phiên bản KL áp dụng cho đợt
  note TEXT,
  UNIQUE (package_id, no)
);

CREATE TABLE IF NOT EXISTS period_lines (
  period_id INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  qty TEXT NOT NULL,       -- khối lượng thực hiện kỳ này
  PRIMARY KEY (period_id, item_id, contractor_id)
);

-- Nhật ký thay đổi
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  action TEXT NOT NULL,
  detail TEXT
);
`;

const SCHEMA_2 = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT,
  owner TEXT,              -- chủ đầu tư
  location TEXT,
  note TEXT
);

-- Mẫu ánh xạ cột đã lưu, để nhập lại file cùng cấu trúc
-- Khoản giảm trừ của từng đợt cho một nhà thầu (ví dụ giảm trừ 2% thuế GTGT theo nghị định).
-- Nhập số tiền cố định (amount), hoặc tỷ lệ (rate_pct): số tiền = (giá trị sau tiết kiệm của đợt − base_exclude) / (1 + vat_pct%) × rate_pct%.
CREATE TABLE IF NOT EXISTS period_deductions (
  id INTEGER PRIMARY KEY,
  period_id INTEGER NOT NULL REFERENCES periods(id) ON DELETE CASCADE,
  contractor_id INTEGER NOT NULL REFERENCES contractors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount INTEGER,
  rate_pct TEXT,
  vat_pct TEXT NOT NULL DEFAULT '10',
  base_exclude INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS import_profiles (
  id INTEGER PRIMARY KEY,
  package_id INTEGER REFERENCES packages(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('phien_ban','dot')),
  name TEXT NOT NULL,
  sheet TEXT,
  mapping TEXT NOT NULL
);
`;

// Cột thêm sau phiên bản đầu; thêm vào CSDL cũ nếu thiếu
const COLUMNS = {
  packages: [['project_id', 'INTEGER REFERENCES projects(id)']],
  contractors: [
    ['contract_no', 'TEXT'], ['contract_date', 'TEXT'],
    ['parent_id', 'INTEGER REFERENCES contractors(id)'], // thầu phụ của nhà thầu nào
    ['contract_value', 'INTEGER'],        // giá trị HĐ (đồng); trống thì lấy tổng phiên bản áp dụng
    ['advance', 'INTEGER NOT NULL DEFAULT 0'],          // tạm ứng
    ['recover_start_pct', "TEXT NOT NULL DEFAULT '0'"], // bắt đầu thu hồi khi giá trị lũy kế đạt % HĐ
    ['recover_end_pct', "TEXT NOT NULL DEFAULT '80'"],  // thu hồi hết khi đạt % HĐ
    ['retention_pct', "TEXT NOT NULL DEFAULT '0'"],     // giữ lại mỗi lần thanh toán (%)
    ['savings_pct', 'TEXT'],                            // tiết kiệm (%); trống thì theo gói thầu
    ['round_unit', 'INTEGER NOT NULL DEFAULT 1'],       // làm tròn giá trị mỗi đợt: 1 = đồng, 1000 = nghìn đồng
  ],
  periods: [['status', "TEXT NOT NULL DEFAULT 'nhap'"], ['approved_at', 'TEXT']],
  // Đơn giá và thành tiền theo hồ sơ thanh toán (nếu file đợt có cột đơn giá); trống thì lấy theo phiên bản
  period_lines: [['price', 'TEXT'], ['amount', 'INTEGER']],
};

function migrate(db) {
  db.exec(SCHEMA_2);
  for (const [table, cols] of Object.entries(COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [name, type] of cols) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
  // Gói thầu cũ chưa gắn dự án: tạo dự án theo tên
  for (const p of db.prepare('SELECT id, project_name, project_code, owner FROM packages WHERE project_id IS NULL').all()) {
    let pr = db.prepare('SELECT id FROM projects WHERE name = ?').get(p.project_name);
    if (!pr) pr = { id: db.prepare('INSERT INTO projects (name, code, owner) VALUES (?,?,?)').run(p.project_name, p.project_code, p.owner).lastInsertRowid };
    db.prepare('UPDATE packages SET project_id = ? WHERE id = ?').run(pr.id, p.id);
  }
}

export function openDb(file = 'data/qlda.db') {
  const db = new Db(file);
  if (file !== ':memory:') db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

export function log(db, action, detail) {
  db.prepare('INSERT INTO audit_log (action, detail) VALUES (?, ?)').run(action, typeof detail === 'string' ? detail : JSON.stringify(detail));
}
