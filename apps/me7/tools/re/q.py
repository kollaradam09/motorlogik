import sys,pickle,re
ins=pickle.load(open(sys.argv[1],'rb'))
pat=sys.argv[2]
for k,(a,n,t,info) in enumerate(ins):
    if re.search(pat,t):
        print('%06X  %s'%(a,t))
