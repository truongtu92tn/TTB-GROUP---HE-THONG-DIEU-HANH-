#!/usr/bin/env python3
"""TTB pilot server. Python 3.10+, standard library only. HTTPS proxy required beyond localhost."""
import json, sqlite3, secrets, hashlib, hmac, os, time, pathlib, datetime, threading, base64, io, zipfile, html, unicodedata, re
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from http.cookies import SimpleCookie
ROOT=pathlib.Path(__file__).resolve().parent
DATA=pathlib.Path(os.environ.get('TTB_DATA_DIR',str(ROOT/'private')));DATA.mkdir(parents=True,exist_ok=True)
try:DATA.chmod(0o700)
except OSError:pass
DB=DATA/'ttb.sqlite3'; LOCK=threading.RLock()
ROLES={'admin','cthdcv','chair','ceo','deputy','head','staff','accountant','accountant_view','finance','coordinator'}
KINDS={'tasks','handoffs','decisions','finance','personnel'}
MANAGERS={'chair','ceo','deputy'}; CASH={'chair','ceo','accountant','accountant_view','finance','cthdcv'}
DEPT_PREFIXES={'Lãnh đạo':'LD','Ban Tài chính Đầu tư':'TCDT','Ban Kế toán':'KT','Ban Kinh doanh':'KD','Kinh doanh':'KD','Ban QLDA':'QLDA','Điều hành dự án Bắc Ninh':'QLDA','Điều hành dự án Bình Minh Phát':'QLDA','Pháp lý':'PC','Hành chính':'HCNS','Hành chính Nhân sự':'HCNS','Đơn vị tư vấn':'DVTV'}
def task_prefix(dept):
 d=str(dept or '').strip()
 if d in DEPT_PREFIXES:return DEPT_PREFIXES[d]
 if 'Tài chính' in d:return 'TCDT'
 if 'Kế toán' in d:return 'KT'
 if 'Kinh doanh' in d:return 'KD'
 if 'QLDA' in d or 'dự án' in d:return 'QLDA'
 if 'Pháp lý' in d or 'Pháp chế' in d:return 'PC'
 if 'Hành chính' in d or 'Văn phòng' in d:return 'HCNS'
 if 'tư vấn' in d.lower():return 'DVTV'
 return 'LD'
def next_task_code(c,dept):
 prefix=task_prefix(dept); highest=0
 for row in c.execute("select payload from records where kind='tasks'"):
  try:
   code=str(json.loads(row[0]).get('task_code') or '')
   if code.startswith(prefix+'-') and code[len(prefix)+1:].isdigit():highest=max(highest,int(code[len(prefix)+1:]))
  except (ValueError,TypeError):pass
 return f'{prefix}-{highest+1:03d}'
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def db():
 c=sqlite3.connect(DB);c.row_factory=sqlite3.Row;return c
def digest(p,s):return hashlib.pbkdf2_hmac('sha256',p.encode(),s.encode(),310000).hex()
def audit(c,who,action,kind,rid,before,after):
 c.execute('insert into audit(at,actor,action,kind,rid,before_json,after_json) values(?,?,?,?,?,?,?)',(now(),who,action,kind,rid,json.dumps(before,ensure_ascii=False),json.dumps(after,ensure_ascii=False)))
def init():
 with db() as c:
  c.executescript('''PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,role TEXT,dept TEXT,position TEXT DEFAULT '',salt TEXT,pw TEXT,active INTEGER DEFAULT 1,must_change INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,uid TEXT,csrf TEXT,expires REAL);
CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT,payload TEXT,rev INTEGER DEFAULT 1,updated TEXT);
CREATE TABLE IF NOT EXISTS audit(seq INTEGER PRIMARY KEY AUTOINCREMENT,at TEXT,actor TEXT,action TEXT,kind TEXT,rid TEXT,before_json TEXT,after_json TEXT);
CREATE TABLE IF NOT EXISTS attempts(ip TEXT PRIMARY KEY,count INTEGER,start REAL);
CREATE TRIGGER IF NOT EXISTS no_audit_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT,'append only'); END;
CREATE TRIGGER IF NOT EXISTS no_audit_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT,'append only'); END;''')
  user_cols={row['name'] for row in c.execute('pragma table_info(users)')}
  if 'position' not in user_cols:c.execute("alter table users add column position TEXT DEFAULT ''")
  if c.execute('select count(*) from users').fetchone()[0]==0:
   credentials=[]
   for uid,name,role in [('quan_tri','Quản trị hệ thống','admin'),('chu_tich','Chủ tịch HĐQT','chair')]:
    password=secrets.token_urlsafe(15);salt=secrets.token_hex(16)
    c.execute('insert into users(id,name,role,dept,salt,pw) values(?,?,?,?,?,?)',(uid,name,role,'Lãnh đạo',salt,digest(password,salt)))
    credentials.append(f'{uid}: {password}')
   f=DATA/'TAI_KHOAN_KHOI_TAO.txt';f.write_text('Đổi mật khẩu ngay sau đăng nhập. Bàn giao riêng từng người.\n'+'\n'.join(credentials),encoding='utf-8');f.chmod(0o600)
   seed=json.loads((ROOT/'seed.json').read_text(encoding='utf-8'))
   for kind in KINDS:
    for r in seed.get(kind,[]):c.execute('insert into records(id,kind,payload,updated) values(?,?,?,?)',(r['id'],kind,json.dumps(r,ensure_ascii=False),now()))
   audit(c,'system','initialize','system','seed',None,{'source':'Phân công ngày 12/11 và quy định triển khai 13/11; chưa nhập tiền thực tế'})
 print('TTB đã sẵn sàng. Tài khoản lần đầu nằm tại thư mục private/TAI_KHOAN_KHOI_TAO.txt; không gửi file này vào nhóm chung.')
def normalize_dept(value):
 # So sánh phòng/ban không phụ thuộc dấu tiếng Việt, kiểu gạch nối,
 # dấu câu hoặc khoảng trắng (VD: 'Tài chính – Đầu tư' và 'Tài chính Đầu tư').
 value=str(value or '').strip().casefold().replace('đ','d')
 value=unicodedata.normalize('NFKD',value)
 value=''.join(ch for ch in value if not unicodedata.combining(ch))
 value=re.sub(r'[^a-z0-9]+','',value)
 aliases={
  'tcdt':'bantaichinhdautu','bantaichinhdautu':'bantaichinhdautu',
  'kt':'banketoan','banketoan':'banketoan',
  'kd':'bankinhdoanh','bankinhdoanh':'bankinhdoanh',
  'qlda':'banqlda','banqlda':'banqlda',
  'hcns':'hanhchinhnhansu','hanhchinhnhansu':'hanhchinhnhansu',
  'pc':'phaply','phaply':'phaply',
  'dvtv':'donvituvan','donvituvan':'donvituvan'
 }
 return aliases.get(value,value)
def visible(u,k,r):
 role=u['role']
 if role=='admin':return k in {'tasks','personnel'}
 if role=='cthdcv':return True
 if k=='finance':return role in CASH
 if role in MANAGERS or role in {'coordinator','cthdcv'}:return True
 if k=='tasks' and is_global_task_manager_person(u):return True
 if k=='personnel':return normalize_dept(r.get('dept'))==normalize_dept(u.get('dept')) or role in {'accountant','finance'}
 # Trưởng ban/Phó ban được xem toàn bộ công việc thuộc ban mình,
 # độc lập với việc họ có tham gia trực tiếp hay không.
 is_dept_supervisor=is_dept_supervisor_person(u)
 same_dept=normalize_dept(r.get('dept'))==normalize_dept(u.get('dept')) and bool(normalize_dept(u.get('dept')))
 if k=='tasks' and is_dept_supervisor and same_dept:return True
 return u['id'] in [r.get('owner'),r.get('executor'),r.get('reviewer'),r.get('accepted_by'),r.get('receiver'),r.get('sender'),r.get('approver'),r.get('assigned_by')] or (k=='handoffs' and any(x.get('receiver')==u['id'] for x in (r.get('participants') or [])))
