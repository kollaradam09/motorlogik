import os
import sys,pickle,bisect,re,csv
ins=pickle.load(open('ori.pkl','rb')); addrs=[x[0] for x in ins]
names={}
for row in (csv.reader(open(os.environ['ME7_CSV'],encoding='latin-1'),delimiter=';') if os.environ.get('ME7_CSV') else []):
    if row and row[0].startswith('$'):
        try: names[0x800000+int(row[0][1:],16)]=row[2] or row[1][:20]
        except: pass
extra={0x814ED8:'DSLGRAD',0x814EDA:'DSLOFS',0x81BFC8:'DPDSVLU?'}
names.update(extra)
def nm(t):
    def r(m):
        a=int(m.group(1),16); return '[%06X%s]'%(a,'='+names[a] if a in names else '')
    return re.sub(r'\[([0-9A-F]{6})\]',r,t)
def show(a0,a1):
    k=bisect.bisect_left(addrs,a0); last12=None
    while k<len(ins) and ins[k][0]<a1:
        a,n,t,info=ins[k]; extra=''
        m=re.match(r'MOV R12,#([0-9A-F]{4})',t)
        if m: last12=int(m.group(1),16)
        m=re.match(r'MOV R13,#([0-9A-F]{4})',t)
        if m and last12 is not None:
            p=(int(m.group(1),16)<<14)|(last12&0x3FFF); extra='   ; map %06X%s'%(p,'='+names[p] if p in names else '')
        print('%06X  %s%s'%(a,nm(t),extra)); k+=1
if __name__=='__main__':
    show(int(sys.argv[1],16),int(sys.argv[2],16))
