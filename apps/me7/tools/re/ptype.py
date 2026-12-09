import pickle,re,collections,sys,json
ins=pickle.load(open('ori.pkl','rb'))
DPP=[0x204,0x205,0xE0,0x3]
def iscal(m): return 0x810000<=m<0x820000 or 0x820000<=m<0x830000
def isram(m): return 0x380000<=m<0x390000 or 0xF000<=m<0xFE00
P=set(int(x,16) for x in sys.argv[1].split(','))
WIDEN=len(sys.argv)>2
FILT={0x006CAE,0x006D1C}
HYST={0x834522,0x834472,0x83441C}
R=lambda s:int(s[1:])
MEM=r'\[([0-9A-F]{6})\]'
def run(P, final=False):
    cal=collections.defaultdict(set)   # calib addr -> evidence
    maps=collections.defaultdict(set)
    imm=[]
    newP=set()
    T={}; S={}; last12=last13=None; PUSH=[]
    for k,(a,n,t,info) in enumerate(ins):
        if t in ('RETS','RET','RETI') or t.startswith('JMPS'):
            T={}; S={} if t.startswith('RET') else S; continue
        m=re.match(r'(MOV|MOVBZ|MOVBS) (R\d+),'+MEM+'$',t)
        if m:
            r=R(m.group(2)); M=int(m.group(3),16)
            T[r]=('P',M) if M in P else (('C',M) if iscal(M) else (('V',M) if isram(M) else None)); continue
        m=re.match(r'(MOV|MOVB) '+MEM+r',(R\d+|RL\d)$',t)
        if m:
            M=int(m.group(2),16); rs=m.group(3); r=R(rs) if rs.startswith('R') and not rs.startswith('RL') else int(rs[2:])
            v=T.get(r)
            if v and v[0]=='P' and isram(M) and M not in P: newP.add(M)
            if M in P and v:
                if v[0]=='C': cal[v[1]].add('stored into pressure %06X at %06X'%(M,a))
                if v[0]=='L': maps[v[1]].add('values stored into pressure %06X at %06X'%(M,a))
                if v[0]=='I': imm.append((a,v[1],'stored into %06X'%M))
            continue
        m=re.match(r'MOV (R\d+),(R\d+)$',t)
        if m: T[R(m.group(1))]=T.get(R(m.group(2))); continue
        m=re.match(r'MOV (R\d+),#(\d+)$',t)
        if m and T.get(R(m.group(1))) and T[R(m.group(1))][0]=='P' and m.group(2)=='0': continue
        m=re.match(r'MOV (R\d+),#([0-9A-F]{4})$',t)
        if m:
            r=R(m.group(1)); v=int(m.group(2),16)
            if r==12: last12=v
            if r==13: last13=v
            if v in (0,0xFFFF,0x7FFF,0x8000) and T.get(r) and T[r][0]=='P': continue
            T[r]=('I',v,a); continue
        m=re.match(r'MOV \[R0\+#([0-9A-F]{4})\],(R\d+)$',t)
        if m: S[int(m.group(1),16)]=T.get(R(m.group(2))); continue
        m=re.match(r'MOV \[R0\],(R\d+)$',t)
        if m: S[0]=T.get(R(m.group(1))); continue
        m=re.match(r'MOV (R\d+),\[R0\+#([0-9A-F]{4})\]$',t)
        if m: T[R(m.group(1))]=S.get(int(m.group(2),16)); continue
        m=re.match(r'MOV (R\d+),\[R0\]$',t)
        if m: T[R(m.group(1))]=S.get(0); continue
        m=re.match(r'(ADD|SUB|CMP|ADDC|SUBC) (R\d+),'+MEM+'$',t)
        if m:
            r=R(m.group(2)); M=int(m.group(3),16); v=T.get(r)
            if v and v[0]=='P' and iscal(M): cal[M].add('%s with pressure %06X at %06X'%(m.group(1),v[1],a))
            if M in P and v and v[0]=='C': cal[v[1]].add('%s with pressure %06X at %06X'%(m.group(1),M,a))
            if M in P and v and v[0]=='L': maps[v[1]].add('values %s with pressure at %06X'%(m.group(1),a))
            if WIDEN and M in P and v and v[0]=='V' and v[1] not in P: newP.add(v[1])
            if WIDEN and v and v[0]=='P' and isram(M) and M not in P: newP.add(M)
            if M in P and v and v[0]=='I': imm.append((a,v[1],'%s with %06X'%(m.group(1),M)))
            if v and v[0]=='P' and M in P: pass
            if m.group(1) in ('ADD','SUB') and v and v[0]!='P' and M in P: T[r]=('P',M)
            continue
        m=re.match(r'(ADD|SUB|CMP) (R\d+),(R\d+)$',t)
        if m:
            x,y=R(m.group(2)),R(m.group(3)); vx,vy=T.get(x),T.get(y)
            for p,q in ((vx,vy),(vy,vx)):
                if p and p[0]=='P' and q:
                    if q[0]=='C': cal[q[1]].add('%s reg with pressure %06X at %06X'%(m.group(1),p[1],a))
                    if q[0]=='L': maps[q[1]].add('values %s with pressure %06X at %06X'%(m.group(1),p[1],a))
                    if WIDEN and q[0]=='V' and q[1] not in P: newP.add(q[1])
                    if q[0]=='I': imm.append((a,q[1],'%s with %06X'%(m.group(1),p[1])))
            if m.group(1)!='CMP' and vy and vy[0]=='P': T[x]=vy
            continue
        m=re.match(r'(CMPB|ADDB|SUBB) (RL|RH)(\d),'+MEM+'$',t)
        if m:
            r=int(m.group(3)); M=int(m.group(4),16); v=T.get(r)
            if v and v[0]=='P' and iscal(M): cal[M].add('%s (byte) with pressure %06X>>8 at %06X'%(m.group(1),v[1],a))
            if M in P and v and v[0]=='C': cal[v[1]].add('%s (byte) with pressure %06X at %06X'%(m.group(1),M,a))
            continue
        m=re.match(r'(MOVB|MOVBZ) (RL|RH)(\d),'+MEM+'$',t)
        if m:
            r=int(m.group(3)); M=int(m.group(4),16)
            T[r]=('P',M) if M in P else (('C',M) if iscal(M) else None); continue
        m=re.match(r'(CMP|ADD|SUB) (R\d+),#([0-9A-F]{4})$',t)
        if m:
            v=T.get(R(m.group(2)))
            if v and v[0]=='P': imm.append((a,int(m.group(3),16),'%s on pressure %06X'%(m.group(1),v[1])))
            continue
        m=re.match(r'(SHL|SHR|ASHR) (R\d+),#',t)
        if m: continue
        m=re.match(r'MULU? (R\d+),(R\d+)',t)
        if m: T.pop(R(m.group(1)),None); T.pop(R(m.group(2)),None); continue
        m=re.match(r'MOV \[-R0\],(R\d+)$',t)
        if m: PUSH.append(T.get(R(m.group(1)))); continue
        if t.startswith('CALLS'):
            tgt=info['call']; tab=None
            if tgt in FILT and T.get(13) and T[13][0]=='P':
                for r in (1,2,3,10,11,12,13,14,15): T.pop(r,None)
                T[4]=T[5]=('P',T[13][1] if False else 0); PUSH=[]; last12=last13=None; continue
            if tgt in HYST:
                vs=[T.get(r) for r in (13,14,15)]
                if any(v and v[0]=='P' for v in vs):
                    for v in vs:
                        if v and v[0]=='C': cal[v[1]].add('hysteresis compare with pressure at %06X'%a)
                        if v and v[0]=='V' and WIDEN: newP.add(v[1])
            if tgt==0x007C6A:
                for v in PUSH:
                    if v and v[0]=='P': maps[((DPP[T[13][1]>>14]<<14)|(T[13][1]&0x3FFF)) if T.get(13) and T[13][0]=='I' else 0].add('stack input pressure at %06X'%a)
            PUSH=[]
            if 0x825800<=tgt<0x826600 and last12 is not None and last13 is not None and last13 in (0x204,0x205,0x206,0x207):
                tab=(last13<<14)|(last12&0x3FFF); ax={14:'x',15:'y'}
            elif 0x7000<=tgt<0x8000 and last12 is not None:
                tab=(DPP[last12>>14]<<14)|(last12&0x3FFF); ax={13:'x',14:'y'}
            if tab:
                for r,nm in ax.items():
                    v=T.get(r)
                    if v and v[0]=='P': maps[tab].add('%s-axis input pressure %06X at %06X'%(nm,v[1],a))
            for r in (1,2,3,4,5,10,11,12,13,14,15): T.pop(r,None)
            if tab: T[4]=('L',tab)
            last12=last13=None
            continue
        # any other write to a register: clear it
        m=re.match(r'\w+ (R\d+),',t)
        if m: T.pop(R(m.group(1)),None)
    return cal,maps,imm,newP
for it in range(12):
    cal,maps,imm,newP=run(P)
    if not newP: break
    P|=newP
print('PRESSURE RAM:',' '.join('%06X'%x for x in sorted(P)))
print('CAL:')
for c in sorted(cal): print(' %06X (file %05X)'%(c,c-0x800000),'; '.join(sorted(cal[c]))[:300])
print('MAPS:')
for c in sorted(maps): print(' %06X (file %05X)'%(c,c-0x800000),'; '.join(sorted(maps[c]))[:300])
print('IMM:')
for x in sorted(set(imm)): print(' %06X #%04X (%d) %s'%(x[0],x[1],x[1],x[2]))
