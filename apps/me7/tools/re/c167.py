# Minimal C166/C167 disassembler for ME7 analysis (linear sweep).
import struct
DPP = [0x204, 0x205, 0xE0, 0x3]
ALU = ['ADD','ADDC','SUB','SUBC','CMP','XOR','AND','OR']
CC = ['cc_UC','cc_NET','cc_Z','cc_NZ','cc_V','cc_NV','cc_N','cc_NN','cc_C','cc_NC','cc_SGT','cc_SLE','cc_SLT','cc_SGE','cc_UGT','cc_ULE']
CC[2]='cc_EQ';CC[3]='cc_NE';CC[8]='cc_ULT';CC[9]='cc_UGE'
SFR = {0x00:'DPP0',0x01:'DPP1',0x02:'DPP2',0x03:'DPP3',0x04:'CSP',0x06:'MDH',0x07:'MDL',0x08:'CP',0x09:'SP',0x88:'PSW',0x87:'MDC',0x08:'CP'}
def L4(op):
    hi,lo = op>>4, op&15
    if lo in (0x0,0x1,0x8,0x9,0xB,0xC,0xD,0xE,0xF): return 2
    if lo in (0x2,0x3,0x4,0x5,0x6,0x7,0xA): return 4
    return 2
def reg(r, byte=False):
    if r>=0xF0:
        n=r&15
        return ('RL%d'%(n//2) if n%2==0 else 'RH%d'%(n//2)) if byte else 'R%d'%n
    return SFR.get(r, 'SFR_%02X'%r)
def rw(n): return 'R%d'%n
def rb(n): return ('RL%d'%(n//2) if n%2==0 else 'RH%d'%(n//2))
def phys(m, page=None):
    if page is not None: return (page<<14)|(m&0x3FFF)
    return (DPP[m>>14]<<14)|(m&0x3FFF)
def dis(b, i, page=None, seg=None):
    """returns (length, text, info dict)"""
    op=b[i]; n=L4(op); x=b[i+1]; hi,lo=op>>4,op&15
    w = struct.unpack_from('<H',b,i+2)[0] if n==4 else None
    info={}
    def memref(m):
        if seg is not None: a=(seg<<16)|m
        else: a=phys(m,page)
        info['mem']=a; return '[%06X]'%a
    t='?? %02X'%op
    if hi<8 and lo in (0,1):
        f=ALU[hi]+('B' if lo else ''); r=rb if lo else rw
        t='%s %s,%s'%(f,r(x>>4),r(x&15))
    elif hi<8 and lo in (2,3):
        t='%s%s %s,%s'%(ALU[hi],'B' if lo==3 else '',reg(x,lo==3),memref(w))
    elif hi<8 and lo in (4,5):
        t='%s%s %s,%s'%(ALU[hi],'B' if lo==5 else '',memref(w),reg(x,lo==5))
    elif hi<8 and lo in (6,7):
        info['imm']=w if lo==6 else w&0xFF
        t='%s%s %s,#%04X'%(ALU[hi],'B' if lo==7 else '',reg(x,lo==7),info['imm'])
    elif hi<8 and lo in (8,9):
        r=rb if lo==9 else rw; f=ALU[hi]+('B' if lo==9 else '')
        m=(x>>2)&3; k=x&3 if m!=1 else x&7
        if (x&0x0C)==0x08: t='%s %s,[R%d]'%(f,r(x>>4),x&3)
        elif (x&0x0C)==0x0C: t='%s %s,[R%d+]'%(f,r(x>>4),x&3)
        else: t='%s %s,#%d'%(f,r(x>>4),x&7)
    elif lo==0xD: rel=x-256 if x>127 else x; t='JMPR %s,%06X'%(CC[hi],i+2+2*rel); info['jmp']=i+2+2*rel
    elif lo==0xE: t='BCLR %s.%d'%(reg(x) if x>=0xF0 else 'bit_%02X'%x,hi)
    elif lo==0xF: t='BSET %s.%d'%(reg(x) if x>=0xF0 else 'bit_%02X'%x,hi)
    elif op in (0x0B,0x1B): t='%s R%d,R%d'%('MUL' if op==0x0B else 'MULU',x>>4,x&15)
    elif op in (0x4B,0x5B,0x6B,0x7B): t='%s R%d'%({0x4B:'DIV',0x5B:'DIVU',0x6B:'DIVL',0x7B:'DIVLU'}[op],x>>4)
    elif op==0x2B: t='PRIOR R%d,R%d'%(x>>4,x&15)
    elif op in (0x0C,0x2C,0x4C,0x6C,0xAC): t='%s R%d,R%d'%({0x0C:'ROL',0x2C:'ROR',0x4C:'SHL',0x6C:'SHR',0xAC:'ASHR'}[op],x>>4,x&15)
    elif op in (0x1C,0x3C,0x5C,0x7C,0xBC): t='%s R%d,#%d'%({0x1C:'ROL',0x3C:'ROR',0x5C:'SHL',0x7C:'SHR',0xBC:'ASHR'}[op],x&15,x>>4)
    elif op in (0x80,0x90,0xA0,0xB0): t='%s R%d,#%d'%({0x80:'CMPI1',0x90:'CMPI2',0xA0:'CMPD1',0xB0:'CMPD2'}[op],x&15,x>>4)
    elif op in (0x82,0x92,0xA2,0xB2): t='%s R%d,%s'%({0x82:'CMPI1',0x92:'CMPI2',0xA2:'CMPD1',0xB2:'CMPD2'}[op],x&15,memref(w))
    elif op in (0x86,0x96,0xA6,0xB6): info['imm']=w; t='%s R%d,#%04X'%({0x86:'CMPI1',0x96:'CMPI2',0xA6:'CMPD1',0xB6:'CMPD2'}[op],x&15,w)
    elif op==0x81: t='NEG R%d'%(x>>4)
    elif op==0x91: t='CPL R%d'%(x>>4)
    elif op==0xA1: t='NEGB %s'%rb(x>>4)
    elif op==0xB1: t='CPLB %s'%rb(x>>4)
    elif op==0xF0: t='MOV R%d,R%d'%(x>>4,x&15)
    elif op==0xF1: t='MOVB %s,%s'%(rb(x>>4),rb(x&15))
    elif op==0xF2: t='MOV %s,%s'%(reg(x),memref(w))
    elif op==0xF3: t='MOVB %s,%s'%(reg(x,True),memref(w))
    elif op==0xF6: t='MOV %s,%s'%(memref(w),reg(x))
    elif op==0xF7: t='MOVB %s,%s'%(memref(w),reg(x,True))
    elif op==0xE6: info['imm']=w; t='MOV %s,#%04X'%(reg(x),w)
    elif op==0xE7: info['imm']=w&0xFF; t='MOVB %s,#%02X'%(reg(x,True),w&0xFF)
    elif op==0xE0: t='MOV R%d,#%d'%(x&15,x>>4)
    elif op==0xE1: t='MOVB %s,#%d'%(rb(x&15),x>>4)
    elif op==0xC0: t='MOVBZ R%d,%s'%(x>>4,rb(x&15))
    elif op==0xD0: t='MOVBS R%d,%s'%(x>>4,rb(x&15))
    elif op==0xC2: t='MOVBZ %s,%s'%(reg(x),memref(w))
    elif op==0xD2: t='MOVBS %s,%s'%(reg(x),memref(w))
    elif op==0xC5: t='MOVBZ %s,%s'%(memref(w),reg(x,True))
    elif op==0xD5: t='MOVBS %s,%s'%(memref(w),reg(x,True))
    elif op==0xA8: t='MOV R%d,[R%d]'%(x>>4,x&15)
    elif op==0xA9: t='MOVB %s,[R%d]'%(rb(x>>4),x&15)
    elif op==0x98: t='MOV R%d,[R%d+]'%(x>>4,x&15)
    elif op==0x99: t='MOVB %s,[R%d+]'%(rb(x>>4),x&15)
    elif op==0xB8: t='MOV [R%d],R%d'%(x&15,x>>4)
    elif op==0xB9: t='MOVB [R%d],%s'%(x&15,rb(x>>4))
    elif op==0x88: t='MOV [-R%d],R%d'%(x&15,x>>4)
    elif op==0x89: t='MOVB [-R%d],%s'%(x&15,rb(x>>4))
    elif op==0xC8: t='MOV [R%d],[R%d]'%(x>>4,x&15)
    elif op==0xC9: t='MOVB [R%d],[R%d]'%(x>>4,x&15)
    elif op==0xD8: t='MOV [R%d+],[R%d]'%(x>>4,x&15)
    elif op==0xE8: t='MOV [R%d],[R%d+]'%(x>>4,x&15)
    elif op==0xD4: info['imm']=w; t='MOV R%d,[R%d+#%04X]'%(x>>4,x&15,w)
    elif op==0xF4: info['imm']=w; t='MOVB %s,[R%d+#%04X]'%(rb(x>>4),x&15,w)
    elif op==0xC4: info['imm']=w; t='MOV [R%d+#%04X],R%d'%(x&15,w,x>>4)
    elif op==0xE4: info['imm']=w; t='MOVB [R%d+#%04X],%s'%(x&15,w,rb(x>>4))
    elif op==0x84: t='MOV [R%d],%s'%(x&15,memref(w))
    elif op==0x94: t='MOV %s,[R%d]'%(memref(w),x&15)
    elif op==0xA4: t='MOVB [R%d],%s'%(x&15,memref(w))
    elif op==0xB4: t='MOVB %s,[R%d]'%(memref(w),x&15)
    elif op==0xCA: info['call']=(i&0xFF0000)|w; t='CALLA %s,%06X'%(CC[x>>4],info['call'])
    elif op==0xDA: info['call']=(x<<16)|w; t='CALLS %06X'%info['call']
    elif op==0xBB: rel=x-256 if x>127 else x; info['call']=i+2+2*rel; t='CALLR %06X'%info['call']
    elif op==0xEA: info['jmp']=(i&0xFF0000)|w; t='JMPA %s,%06X'%(CC[x>>4],info['jmp'])
    elif op==0xFA: info['jmp']=(x<<16)|w; t='JMPS %06X'%info['jmp']
    elif op==0xE2: info['call']=(i&0xFF0000)|w; t='PCALL %s,%06X'%(reg(x),info['call'])
    elif op==0x9C: t='JMPI %s,[R%d]'%(CC[x>>4],x&15)
    elif op==0xAB: t='CALLI %s,[R%d]'%(CC[x>>4],x&15)
    elif op==0xCB: t='RET'
    elif op==0xDB: t='RETS'
    elif op==0xEB: t='RETP %s'%reg(x)
    elif op==0xFB: t='RETI'
    elif op==0xEC: t='PUSH %s'%reg(x)
    elif op==0xFC: t='POP %s'%reg(x)
    elif op==0xCC: t='NOP'
    elif op==0xC6: info['imm']=w; t='SCXT %s,#%04X'%(reg(x),w)
    elif op==0xD6: t='SCXT %s,%s'%(reg(x),memref(w))
    elif op in (0x8A,0x9A,0xAA,0xBA):
        rel=b[i+2]; rel=rel-256 if rel>127 else rel; info['jmp']=i+4+2*rel
        t='%s bit_%02X.%d,%06X'%({0x8A:'JB',0x9A:'JNB',0xAA:'JBC',0xBA:'JNBS'}[op],x,b[i+3]>>4,info['jmp'])
    elif op in (0x0A,0x1A): t='%s %02X,#%02X,#%02X'%('BFLDL' if op==0x0A else 'BFLDH',x,b[i+2],b[i+3])
    elif op in (0x2A,0x3A,0x4A,0x5A,0x6A,0x7A): t='BITOP%02X'%op
    elif op==0xD7:
        sub=x>>6; cnt=((x>>4)&3)+1; v=w&0x3FF if sub in (1,3) else w&0xFF
        nm=['EXTS','EXTP','EXTSR','EXTPR'][sub]; info['ext']=(nm,v,cnt); t='%s #%X,#%d'%(nm,v,cnt)
    elif op==0xDC:
        sub=x>>6; cnt=((x>>4)&3)+1; nm=['EXTS','EXTP','EXTSR','EXTPR'][sub]; info['extr']=(nm,x&15,cnt); t='%s R%d,#%d'%(nm,x&15,cnt)
    elif op==0xD1: t='ATOMIC/EXTR #%d'%(((x>>4)&3)+1)
    elif op in (0x83,0x93,0xA3,0xB3,0xC3,0xD3): t='CoXXX'
    elif op in (0x87,0x97,0xA5,0xA7,0xB5,0xB7): t={0x87:'IDLE',0x97:'PWRDN',0xA5:'DISWDT',0xA7:'SRVWDT',0xB5:'EINIT',0xB7:'SRST'}[op]
    elif op==0x9B: t='TRAP #%02X'%(x>>1)
    return n,t,info

def sweep(b, start, end):
    """linear sweep with EXTP/EXTS tracking; yields (addr,len,text,info)"""
    i=start; ext=None
    while i<end-3:
        page=seg=None
        if ext:
            nm,v,c=ext
            if nm in ('EXTP','EXTPR'): page=v
            else: seg=v
        n,t,info=dis(b,i,page,seg)
        yield i,n,t,info
        if ext:
            c-=1; ext=(ext[0],ext[1],c) if c>0 else None
        if 'ext' in info: ext=info['ext']
        i+=n
