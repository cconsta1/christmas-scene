"""Builds every model used by Corduroy and exports them as small GLBs.
Run:  blender -b --factory-startup -P art/models.py
Blender: +Y is forward, Z is up. In three.js forward becomes -Z."""
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'static', 'models')

COLORS = {
    'Body':   ((0.80, 0.035, 0.012), 0.36, 0.0),
    'Dark':   ((0.022, 0.026, 0.034), 0.7, 0.0),
    'Glass':  ((0.012, 0.03, 0.042), 0.06, 0.0),
    'Metal':  ((0.52, 0.56, 0.6), 0.36, 0.85),
    'Yellow': ((1.0, 0.56, 0.012), 0.45, 0.0),
    'Lamp':   ((1.0, 0.93, 0.74), 0.3, 0.0),
    'Beacon': ((1.0, 0.33, 0.0), 0.25, 0.0),
    'Snow':   ((0.9, 0.93, 0.97), 0.85, 0.0),
    'Needle': ((0.016, 0.085, 0.07), 0.9, 0.0),
    'Bark':   ((0.09, 0.045, 0.03), 0.9, 0.0),
    'Wood':   ((0.24, 0.095, 0.04), 0.8, 0.0),
    'Blue':   ((0.01, 0.06, 0.42), 0.45, 0.0),
    'Plank':  ((0.55, 0.27, 0.09), 0.75, 0.0),
    'Wrap':   ((1.0, 1.0, 1.0), 0.45, 0.0),
    'Ribbon': ((1.0, 0.56, 0.012), 0.35, 0.0),
    'Carrot': ((1.0, 0.23, 0.01), 0.6, 0.0),
}

def mat(name):
    m = bpy.data.materials.get(name)
    if m: return m
    col, rough, metal = COLORS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if name in ('Lamp', 'Beacon'):
        b.inputs['Emission Color'].default_value = (*col, 1)
        b.inputs['Emission Strength'].default_value = 2.0
    return m

def finish(ob, material, bevel=0.0, seg=3, parent=None, smooth=True):
    ob.data.materials.clear(); ob.data.materials.append(mat(material))
    if smooth:
        for p in ob.data.polygons: p.use_smooth = True
    if bevel:
        b = ob.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg
        b.limit_method = 'ANGLE'; b.angle_limit = math.radians(35); b.harden_normals = True
    if parent: ob.parent = parent
    return ob

def obj(name, bm):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o

def box(name, size, loc, material, bevel=0.06, rot=(0,0,0), parent=None, seg=3, taper=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x*size[0], v.co.y*size[1], v.co.z*size[2]))
        if taper and v.co.z > 0: v.co.x *= taper[0]; v.co.y *= taper[1]
    o = obj(name, bm); o.location = loc; o.rotation_euler = rot
    return finish(o, material, bevel, seg, parent)