def authorize(u,k,r,old):
 role=u['role'];uid=u['id']
 if role=='cthdcv':raise ValueError('CTHĐCV chỉ có quyền xem và giám sát; không được tạo, sửa, duyệt hoặc xác nhận dữ liệu.')
 if role=='admin':
  if k in {'tasks','personnel'}:return r
  raise ValueError('Tài khoản kỹ thuật không phê duyệt nghiệp vụ.')
 if old and not visible(u,k,old):raise ValueError('Không có quyền với bản ghi này.')
 if k=='finance':
  if role not in CASH:raise ValueError('Không có quyền xem tài chính.')
  if (r.get('status') in {'verified','received','paid'} or old and old.get('status') in {'verified','received','paid'}) and role!='accountant':
   if not old or any(r.get(x)!=old.get(x) for x in ['status','amount','type','entity','date','evidence']):raise ValueError('Chỉ Kế toán được xác nhận tiền thực tế và số dư.')
 elif k=='personnel':
  if role not in MANAGERS|{'coordinator'}:raise ValueError('Chỉ đầu mối nhân sự hoặc lãnh đạo được sửa danh mục.')
 elif k=='tasks':
  # Người giao việc được truy xuất từ bản ghi và nhật ký bởi /api/save.
  is_assigner=bool(old and uid==old.get('assigned_by'))
  is_owner=bool(old and uid==old.get('owner'))
  is_executor=bool(old and uid==old.get('executor'))
  is_reviewer=bool(old and uid==old.get('reviewer'))
  is_exec_reviewer=is_global_task_manager_person(u)
  is_global_manager=role in MANAGERS|{'coordinator'} or is_global_task_manager_person(u)
  same_dept=bool(normalize_dept(u.get('dept')) and normalize_dept(u.get('dept'))==normalize_dept((old or r).get('dept')))
  is_dept_supervisor=is_dept_supervisor_person(u) and same_dept
  if not old:
   if not is_global_manager and not is_task_manager_person(u) and uid not in {r.get('owner'),r.get('assigned_by')}:
    raise ValueError('Chỉ người từ cấp Phó ban trở lên mới được tạo và giao công việc.')
  elif not (is_global_manager or is_dept_supervisor or is_assigner or is_owner or is_executor or is_reviewer or is_exec_reviewer):
   raise ValueError('Bạn không có quyền cập nhật công việc này.')

  # Trưởng/Phó ban được điều hành Vùng 2 của toàn bộ công việc trong ban.
  # Vùng 1 chỉ do người giao việc/người phụ trách sửa; lãnh đạo cấp công ty
  # và đầu mối điều phối có quyền quản trị toàn bộ vùng.
  is_execution_editor=bool(is_owner or is_executor or is_dept_supervisor)
  is_acceptance_editor=bool(is_reviewer or is_exec_reviewer)
  if old and not is_global_manager:
   zone1_fields={'title','owner','executor','reviewer','priority','due','expected','finance_link','period','dept'}
   zone2_fields={'status','result','evidence','timeline','related_depts'}
   zone3_fields={'completion','timing','quality','work_score','accepted_by','accepted_at','review_note'}
   allowed_fields=set()
   if is_assigner or is_owner:allowed_fields |= zone1_fields
   if is_execution_editor:allowed_fields |= zone2_fields
   if is_acceptance_editor:allowed_fields |= zone3_fields | {'status'}
   allowed_fields -= {'task_code','assigned_by','id'}
   for protected_key in set(old)|set(r):
    if protected_key not in allowed_fields:
     if protected_key in old:r[protected_key]=old[protected_key]
     else:r.pop(protected_key,None)
  if (is_executor or is_owner) and not is_global_manager and r.get('status')=='accepted':
   raise ValueError('Người phụ trách/người thực hiện không được tự xác nhận nghiệm thu.')

  # Timeline tối đa 5 bước; máy chủ tự đóng dấu người và thời điểm hoàn thành.
  if 'timeline' in r:
   incoming=r.get('timeline') or []
   if not isinstance(incoming,list) or len(incoming)>5:raise ValueError('Timeline chỉ được có tối đa 5 bước.')
   previous=(old or {}).get('timeline') or []
   clean=[]
   for idx,step in enumerate(incoming):
    if not isinstance(step,dict):raise ValueError('Dữ liệu Timeline không hợp lệ.')
    title=str(step.get('title') or '').strip()
    due=str(step.get('due') or '').strip()
    if not title and not due and not step.get('completed'):
     if any(str(x.get('title') or '').strip() or str(x.get('due') or '').strip() or x.get('completed') for x in incoming[idx+1:] if isinstance(x,dict)):
      raise ValueError(f'Không được bỏ trống B{idx+1} khi đã khai báo bước phía sau.')
     continue
    if not title or not due:raise ValueError(f'Bước B{idx+1} cần có tên bước và ngày hoàn thành dự kiến.')
    datetime.date.fromisoformat(due)
    was=previous[idx] if idx<len(previous) else {}
    requested_done=bool(step.get('completed'))
    if was.get('completed') and not requested_done:raise ValueError(f'Bước B{idx+1} đã hoàn thành, không được bỏ xác nhận.')
    if was.get('completed') and (title!=was.get('title') or due!=was.get('due')):
     raise ValueError(f'Bước B{idx+1} đã hoàn thành, không được sửa nội dung hoặc ngày.')
    item={'title':title,'due':due,'completed':bool(was.get('completed'))}
    if requested_done and not was.get('completed'):
     if not (is_executor or is_owner):
      raise ValueError('Chỉ người phụ trách hoặc người thực hiện được xác nhận hoàn thành bước Timeline.')
     item.update({'completed':True,'completed_by':uid,'completed_at':now()})
    elif was.get('completed'):
     item.update({'completed_by':was.get('completed_by',''),'completed_at':was.get('completed_at','')})
    clean.append(item)
   r['timeline']=clean

  if r.get('status')=='submitted' and (not old or old.get('status')!='submitted'):
   if not str(r.get('result') or '').strip():raise ValueError('Cần cập nhật kết quả thực tế trước khi gửi nghiệm thu.')
  if r.get('status')=='accepted' and (not old or old.get('status')!='accepted'):
   if not (is_reviewer or is_exec_reviewer):
    raise ValueError('Chỉ Người nghiệm thu được giao, Chủ tịch, CEO hoặc PTGĐ mới được xác nhận nghiệm thu.')
   if not str(r.get('result') or '').strip():raise ValueError('Nghiệm thu cần có kết quả thực tế.')
   if r.get('timing') in (None,'') or r.get('quality') in (None,''):raise ValueError('Nghiệm thu cần điểm tiến độ và chất lượng (0–100).')
   if any(float(r.get(x))<0 or float(r.get(x))>100 for x in ('timing','quality')):raise ValueError('Điểm tiến độ và chất lượng phải nằm trong khoảng 0–100.')
   r['accepted_by']=uid;r['accepted_at']=now()
   r['work_score']=round((float(r['timing'])+float(r['quality']))/2,1)
  elif old and old.get('status')=='accepted' and r.get('status')!='accepted':
   if not (is_reviewer or is_exec_reviewer or is_global_manager):
    raise ValueError('Chỉ người nghiệm thu hoặc lãnh đạo cấp công ty mới được mở lại kết quả đã nghiệm thu.')
   r['accepted_by']='';r['accepted_at']='';r['work_score']=''
  elif r.get('status')=='accepted' and old and old.get('status')=='accepted':
   if r.get('timing') not in (None,'') and r.get('quality') not in (None,''):
    r['work_score']=round((float(r['timing'])+float(r['quality']))/2,1)
 elif k=='handoffs':
  participants=r.get('participants') or []
  previous=(old or {}).get('participants') or ([{'dept':old.get('dept',''),'receiver':old.get('receiver'),'status':'received' if old.get('status')=='received' else 'sent','response':old.get('response',''),'evidence':old.get('evidence','')}] if old and old.get('receiver') else [])
  is_sender=uid==(old or {}).get('sender') if old else uid==r.get('sender')
  mine=[x for x in previous if x.get('receiver')==uid]
  if not old:
   if role not in MANAGERS|{'head','coordinator'} and r.get('sender')!=uid:raise ValueError('Người gửi phải là tài khoản hiện tại.')
   if not r.get('sender'):r['sender']=uid
   if r.get('sender')!=uid and role not in MANAGERS|{'head','coordinator'}:raise ValueError('Không được giả mạo người gửi.')
   if r.get('status')=='closed':raise ValueError('Không thể đóng yêu cầu ngay khi vừa tạo.')
  elif is_sender:
   if old.get('status')=='closed':
    raise ValueError('Yêu cầu đã đóng và được lưu trong Lịch sử đã đóng; không thể chỉnh sửa.')
   if r.get('sender')!=old.get('sender'):raise ValueError('Không được thay đổi người gửi.')
   # Người gửi được bổ sung/chỉnh danh sách ban trong quá trình xử lý.
   # Không cho xóa/đổi người nhận đã có phản hồi hoặc đã bắt đầu thực hiện.
   incoming_receivers={x.get('receiver') for x in participants if x.get('receiver')}
   for old_part in previous:
    receiver=old_part.get('receiver')
    progressed=old_part.get('status') not in {'sent',''} or bool(old_part.get('response') or old_part.get('evidence'))
    if progressed and receiver not in incoming_receivers:
     raise ValueError('Không thể xóa hoặc đổi ban đã tiếp nhận/đang xử lý/đã phản hồi.')
   if r.get('status')=='closed':
    if uid!=old.get('sender'):raise ValueError('Chỉ người đề nghị phối hợp (người gửi) mới được đóng yêu cầu.')
    # Người đề nghị được chủ động đóng ở bất kỳ thời điểm nào.
    r['closed_by']=uid;r['closed_at']=now()
   else:
    # Người gửi được sửa nội dung yêu cầu và danh sách ban, nhưng không được sửa phản hồi thay ban.
    for part in participants:
     old_part=next((x for x in previous if x.get('receiver') and x.get('receiver')==part.get('receiver')),None)
     if old_part:
      for key in ('status','response','evidence','received_at','responded_at','responded_by'):
       part[key]=old_part.get(key,'')
  elif mine:
   if r.get('status')=='closed' or (old or {}).get('status')=='closed':raise ValueError('Yêu cầu đã đóng, không thể cập nhật.')
   for key in ('title','sender','task_id','due','request','dept','receiver','response','evidence'):
    if r.get(key)!=old.get(key):raise ValueError('Người nhận không được sửa nội dung yêu cầu chung.')
   if len(participants)!=len(previous):raise ValueError('Không được thay đổi danh sách ban phối hợp.')
   for idx,old_part in enumerate(previous):
    new_part=participants[idx]
    if new_part.get('receiver')!=old_part.get('receiver') or new_part.get('dept')!=old_part.get('dept'):
     raise ValueError('Không được thay đổi ban hoặc người nhận.')
    if old_part.get('receiver')==uid:
     if new_part.get('status') not in {'received','missing','doing','submitted'}:raise ValueError('Trạng thái phản hồi không hợp lệ.')
     if new_part.get('status') in {'missing','doing','submitted'} and not str(new_part.get('response') or '').strip():raise ValueError('Cần nhập phản hồi hoặc kết quả trước khi cập nhật trạng thái.')
     if old_part.get('status')=='submitted' and new_part.get('status')!='submitted':raise ValueError('Kết quả đã gửi, đề nghị người gửi yêu cầu làm lại nếu cần.')
     if new_part.get('status') in {'received','doing','submitted'} and not old_part.get('received_at'):
      new_part['received_at']=now()
     if new_part.get('status')!=old_part.get('status') or new_part.get('response')!=old_part.get('response') or new_part.get('evidence')!=old_part.get('evidence'):
      new_part['responded_at']=now();new_part['responded_by']=uid
    else:
     for key in ('status','response','evidence','received_at','responded_at','responded_by'):
      new_part[key]=old_part.get(key,'')
   if participants and all(x.get('status')=='submitted' for x in participants):r['status']='waiting_close'
   elif any(x.get('status') in {'received','missing','doing','submitted'} for x in participants):r['status']='doing'
   else:r['status']='sent'
  else:
   raise ValueError('Chỉ người gửi hoặc người nhận được phân công mới được cập nhật yêu cầu này.')
 elif k=='decisions':
  if old and old.get('status') in {'approved','rejected','closed'} and role not in MANAGERS:raise ValueError('Không tự sửa quyết định đã được chốt; trình lãnh đạo thay đổi.')
  if r.get('status') in {'approved','rejected'}:
   if role not in MANAGERS|{'head'} or (uid!=r.get('approver') and role!='chair'):raise ValueError('Chỉ lãnh đạo có thẩm quyền được duyệt.')
   r['decided_by']=uid;r['decided_at']=now()
  if old and role not in MANAGERS|{'coordinator'}:
   for key in ['title','approver','owner','due','proposal','dept']:
    if r.get(key)!=old.get(key):raise ValueError('Không tự đổi đề nghị đã trình.')
  if r.get('status')=='closed':
   if role not in MANAGERS or not r.get('evidence'):raise ValueError('Lãnh đạo xác nhận đóng quyết định sau khi có bằng chứng thực hiện.')
 return r
