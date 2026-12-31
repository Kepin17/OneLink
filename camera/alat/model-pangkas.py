import onnx, numpy as np, json
from onnx import numpy_helper as H
m=onnx.load('ch_PP-OCRv3_rec_infer.onnx'); chars=json.load(open('chars.json')); full=[None]+chars+[' ']
keep=[0]+[i for i,c in enumerate(full) if c and len(c)==1 and 0x20<=ord(c)<=0x7e]; # kosong dulu
letters=''.join(full[i] for i in keep[1:]); print(len(keep),letters); open('huruf.txt','w').write(letters)
n=0
for k in m.graph.node:
  if k.op_type=='Constant' and k.output[0] in('linear_21.w_0','linear_21.b_0'):
    i=k.attribute[0].t; a=H.to_array(i); i.CopyFrom(H.from_array(a[...,keep].copy(),i.name)); n+=1
assert n==2
o=m.graph.output[0].type.tensor_type.shape.dim[2]; o.dim_value=len(keep)
del m.metadata_props[:]; onnx.save(m,'baca.onnx')
