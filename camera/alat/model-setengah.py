# Menyimpan bobot sebagai setengah presisi (float16) supaya berkasnya separuh. Hasilnya dikembalikan ke float32 saat dimuat
import sys, numpy as np, flatbuffers
from ai_edge_litert import schema_py_generated as S
src,dst=sys.argv[1:3]
m=S.ModelT.InitFromObj(S.Model.GetRootAs(open(src,'rb').read(),0)); g=m.subgraphs[0]
c=S.OperatorCodeT(); c.builtinCode=6; c.deprecatedBuiltinCode=6; c.version=3; m.operatorCodes.append(c); code=len(m.operatorCodes)-1; first=[]
for i in range(len(g.tensors)):
  t=g.tensors[i]; b=m.buffers[t.buffer].data
  if t.type!=0 or b is None or len(b)<2048: continue
  v=np.frombuffer(bytes(bytearray(b)),np.float32).astype(np.float16); nb=S.BufferT(); nb.data=np.frombuffer(v.tobytes(),np.uint8); m.buffers.append(nb)
  n=S.TensorT(); n.name=(t.name or b'')+b'_16'; n.shape=t.shape; n.type=S.TensorType.FLOAT16; n.buffer=len(m.buffers)-1; g.tensors.append(n); t.buffer=0
  o=S.OperatorT(); o.opcodeIndex=code; o.inputs=[len(g.tensors)-1]; o.outputs=[i]; first.append(o)
used={t.buffer for t in g.tensors}
for i,b in enumerate(m.buffers):
  if i and i not in used: b.data=None
g.operators=first+g.operators; m.metadata=None; m.signatureDefs=None
B=flatbuffers.Builder(1<<20); B.Finish(m.Pack(B),b'TFL3'); open(dst,'wb').write(bytes(B.Output())); print(dst,len(first))