STATES={'tasks':{'pending','doing','blocked','submitted','accepted'},'handoffs':{'draft','sent','doing','waiting_close','closed'},'decisions':{'pending','approved','rejected','closed'},'finance':{'pending','uncertain','verified','received','paid'}}
def validate(k,r,c):
 if not isinstance(r,dict):raise ValueError('Dữ liệu không hợp lệ.')
 if k not in {'tasks','handoffs'} and not str(r.get('title') or r.get('name') or '').strip():raise ValueError('Cần nhập tên hoặc nội dung.')
 if k=='tasks' and not str(r.get('title') or '').strip():r['title']='Bản nháp chưa đặt tên'
 if len(json.dumps(r,ensure_ascii=False))>60000:raise ValueError('Bản ghi quá dài.')
 if k in STATES and r.get('status') not in STATES[k]:raise ValueError('Trạng thái không hợp lệ.')
 for key in ['owner','executor','reviewer','receiver','sender','approver']:
  if not r.get(key):continue
  if k=='tasks' and key in {'owner','executor'}:
   ok=c.execute('select 1 from users where id=? and active=1',(r[key],)).fetchone() or c.execute("select 1 from records where kind='personnel' and id=?",(r[key],)).fetchone()
  else:ok=c.execute('select 1 from users where id=? and active=1',(r[key],)).fetchone()
  if not ok:raise ValueError('Người phụ trách phải là tài khoản hoạt động hoặc thuộc danh sách nhân sự được phép.')
 if k=='handoffs':
  participants=r.get('participants') or []
  if not isinstance(participants,list) or len(participants)>3:raise ValueError('Yêu cầu phối hợp tối đa 03 ban phối hợp.')
  is_draft=r.get('status')=='draft'
  if not is_draft and (not str(r.get('request') or '').strip() or not r.get('due') or not any(x.get('dept') and x.get('receiver') for x in participants if isinstance(x,dict))):
   raise ValueError('Yêu cầu đã gửi cần giữ nội dung, hạn phản hồi và ít nhất một ban có người nhận đầy đủ.')
  seen_depts=set();seen_users=set()
  for part in participants:
   if not isinstance(part,dict):raise ValueError('Thông tin ban phối hợp không hợp lệ.')
   dept=str(part.get('dept') or '').strip();receiver=str(part.get('receiver') or '').strip()
   # Cho phép thêm dần ban phối hợp trong khi yêu cầu đang xử lý; chỉ các ban có đủ đơn vị và người nhận mới được chuyển giao thực tế.
   if dept and dept in seen_depts:raise ValueError('Mỗi ban chỉ được chọn một lần trong cùng yêu cầu.')
   if receiver and receiver in seen_users:raise ValueError('Không chọn trùng người nhận.')
   if dept:seen_depts.add(dept)
   if receiver:
    seen_users.add(receiver)
    person=c.execute('select dept from users where id=? and active=1',(receiver,)).fetchone()
    if not person:raise ValueError('Người nhận phải là tài khoản đang hoạt động.')
    if dept and person['dept']!=dept:raise ValueError('Người nhận phải thuộc đúng ban phối hợp đã chọn.')
   if part.get('status','sent') not in {'sent','received','missing','doing','submitted','redo'}:raise ValueError('Trạng thái ban phối hợp không hợp lệ.')
 if k in {'tasks','decisions','handoffs'}:
  if r.get('due'):datetime.datetime.fromisoformat(r['due'])
  if r.get('execution_due'):datetime.datetime.fromisoformat(r['execution_due'])
 if k=='tasks':
  timeline=r.get('timeline',[])
  if not isinstance(timeline,list) or len(timeline)>5:raise ValueError('Timeline chỉ được có tối đa 5 bước.')
  for idx,step in enumerate(timeline):
   if not isinstance(step,dict):raise ValueError('Dữ liệu Timeline không hợp lệ.')
   if not str(step.get('title') or '').strip() and not step.get('due') and not step.get('completed'):
    raise ValueError(f'Không được bỏ trống B{idx+1} khi đã khai báo bước phía sau.')
   if not str(step.get('title') or '').strip() or not step.get('due'):
    raise ValueError(f'Bước B{idx+1} cần có tên bước và ngày hoàn thành dự kiến.')
   datetime.date.fromisoformat(str(step['due']))
  related_depts=r.get('related_depts',[])
  if not isinstance(related_depts,list) or any(not isinstance(x,str) or not x.strip() for x in related_depts):
   raise ValueError('Danh sách ban liên quan không hợp lệ.')
  r['related_depts']=list(dict.fromkeys(x.strip() for x in related_depts))
  owner_person=person_for_id(c,r.get('owner'))
  if r.get('owner') and not is_task_manager_person(owner_person):raise ValueError('Người phụ trách phải từ cấp Phó ban trở lên.')
  if owner_person:r['dept']=owner_person.get('dept') or r.get('dept') or ''
  reviewer=str(r.get('reviewer') or '').strip()
  if reviewer:
   rv=c.execute('select id,active from users where id=?',(reviewer,)).fetchone()
   reviewer_person=person_for_id(c,reviewer)
   if not rv or not rv['active'] or not is_task_manager_person(reviewer_person):
    raise ValueError('Người nghiệm thu phải có tài khoản đang hoạt động và giữ chức vụ từ cấp Phó ban trở lên.')
   r['reviewer']=reviewer
  else:
   r['reviewer']=''
  title_words=str(r.get('title') or '').strip().split()
  if len(title_words)>10:raise ValueError('Tên việc / nội dung không được vượt quá 10 từ.')
  if r.get('confirmer') and not (c.execute('select 1 from users where id=? and active=1',(r['confirmer'],)).fetchone() or c.execute("select 1 from records where kind='personnel' and id=?",(r['confirmer'],)).fetchone()):raise ValueError('Người xác nhận phải thuộc danh sách nhân sự được phép hoặc có tài khoản hoạt động.')
  if r.get('priority') and r.get('priority') not in {'P1','P2','P3','P4'}:raise ValueError('Mức ưu tiên phải từ P1 đến P4.')
  if r.get('period') and r.get('period') not in {'week','half1','half2','month','quarter'}:raise ValueError('Kỳ đánh giá không hợp lệ.')
  # Chỉ kiểm tra kết quả/khối lượng khi chuyển trạng thái sang submitted
  # tại authorize(); không chặn các lần lưu chỉnh sửa hồ sơ đang chờ nghiệm thu.
  if r.get('status')=='accepted' and (not r.get('result','').strip() or r.get('timing') in (None,'') or r.get('quality') in (None,'')):
   raise ValueError('Nghiệm thu cần kết quả và đủ hai điểm đánh giá.')
  for key in ['completion','quality','timing']:
   if r.get(key) not in (None,''):
    val=float(r[key])
    if val<0 or val>100:raise ValueError('Tỷ lệ hoàn thành và điểm đánh giá phải từ 0 đến 100.')
 if k=='handoffs' and not r.get('sender'):raise ValueError('Cần xác định người gửi yêu cầu phối hợp.')
 if k=='handoffs' and r.get('status')!='draft' and not r.get('due'):raise ValueError('Khi gửi yêu cầu cần có hạn phản hồi.')
 if k=='decisions' and (not r.get('approver') or not r.get('due')):raise ValueError('Đề nghị phải có người quyết định và hạn.')
 if k=='finance':
  if r.get('type') not in {'opening','in','out'}:raise ValueError('Loại tiền không hợp lệ.')
  if not r.get('entity') or not r.get('date'):raise ValueError('Cần pháp nhân và ngày.')
  amount=r.get('amount')
  if isinstance(amount,bool) or not isinstance(amount,(int,float)) or amount<0 or amount>9e14 or int(amount)!=amount:raise ValueError('Nhập số tiền VND nguyên hợp lệ.')
  if r['type']!='opening' and amount==0:raise ValueError('Khoản thu chi phải lớn hơn 0.')
  if r['type']=='opening' and r.get('status')!='verified':raise ValueError('Số dư đầu kỳ phải do Kế toán xác nhận.')
  if r['type']=='in' and r['status'] not in {'pending','uncertain','received'}:raise ValueError('Trạng thái khoản thu không phù hợp.')
  if r['type']=='out' and r['status'] not in {'pending','paid'}:raise ValueError('Trạng thái khoản chi không phù hợp.')
  if r['status'] in {'verified','received','paid'} and not r.get('evidence'):raise ValueError('Tiền thực tế cần căn cứ xác nhận.')
  datetime.date.fromisoformat(r['date'])
  if r['status'] in {'verified','received','paid'} and r['date']>datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=7))).date().isoformat():raise ValueError('Không xác nhận tiền thực tế của ngày tương lai.')
  if r['type']!='opening':
   for row in c.execute("select payload from records where kind='finance'"):
    v=json.loads(row[0])
    if v.get('type')=='opening' and v.get('entity')==r['entity'] and r['date']<v['date']:raise ValueError('Giao dịch trước ngày số dư gốc; cần đối chiếu lại dữ liệu đầu kỳ.')
  if r['type']=='opening':
   existing=c.execute("select payload from records where kind='finance' and id<>?",(r.get('id',''),)).fetchall()
   if any(json.loads(x[0]).get('type')=='opening' and json.loads(x[0]).get('entity')==r['entity'] for x in existing):raise ValueError('Mỗi pháp nhân chỉ có một số dư gốc; điều chỉnh phải giữ lịch sử.')

def person_for_id(c,pid):
 row=c.execute("select payload from records where kind='personnel' and id=?",(str(pid or ''),)).fetchone()
 if row:return json.loads(row['payload'])
 row=c.execute('select id,name,dept,position,role from users where id=? and active=1',(str(pid or ''),)).fetchone()
 if not row:return None
 person=dict(row)
 if not person.get('position') or not person.get('dept'):
  matches=[]
  for prow in c.execute("select id,payload from records where kind='personnel'"):
   candidate=json.loads(prow['payload'])
   if str(candidate.get('name') or '').strip().casefold()==str(person.get('name') or '').strip().casefold():
    matches.append(candidate)
  if len(matches)==1:
   person['position']=person.get('position') or matches[0].get('position') or ''
   person['dept']=person.get('dept') or matches[0].get('dept') or ''
 return person
def normalized_position(person):
 pos=str((person or {}).get('position') or '').strip().casefold()
 pos=unicodedata.normalize('NFKD',pos).replace('đ','d')
 return ''.join(ch for ch in pos if not unicodedata.combining(ch))

def is_global_task_manager_person(person):
 if not person:return False
 pos=normalized_position(person)
 role=str(person.get('role') or '')
 return role in {'chair','ceo','deputy'} or any(x in pos for x in ('pho tong giam doc','tong giam doc','ceo','chu tich'))

def is_dept_supervisor_person(person):
 if not person:return False
 pos=normalized_position(person)
 role=str(person.get('role') or '')
 return role=='head' or any(x in pos for x in ('pho ban','truong ban','ktt','ke toan truong','chanh vp','chanh van phong'))

def is_task_manager_person(person):
 if not person:return False
 pos=normalized_position(person)
 role=str(person.get('role') or '')
 return role in {'chair','ceo','deputy','head'} or any(x in pos for x in ('pho ban','truong ban','pho tong giam doc','tong giam doc','ceo','chu tich','chanh vp','chanh van phong','ktt','ke toan truong'))

