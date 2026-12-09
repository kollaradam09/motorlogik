import pickle,re,sys
ins=pickle.load(open('ori.pkl','rb'))
DPP=[0x204,0x205,0xE0,0x3]
out=[]
src={}
last12=last13=None
for k,(a,n,t,info) in enumerate(ins):
    m=re.match(r'MOV(?:BZ|BS)? (R1[2-5]),(\[[0-9A-F]{6}\]|R\d+|#[0-9A-F]{4})$',t)
    if m:
        r=m.group(1); s=m.group(2)
        if r=='R12' and s[0]=='#': last12=int(s[1:],16)
        if r=='R13' and s[0]=='#': last13=int(s[1:],16)
        src[r]=s
    if t.startswith('CALLS'):
        tgt=info['call']; tab=None
        if 0x825800<=tgt<0x826600 and last12 is not None and last13 in (0x204,0x205,0x206,0x207):
            tab=(last13<<14)|(last12&0x3FFF); x,y=src.get('R14'),src.get('R15')
        elif 0x7000<=tgt<0x8000 and last12 is not None:
            tab=(DPP[last12>>14]<<14)|(last12&0x3FFF); x,y=src.get('R13'),src.get('R14')
        if tab: out.append((a,tgt,tab,x,y))
        src={}; last12=last13=None
import pickle; pickle.dump(out,open('lookups.pkl','wb'))
for o in out: print('%06X call %06X table %06X (file %05X) x=%s y=%s'%(o[0],o[1],o[2],o[2]-0x800000,o[3],o[4]))
