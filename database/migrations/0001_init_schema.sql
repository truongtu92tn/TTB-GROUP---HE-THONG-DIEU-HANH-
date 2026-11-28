-- TTB Điều hành và Dòng tiền — MySQL / MariaDB Schema (0001_init_schema.sql)
-- Tương thích MySQL 8.0+ và MariaDB 10.4+ (Hostinger Shared/VPS & XAMPP local)

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL,
  dept VARCHAR(255) NOT NULL DEFAULT '',
  position VARCHAR(255) NOT NULL DEFAULT '',
  salt VARCHAR(64) NOT NULL,
  pw VARCHAR(128) NOT NULL,
  active TINYINT(1) NOT NULL DEFAULT 1,
  must_change TINYINT(1) NOT NULL DEFAULT 1,
  INDEX idx_users_role (role),
  INDEX idx_users_active (active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  token VARCHAR(128) NOT NULL PRIMARY KEY,
  uid VARCHAR(64) NOT NULL,
  csrf VARCHAR(128) NOT NULL,
  expires DOUBLE NOT NULL,
  INDEX idx_sessions_uid (uid),
  INDEX idx_sessions_expires (expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS records (
  id VARCHAR(64) NOT NULL PRIMARY KEY,
  kind VARCHAR(32) NOT NULL,
  payload LONGTEXT NOT NULL,
  rev INT NOT NULL DEFAULT 1,
  updated VARCHAR(64) NOT NULL,
  INDEX idx_records_kind_updated (kind, updated)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit (
  seq BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  at VARCHAR(64) NOT NULL,
  actor VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  kind VARCHAR(32) NOT NULL,
  rid VARCHAR(64) NOT NULL,
  before_json LONGTEXT NULL,
  after_json LONGTEXT NULL,
  INDEX idx_audit_kind_rid (kind, rid),
  INDEX idx_audit_at (at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS attempts (
  ip VARCHAR(64) NOT NULL PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  start DOUBLE NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS no_audit_update;
CREATE TRIGGER no_audit_update BEFORE UPDATE ON audit
FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'append only';

DROP TRIGGER IF EXISTS no_audit_delete;
CREATE TRIGGER no_audit_delete BEFORE DELETE ON audit
FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'append only';
