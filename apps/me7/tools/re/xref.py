import sys, pickle; sys.path.insert(0,'.')
from c167 import *
f=sys.argv[1]; out=sys.argv[2]
b=open(f,'rb').read()
ins=[]
for rng in ((0x0,0x10000),(0x20000,len(b))):
    for a,n,t,info in sweep(b,*rng):
        ins.append((a,n,t,info))
pickle.dump(ins,open(out,'wb'))
print(len(ins))
