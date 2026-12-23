"""Path-traced concept frames.
Run:  blender -b --factory-startup -P art/concepts.py -- corduroy|festive|check"""
import bpy, sys, os, math, random
import numpy as np
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import models as M
which = sys.argv[sys.argv.index('--')+1]  # check and festive also take an output path
DOCS = os.path.join(M.HERE, '..', 'docs', 'directions')

def setup(path, w=1600, h=900, samples=64):
    s=bpy.context.scene; s.render.engine='CYCLES'
    p=bpy.context.preferences.addons['cycles'].preferences
    try: p.compute_device_type='METAL'; p.get_devices(); [setattr(d,'use',True) for d in p.devices]; s.cycles.device='GPU'
    except Exception as e: print(e)
    s.cycles.samples=samples; s.cycles.use_denoising=True
    s.render.resolution_x=w; s.render.resolution_y=h; s.render.filepath=path
    s.view_settings.view_transform='Standard'; s.view_settings.exposure=0
def cam(loc,target,fov):
    c=bpy.data.cameras.new('c'); c.angle=math.radians(fov); o=bpy.data.objects.new('c',c); bpy.context.collection.objects.link(o)
    o.location=loc; o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.scene.camera=o; return c
def sun(d,strength,col,angle=1.5):
    l=bpy.data.lights.new('s','SUN'); l.energy=strength; l.color=col; l.angle=math.radians(angle)
    o=bpy.data.objects.new('s',l); bpy.context.collection.objects.link(o); o.rotation_euler=(-Vector(d)).to_track_quat('-Z','Y').to_euler()
def world(col,strength):
    w=bpy.data.worlds.new('w'); bpy.context.scene.world=w; w.use_nodes=True
    b=next(n for n in w.node_tree.nodes if n.type=='BACKGROUND'); b.inputs[0].default_value=(*col,1); b.inputs[1].default_value=strength
def grid(name,X,Y,Z,material):
    n,m=X.shape; co=np.stack([X,Y,Z],-1).reshape(-1,3); i=np.arange(n*m).reshape(n,m)
    f=np.stack([i[:-1,:-1],i[1:,:-1],i[1:,1:],i[:-1,1:]],-1).reshape(-1,4)
    me=bpy.data.meshes.new(name); me.vertices.add(len(co)); me.vertices.foreach_set('co',co.ravel())
    me.loops.add(f.size); me.loops.foreach_set('vertex_index',f.ravel()); me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start',np.arange(0,f.size,4)); me.update(calc_edges=True)
    o=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(o)
    for p in me.polygons: p.use_smooth=True
    me.materials.append(material); return o

if which=='check':
    M.clear(); g=M.groomer(); setup(sys.argv[-1],1400,800,48)
    a=M.pine('PineA',3,7.5,11,(5,4)); a.location=(-7,6,0); b=M.pine('PineB',8,5.6,9,(5,4),.31); b.location=(7,6,0)
    h=M.hut(); h.location=(0,12,0); s=M.snowman_head(); s.location=(5,1,1)
    bpy.ops.mesh.primitive_plane_add(size=80); bpy.context.object.data.materials.append(M.mat('Snow'))
    sun((-1,1.0,.6),4,(1,.86,.7)); world((.45,.68,1),.5); cam((9,-13,7.5),(0,1.5,1.8),36)
    bpy.ops.render.render(write_still=True)

if which=='festive':
    M.clear()
    for i,f in enumerate((M.crate,M.present,M.rockets,M.star,M.bauble)):
        o=f(); o.location=(i*2.3-4.6,0,.7)
    setup(sys.argv[-1],1200,420,32)
    bpy.ops.mesh.primitive_plane_add(size=80); bpy.context.object.data.materials.append(M.mat('Snow'))
    sun((-1,-1.0,1),4,(1,.9,.75)); world((.5,.7,1),.6); cam((3,-13,5),(0,0,.7),28); bpy.ops.render.render(write_still=True)

