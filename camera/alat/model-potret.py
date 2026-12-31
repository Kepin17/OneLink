# Mengganti operasi khusus di model pemisah orang dengan TRANSPOSE_CONV bawaan, supaya jalan di TensorFlow Lite biasa
import sys, numpy as np, flatbuffers
from ai_edge_litert import schema_py_generated as S
from ai_edge_litert.interpreter import Interpreter
src,dst=sys.argv[1:3]
m=S.ModelT.InitFromObj(S.Model.GetRootAs(open(src,'rb').read(),0)); g=m.subgraphs[0]
for c in m.operatorCodes:
  if c.customCode==b'Convolution2DTransposeBias': c.customCode=None; c.builtinCode=67; c.deprecatedBuiltinCode=67; c.version=3; code=c
for o in g.operators:
  if m.operatorCodes[o.opcodeIndex] is code:
    x,w,b=o.inputs; shape=[int(v) for v in g.tensors[o.outputs[0]].shape]
    buf=S.BufferT(); buf.data=np.frombuffer(np.array(shape,np.int32).tobytes(),np.uint8); m.buffers.append(buf)
    t=S.TensorT(); t.name=b'ukuran'; t.shape=[4]; t.type=S.TensorType.INT32; t.buffer=len(m.buffers)-1; g.tensors.append(t)
    o.inputs=[len(g.tensors)-1,w,x,b]; o.customOptions=None; o.builtinOptionsType=S.BuiltinOptions.TransposeConvOptions
    p=S.TransposeConvOptionsT(); p.padding=S.Padding.SAME; p.strideW=2; p.strideH=2; p.fusedActivationFunction=0; o.builtinOptions=p
B=flatbuffers.Builder(1<<20); B.Finish(m.Pack(B),b'TFL3'); open(dst,'wb').write(bytes(B.Output()))
r=np.random.default_rng(1).random((1,256,256,3),np.float32); out=[]
for f in (src,dst):
  i=Interpreter(model_path=f); i.allocate_tensors(); i.set_tensor(i.get_input_details()[0]['index'],r); i.invoke(); out.append(i.get_tensor(i.get_output_details()[0]['index']))
print('beda terbesar',abs(out[0]-out[1]).max(), out[0].min(), out[0].max())
