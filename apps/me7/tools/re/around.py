import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import sys,bisect
sys.argv=[sys.argv[0]]+sys.argv[1:]
from ann import ins,addrs,nm,names
import re
for s in sys.argv[1:]:
    a=int(s.split(':')[0],16); bb=int(s.split(':')[1]) if ':' in s else 6; af=int(s.split(':')[2]) if s.count(':')>1 else 8
    k=bisect.bisect_left(addrs,a)
    print('== %06X'%a)
    for x in ins[k-bb:k+af]:
        if not x[2].startswith('EXTP'): print('   %06X %s'%(x[0],nm(x[2])))