def enrich_user_from_personnel(c,user):
 user=dict(user)
 if user.get('position') and user.get('dept'):return user
 personnel_rows=c.execute("select id,payload from records where kind='personnel'").fetchall()
 matched=None
 for row in personnel_rows:
  person=json.loads(row['payload'])
  if str(person.get('id') or row['id'])==str(user.get('id')) or str(row['id'])==str(user.get('id')):
   matched=person;break
 if matched is None:
  same_name=[json.loads(row['payload']) for row in personnel_rows
             if str(json.loads(row['payload']).get('name') or '').strip().casefold()==str(user.get('name') or '').strip().casefold()]
  if len(same_name)==1:matched=same_name[0]
 if matched:
  user['position']=user.get('position') or matched.get('position') or ''
  user['dept']=user.get('dept') or matched.get('dept') or ''
 return user

def role_for_person(person):
 # Conservative mapping: elevated permissions only for clear managerial/functional roles.
 dept=(person.get('dept') or '').strip().casefold()
 position=(person.get('position') or '').strip().casefold()
 if 'ban kế toán' in dept:
  return 'accountant' if ('ktt' in position or 'kế toán trưởng' in position) else 'accountant_view'
 if 'ban tài chính' in dept or 'tài chính đầu tư' in dept:
  return 'finance'
 if 'trưởng ban' in position or position=='chánh vp':
  return 'head'
 return 'staff'
