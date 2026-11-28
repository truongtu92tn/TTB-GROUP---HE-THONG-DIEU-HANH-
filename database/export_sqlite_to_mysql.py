"""Xuất toàn bộ dữ liệu từ private/ttb.sqlite3 sang SQL MySQL/MariaDB (UTF-8mb4)."""
import sqlite3, pathlib, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
SQLITE_PATH = ROOT / 'private' / 'ttb.sqlite3'
OUT_SQL = pathlib.Path(__file__).resolve().parent / 'seed_from_sqlite.sql'

def sql_str(v):
    if v is None:
        return 'NULL'
    s = str(v)
    s = s.replace('\\', '\\\\').replace("'", "\\'").replace('\r', '\\r').replace('\n', '\\n').replace('\0', '')
    return f"'{s}'"

def main():
    if not SQLITE_PATH.exists():
        print(f'Không tìm thấy {SQLITE_PATH}', file=sys.stderr)
        sys.exit(1)

    c = sqlite3.connect(SQLITE_PATH)
    c.row_factory = sqlite3.Row

    lines = [
        '-- TTB Điều hành — Dữ liệu migrate từ private/ttb.sqlite3',
        'SET NAMES utf8mb4;',
        'SET FOREIGN_KEY_CHECKS = 0;',
        'SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";',
        '',
    ]

    users = c.execute('SELECT id, name, role, dept, position, salt, pw, active, must_change FROM users ORDER BY id').fetchall()
    if users:
        lines.append('-- Users')
        for u in users:
            lines.append(
                'INSERT INTO users (id, name, role, dept, position, salt, pw, active, must_change) VALUES ('
                f"{sql_str(u['id'])}, {sql_str(u['name'])}, {sql_str(u['role'])}, {sql_str(u['dept'])}, "
                f"{sql_str(u['position'])}, {sql_str(u['salt'])}, {sql_str(u['pw'])}, "
                f"{int(u['active'] if u['active'] is not None else 1)}, {int(u['must_change'] if u['must_change'] is not None else 1)}"
                ') ON DUPLICATE KEY UPDATE name=VALUES(name), role=VALUES(role), dept=VALUES(dept), position=VALUES(position), salt=VALUES(salt), pw=VALUES(pw), active=VALUES(active), must_change=VALUES(must_change);'
            )
        lines.append('')

    records = c.execute('SELECT id, kind, payload, rev, updated FROM records ORDER BY kind, id').fetchall()
    if records:
        lines.append('-- Records')
        for r in records:
            lines.append(
                'INSERT INTO records (id, kind, payload, rev, updated) VALUES ('
                f"{sql_str(r['id'])}, {sql_str(r['kind'])}, {sql_str(r['payload'])}, "
                f"{int(r['rev'] or 1)}, {sql_str(r['updated'])}"
                ') ON DUPLICATE KEY UPDATE payload=VALUES(payload), rev=VALUES(rev), updated=VALUES(updated);'
            )
        lines.append('')

    audits = c.execute('SELECT seq, at, actor, action, kind, rid, before_json, after_json FROM audit ORDER BY seq').fetchall()
    if audits:
        lines.append('-- Audit (giữ nguyên seq lịch sử)')
        for a in audits:
            lines.append(
                'INSERT IGNORE INTO audit (seq, at, actor, action, kind, rid, before_json, after_json) VALUES ('
                f"{int(a['seq'])}, {sql_str(a['at'])}, {sql_str(a['actor'])}, {sql_str(a['action'])}, "
                f"{sql_str(a['kind'])}, {sql_str(a['rid'])}, {sql_str(a['before_json'])}, {sql_str(a['after_json'])});"
            )
        lines.append('')

    lines.append('SET FOREIGN_KEY_CHECKS = 1;')
    OUT_SQL.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    print(f'OK: exported {len(users)} users, {len(records)} records, {len(audits)} audit entries -> {OUT_SQL.name}')

if __name__ == '__main__':
    main()
