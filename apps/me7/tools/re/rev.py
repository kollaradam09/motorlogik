import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import pickle,re,struct,bisect
from ann import ins,addrs,nm
b=open(os.environ['ME7_BIN'],'rb').read()
lo,hi=int(sys.argv[1],16),int(sys.argv[2],16)
cals=[int(x,16) for x in sys.argv[3].split()]
for c in cals:
    a=0x800000+c; w=struct.unpack_from('<H',b,c)[0]
    print('### %05X  byte=%d word=%d (%.1f hPa if 1/25.6)'%(c,b[c],w,w/25.6))
    for k,x in enumerate(ins):
        if lo<=x[0]<=hi and ('[%06X]'%a) in x[2]:
            for y in ins[k-3:k+3]:
                if not y[2].startswith('EXTP'): print('    %06X %s'%(y[0],nm(y[2])))
            print('    ..')