if which=='corduroy':
    M.clear(); setup(os.path.join(DOCS,'corduroy-concept.png'))
    gx=1900; gy=1300
    X,Y=np.meshgrid(np.linspace(-34,34,gx),np.linspace(-20,52,gy),indexing='ij')
    H=lambda x,y: y*.12+.7*np.sin(x*.11+.6)*np.cos(y*.09)+.35*np.sin(x*.23+y*.17)+np.clip(np.abs(x)-24,0,99)**1.5*.09
    # sweeping switchback: the machine's path
    t=np.linspace(0,1,1500); px=17*np.sin(t*9.2+.5)*(1-.32*t); py=44-t*41
    Z=H(X,Y); u=np.full(X.shape,9.); order=np.full(X.shape,-1.)
    dx=np.gradient(px); dy=np.gradient(py); L=np.hypot(dx,dy); nx=-dy/L; ny=dx/L; tx=dx/L; ty=dy/L
    for i in range(0,1500):
        ix=np.searchsorted(X[:,0],[px[i]-2.6,px[i]+2.6]); iy=np.searchsorted(Y[0],[py[i]-2.6,py[i]+2.6])
        sl=(slice(*ix),slice(*iy)); rx=X[sl]-px[i]; ry=Y[sl]-py[i]
        along=rx*tx[i]+ry*ty[i]; lat=rx*nx[i]+ry*ny[i]
        k=(np.abs(along)<.13)&(np.abs(lat)<2.3); u[sl]=np.where(k,lat,u[sl])
    g=np.abs(u)<2.25
    ridge=np.where(g,-.2+.05*np.cos(u*2*np.pi/.3),0); berm=np.where((np.abs(u)>2.0)&g,.2,0)
    rng=np.random.default_rng(3)
    Z=Z+ridge+berm
    snow=M.mat('Snow'); b=next(n for n in snow.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Subsurface Weight'].default_value=.25; b.inputs['Subsurface Radius'].default_value=(.12,.2,.35)
    grid('snow',X,Y,Z,snow)
    gr=M.groomer(); e=1499; hx,hy=tx[e],ty[e]; gr.location=(px[e]+hx*3.3,py[e]+hy*3.3,H(px[e]+hx*3.3,py[e]+hy*3.3)-.1)
    gr.rotation_euler=(math.atan(.12)*hy,0,math.atan2(-hx,hy))
    A=M.pine('PineA',3,7.5,11,(5,4)); B=M.pine('PineB',8,5.6,9,(5,4),.31); rnd=random.Random(5)
    for i in range(120):
        s=rnd.choice((-1,1)); x=s*rnd.uniform(21,33); y=rnd.uniform(0,51)
        o=bpy.data.objects.new('t',rnd.choice((A,B)).data); bpy.context.collection.objects.link(o); k=rnd.uniform(.7,1.25)
        o.location=(x,y,H(x,y)-.2); o.scale=(k,k,k*rnd.uniform(.95,1.15)); o.rotation_euler=(0,0,rnd.random()*6)
    A.location=(-14.5,7,H(-14.5,7)); B.location=(13,22,H(13,22))
    h=M.hut(); h.location=(9,43,H(9,43)); h.rotation_euler=(0,0,-.3)
    for i,y in enumerate((14,38)):
        p=M.pylon(); p.location=(-19,y,H(-19,y)); p.scale=(1,1,1)
    for i in range(5):
        c=M.chair(); y=6+i*9; c.location=(-19+(2.5 if i%2 else -2.5),y,H(-19,y)+9)
    # far ridge
    n=500; FX,FY=np.meshgrid(np.linspace(-190,190,n),np.linspace(54,230,n),indexing='ij'); r=np.zeros_like(FX); amp=1.
    for o_ in range(6):
        f=.012*2**o_; a=rng.uniform(0,6,4); v=np.sin(FX*f+a[0]+1.5*np.sin(FY*f*.7+a[1]))*np.cos(FY*f*1.1+a[2]+np.sin(FX*f*.8+a[3])); r+=amp*(1-np.abs(v)); amp*=.48
    grid('far',FX,FY,-6+FY*.05+np.clip((FY-54)/90,0,1)*r*22,snow)
    sun((-1,.75,.42),4.2,(1,.78,.56),1.0); world((.3,.58,.95),.62); cam((10,-25,13.5),(-.5,9,2.2),40)
    bpy.ops.render.render(write_still=True)