def cyl(name, r, h, loc, material, axis='Z', bevel=0.03, parent=None, seg=28, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
    o = obj(name, bm); o.location = loc
    o.rotation_euler = {'X': (0, math.pi/2, 0), 'Y': (math.pi/2, 0, 0), 'Z': (0,0,0)}[axis]
    return finish(o, material, bevel, 2, parent)

def prism(name, pts, width, material, bevel=0.08, parent=None, x=0, seg=3, taper=1.0, taper_from=None):
    """Side profile (y,z) extruded across X."""
    bm = bmesh.new()
    def X(s, z): 
        k = 1.0 if taper_from is None or z <= taper_from else taper
        return x + s*width/2*k
    a = [bm.verts.new((X(-1,z), y, z)) for y, z in pts]
    b = [bm.verts.new((X(1,z), y, z)) for y, z in pts]
    bm.faces.new(a); bm.faces.new(list(reversed(b)))
    n = len(pts)
    for i in range(n): bm.faces.new((a[i], b[i], b[(i+1)%n], a[(i+1)%n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return finish(obj(name, bm), material, bevel, seg, parent)

def empty(name, loc=(0,0,0), parent=None):
    e = bpy.data.objects.new(name, None); bpy.context.collection.objects.link(e)
    e.location = loc; e.parent = parent; return e

def join(objs, name):
    """Applies modifiers and merges, keeping one slot per material."""
    dg = bpy.context.evaluated_depsgraph_get()
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active; o.name = name
    # Origin at the world origin, so the geometry can be used on its own
    o.data.transform(o.matrix_world); o.matrix_world.identity()
    return o

# ---------------------------------------------------------------- groomer
TRACK = dict(x=1.42, w=1.14, y0=-1.85, y1=1.7, r=0.56, zc=0.6)

def groomer():
    root = empty('Groomer')
    P = []
    # chassis tub and red shell
    P.append(prism('tub', [(-2.2,.62),(2.05,.62),(2.35,.95),(2.2,1.22),(-2.3,1.22)], 1.75, 'Dark', .06))
    # sponsons over the tracks
    for s in (-1, 1):
        P.append(prism('fender', [(-2.25,1.24),(1.75,1.24),(2.25,1.06),(2.32,1.16),(1.86,1.42),(-2.25,1.42)], 1.2, 'Body', .045, x=s*1.4))
        P.append(box('step', (.5,.62,.07), (s*1.98,.75,.98), 'Dark', .02))
    P.append(prism('hull', [(-2.3,1.3),(1.95,1.3),(2.2,1.45),(2.12,1.78),(1.62,1.94),(-2.3,1.94)], 2.35, 'Body', .1))
    # engine deck
    P.append(prism('deck', [(-2.32,1.9),(-.55,1.9),(-.55,2.5),(-2.05,2.42),(-2.32,2.2)], 2.1, 'Body', .12))
    for i in range(5):
        P.append(box('vent', (1.35,.09,.05), (0,-1.85+i*.24,2.475+i*.012), 'Dark', .015, rot=(.05,0,0)))
    for s in (-1,1):
        P.append(box('grille', (.04,1.05,.3), (s*1.05,-1.35,2.18), 'Dark', .015))
    P.append(cyl('stack', .1, .95, (.78,-.85,2.75), 'Metal', bevel=.015))
    P.append(cyl('stackcap', .13, .16, (.78,-.85,3.2), 'Dark', bevel=.02))
    # cab: glass solid, red sill, pillars, roof
    gl = [(-.5,1.95),(1.5,1.95),(1.72,2.28),(1.12,3.22),(-.42,3.22)]
    P.append(prism('glass', gl, 2.1, 'Glass', .1, taper=.88, taper_from=2.6))
    P.append(prism('sill', [(-.56,1.88),(1.6,1.88),(1.82,2.2),(1.76,2.32),(-.56,2.32)], 2.2, 'Body', .07))
    P.append(prism('roof', [(-.62,3.16),(1.12,3.16),(1.34,3.22),(1.2,3.36),(.9,3.42),(-.5,3.42),(-.62,3.34)], 2.08, 'Body', .07))
    for s in (-1,1):
        def pillar(y0,z0,y1,z1,w=.11):
            a = Vector((s*1.06,y0,z0)); b = Vector((s*.94,y1,z1)); d = b-a
            o = box('pillar',(w,w,d.length),(a+b)/2,'Body',.02)
            o.rotation_mode='QUATERNION'; o.rotation_quaternion = d.to_track_quat('Z','Y'); P.append(o)
        pillar(-.48,2.25,-.42,3.2,.16); pillar(1.68,2.25,1.12,3.2); pillar(.55,2.25,.45,3.2,.09)
        P.append(box('arm',(.32,.05,.05),(s*1.25,1.42,2.72),'Dark',.012))
        P.append(box('mirror',(.2,.08,.4),(s*1.43,1.42,2.72),'Dark',.03))
        P.append(cyl('lamp',.15,.1,(s*.78,2.17,1.62),'Lamp','Y',.02))
        P.append(cyl('lampring',.19,.08,(s*.78,2.12,1.62),'Dark','Y',.02))
    P.append(box('wiper',(.04,.5,.03),(.3,1.55,2.58),'Dark',.008,rot=(1.0+math.pi,0,0)))
    # light bar
    P.append(box('bar',(1.75,.09,.09),(0,1.12,3.5),'Dark',.02))
    for i in range(4):
        x=-.66+i*.44
        P.append(cyl('spot',.15,.16,(x,1.16,3.6),'Dark','Y',.03)); P.append(cyl('spotg',.12,.03,(x,1.25,3.6),'Lamp','Y',.008))
    P.append(cyl('beaconbase',.12,.07,(-.55,-.2,3.45),'Dark',bevel=.015))
    # tracks: static belt core and wheels
    t=TRACK
    for s in (-1,1):
        pts=[]
        for i in range(13):
            a=-math.pi/2+math.pi*i/12; pts.append((t['y1']+math.cos(a)*t['r'], t['zc']+math.sin(a)*t['r']))
        for i in range(13):
            a=math.pi/2+math.pi*i/12; pts.append((t['y0']+math.cos(a)*t['r'], t['zc']+math.sin(a)*t['r']))
        P.append(prism('belt',pts,t['w']-.16,'Dark',.03,x=s*t['x'],seg=1))
        for k in range(5):
            y=t['y0']+(t['y1']-t['y0'])*k/4
            r=.42 if k in (0,4) else .34
            z=t['zc'] if k in (0,4) else .42
            P.append(cyl('wheel',r,.08,(s*(t['x']+t['w']/2-.05),y,z),'Metal' if k in (0,4) else 'Body','X',.03))
            P.append(cyl('hub',.12,.12,(s*(t['x']+t['w']/2-.03),y,z),'Dark','X',.02,seg=14))
    body=join(P,'Body'); body.parent=root

    b=[]
    bp=empty('BladePivot',(0,2.35,.9),root)
    arc=[]
    for i in range(9):
        a=math.radians(-62+124*i/8); arc.append((-.62*math.cos(a)+1.35-.0, .02+.62*math.sin(a)))
    prof=arc+[(y+.09,z) for y,z in reversed(arc)]
    prof=[(y-.2,z) for y,z in prof]
    b.append(prism('blade',prof,3.7,'Yellow',.02))
    for s in (-1,1):
        w=prism('wing',prof,.95,'Yellow',.02); 
        for v in w.data.vertices: v.co.y-=.62
        w.rotation_euler=(0,0,s*-.0); 
        me=w.data; ang=s*.42
        for v in me.vertices:
            x=v.co.x+s*.475; y=v.co.y
            v.co.x=s*1.79+x*math.cos(ang)-(y-.1)*math.sin(ang); v.co.y=.1+.62+x*math.sin(ang)+(y-.1)*math.cos(ang)
        b.append(w)
        b.append(box('push',(.16,1.1,.16),(s*.62,.05,-.12),'Dark',.03))
        b.append(cyl('ram',.06,.9,(s*.35,.12,.2),'Metal','Y',.01,seg=14))
    b.append(box('edge',(3.7,.1,.14),(0,.86,-.56),'Metal',.02))
    blade=join(b,'Blade'); blade.parent=bp

    c=[]
    tp=empty('TillerPivot',(0,-2.3,.75),root)
    for s in (-1,1): c.append(box('arm',(.14,1.0,.14),(s*.6,-.4,-.05),'Dark',.03,rot=(.12,0,0)))
    c.append(prism('hood',[(-.45,-.2),(-.6,.16),(-1.0,.22),(-1.5,-.02),(-1.62,-.36),(-1.5,-.36),(-.6,-.3)],4.5,'Body',.045))
    c.append(cyl('drum',.24,4.3,(0,-.95,-.42),'Metal','X',.03))
    for i in range(24):
        c.append(box('tooth',(.075,.62,.05),(-2.15+i*4.3/23,-1.78,-.6),'Dark',.012,rot=(.22,0,0)))
    c.append(box('flap',(4.4,.34,.05),(0,-1.55,-.48),'Dark',.015,rot=(.5,0,0)))
    till=join(c,'Tiller'); till.parent=tp

    e=empty('BeaconPivot',(-.55,-.2,3.49),root)
    bc=cyl('Beacon',.1,.2,(0,0,.1),'Beacon',bevel=.04); bc=join([bc],'Beacon'); bc.parent=e
    # whip antenna, pivots at its base
    wp=empty('WhipPivot',(-.92,-2.1,2.4),root)
    w=[cyl('whip',.022,2.3,(0,0,1.15),'Dark',bevel=0,seg=8,r2=.012)]
    bm=bmesh.new(); vs=[bm.verts.new(v) for v in ((0,-.01,2.28),(0,-.72,2.08),(0,-.01,1.84))]; bm.faces.new(vs)
    fl=finish(obj('pennant',bm),'Yellow'); so=fl.modifiers.new('s','SOLIDIFY'); so.thickness=.03; w.append(fl)
    whip=join(w,'Whip'); whip.parent=wp
    return root

def cleat():
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1)
    for v in bm.verts:
        v.co=Vector((v.co.x*TRACK['w'],v.co.y*(.1 if v.co.z<0 else .05),v.co.z*.13))
    o=finish(obj('Cleat',bm),'Metal',.012,1); return join([o],'Cleat')

# ---------------------------------------------------------------- trees
def pine(name, seed, height, rings, detail, spread=.27):
    """A narrow alpine spruce: drooping paws in rings, loaded with snow on top."""
    rnd=random.Random(seed)
    bm=bmesh.new(); col=bm.loops.layers.color.new('Col')
    def paw(base,yaw,L,W,droop):
        nl,nw=detail
        rows=[]
        for i in range(nl+1):
            t=i/nl
            half=W*(math.sin(min(1,t*1.12+.1)*math.pi*.86)**.7)*(1 if i<nl else .12)
            row=[]
            for j in range(nw+1):
                s=j/nw*2-1
                x=t*L; y=s*half
                z=-droop*L*t**1.7 - .32*half*s*s + .1*L*math.sin(t*math.pi)
                row.append((x,y,z))
            rows.append(row)
        M=Matrix.Translation(base)@Matrix.Rotation(yaw,4,'Z')
        th=.13*W+.05
        top=[[bm.verts.new(M@Vector((x,y,z+th*(1-abs(j/nw*2-1)**2*.75)*(1-.5*i/nl)))) for j,(x,y,z) in enumerate(r)] for i,r in enumerate(rows)]
        bot=[[bm.verts.new(M@Vector((x*1.05,y*1.1,z-th*1.1))) for x,y,z in r] for r in rows]
        def quad(a,b,c,d,snow):
            try: f=bm.faces.new((a,b,c,d))
            except ValueError: return
            f.smooth=True
            for l in f.loops: l[col]=(snow,snow,snow,1)
        for i in range(nl):
            for j in range(nw):
                quad(top[i][j],top[i+1][j],top[i+1][j+1],top[i][j+1],1)
                quad(bot[i][j],bot[i][j+1],bot[i+1][j+1],bot[i+1][j],0)
        for i in range(nl):
            quad(top[i][0],bot[i][0],bot[i+1][0],top[i+1][0],0)
            quad(top[i][nw],top[i+1][nw],bot[i+1][nw],bot[i][nw],0)
        for j in range(nw): quad(top[nl][j],bot[nl][j],bot[nl][j+1],top[nl][j+1],0)
    for r in range(rings):
        t=r/(rings-1)
        z=height*(.13+.82*t**.92)
        rad=height*spread*(1-t)**.82+.16
        n=max(3,round((7.5-4*t)))
        off=rnd.random()*6.28
        for k in range(n):
            L=rad*rnd.uniform(.82,1.14)
            paw(Vector((0,0,z+rnd.uniform(-.1,.1))),off+k*2*math.pi/n+rnd.uniform(-.16,.16),L,L*rnd.uniform(.38,.5)*(1+.25*t),rnd.uniform(.5,.75)*(1-.25*t))
    # crown
    res=bmesh.ops.create_cone(bm,cap_ends=True,segments=7,radius1=.2,radius2=.02,depth=height*.2,matrix=Matrix.Translation((0,0,height*.965)))
    for v in res['verts']:
        for l in v.link_loops: l[col]=(1,1,1,1)
    res=bmesh.ops.create_cone(bm,cap_ends=False,segments=8,radius1=height*.028+.05,radius2=.05,depth=height*.9,matrix=Matrix.Translation((0,0,height*.44)))
    for v in res['verts']:
        for l in v.link_loops: l[col]=(.5,.5,.5,1)
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces)
    o=obj(name,bm)
    m=bpy.data.materials.get('Pine')
    if not m:
        m=bpy.data.materials.new('Pine'); m.use_nodes=True; nt=m.node_tree
        b=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Roughness'].default_value=.9
        a=nt.nodes.new('ShaderNodeVertexColor'); a.layer_name='Col'
        ramp=nt.nodes.new('ShaderNodeValToRGB'); e=ramp.color_ramp.elements
        e[0].color=(*COLORS['Needle'][0],1); e[1].color=(*COLORS['Snow'][0],1); e[0].position=.35; e[1].position=.65
        nt.links.new(a.outputs['Color'],ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'],b.inputs['Base Color'])
    o.data.materials.append(m)
    return o

# ---------------------------------------------------------------- props
def chair():
    """Hangs from the rope at the origin. The hanger steps outward to clear the sheaves."""
    X=.36
    P=[box('seat',(1.7,.5,.09),(X,0,-2.6),'Wood',.03),box('back',(1.7,.08,.5),(X,.26,-2.25),'Wood',.03,rot=(-.15,0,0)),
       cyl('stem',.045,1.74,(X,.2,-.85),'Dark',bevel=0,seg=10),cyl('bow',.035,1.7,(X,.2,-1.7),'Dark','X',0,seg=10),
       box('grip',(.16,.34,.16),(0,.1,0),'Metal',.03),box('arm',(X+.09,.09,.09),(X/2,.2,0),'Dark',.02)]
    for q in(-1,1): P+= [cyl('side',.03,1.0,(X+q*.82,.2,-2.2),'Dark',bevel=0,seg=8),box('rest',(.05,.5,.05),(X+q*.82,-.02,-2.3),'Dark',.01)]
    return join(P,'Chair')

ROPE=9.4 # height of the rope over the foot of a pylon

def pylon():
    P=[cyl('mast',.26,9,(0,0,4.5),'Body',r2=.17),box('cross',(4.9,.24,.26),(0,0,8.95),'Dark',.04)]
    for q in(-1,1):
        P.append(box('sheave',(.1,1.5,.14),(q*2.38,0,9.12),'Metal',.03))
        for y in(-.55,0,.55): P.append(cyl('w',.16,.12,(q*2.5,y,ROPE-.2),'Dark','X',.02,seg=16))
    P.append(box('pad',(.95,.95,1.7),(0,0,.85),'Yellow',.12))
    return join(P,'Pylon')

def terminal():
    """End of the line: the rope turns round a wheel lying flat."""
    P=[cyl('mast',.42,ROPE-.2,(0,0,(ROPE-.2)/2),'Body',r2=.32),cyl('wheel',2.46,.12,(0,0,ROPE),'Dark',bevel=.02,seg=48),cyl('hub',.5,.42,(0,0,ROPE),'Body',bevel=.04,seg=24)]
    P.append(box('pad',(1.2,1.2,1.7),(0,0,.85),'Yellow',.12))
    return join(P,'Terminal')

def hut():
    P=[]
    P.append(box('base',(5.6,4.6,.5),(0,0,.1),'Dark',.05))
    for i in range(7):
        P.append(box('log',(5.2,4.2,.33),(0,0,.5+i*.34),'Wood',.1,seg=2))
    P.append(prism('gable',[(-2.1,2.75),(2.1,2.75),(0,4.35)],5.1,'Wood',.03))
    for s in(-1,1):
        P.append(box('roof',(6.4,3.15,.14),(0,s*1.28,3.6),'Dark',.03,rot=(s*-.655,0,0)))
        P.append(box('rsnow',(6.5,3.05,.4),(0,s*1.3,3.88),'Snow',.18,rot=(s*-.655,0,0),seg=4))
    P.append(box('chim',(.6,.6,1.6),(1.5,.7,4.5),'Dark',.05)); P.append(box('chims',(.74,.74,.24),(1.5,.7,5.35),'Snow',.1))
    for x in(-1.45,1.45): 
        P.append(box('frame',(1.15,.12,1.05),(x,-2.14,1.75),'Yellow',.03)); P.append(box('win',(.95,.14,.85),(x,-2.16,1.75),'Lamp',.02))
    P.append(box('door',(1.0,.14,1.9),(0,-2.14,1.3),'Body',.04))
    return join(P,'Hut')

def ball(name,mat_,seed,sub=3,amp=.05):
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=sub,radius=1); rnd=random.Random(seed)
    dirs=[Vector((rnd.gauss(0,1),rnd.gauss(0,1),rnd.gauss(0,1))).normalized() for _ in range(14)]
    for v in bm.verts:
        n=v.co.normalized(); v.co=n*(1+amp*sum(math.sin(3.2*n.dot(d)*3+i) for i,d in enumerate(dirs))/5)
    return join([finish(obj(name,bm),mat_)],name)

def snowman_head():
    P=[ball('h','Snow',4,3,.03)]
    c=cyl('nose',.16,.95,(0,-1.35,.05),'Carrot','Y',.03,seg=12,r2=.03); P.append(c)
    for s in(-1,1): P.append(ball('eye','Dark',2,2,0)); P[-1].scale=(.11,.11,.11); P[-1].location=(s*.36,-.92,.3)
    b=cyl('bucket',.82,.95,(0,.05,1.3),'Yellow',bevel=.05,r2=.58); P.append(b)
    P.append(cyl('rim',.9,.12,(0,.05,.86),'Yellow',bevel=.04))
    o=join(P,'SnowmanHead'); return o

# ---------------------------------------------------------------- christmas and dynamite
def lettering(text, size, loc, rot, material):
    c = bpy.data.curves.new('t', 'FONT'); c.body = text; c.size = size; c.extrude = .018
    c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.offset = .022; c.resolution_u = 2
    o = bpy.data.objects.new('t', c); bpy.context.collection.objects.link(o)
    o.location = loc; o.rotation_euler = rot
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target='MESH'); o = bpy.context.view_layer.objects.active
    return finish(o, material, smooth=False)

def crate():
    """Dynamite: a plank box, 1.3 m, origin in the middle."""
    P = [box('core', (1.2, 1.2, 1.2), (0,0,0), 'Body', .03)]
    for z in (-.54, .54):
        for a in range(4):
            P.append(box('rail', (1.34, .1, .2), (math.sin(a*math.pi/2)*.62, -math.cos(a*math.pi/2)*.62, z), 'Plank', .025, rot=(0,0,a*math.pi/2)))
    for sx in (-1,1):
        for sy in (-1,1): P.append(box('post', (.17,.17,1.28), (sx*.6, sy*.6, 0), 'Plank', .025))
    for i in range(4): P.append(box('lid', (.29, 1.22, .07), (-.45+i*.3, 0, .62), 'Plank', .02))
    for a in range(4):
        P.append(lettering('TNT', .56, (math.sin(a*math.pi/2)*.612, -math.cos(a*math.pi/2)*.612, -.01), (math.pi/2, 0, a*math.pi/2), 'Snow'))
    P.append(cyl('fuse', .035, .34, (.08, 0, .8), 'Dark', bevel=0, seg=8)); P[-1].rotation_euler = (0, .35, 0)
    return join(P, 'Crate')

def present():
    """A plain box, one band each way."""
    P = [box('box', (1.24,1.24,1.24), (0,0,0), 'Wrap', .035)]
    P += [box('r1', (.17,1.262,1.262), (0,0,0), 'Snow', .01), box('r2', (1.262,.17,1.262), (0,0,0), 'Snow', .01)]
    return join(P, 'Present')

def rockets():
    P = [box('tub', (1.5,1.5,.9), (0,0,-.3), 'Blue', .05), box('band', (1.56,1.56,.18), (0,0,-.3), 'Yellow', .03)]
    for i in range(3):
        for j in range(3):
            x, y = -.45+i*.45, -.45+j*.45
            k = ('Body','Yellow','Snow')[(i+j)%3]
            P.append(cyl('tube', .15, .62, (x,y,.36), k, bevel=.01, seg=14))
            P.append(cyl('nose', .19, .3, (x,y,.8), 'Body' if k != 'Body' else 'Yellow', bevel=0, seg=14, r2=.01))
    return join(P, 'Rockets')

def star():
    pts = []
    for i in range(10):
        a = math.pi/2 + i*math.pi/5; r = 1.0 if i%2 == 0 else .46
        pts.append((r*math.cos(a), r*math.sin(a)))
    o = prism('Star', pts, .34, 'Yellow', .06); o.rotation_euler = (0, 0, math.pi/2)
    return join([o], 'Star')

def bauble():
    P = [ball('b', 'Wrap', 1, 4, 0), cyl('cap', .24, .2, (0,0,1.03), 'Ribbon', bevel=.03, seg=16)]
    return join(P, 'Bauble')

# ---------------------------------------------------------------- life on the hill
def lantern():
    """Stands on the snow, 1.5 m, origin in the middle."""
    P = [box('foot', (.86,.86,.16), (0,0,-.67), 'Dark', .04), box('glow', (.5,.5,.86), (0,0,-.12), 'Lamp', .1),
         box('eave', (.96,.96,.12), (0,0,.4), 'Dark', .04), cyl('roof', .6, .36, (0,0,.62), 'Body', bevel=.02, seg=4, r2=.16)]
    P[-1].rotation_euler = (0, 0, math.pi/4)
    P.append(box('cap', (.34,.34,.12), (0,0,.82), 'Snow', .05))
    for sx in (-1,1):
        for sy in (-1,1): P.append(box('post', (.1,.1,1.0), (sx*.34, sy*.34, -.13), 'Dark', .02))
    return join(P, 'Lantern')

def snow_gun():
    """A fan gun on a trestle. The barrel looks up along +Y."""
    P = [box('skid', (.3,3.0,.24), (x,0,.12), 'Dark', .06) for x in (-1.1,1.1)]
    P += [box('deck', (2.5,1.6,.2), (0,0,.34), 'Dark', .05), box('box', (1.1,.9,.9), (0,-.55,.86), 'Yellow', .06), cyl('post', .2, 1.5, (0,.1,1.1), 'Metal', bevel=.02)]
    b = [cyl('barrel', .95, 2.0, (0,0,0), 'Body', 'Y', .06, seg=36, r2=.82), cyl('lip', 1.02, .18, (0,.98,0), 'Yellow', 'Y', .04, seg=36), cyl('in', .86, .05, (0,1.07,0), 'Dark', 'Y', 0, seg=36)]
    for q in b: q.location = Matrix.Rotation(.42,4,'X') @ Vector(q.location) + Vector((0,.15,2.35)); q.rotation_euler = (math.pi/2+.42,0,0)
    return join(P+b, 'SnowGun')

def fan():
    P = [cyl('hub', .16, .14, (0,0,0), 'Metal', 'Y', .02, seg=16)]
    for i in range(5):
        a = i*2*math.pi/5; P.append(box('blade', (.2,.04,.62), (math.sin(a)*.44, 0, math.cos(a)*.44), 'Metal', .01, rot=(0,a,.5)))
    return join(P, 'Fan')

def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def export(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT,name+'.glb'),export_format='GLB',use_selection=True,export_apply=True,
        export_yup=True,export_animations=False,export_texcoords=False,export_materials='EXPORT')

if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    clear(); groomer(); cleat(); export('groomer')
    clear()
    pine('PineA',3,7.5,11,(5,4)); pine('PineB',8,5.6,9,(5,4),.31); pine('PineLow',5,7.2,8,(2,2),.29)
    export('pines')
    clear(); chair(); pylon(); terminal(); hut(); ball('Ball','Snow',9); snowman_head(); export('props')
    clear(); crate(); present(); rockets(); star(); bauble(); export('festive')
    clear(); lantern(); snow_gun(); fan(); export('life')
