import subprocess,os,pathlib,time,json,urllib.request,urllib.error,http.cookiejar,datetime,tempfile,sys

ROOT=pathlib.Path(__file__).resolve().parent;tmp=tempfile.TemporaryDirectory();port='8876'
p=subprocess.Popen([sys.executable,str(ROOT/'server.py')],env={**os.environ,'TTB_DATA_DIR':tmp.name,'TTB_PORT':port},stdout=subprocess.DEVNULL)
BASE='http://127.0.0.1:'+port
class Client:
 def __init__(self):self.o=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()));self.csrf=''
 def call(self,path,data=None):
  h={'X-CSRF-Token':self.csrf,'Content-Type':'application/json'}
  try:
   r=self.o.open(urllib.request.Request(BASE+'/api/'+path,data=json.dumps(data).encode() if data is not None else None,headers=h));return r.status,json.loads(r.read())
  except urllib.error.HTTPError as e:return e.code,json.loads(e.read())
 def login(self,u,pw):
  assert self.call('login',{'username':u,'password':pw})[0]==200
  status,v=self.call('state');self.csrf=v['csrf'];return v
 def change(self,pw):assert self.call('password',{'current':pw,'password':'TestPassword_12345'})[0]==200
 def save(self,k,r,rev=None):return self.call('save',{'kind':k,'record':r,'revision':rev})
try:
 for i in range(70):
  try:urllib.request.urlopen(BASE);break
  except Exception:time.sleep(.1)
 creds=(pathlib.Path(tmp.name)/'TAI_KHOAN_KHOI_TAO.txt').read_text().splitlines()[1:];creds=dict(x.split(': ',1) for x in creds)
 admin=Client();admin.login('quan_tri',creds['quan_tri']);admin.change(creds['quan_tri'])
 for name,role,dept in [('ceo','ceo','Lãnh đạo'),('acct','accountant','Ban Kế toán'),('staff','staff','Ban Kế toán'),('head','head','Ban Kế toán'),('fin','finance','Ban Tài chính Đầu tư')]:assert admin.call('users',{'id':name,'name':name,'role':role,'dept':dept,'password':'InitPassword_1234'})[0]==200
 clients={}
 for name in ['ceo','acct','staff','head','fin']:
  cl=Client();cl.login(name,'InitPassword_1234');cl.change('InitPassword_1234');clients[name]=cl
 ceo,acct,staff,head,fin=[clients[n] for n in ['ceo','acct','staff','head','fin']]
 assert len(ceo.call('state')[1]['data']['personnel'])==55
 record={'title':'Test giao việc','owner':'staff','dept':'Ban Kế toán','priority':'P1','due':'2026-11-13T15:00','expected':'10 hồ sơ','status':'doing','weight':100,'period':'week'}
 st,v=ceo.save('tasks',record);assert st==200,(st,v);rid=v['id'];assert v['id'] and next(x for x in ceo.call('state')[1]['data']['tasks'] if x['id']==rid)['task_code']=='KT-001'
 tasks=ceo.call('state')[1]['data']['tasks'];r=next(x for x in tasks if x['id']==rid);rev=r['_rev']
 assert staff.save('tasks',{**r,'due':'2026-11-15T15:00'},rev)[0]==400
 assert staff.save('tasks',{**r,'status':'accepted','result':'done','evidence':'test'},rev)[0]==400
 assert staff.save('tasks',{**r,'completion':100},rev)[0]==400
 assert staff.save('tasks',{**r,'status':'submitted','result':'done','confirmer':'staff'},rev)[0]==200
 rr=next(x for x in ceo.call('state')[1]['data']['tasks'] if x['id']==rid)
 assert head.save('tasks',{**rr,'status':'accepted','completion':100,'quality':20,'timing':20},rr['_rev'])[0]==200
 assert ceo.save('tasks',r,rev)[0]==409
 assert head.save('tasks',{**record,'dept':'Ban khác'})[0]==400
 day=datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=7))).date().isoformat()
 cash={'title':'Số dư kiểm thử','type':'opening','entity':'Pháp nhân kiểm thử','amount':1000000000,'date':day,'status':'verified','evidence':'Căn cứ kiểm thử'}
 assert ceo.save('finance',cash)[0]==400
 assert acct.save('finance',cash)[0]==200
 assert acct.save('finance',cash)[0]==400
 c=acct.call('state')[1]['data']['finance'][0]
 assert fin.save('finance',{**c,'status':'pending','amount':10},c['_rev'])[0]==400
 assert staff.call('state')[1]['data']['finance']==[]
 decision={'title':'Quyết định thử','owner':'staff','approver':'staff','due':'2026-11-13T12:00','dept':'Ban Kế toán','status':'approved'}
 assert staff.save('decisions',decision)[0]==400
 decision.update(approver='ceo',status='pending');st,v=staff.save('decisions',decision);assert st==200
 ds=next(x for x in ceo.call('state')[1]['data']['decisions'] if x['id']==v['id']);assert ceo.save('decisions',{**ds,'status':'approved'},ds['_rev'])[0]==200
 assert admin.call('deactivate',{'id':'staff'})[0]==200
 assert staff.call('state')[0]==401
 assert len(ceo.call('state')[1]['data']['audit'])>10
 print('PASS: khởi tạo 55 hồ sơ; đăng nhập/đổi mật khẩu; cấp/khóa tài khoản; quyền xem tài chính; chống tự nghiệm thu/sửa điểm; nghiệm thu trưởng ban; xung đột sửa đồng thời; xác nhận và chống hạ trạng thái số dư; quyền quyết định; lịch sử.')
finally:p.terminate();p.wait();tmp.cleanup()