class Handler(BaseHTTPRequestHandler):
 def log_message(self,fmt,*args):pass
 def response(self,status,data,headers=None):
  body=json.dumps(data,ensure_ascii=False).encode() if not isinstance(data,bytes) else data
  self.send_response(status);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(body)))
  self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Referrer-Policy','same-origin')
  for k,v in (headers or {}).items():self.send_header(k,v)
  self.end_headers();self.wfile.write(body)
 def getuser(self,c):
  cookie=SimpleCookie()
  try:cookie.load(self.headers.get('Cookie',''))
  except Exception:return None,None
  token=cookie.get('ttb_session');s=c.execute('select * from sessions where token=? and expires>?',(token.value if token else '',time.time())).fetchone()
  if not s:return None,None
  u=c.execute('select id,name,role,dept,position,must_change from users where id=? and active=1',(s['uid'],)).fetchone()
  if not u:return None,None
  user=dict(u)
  # Tài khoản cũ có thể chưa được đồng bộ chức danh vào bảng users.
  # Tra cứu hồ sơ nhân sự gốc theo mã tài khoản, sau đó mới đối chiếu tên
  # (chỉ dùng khi có đúng một hồ sơ trùng tên) để nhận diện cấp Phó ban trở lên.
  if not user.get('position') or not user.get('dept'):
   personnel_rows=c.execute("select id,payload from records where kind='personnel'").fetchall()
   matched=None
   for row in personnel_rows:
    person=json.loads(row['payload'])
    person_id=str(person.get('id') or row['id'])
    if person_id==str(user['id']) or str(row['id'])==str(user['id']):
     matched=person
     break
   if matched is None:
    same_name=[]
    for row in personnel_rows:
     person=json.loads(row['payload'])
     if str(person.get('name') or '').strip().casefold()==str(user.get('name') or '').strip().casefold():
      same_name.append(person)
    if len(same_name)==1:matched=same_name[0]
   if matched:
    # Đồng bộ cả chức danh và đơn vị từ hồ sơ nhân sự gốc. Trước đây chỉ
    # lấy chức danh nên tài khoản có dept trống/sai chuẩn không khớp công việc.
    user['position']=user.get('position') or matched.get('position') or ''
    user['dept']=user.get('dept') or matched.get('dept') or ''
  return user,dict(s)
 def do_GET(self):
  if self.path in {'/','/index.html'}:
   body=(ROOT/'index.html').read_bytes();self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.send_header('Content-Length',str(len(body)));self.send_header('X-Frame-Options','DENY');self.send_header('X-Content-Type-Options','nosniff');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body);return
  from urllib.parse import urlparse,parse_qs
  route=urlparse(self.path).path
  if route == '/api/version':
   self.response(200,{'version':'TTB-20261126-HANDOFF-DRAFT-MULTI-RECEIVER-V18','app':'TTB Group'});return
  if route not in {'/api/state','/api/export.xlsx','/api/export-module.xlsx','/api/export-module.docx','/api/task-code-preview','/api/task-import-template.xlsx'}:self.response(404,{'error':'Không tìm thấy.'});return
  with db() as c:
   u,s=self.getuser(c)
   if not u:self.response(401,{'error':'Cần đăng nhập.'});return
   if route=='/api/task-code-preview':
    if u.get('must_change'):
     self.response(403,{'error':'Đổi mật khẩu lần đầu trước khi sử dụng.'});return
    dept=parse_qs(urlparse(self.path).query).get('dept',[''])[0]
    self.response(200,{'task_code':next_task_code(c,dept)});return
   if route=='/api/task-import-template.xlsx':
    if u.get('must_change'):
     self.response(403,{'error':'Đổi mật khẩu lần đầu trước khi tải mẫu.'});return
    try:
     from openpyxl import Workbook
     from openpyxl.styles import Font, PatternFill, Alignment
     from openpyxl.worksheet.datavalidation import DataValidation
     wb=Workbook();ws=wb.active;ws.title='NHAP_CONG_VIEC'
     headers=['STT','Mã công việc (để trống)','Tên công việc','Mã bộ phận','Người phụ trách','Người thực hiện','Ngày giao việc','Hạn hoàn thành','Ưu tiên','Nội dung yêu cầu','Kết quả cần đạt','Chu kỳ']
     ws.append(headers)
     ws.append([1,'','Ví dụ: Hoàn thiện báo cáo dòng tiền 7 ngày','TCDT','Họ tên người phụ trách','Họ tên người thực hiện',datetime.datetime.now().replace(hour=8,minute=0,second=0,microsecond=0),datetime.datetime.now().replace(hour=17,minute=0,second=0,microsecond=0),'P2','Mô tả yêu cầu, phạm vi và đầu việc','Báo cáo hoàn chỉnh được lãnh đạo xác nhận','week'])
     ws.freeze_panes='A2';ws.auto_filter.ref='A1:L2';ws.sheet_view.showGridLines=False
     widths=[8,23,42,16,26,26,21,21,13,65,55,15]
     for i,w in enumerate(widths,1):ws.column_dimensions[chr(64+i)].width=w
     for cell in ws[1]:cell.font=Font(bold=True,color='FFFFFF');cell.fill=PatternFill('solid',fgColor='173B35');cell.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True)
     ws.row_dimensions[1].height=32;ws.row_dimensions[2].height=58
     for row in ws.iter_rows(min_row=2,max_row=2):
      for cell in row:cell.alignment=Alignment(vertical='top',wrap_text=True)
     for col in ('G','H'):
      ws[f'{col}2'].number_format='dd/mm/yyyy hh:mm'
     dv=DataValidation(type='list',formula1='"P1,P2,P3,P4"',allow_blank=False);ws.add_data_validation(dv);dv.add('I2:I500')
     info=wb.create_sheet('HUONG_DAN');info.append(['HƯỚNG DẪN NHẬP CÔNG VIỆC HÀNG LOẠT'])
     notes=['Chỉ nhập dữ liệu trong sheet NHAP_CONG_VIEC; giữ nguyên tên và thứ tự 12 cột.','Mỗi dòng là một công việc. Có thể xóa dòng ví dụ trước khi nhập.','Mã công việc để trống; máy chủ tự cấp mã duy nhất khi nhập.','Mã bộ phận: LD, TCDT, KT, KD, QLDA, PC, HCNS, DVTV.','Người phụ trách và Người thực hiện có thể để trống hoặc ghi tên chưa có trong danh mục; hệ thống vẫn nhập và người giao việc bổ sung sau.','Ngày giao việc và Hạn hoàn thành dùng định dạng ngày giờ Excel.','Ưu tiên: P1, P2, P3 hoặc P4. Chu kỳ: week, half1, half2, month, quarter.','Hạn hoàn thành và Kết quả cần đạt là bắt buộc. Người phụ trách/Người thực hiện không bắt buộc ở bước nhập; người giao việc có thể bổ sung sau. Tệp .xlsx tối đa 10 MB.','Hệ thống kiểm tra toàn bộ file trước; nếu có lỗi sẽ không nhập dòng nào.']
     for n in notes:info.append([n])
     info.column_dimensions['A'].width=115
     for row in info.iter_rows():
      for cell in row:cell.alignment=Alignment(wrap_text=True,vertical='top')
     bio=io.BytesIO();wb.save(bio);blob=bio.getvalue()
     self.send_response(200);self.send_header('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');self.send_header('Content-Disposition','attachment; filename=TTB_Mau_nhap_cong_viec_hang_loat.xlsx');self.send_header('Content-Length',str(len(blob)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(blob);return
    except ImportError:raise ValueError('Máy chủ chưa cài openpyxl. Chạy python -m pip install openpyxl.')
   if route in {'/api/export-module.xlsx','/api/export-module.docx'}:
    if u.get('must_change'):
     self.response(403,{'error':'Đổi mật khẩu lần đầu trước khi xuất báo cáo.'});return
    kind=parse_qs(urlparse(self.path).query).get('kind',[''])[0]
    names={'tasks':'Báo cáo công việc theo hạn hoàn thành','finance':'Dòng tiền và nghĩa vụ','handoffs':'Phối hợp liên ban','decisions':'Nhật ký quyết định','personnel':'Nhân sự và phân công','kpi':'KPI công việc','audit':'Nhật ký thao tác'}
    if kind not in names:
     self.response(400,{'error':'Phân hệ xuất báo cáo không hợp lệ.'});return
    rows=[]
    if kind in KINDS or kind=='kpi':
     source_kind='tasks' if kind=='kpi' else kind
     for recrow in c.execute('select * from records where kind=? order by updated desc',(source_kind,)):
      rec=json.loads(recrow['payload'])
      if visible(u,source_kind,rec):
       if source_kind=='tasks':
        date_from=parse_qs(urlparse(self.path).query).get('from',[''])[0]
        date_to=parse_qs(urlparse(self.path).query).get('to',[''])[0]
        if date_from:
         datetime.date.fromisoformat(date_from)
        if date_to:
         datetime.date.fromisoformat(date_to)
        if date_from and date_to and date_from>date_to:
         self.response(400,{'error':'Ngày bắt đầu không được sau ngày kết thúc.'});return
        task_date=str(rec.get('due') or '')[:10]
        if date_from and (not task_date or task_date<date_from):continue
        if date_to and (not task_date or task_date>date_to):continue
       rec={k:v for k,v in rec.items() if k not in {'password','pw','salt','csrf','token','_rev'}}
       rec['Mã bản ghi']=rec.pop('task_code',rec.get('id','')) if source_kind=='tasks' else rec.get('id','')
       rec['Cập nhật']=recrow['updated']
       rows.append(rec)
    elif kind=='audit':
     if u['role'] not in MANAGERS|{'admin','coordinator','cthdcv'}:
      self.response(403,{'error':'Tài khoản không có quyền xuất nhật ký thao tác.'});return
     for a in c.execute('select seq,at,actor,action,kind,rid from audit order by seq desc limit 300'):
      if a['kind']!='finance' or u['role'] in CASH: rows.append(dict(a))
    if kind=='kpi':
     counts={'Tổng số công việc':len(rows)}
     status_map={'pending':'Chưa làm','doing':'Đang thực hiện','blocked':'Tạm dừng theo chỉ đạo','submitted':'Đã hoàn thành','accepted':'Đã hoàn thành'}
     for code,label in status_map.items(): counts[label]=sum(1 for r in rows if r.get('status')==code)
     for pr in ['P1','P2','P3','P4']: counts['Ưu tiên '+pr]=sum(1 for r in rows if r.get('priority')==pr)
     rows=[{'Chỉ tiêu':k,'Số lượng':v} for k,v in counts.items()]
    title=names[kind]
    stamp=datetime.datetime.now().strftime('%Y%m%d_%H%M')
    # Tên trường tiếng Việt dùng chung cho cả Excel và Word.
    field_names={
     'id':'Mã bản ghi','task_code':'Mã công việc','title':'Tên công việc / nội dung','name':'Họ và tên',
     'dept':'Ban / đơn vị','owner':'Người phụ trách','executor':'Người thực hiện','reviewer':'Người nghiệm thu','accepted_by':'Người nghiệm thu thực tế','confirmer':'Người xác nhận',
     'assigned_by':'Người giao việc','assigned_at':'Ngày giao việc','due':'Hạn hoàn thành','execution_due':'Hạn thực hiện',
     'priority':'Mức ưu tiên','status':'Trạng thái','expected':'Sản phẩm / tiêu chuẩn cần đạt','result':'Kết quả thực tế',
     'evidence':'Minh chứng','source':'Nguồn / căn cứ','period':'Kỳ đánh giá',
     'critical':'Việc trọng yếu bắt buộc đạt','completion':'Mức độ hoàn thành (%)','quality':'Điểm chất lượng',
     'timing':'Điểm tiến độ','work_score':'Điểm công việc','finance_link':'Khoản thu / nghĩa vụ liên quan','review_period':'Kỳ đánh giá',
     'sender':'Người gửi','receiver':'Người nhận','sent_at':'Ngày gửi','received_at':'Ngày tiếp nhận',
     'approver':'Người phê duyệt','proposal':'Nội dung đề xuất','decision':'Quyết định','decided_by':'Người quyết định',
     'decided_at':'Thời điểm quyết định','type':'Loại giao dịch','entity':'Pháp nhân','date':'Ngày hạch toán',
     'amount':'Số tiền (VNĐ)','account':'Tài khoản','balance':'Số dư','description':'Diễn giải',
     'position':'Chức danh','duties':'Nhiệm vụ được phân công','source_dept':'Bộ phận nguồn',
     'confirmed':'Tình trạng xác nhận','created':'Ngày tạo','updated':'Ngày cập nhật','Cập nhật':'Ngày cập nhật',
     'Mã bản ghi':'Mã bản ghi','seq':'Số thứ tự','at':'Thời gian thao tác','actor':'Người thao tác',
     'action':'Hành động','kind':'Phân hệ','rid':'Mã đối tượng','Chỉ tiêu':'Chỉ tiêu','Số lượng':'Số lượng'
    }
    value_names={
     'pending':'Chưa làm','doing':'Đang thực hiện','blocked':'Tạm dừng theo chỉ đạo','submitted':'Đã hoàn thành',
     'accepted':'Đã hoàn thành','sent':'Đã gửi','received':'Đã tiếp nhận','missing':'Thiếu / cần bổ sung',
     'closed':'Đã đóng','approved':'Đã phê duyệt','rejected':'Từ chối','verified':'Đã xác nhận',
     'uncertain':'Chưa xác định','paid':'Đã thanh toán','opening':'Số dư đầu kỳ','in':'Thu','out':'Chi',
     'P1':'P1 - Khẩn cấp','P2':'P2 - Quan trọng','P3':'P3 - Bình thường','P4':'P4 - Thấp',
     'tasks':'Công việc trọng tâm','finance':'Dòng tiền và nghĩa vụ','handoffs':'Phối hợp liên ban',
     'decisions':'Nhật ký quyết định','personnel':'Nhân sự và phân công'
    }
    def report_label(key): return field_names.get(str(key),str(key).replace('_',' ').capitalize())
    def report_value(val):
     if isinstance(val,(dict,list)): return json.dumps(val,ensure_ascii=False)
     if isinstance(val,bool): return 'Có' if val else 'Không'
     return value_names.get(str(val),val) if val is not None else ''
    def report_columns(data):
     cols=[]
     for item in data:
      for key in item:
       if key not in cols: cols.append(key)
     return cols
    try:
     if route.endswith('.xlsx'):
      from openpyxl import Workbook
      from openpyxl.styles import Font,PatternFill,Alignment
      from openpyxl.utils import get_column_letter
      wb=Workbook();ws=wb.active;ws.title=kind[:31]
      ws.append([f'BÁO CÁO {title.upper()}'])
      ws.append(['Thời điểm xuất',datetime.datetime.now().strftime('%d/%m/%Y %H:%M:%S')])
      ws.append(['Tài khoản xuất',u['id']+' - '+u['name']]);ws.append([])
      keys=report_columns(rows)
      if keys:
       ws.append([report_label(k) for k in keys])
       for rec in rows: ws.append([report_value(rec.get(k,'')) for k in keys])
      for cell in ws[1]:cell.font=Font(bold=True,size=14,color='FFFFFF');cell.fill=PatternFill('solid',fgColor='173B35')
      if keys:
       for cell in ws[5]:cell.font=Font(bold=True,color='FFFFFF');cell.fill=PatternFill('solid',fgColor='127160');cell.alignment=Alignment(wrap_text=True,vertical='center')
      ws.freeze_panes='A6' if keys else 'A1';ws.sheet_view.showGridLines=False
      for col in ws.columns:
       letter=get_column_letter(col[0].column)
       ws.column_dimensions[letter].width=min(42,max(14,max((len(str(x.value or '')) for x in col[:100]),default=12)+2))
      bio=io.BytesIO();wb.save(bio);body=bio.getvalue()
      filename=f'TTB_Bao_cao_{kind}_{stamp}.xlsx';ctype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
     else:
      # Tạo DOCX trực tiếp bằng ZIP/XML, không cần cài python-docx.
      from xml.sax.saxutils import escape
      def xml_run(text,bold=False,size=20):
       pr='<w:rPr><w:b/><w:sz w:val="%s"/></w:rPr>'%size if bold else '<w:rPr><w:sz w:val="%s"/></w:rPr>'%size
       return '<w:r>'+pr+'<w:t xml:space="preserve">'+escape(str(text))+'</w:t></w:r>'
      def xml_para(text='',bold=False,size=20,center=False):
       ppr='<w:pPr><w:jc w:val="center"/></w:pPr>' if center else ''
       return '<w:p>'+ppr+xml_run(text,bold,size)+'</w:p>'
      def xml_cell(text,header=False):
       fill='<w:shd w:fill="DDECE7"/>' if header else ''
       return '<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/>'+fill+'</w:tcPr>'+xml_para(text,header,18)+'</w:tc>'
      parts=[xml_para('TTB GROUP',True,32,True),xml_para('BÁO CÁO '+title.upper(),True,28,True),
       xml_para('Thời điểm xuất: '+datetime.datetime.now().strftime('%d/%m/%Y %H:%M:%S')),
       xml_para('Tài khoản xuất: '+u['id']+' - '+u['name']),xml_para('')]
      keys=report_columns(rows)
      if keys:
       table=['<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/><w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/><w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/></w:tblBorders></w:tblPr>']
       table.append('<w:tr>'+''.join(xml_cell(report_label(k),True) for k in keys)+'</w:tr>')
       for rec in rows: table.append('<w:tr>'+''.join(xml_cell(report_value(rec.get(k,''))) for k in keys)+'</w:tr>')
       table.append('</w:tbl>');parts.append(''.join(table))
      else: parts.append(xml_para('Chưa có dữ liệu trong phân hệ này hoặc tài khoản không có bản ghi trong phạm vi được phép xem.'))
      parts.append(xml_para('Báo cáo được trích xuất theo quyền truy cập của tài khoản đăng nhập.'))
      document='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+''.join(parts)+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr></w:body></w:document>'
      bio=io.BytesIO()
      with zipfile.ZipFile(bio,'w',zipfile.ZIP_DEFLATED) as z:
       z.writestr('[Content_Types].xml','<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
       z.writestr('_rels/.rels','<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
       z.writestr('word/document.xml',document)
      body=bio.getvalue();filename=f'TTB_Bao_cao_{kind}_{stamp}.docx';ctype='application/vnd.openxmlformats-officedocument.wordprocessingml.document'
     self.send_response(200);self.send_header('Content-Type',ctype);self.send_header('Content-Disposition',f'attachment; filename="{filename}"');self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body);return
    except ImportError as ex:
     self.response(500,{'error':'Máy chủ thiếu thư viện xuất báo cáo: '+str(ex)});return
    except Exception as ex:
     self.response(500,{'error':'Không tạo được báo cáo: '+str(ex)});return
   if route=='/api/export.xlsx':
    if u.get('must_change'):
     self.response(403,{'error':'Đổi mật khẩu lần đầu trước khi xuất báo cáo.'});return
    try:
     from openpyxl import Workbook
     from openpyxl.styles import Font, PatternFill, Alignment
     from openpyxl.utils import get_column_letter
     from openpyxl.worksheet.table import Table, TableStyleInfo
     state={k:[] for k in KINDS}
     for row in c.execute('select * from records'):
      rec=json.loads(row['payload'])
      if row['kind']=='tasks' and not rec.get('assigned_by'):
       created=c.execute("select actor from audit where kind='tasks' and rid=? and action in ('create','import_create') order by seq limit 1",(row['id'],)).fetchone()
       rec['assigned_by']=created['actor'] if created else ''
      if row['kind']=='tasks' and rec.get('assigned_by'):
       person_row=c.execute("select payload from records where kind='personnel' and id=?",(str(rec.get('assigned_by')),)).fetchone()
       rec['assigned_by_name']=json.loads(person_row['payload']).get('name') if person_row else 'Chưa đối chiếu hồ sơ nhân sự'
      if visible(u,row['kind'],rec):
       rec['_updated']=row['updated'];state[row['kind']].append(rec)
     # Audit log follows the same role restrictions as the application.
     audit_rows=[]
     if u['role'] in MANAGERS|{'admin','coordinator'}:
      for a in c.execute('select seq,at,actor,action,kind,rid from audit order by seq desc limit 300'):
       if a['kind']!='finance' or u['role'] in CASH:audit_rows.append(dict(a))
     if u['role']=='admin':
      state['admin_tasks']=[{**json.loads(r['payload']),'id':r['id'],'updated':r['updated']} for r in c.execute("select id,payload,updated from records where kind='tasks' order by updated desc")]
     wb=Workbook(); ws=wb.active;ws.title='Tong quan'
     ws.append(['BÁO CÁO HỆ THỐNG TTB GROUP']);ws.append(['Thời điểm xuất',datetime.datetime.now().strftime('%d/%m/%Y %H:%M:%S')]);ws.append(['Tài khoản xuất',u['id']]);ws.append(['Họ tên',u['name']]);ws.append(['Vai trò',u['role']]);ws.append([]);ws.append(['PHÂN HỆ','SỐ BẢN GHI'])
     labels={'tasks':'Công việc trọng tâm','finance':'Dòng tiền & nghĩa vụ','handoffs':'Phối hợp liên ban','decisions':'Nhật ký quyết định','personnel':'Nhân sự & phân công'}
     for k,label in labels.items():ws.append([label,len(state[k])])
     if audit_rows:ws.append(['Lịch sử thao tác',len(audit_rows)])
     task_rows=state.get('admin_tasks',[]) if u['role']=='admin' else state['tasks']
     kpi=wb.create_sheet('KPI cong viec');kpi.append(['CHỈ TIÊU','SỐ LƯỢNG'])
     kpi.append(['Tổng số công việc',len(task_rows)])
     for st,label in [('pending','Chưa làm'),('doing','Đang thực hiện'),('blocked','Tạm dừng theo chỉ đạo'),('submitted','Đã hoàn thành'),('accepted','Đã hoàn thành')]:
      kpi.append([label,sum(1 for r in task_rows if r.get('status')==st)])
     for pr in ['P1','P2','P3']:
      kpi.append(['Ưu tiên '+pr,sum(1 for r in task_rows if r.get('priority')==pr)])
     sheets=[('tasks','Cong viec'),('finance','Dong tien'),('handoffs','Phoi hop'),('decisions','Quyet dinh'),('personnel','Nhan su')]
     for key,title in sheets:
      rows=state[key]
      if not rows: continue
      # Exclude internal revision fields and serialize nested values for Excel.
      excluded={'_rev','password','pw','salt','csrf','token'}
      keys=[]
      for rec in rows:
       for col in rec:
        if col not in excluded and col not in keys:keys.append(col)
      sh=wb.create_sheet(title)
      sh.append(keys)
      for rec in rows:
       vals=[]
       for col in keys:
        val=rec.get(col,'')
        if isinstance(val,(dict,list)):val=json.dumps(val,ensure_ascii=False)
        if val is None:val=''
        vals.append(val if isinstance(val,(str,int,float,bool,datetime.date,datetime.datetime)) else str(val))
       sh.append(vals)
     if u['role']=='admin':
      users=list(c.execute('select id,name,role,dept,position,active from users order by id'))
      if users:
       sh=wb.create_sheet('Tai khoan');keys=['id','name','role','dept','position','active'];sh.append(['TÀI KHOẢN','HỌ TÊN','VAI TRÒ','BAN / ĐƠN VỊ','CHỨC DANH','ĐANG HOẠT ĐỘNG'])
       for user in users:sh.append([user[k] for k in keys])
     if u['role']=='admin' and state.get('admin_tasks'):
      sh=wb.create_sheet('Quan tri cong viec');keys=[]
      for rec in state['admin_tasks']:
       for col in rec:
        if col not in {'password','pw','salt'} and col not in keys:keys.append(col)
      sh.append(keys)
      for rec in state['admin_tasks']:
       sh.append([json.dumps(rec.get(k),ensure_ascii=False) if isinstance(rec.get(k),(dict,list)) else (rec.get(k) if rec.get(k) is not None else '') for k in keys])
     if audit_rows:
      sh=wb.create_sheet('Nhat ky thao tac');keys=['seq','at','actor','action','kind','rid'];sh.append(keys)
      for rec in audit_rows:sh.append([rec.get(k,'') for k in keys])
     # Consistent report styling and usable column widths.
     for sh in wb.worksheets:
      sh.freeze_panes='A2';sh.sheet_view.showGridLines=False
      for cell in sh[1]:cell.font=Font(name='Arial',bold=True,color='FFFFFF');cell.fill=PatternFill('solid',fgColor='173B35');cell.alignment=Alignment(vertical='center',wrap_text=True)
      sh.row_dimensions[1].height=28
      for col in sh.columns:
       letter=get_column_letter(col[0].column);width=min(42,max(12,max((len(str(x.value or '')) for x in col[:100]),default=10)+2));sh.column_dimensions[letter].width=width
      sh.auto_filter.ref=sh.dimensions if sh.max_row>1 else 'A1:A1'
     output=io.BytesIO();wb.save(output);body=output.getvalue()
     filename='TTB_Bao_cao_tong_hop_'+datetime.datetime.now().strftime('%Y%m%d_%H%M')+'.xlsx'
     self.send_response(200);self.send_header('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');self.send_header('Content-Disposition',f'attachment; filename="{filename}"');self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body);return
    except ImportError:
     self.response(500,{'error':'Máy chủ chưa cài openpyxl. Hãy cài bằng đúng Python đang chạy server: python -m pip install openpyxl.'});return
   state={k:[] for k in KINDS}
   for row in c.execute('select * from records'):
    r=json.loads(row['payload']);r['_rev']=row['rev'];r['_updated']=row['updated']
    if row['kind']=='tasks' and not r.get('assigned_by'):
     created=c.execute("select actor from audit where kind='tasks' and rid=? and action in ('create','import_create') order by seq limit 1",(row['id'],)).fetchone()
     r['assigned_by']=created['actor'] if created else ''
    if row['kind']=='tasks' and r.get('assigned_by'):
     person_row=c.execute("select payload from records where kind='personnel' and id=?",(str(r.get('assigned_by')),)).fetchone()
     if person_row:
      r['assigned_by_name']=json.loads(person_row['payload']).get('name') or 'Chưa đối chiếu hồ sơ nhân sự'
     else:
      # Không hiển thị mã tài khoản như thể đó là họ tên nhân sự.
      r['assigned_by_name']='Chưa đối chiếu hồ sơ nhân sự'
    if visible(u,row['kind'],r):state[row['kind']].append(r)
   state['users']=[enrich_user_from_personnel(c,dict(x)) for x in c.execute('select id,name,role,dept,position,active from users')]
   # Danh sách người phụ trách: chỉ từ cấp Phó ban trở lên, lấy từ hồ sơ nhân sự.
   task_people=[]
   for prow in c.execute("select id,payload from records where kind='personnel' order by id"):
    person=json.loads(prow['payload'])
    if is_task_manager_person(person):task_people.append({'id':person.get('id') or prow['id'],'name':person.get('name'),'dept':person.get('dept'),'position':person.get('position')})
   for urow in c.execute("select id,name,dept,position,role from users where active=1"):
    person=dict(urow)
    if is_task_manager_person(person) and not any(x['id']==urow['id'] for x in task_people):
     task_people.append({'id':urow['id'],'name':urow['name'],'dept':urow['dept'],'position':urow['position']})
   state['task_people']=task_people
   # Admin gets only the minimum fields needed to manage task records; no operational read access.
   state['admin_tasks']=[]
   if u['role']=='admin':
    for row in c.execute("select id,payload,rev,updated from records where kind='tasks' order by updated desc"):
     r=json.loads(row['payload'])
     state['admin_tasks'].append({**r,'id':row['id'],'rev':row['rev'],'_rev':row['rev']})
   state['audit']=[]
   if u['role'] in MANAGERS|{'admin','coordinator','cthdcv'}:
    for row in c.execute('select seq,at,actor,action,kind,rid from audit order by seq desc limit 300'):
     if row['kind']!='finance' or u['role'] in CASH:state['audit'].append(dict(row))
   self.response(200,{'user':u,'csrf':s['csrf'],'data':state})
 def do_POST(self):
  try:
   length=int(self.headers.get('Content-Length','0'))
   if length<=0 or length>15000000:self.response(400,{'error':'Yêu cầu quá lớn hoặc rỗng.'});return
   origin=self.headers.get('Origin')
   if origin:
    from urllib.parse import urlparse
    if urlparse(origin).netloc!=self.headers.get('Host'):self.response(403,{'error':'Nguồn yêu cầu không hợp lệ.'});return
   data=json.loads(self.rfile.read(length))
   from urllib.parse import urlparse
   path=urlparse(self.path).path.rstrip('/') or '/'
   with LOCK, db() as c:
    if path=='/api/login':
     # Không khóa đăng nhập theo số lần nhập sai; người dùng có thể thử lại ngay.
     t=time.time()
     u=c.execute('select * from users where id=? and active=1',(data.get('username',''),)).fetchone()
     if not u or not hmac.compare_digest(u['pw'],digest(data.get('password',''),u['salt'])):
      self.response(401,{'error':'Tài khoản hoặc mật khẩu không đúng.'});return
     token=secrets.token_urlsafe(32);csrf=secrets.token_urlsafe(24);c.execute('insert into sessions values(?,?,?,?)',(token,u['id'],csrf,t+8*3600));c.commit()
     cookie=f'ttb_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800'+('; Secure' if os.environ.get('TTB_HTTPS')=='1' else '')
     self.response(200,{'ok':True},{'Set-Cookie':cookie});return
    u,s=self.getuser(c)
    if not u:self.response(401,{'error':'Cần đăng nhập.'});return
    if not hmac.compare_digest(self.headers.get('X-CSRF-Token',''),s['csrf']):self.response(403,{'error':'Phiên thao tác không hợp lệ. Tải lại trang.'});return
    if path=='/api/logout':
     c.execute('delete from sessions where token=?',(s['token'],));c.commit();self.response(200,{'ok':True},{'Set-Cookie':'ttb_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict'});return
    if path=='/api/password':
     pw=data.get('password','');old=data.get('current','');full=c.execute('select * from users where id=?',(u['id'],)).fetchone()
     if not hmac.compare_digest(full['pw'],digest(old,full['salt'])):raise ValueError('Mật khẩu hiện tại chưa đúng.')
     if len(pw)<4:raise ValueError('Mật khẩu mới cần ít nhất 4 ký tự.')
     salt=secrets.token_hex(16);c.execute('update users set salt=?,pw=?,must_change=0 where id=?',(salt,digest(pw,salt),u['id']));c.execute('delete from sessions where uid=? and token<>?',(u['id'],s['token']));audit(c,u['id'],'password_change','users',u['id'],None,None);c.commit();self.response(200,{'ok':True});return
    if u['role']=='cthdcv':raise ValueError('Tài khoản CTHĐCV chỉ có quyền xem và giám sát; không được thay đổi dữ liệu nghiệp vụ.')
    if path=='/api/users/reset-all-passwords':
     if u['role']!='admin':raise ValueError('Chỉ quản trị hệ thống được đặt lại mật khẩu.')
     rows=c.execute('select id from users where active=1').fetchall(); changed=0
     for row in rows:
      salt=secrets.token_hex(16);c.execute('update users set salt=?,pw=?,must_change=1 where id=?',(salt,digest('1234',salt),row['id']));changed+=1
     c.execute('delete from sessions')
     audit(c,u['id'],'reset_all_passwords','users','ALL_ACTIVE',None,{'active_accounts':changed,'must_change':True,'method':'default_1234'})
     c.commit();self.response(200,{'ok':True,'reset':changed},{'Set-Cookie':'ttb_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict'});return
    if path=='/api/users/reset-password':
     if u['role']!='admin':raise ValueError('Chỉ quản trị hệ thống được đặt lại mật khẩu.')
     target=str(data.get('id') or '').strip()
     if not target:raise ValueError('Thiếu tài khoản cần đặt lại mật khẩu.')
     if target==u['id']:raise ValueError('Không thể tự đặt lại mật khẩu của tài khoản quản trị đang đăng nhập.')
     account=c.execute('select id,active from users where id=?',(target,)).fetchone()
     if not account:raise ValueError('Không tìm thấy tài khoản cần đặt lại mật khẩu.')
     salt=secrets.token_hex(16)
     c.execute('update users set salt=?,pw=?,must_change=1 where id=?',(salt,digest('1234',salt),target))
     c.execute('delete from sessions where uid=?',(target,))
     audit(c,u['id'],'reset_user_password','users',target,None,{'must_change':True,'method':'default_1234','revoked_sessions':True,'active':bool(account['active'])})
     c.commit()
     self.response(200,{'ok':True,'id':target,'must_change':True,'default_password':'1234'});return
    if u['must_change']:raise ValueError('Đổi mật khẩu lần đầu trước khi nhập dữ liệu.')
    if path=='/api/admin/delete-personnel':
     if u['role']!='admin':raise ValueError('Chỉ quản trị hệ thống được xóa hồ sơ nhân sự.')
     rid=str(data.get('id') or '').strip()
     row=c.execute("select * from records where id=? and kind='personnel'",(rid,)).fetchone()
     if not row:raise ValueError('Không tìm thấy hồ sơ nhân sự cần xóa.')
     linked_user=c.execute('select 1 from users where id=?',(rid,)).fetchone()
     if linked_user:raise ValueError('Hồ sơ đang có tài khoản đăng nhập. Hãy khóa tài khoản trước; sau đó kiểm tra các phân công liên quan rồi mới xóa hồ sơ.')
     refs=[]
     for refrow in c.execute("select id,kind,payload from records where kind!='personnel'").fetchall():
      payload=json.loads(refrow['payload'])
      if rid in [str(payload.get(key) or '') for key in ('owner','confirmer','assigned_by','sender','receiver','approver')]:
       refs.append(refrow['kind'])
     if refs:
      labels={'tasks':'công việc','handoffs':'phối hợp liên ban','decisions':'quyết định'}
      counts={labels.get(k,k):refs.count(k) for k in set(refs)}
      detail=', '.join(f'{name}: {count}' for name,count in counts.items())
      raise ValueError('Không thể xóa vì hồ sơ đang được tham chiếu ('+detail+'). Hãy chuyển người phụ trách/xác nhận sang nhân sự khác trước.')
     before=json.loads(row['payload'])
     c.execute("delete from records where id=? and kind='personnel'",(rid,))
     audit(c,u['id'],'delete','personnel',rid,before,None)
     c.commit();self.response(200,{'ok':True,'deleted':1});return
    if path=='/api/admin/delete-task':
     if u['role']!='admin':raise ValueError('Chỉ tài khoản quản trị được xóa công việc.')
     rid=str(data.get('id') or '')
     row=c.execute("select * from records where id=? and kind='tasks'",(rid,)).fetchone()
     if not row:raise ValueError('Không tìm thấy công việc cần xóa.')
     before=json.loads(row['payload'])
     if data.get('revision')!=row['rev']:raise ValueError('Công việc đã thay đổi. Tải lại danh sách trước khi xóa.')
     c.execute("delete from records where id=? and kind='tasks'",(rid,))
     audit(c,u['id'],'delete','tasks',rid,before,None)
     c.commit();self.response(200,{'ok':True,'deleted':1});return
    if path=='/api/admin/delete-all-tasks':
     if u['role']!='admin':raise ValueError('Chỉ tài khoản quản trị được xóa toàn bộ công việc.')
     confirmation=data.get('confirmation','')
     if confirmation!='XOA TOAN BO CONG VIEC':raise ValueError('Nội dung xác nhận chưa chính xác.')
     rows=c.execute("select id,payload from records where kind='tasks'").fetchall()
     count=len(rows)
     # Preserve a full before-image in the audit trail for each deleted record.
     for row in rows:
      before=json.loads(row['payload'])
      audit(c,u['id'],'delete_all','tasks',row['id'],before,None)
     c.execute("delete from records where kind='tasks'")
     c.commit();self.response(200,{'ok':True,'deleted':count});return
    if path=='/api/deactivate':
     if u['role']!='admin' or data.get('id')==u['id']:raise ValueError('Quản trị được khóa tài khoản khác, không tự khóa.')
     target=data.get('id');c.execute('update users set active=0 where id=?',(target,));c.execute('delete from sessions where uid=?',(target,));audit(c,u['id'],'deactivate','users',target,None,{'active':False});c.commit();self.response(200,{'ok':True});return
    if path=='/api/users':
     if u['role']!='admin':raise ValueError('Chỉ quản trị kỹ thuật được cấp tài khoản.')
     uid=data.get('id','').strip();role=data.get('role');pw=data.get('password','')
     if not uid or len(uid)>50 or any(not (x.isalnum() or x in '_-') for x in uid) or role not in ROLES or len(pw)<4:raise ValueError('Kiểm tra tên tài khoản, vai trò và mật khẩu ít nhất 4 ký tự.')
     salt=secrets.token_hex(16);c.execute('insert into users(id,name,role,dept,position,salt,pw) values(?,?,?,?,?,?,?)',(uid,data.get('name',uid),role,data.get('dept',''),data.get('position',''),salt,digest(pw,salt)));audit(c,u['id'],'create_user','users',uid,None,{'role':role,'dept':data.get('dept','')});c.commit();self.response(200,{'ok':True});return
    if path=='/api/users/sync':
     if u['role']!='admin':raise ValueError('Chỉ quản trị kỹ thuật được đồng bộ tài khoản.')
     people=[json.loads(row['payload']) for row in c.execute("select payload from records where kind='personnel' order by id")]
     created=[];skipped=[]
     for person in people:
      uid=str(person.get('id') or '').strip()
      if not uid or len(uid)>50 or any(not (x.isalnum() or x in '_-') for x in uid):
       skipped.append(uid or '(thiếu mã nhân sự)');continue
      if c.execute('select 1 from users where id=?',(uid,)).fetchone():
       skipped.append(uid);continue
      role=role_for_person(person);pw=secrets.token_urlsafe(14);salt=secrets.token_hex(16)
      c.execute('insert into users(id,name,role,dept,position,salt,pw,active,must_change) values(?,?,?,?,?,?,?,1,1)',
       (uid,person.get('name') or uid,role,person.get('dept') or '',person.get('position') or '',salt,digest(pw,salt)))
      created.append((uid,person.get('name') or uid,pw,role,person.get('dept') or ''))
      audit(c,u['id'],'sync_create_user','users',uid,None,{'role':role,'dept':person.get('dept') or '','source':'personnel'})
     c.commit()
     if created:
      stamp=datetime.datetime.now().strftime('%Y%m%d_%H%M%S')
      credential_file=DATA/f'TAI_KHOAN_NHAN_SU_{stamp}.txt'
      lines=['TTB GROUP - TAI KHOAN KHOI TAO','Chi cap phat rieng cho nguoi dung; bat buoc doi mat khau lan dau.','']
      lines += [f'{uid} | {name} | {pw} | {role} | {dept}' for uid,name,pw,role,dept in created]
      credential_file.write_text('\\n'.join(lines)+'\\n',encoding='utf-8')
      try:credential_file.chmod(0o600)
      except OSError:pass
     else:credential_file=None
     self.response(200,{'ok':True,'created':len(created),'skipped':len(skipped),'skipped_ids':skipped,'credential_file':credential_file.name if credential_file else None});return
    if path=='/api/import-tasks':
     # Mọi tài khoản đăng nhập đều có thể dùng nhập hàng loạt; authorize() kiểm tra từng dòng theo quyền giao việc.
     raw=data.get('file_base64','')
     if not raw or len(raw)>14000000:raise ValueError('Tệp Excel rỗng hoặc vượt dung lượng cho phép (tối đa 10 MB).')
     try:
      from openpyxl import load_workbook
      blob=base64.b64decode(raw,validate=True)
      if len(blob)>10*1024*1024:raise ValueError('Tệp Excel vượt dung lượng 10 MB.')
      book=load_workbook(io.BytesIO(blob),read_only=True,data_only=True)
     except ValueError:raise
     except Exception:raise ValueError('Không đọc được file Excel. Hãy dùng định dạng .xlsx và đúng mẫu TTB Group.')
     if 'NHAP_CONG_VIEC' not in book.sheetnames:raise ValueError('Thiếu sheet NHAP_CONG_VIEC. Hãy tải mẫu Excel tại màn hình Công việc trọng tâm.')
     sh=book['NHAP_CONG_VIEC']
     new_headers=['STT','Mã công việc (để trống)','Tên công việc','Mã bộ phận','Người phụ trách','Người thực hiện','Ngày giao việc','Hạn hoàn thành','Ưu tiên','Nội dung yêu cầu','Kết quả cần đạt','Chu kỳ']
     old_headers=['STT','Mã công việc (để trống)','Tên công việc','Mã bộ phận','Người chủ trì','Người xác nhận','Ngày giao việc','Hạn hoàn thành','Ưu tiên','Nội dung yêu cầu','Kết quả cần đạt','Chu kỳ']
     headers=[str(x or '').strip() for x in next(sh.iter_rows(min_row=1,max_row=1,values_only=True))]
     schema='new' if headers[:12]==new_headers else 'legacy' if headers[:12]==old_headers else ''
     if not schema:raise ValueError('Tên cột hoặc thứ tự cột không đúng. Hãy tải mẫu Excel mới ngay tại màn hình Công việc trọng tâm.')
     people={}
     for rowp in c.execute("select id,payload from records where kind='personnel'"):
      person=json.loads(rowp['payload']);people[str(person.get('name') or '').strip().casefold()]=rowp['id'];people[str(rowp['id']).strip().casefold()]=rowp['id']
     for usr in c.execute('select id,name from users where active=1'):
      people[str(usr['name'] or '').strip().casefold()]=usr['id'];people[str(usr['id']).strip().casefold()]=usr['id']
     depts={'LD':'Lãnh đạo','TCDT':'Ban Tài chính Đầu tư','KT':'Ban Kế toán','KD':'Ban Kinh doanh','QLDA':'Ban QLDA','PC':'Pháp chế','HCNS':'Hành chính Nhân sự','DVTV':'Dịch vụ'}
     periods={'week':'week','half1':'half1','half2':'half2','month':'month','quarter':'quarter'}
     def excel_dt(v,default_hour='17:00'):
      if isinstance(v,datetime.datetime):return v.strftime('%Y-%m-%dT%H:%M')
      if isinstance(v,datetime.date):return v.strftime('%Y-%m-%d')+'T'+default_hour
      txt=str(v or '').strip()
      if not txt:return ''
      for fmt in ('%d/%m/%Y %H:%M','%d/%m/%Y','%Y-%m-%d %H:%M','%Y-%m-%d'):
       try:
        dt=datetime.datetime.strptime(txt,fmt)
        if fmt in ('%d/%m/%Y','%Y-%m-%d'):dt=dt.replace(hour=int(default_hour[:2]),minute=int(default_hour[3:]))
        return dt.strftime('%Y-%m-%dT%H:%M')
       except ValueError:pass
      try:return datetime.datetime.fromisoformat(txt.replace(' ','T')).strftime('%Y-%m-%dT%H:%M')
      except Exception:return ''
     parsed=[];errors=[];next_codes={}
     for lineno,vals in enumerate(sh.iter_rows(min_row=2,values_only=True),start=2):
      vals=list(vals)+[None]*max(0,12-len(vals))
      title=str(vals[2] or '').strip()
      if not title:continue
      code=str(vals[3] or '').strip().split(' - ')[0].upper();dept=depts.get(code)
      if not dept:errors.append(f'Dòng {lineno}: mã bộ phận không hợp lệ (dùng LD/TCDT/KT/KD/QLDA/PC/HCNS/DVTV).');continue
      if schema=='new':
       owner_name=str(vals[4] or '').strip();executor_name=str(vals[5] or '').strip();confirmer=''
      else:
       owner_name=u['id'];executor_name=str(vals[4] or '').strip();confirmer=people.get(str(vals[5] or '').strip().casefold(),'')
      # Cho phép nhập công việc kể cả khi Excel chưa có đủ người phụ trách/người thực hiện.
      # Tên không khớp danh mục được lưu thành ghi chú để người giao việc bổ sung thủ công sau nhập.
      owner=people.get(owner_name.casefold()) if owner_name else ''
      executor=people.get(executor_name.casefold()) if executor_name else ''
      unresolved=[]
      if owner_name and not owner:unresolved.append(f'Người phụ trách cần đối chiếu: {owner_name}')
      if executor_name and not executor:unresolved.append(f'Người thực hiện cần đối chiếu: {executor_name}')
      assigned=excel_dt(vals[6],'08:00') or datetime.datetime.now().strftime('%Y-%m-%dT%H:%M');due=excel_dt(vals[7])
      priority=str(vals[8] or 'P2').strip().upper();period=str(vals[11] or 'week').strip().lower()
      if not due:errors.append(f'Dòng {lineno}: hạn hoàn thành không hợp lệ.');continue
      if priority not in {'P1','P2','P3','P4'}:errors.append(f'Dòng {lineno}: ưu tiên phải là P1/P2/P3/P4.');continue
      if period not in periods:errors.append(f'Dòng {lineno}: chu kỳ phải là week/half1/half2/month/quarter.');continue
      rec={'id':secrets.token_hex(10),'title':title,'dept':dept,'owner':owner,'executor':executor,'confirmer':confirmer,
       'assigned_at':assigned,'due':due,'priority':priority,'request':(str(vals[9] or '').strip() + ('\n\nTHÔNG TIN CẦN BỔ SUNG: ' + '; '.join(unresolved) if unresolved else '')),
       'expected':str(vals[10] or '').strip(),'period':periods[period],'status':'pending','result':'','evidence':'',
       'source':'Nhập từ Excel','assigned_by':u['id']}
      if not rec['expected']:errors.append(f'Dòng {lineno}: thiếu Kết quả cần đạt.');continue
      try:
       if u['role']=='head':
        for person_id,caption in ((owner,'Người phụ trách'),(executor,'Người thực hiện')):
         if not person_id:continue
         person_dept=c.execute('select dept from users where id=?',(person_id,)).fetchone()
         if not person_dept:
          prow=c.execute("select payload from records where kind='personnel' and id=?",(person_id,)).fetchone();person_dept={'dept':json.loads(prow['payload']).get('dept','')} if prow else None
         if not person_dept or person_dept['dept']!=u['dept']:raise ValueError(f'{caption} không thuộc ban của bạn.')
       rec=authorize(u,'tasks',rec,None);validate('tasks',rec,c)
       prefix=task_prefix(dept)
       if prefix not in next_codes:
        first=next_task_code(c,dept);next_codes[prefix]=int(first.split('-')[-1])
       rec['task_code']=f'{prefix}-{next_codes[prefix]:03d}';next_codes[prefix]+=1
       parsed.append((rec,lineno))
      except Exception as ex:errors.append(f'Dòng {lineno}: {str(ex)}')
     if errors:
      book.close();self.response(400,{'error':'Có lỗi trong file; chưa nhập dòng nào.','details':errors[:100],'valid_count':len(parsed)});return
     if not parsed:book.close();self.response(400,{'error':'Không có dòng công việc hợp lệ để nhập.'});return
     if not data.get('confirm'):
      book.close();self.response(200,{'ok':True,'valid_count':len(parsed),'created':0,'preview':True});return
     for rec,lineno in parsed:
      c.execute('insert into records values(?,?,?,?,?)',(rec['id'],'tasks',json.dumps(rec,ensure_ascii=False),1,now()))
      audit(c,u['id'],'import_create','tasks',rec['id'],None,rec)
     c.commit();book.close();self.response(200,{'ok':True,'created':len(parsed),'errors':[]});return
    if path!='/api/save':self.response(404,{'error':'Không tìm thấy.'});return
    k=data.get('kind');r=data.get('record')
    if k not in KINDS:raise ValueError('Loại hồ sơ không hợp lệ.')
    if not isinstance(r,dict):raise ValueError('Dữ liệu không hợp lệ.')
    original_id=str(r.get('original_id') or r.get('id') or '').strip() if k=='personnel' else str(r.get('id') or '')
    rid=str(r.get('id') or secrets.token_hex(10)).strip()
    row=c.execute('select * from records where id=?',(original_id if k=='personnel' and original_id else rid,)).fetchone();old=json.loads(row['payload']) if row else None
    if k=='personnel' and row and row['kind']!='personnel':raise ValueError('Mã nhân sự gốc không hợp lệ.')
    if k=='personnel' and rid!=original_id:
     collision=c.execute('select kind from records where id=?',(rid,)).fetchone()
     if collision:raise ValueError('Mã nhân sự mới đã tồn tại. Hãy chọn mã khác.')
     user_collision=c.execute('select 1 from users where id=?',(rid,)).fetchone()
     if user_collision and not c.execute('select 1 from users where id=?',(original_id,)).fetchone():raise ValueError('Mã này đã được dùng làm tên đăng nhập.')
    if row and row['kind']!=k:raise ValueError('Mã bản ghi trùng loại khác.')
    if row and data.get('revision')!=row['rev']:self.response(409,{'error':'Người khác đã cập nhật. Tải lại và kiểm tra trước khi sửa.'});return
    r['id']=rid
    if k=='personnel' and u['role']=='admin':
     r['confirmed']='Đã xác nhận'
     r['confirmed_by']=u['id']
     r['confirmed_at']=now()
    if k=='tasks':
     if old:
      r['task_code']=old.get('task_code') or next_task_code(c,r.get('dept') or old.get('dept'))
      if not old.get('assigned_by'):
       created=c.execute("select actor from audit where kind='tasks' and rid=? and action in ('create','import_create') order by seq limit 1",(rid,)).fetchone()
       old['assigned_by']=created['actor'] if created else ''
      r['assigned_by']=old.get('assigned_by') or ''
      # One-time compatibility migration: prior owner was the executor; original assigner becomes responsible where available.
      if not old.get('executor'):
       r['executor']=old.get('owner') or r.get('executor') or ''
       prior=old.get('assigned_by') or ''
       eligible=c.execute("select 1 from users where id=? and active=1 and role<>'admin'",(prior,)).fetchone()
       r['owner']=prior if eligible else (old.get('owner') or r.get('owner') or '')
     else:
      r['task_code']=next_task_code(c,r.get('dept'))
      r['assigned_by']=u['id']
    # Phân quyền theo từng vùng và bảo toàn trường ngoài phạm vi sửa
    # được thực hiện tập trung trong authorize(); không xóa điểm trước bước này.
    if k=='tasks' and is_dept_supervisor_person(u) and u['role'] not in MANAGERS|{'coordinator'}:
     for field_name in ('owner','executor'):
      if old and r.get(field_name)==old.get(field_name):
       continue
      if not str(r.get(field_name) or '').strip():
       continue
      person=person_for_id(c,r.get(field_name,''))
      if not person or normalize_dept(person.get('dept'))!=normalize_dept(u.get('dept')):
       raise ValueError('Trưởng ban/Phó ban chỉ được phân công nhân sự thuộc ban mình; phối hợp liên ban thực hiện qua chức năng Phối hợp liên ban.')
    # Apply role permissions first. authorize() restores protected acceptance
    # fields for executors before comparing them, so routine progress saves
    # cannot be rejected because the server recalculated the derived work_score.
    r=authorize(u,k,r,old)
    validate(k,r,c)
    r.pop('_rev',None);r.pop('_updated',None)
    if row and k=='personnel' and rid!=original_id:
     # Migrate employee-code references while preserving historical audit entries.
     for refrow in c.execute('select id,kind,payload from records').fetchall():
      payload=json.loads(refrow['payload']);changed=False
      for key in ('owner','confirmer','assigned_by','sender','receiver','approver'):
       if payload.get(key)==original_id:payload[key]=rid;changed=True
      if changed:c.execute('update records set payload=?,rev=rev+1,updated=? where id=?',(json.dumps(payload,ensure_ascii=False),now(),refrow['id']))
     # If a login account uses the employee code, rename it and keep active sessions valid.
     if c.execute('select 1 from users where id=?',(original_id,)).fetchone():
      c.execute('update users set id=? where id=?',(rid,original_id));c.execute('update sessions set uid=? where uid=?',(rid,original_id))
     c.execute('update records set id=?,payload=?,rev=rev+1,updated=? where id=?',(rid,json.dumps(r,ensure_ascii=False),now(),original_id))
    elif row:c.execute('update records set payload=?,rev=rev+1,updated=? where id=?',(json.dumps(r,ensure_ascii=False),now(),rid))
    else:c.execute('insert into records values(?,?,?,?,?)',(rid,k,json.dumps(r,ensure_ascii=False),1,now()))
    audit(c,u['id'],'update' if old else 'create',k,rid,old,r);c.commit();self.response(200,{'ok':True,'id':rid})
  except (ValueError,TypeError,sqlite3.IntegrityError) as e:self.response(400,{'error':str(e)})
  except Exception:self.response(500,{'error':'Không lưu được. Quản trị cần kiểm tra nhật ký máy chủ.'})
if __name__=='__main__':
 init();host=os.environ.get('TTB_HOST','0.0.0.0');port=int(os.environ.get('TTB_PORT','8765'))
 print(f'Mở http://{host}:{port}');ThreadingHTTPServer((host,port),Handler).serve_forever()
