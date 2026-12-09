import sys,pickle,bisect
ins=pickle.load(open(sys.argv[1],'rb'))
addrs=[x[0] for x in ins]
for s in sys.argv[2:]:
    a=int(s.split(':')[0],16); before=int(s.split(':')[1]) if ':' in s else 10; after=int(s.split(':')[2]) if s.count(':')>1 else 20
    k=bisect.bisect_left(addrs,a)
    for x in ins[max(0,k-before):k+after]: print('%06X  %s'%(x[0],x[2]))
    print('----')
