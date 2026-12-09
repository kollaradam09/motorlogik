import os
import pickle,re,collections
ins=pickle.load(open('ori.pkl','rb'))
P=set(int(x,16) for x in open(os.environ.get('ME7_PTYPE','ptype.txt')).readline().split(':')[1].split())
conf=set()
for line in open(os.environ.get('ME7_PTYPE','ptype.txt')):
    m=re.match(r' (8[0-9A-F]{5}) \(file',line)
    if m: conf.add(int(m.group(1),16))
# split into functions at RETS/RET
funcs=[];cur=[]
for x in ins:
    cur.append(x)
    if x[2] in ('RETS','RET','RETI'): funcs.append(cur); cur=[]
out=[]
for f in funcs:
    mems=[int(m,16) for x in f for m in re.findall(r'\[([0-9A-F]{6})\]',x[2])]
    if not any(m in P for m in mems): continue
    cal=sorted(set(m for m in mems if 0x810000<=m<0x830000 and m not in conf))
    imm12=[]
    for x in f:
        m=re.match(r'MOV R12,#([0-9A-F]{4})',x[2])
        if m: imm12.append(x[2])
    out.append((f[0][0],f[-1][0],len(f),[m for m in set(mems) if m in P],cal))
tot=set()
for a,b,n,p,c in out:
    tot|=set(c)
    print('%06X-%06X n=%d P=%s cal=%s'%(a,b,n,' '.join('%06X'%x for x in sorted(p))[:80],' '.join('%05X'%(x-0x800000) for x in c)))
print('functions',len(out),'unreviewed cal refs',len(tot))
