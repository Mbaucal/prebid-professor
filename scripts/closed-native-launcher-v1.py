"""Execute an exact hashed local plan in a fresh private user/network namespace."""
import argparse,hashlib,json,os,subprocess,sys,traceback
from pathlib import Path
P=argparse.ArgumentParser();P.add_argument('--plan',type=Path,required=True);P.add_argument('--expected-plan-sha',required=True);P.add_argument('--output',type=Path,required=True);P.add_argument('--inside-child',action='store_true');a=P.parse_args()
sha=lambda x:hashlib.sha256(x).hexdigest()
raw=a.plan.read_bytes();assert sha(raw)==a.expected_plan_sha
plan=json.loads(raw);root=Path(plan['root']);out=a.output.resolve()
sys.path.insert(0,str(root/'tests/runtime341'))
from native_http import network_snapshot,assert_private_network,enable_private_loopback
from network_topology import compare_parent_topology
assert type(plan.get('loopbackEnabled',False)) is bool
loopback=plan.get('loopbackEnabled',False)
proof={'status':'FAIL','scope':plan['scope'],'planSha256':sha(raw),'launcherSha256':sha(Path(__file__).read_bytes()),'sourceHead':plan['head'],'closeFds':True,'fallbackUsed':False,'loopbackEnabled':loopback}
def verify():
 assert subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True).strip()==plan['head']
 for name,digest in plan['files'].items():assert sha((root/name).read_bytes())==digest,name
verify()
if a.inside_child:
 try:
  assert not any('PROXY' in k.upper() or k in ['DBUS_SESSION_BUS_ADDRESS','DBUS_SYSTEM_BUS_ADDRESS','DISPLAY','WAYLAND_DISPLAY','SESSION_MANAGER','XAUTHORITY','XDG_RUNTIME_DIR'] for k in os.environ)
  parent=json.loads((out/'parent-before.json').read_text());fresh=network_snapshot();assert_private_network(fresh,parent,loopback_up=False);proof['privateFreshBefore']=fresh
  if loopback:
   down,up=enable_private_loopback(parent);proof['privateLoopbackTransition']={'before':down,'after':up}
  before=network_snapshot();assert_private_network(before,parent,loopback_up=loopback);proof['privateBefore']=before;proof['privateTopologyChecks']=[]
  proof['commands']=[]
  for n,command in enumerate(plan['commands']):
   verify()
   with (out/('command-'+str(n)+'.stdout.log')).open('w') as so,(out/('command-'+str(n)+'.stderr.log')).open('w') as se:
    p=subprocess.run(command,cwd=root,env=os.environ.copy(),stdin=subprocess.DEVNULL,stdout=so,stderr=se,close_fds=True,check=False)
   proof['commands'].append({'command':command,'exitCode':p.returncode});assert p.returncode==0,command
   verify();after=network_snapshot();assert_private_network(after,parent,loopback_up=loopback)
   comparison=compare_parent_topology(before,after);proof['privateTopologyChecks'].append(comparison);assert comparison['topologyUnchanged']
  proof.update(privateAfter=after,status='PASS')
 except BaseException as e:proof.update(error=str(e),traceback=traceback.format_exc())
 (out/'child-proof.json').write_text(json.dumps(proof,indent=2)+'\n');sys.exit(0 if proof['status']=='PASS' else 1)
assert not out.exists(),'Fresh output required';out.mkdir(parents=True)
try:
 before=network_snapshot();(out/'parent-before.json').write_text(json.dumps(before,indent=2)+'\n');(out/'plan.copy.json').write_bytes(raw)
 keep={'PATH','HOME','USER','LOGNAME','LANG','LC_ALL','LC_CTYPE','TZ','TMPDIR','PLAYWRIGHT_BROWSERS_PATH','PYTHONDONTWRITEBYTECODE','CHROMIUM_PATH'}
 env={k:v for k,v in os.environ.items() if k in keep};env['PYTHONDONTWRITEBYTECODE']='1';proof['removedEnvironmentNames']=sorted(set(os.environ)-set(env))
 command=['unshare','--user','--map-root-user','--net',sys.executable,'-B',str(Path(__file__).resolve()),'--plan',str(a.plan.resolve()),'--expected-plan-sha',sha(raw),'--output',str(out),'--inside-child']
 with (out/'child.stdout.log').open('w') as so,(out/'child.stderr.log').open('w') as se:p=subprocess.run(command,env=env,stdin=subprocess.DEVNULL,stdout=so,stderr=se,close_fds=True,check=False)
 proof['childExitCode']=p.returncode;proof['child']=json.loads((out/'child-proof.json').read_text()) if (out/'child-proof.json').exists() else {};proof['parentTopology']=compare_parent_topology(before,network_snapshot());verify();assert a.plan.read_bytes()==raw
 assert p.returncode==0 and proof['child'].get('status')=='PASS' and proof['parentTopology']['topologyUnchanged'];proof['status']='PASS'
except BaseException as e:proof.update(error=str(e),traceback=traceback.format_exc())
(out/'execution-proof.json').write_text(json.dumps(proof,indent=2)+'\n');print(json.dumps({k:proof.get(k) for k in ['status','childExitCode','error']}));sys.exit(0 if proof['status']=='PASS' else 1)
