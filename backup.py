"""Create a consistent SQLite backup; keep resulting financial data access-restricted."""
import sqlite3,datetime,pathlib,os
root=pathlib.Path(__file__).resolve().parent
folder=pathlib.Path(os.environ.get('TTB_DATA_DIR',str(root/'private')))
source=folder/'ttb.sqlite3'
if not source.exists():raise SystemExit('Chưa có dữ liệu máy chủ để sao lưu.')
target=folder/'backups';target.mkdir(exist_ok=True)
try:target.chmod(0o700)
except OSError:pass
path=target/('ttb_'+datetime.datetime.now().strftime('%Y%m%d_%H%M%S')+'.sqlite3')
with sqlite3.connect(source) as src,sqlite3.connect(path) as dst:
 src.backup(dst)
 if dst.execute('pragma integrity_check').fetchone()[0]!='ok':raise SystemExit('Kiểm tra bản sao lưu thất bại.')
try:path.chmod(0o600)
except OSError:pass
print('Đã sao lưu và kiểm tra:',path.name)
