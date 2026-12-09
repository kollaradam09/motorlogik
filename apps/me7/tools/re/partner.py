import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import pickle,re,struct
ins=pickle.load(open('ori.pkl','rb'))
b=open(os.environ['ME7_BIN'],'rb').read()
P=set(int(x,16) for x in open(os.environ.get('ME7_PTYPE','ptype.txt')).readline().split(':')[1].split())
want=set(int(x,16) for x in open(sys.argv[1]).read().split())
# per instruction, track last load source of each reg (linear)
src={}
rows={}
for k,(a,n,t,info) in enumerate(ins):
    if t.startswith('RET'): src={}
    for c in re.findall(r'\[([0-9A-F]{6})\]',t):
        c=int(c,16)
        if c-0x800000 in want:
            m=re.match(r'(\w+) (R[LH]?\d+),\[',t) or re.match(r'(\w+) \[[0-9A-F]{6}\],(R[LH]?\d+)',t)
            partner=''
            if m:
                r=m.group(2); r2=re.sub(r'R[LH]','R',r)
                if m.group(1).startswith('MOV') and ',[' in t:
                    # find next use of r
                    for y in ins[k+1:k+5]:
                        if re.search(r'\b'+r2+r'\b',y[2]) or re.search(r'\b'+r+r'\b',y[2]):
                            partner='-> '+y[2]; break
                else: partner='with '+str(src.get(r2,'?'))
            rows.setdefault(c-0x800000,[]).append('%06X %s %s'%(a,t,partner))
    m=re.match(r'MOV(?:BZ|BS|B)? (R[LH]?\d+),\[([0-9A-F]{6})\]',t)
    if m: src[re.sub(r'R[LH]','R',m.group(1))]=m.group(2)+('*P' if int(m.group(2),16) in P else '')
for c in sorted(rows):
    w=struct.unpack_from('<H',b,c)[0]
    print('%05X b=%d w=%d | %s'%(c,b[c],w,' || '.join(rows[c][:3])[:260]))
