// Cơ sở dữ liệu SQLite cho bản mẫu. Thiết kế bảng giữ được khi chuyển sang PostgreSQL.
// Quy ước: khối lượng (qty) và đơn giá (price) lưu dạng chuỗi số thập phân để không sai số;
// thành tiền (amount) lưu số nguyên đồng.
import Database from 'better-sqlite3';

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

export function openDb(file = 'data/qlda.db') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

export function log(db, action, detail) {
  db.prepare('INSERT INTO audit_log (action, detail) VALUES (?, ?)').run(action, typeof detail === 'string' ? detail : JSON.stringify(detail));
}
