"""Candle backgrounds for the share card, rendered with Blender 5.2 (Cycles).
Needs data/candles-h1.json (gitignored): XAUUSD H1 rows [time, open, high, low, close] taken from data/build.
blender -b --factory-startup -P scene.py -- <city|glass|neon|gold|peaks|clay|hero> 220 100   -> <name>.npy (linear HDR), then grade.py"""
import bpy, bmesh, json, math, random, sys
from pathlib import Path
import numpy as np
from mathutils import Vector

P = Path(__file__).parent
N, SPP, PC = sys.argv[sys.argv.index('--') + 1:][:3]
C = json.loads((P.parents[3] / 'data/candles-h1.json').read_text())  # real XAUUSD H1: time, open, high, low, close
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
sc = bpy.context.scene


def mat(name, col, **k):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*col, 1)
    for a, v in k.items():
        b.inputs[a.replace('_', ' ')].default_value = (*v, 1) if isinstance(v, tuple) else v
    return m, b


def box(name, x, y, z0, z1, w, d, m, bev=.03, seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * (z1 - z0)))
    b = min(bev, w * .3, d * .3, (z1 - z0) * .3)
    if b > .002:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=seg, profile=.5, affect='EDGES')
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    o.location = (x, y, (z0 + z1) / 2)
    sc.collection.objects.link(o)
    return o


def pick(n, kind=None, seed=0, step=1):
    """n real candles (step merges H1 bars) scaled to 0..1; kind 'up' looks for a clean rise"""
    r, best = random.Random(seed), None
    for _ in range(1500):
        i = r.randrange(0, len(C) - n * step)
        S = C[i:i + n * step]
        B = [(S[j][1], max(b[2] for b in S[j:j + step]), min(b[3] for b in S[j:j + step]), S[j + step - 1][4]) for j in range(0, n * step, step)]
        hi, lo = max(b[1] for b in B), min(b[2] for b in B)
        if kind != 'up':
            best = (0, B, hi, lo)
            break
        u = sum(b[3] >= b[0] for b in B) / n
        s = (B[-1][3] - B[0][0]) / (hi - lo) - abs(u - .62) * 2 - max(abs(B[j][0] - B[j - 1][3]) for j in range(1, n)) / (hi - lo) * 2
        bd = [abs(b[3] - b[0]) / (hi - lo) for b in B]
        s += 7 * sum(min(x, .2) for x in bd) / n - 9 * max(0, max(bd) - .24)
        if best is None or s > best[0]:
            best = (s, B, hi, lo)
    _, B, hi, lo = best
    return [tuple((v - lo) / (hi - lo) for v in b) for b in B]


def aim(o, loc, to):
    o.location = loc
    o.rotation_euler = (Vector(to) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()


def cam(p, t, lens, f=None, ap=None):
    c = bpy.data.cameras.new('c')
    o = bpy.data.objects.new('c', c)
    sc.collection.objects.link(o)
    aim(o, p, t)
    c.lens, c.clip_end = lens, 2000
    if ap:
        c.dof.use_dof, c.dof.focus_distance, c.dof.aperture_fstop = True, (Vector(f) - Vector(p)).length, ap
    sc.camera = o


def light(kind, loc, to, e, col, size=1, sy=None):
    l = bpy.data.lights.new('l', kind)
    l.energy, l.color = e, col
    o = bpy.data.objects.new('l', l)
    sc.collection.objects.link(o)
    aim(o, loc, to)
    o.visible_camera = o.visible_transmission = o.visible_volume_scatter = kind == 'SUN'
    if kind == 'AREA':
        l.size = size
        if sy:
            l.shape, l.size_y = 'RECTANGLE', sy
    elif kind == 'SUN':
        l.angle = size
    return o


def world(stops, k=1, glow=None):
    """sky as a vertical gradient [(z, rgb)]; glow = (direction, rgb, power)"""
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    t = w.node_tree
    t.nodes.clear()
    new, L = t.nodes.new, t.links.new
    tc, sx, r = new('ShaderNodeTexCoord'), new('ShaderNodeSeparateXYZ'), new('ShaderNodeValToRGB')
    L(tc.outputs['Generated'], sx.inputs[0])
    L(sx.outputs['Z'], r.inputs[0])
    e = r.color_ramp.elements
    while len(e) < len(stops):
        e.new(.5)
    for i, (a, c) in enumerate(stops):
        e[i].position = a
        e[i].color = (*c, 1)
    out = r.outputs[0]
    if glow:
        d, c, pw = glow
        v, m, q, s, a = new('ShaderNodeVectorMath'), new('ShaderNodeMath'), new('ShaderNodeMath'), new('ShaderNodeVectorMath'), new('ShaderNodeVectorMath')
        v.operation, m.operation, q.operation, s.operation, a.operation = 'DOT_PRODUCT', 'MAXIMUM', 'POWER', 'SCALE', 'ADD'
        L(tc.outputs['Generated'], v.inputs[0])
        v.inputs[1].default_value = Vector(d).normalized()
        L(v.outputs['Value'], m.inputs[0])
        m.inputs[1].default_value = 0
        L(m.outputs[0], q.inputs[0])
        q.inputs[1].default_value = pw
        s.inputs[0].default_value = c
        L(q.outputs[0], s.inputs['Scale'])
        L(out, a.inputs[0])
        L(s.outputs[0], a.inputs[1])
        out = a.outputs[0]
    b, o = new('ShaderNodeBackground'), new('ShaderNodeOutputWorld')
    b.inputs[1].default_value = k
    L(out, b.inputs[0])
    L(b.outputs[0], o.inputs[0])


def ground(m, b, scale=1., bump=.1, rough=None, size=400, stretch=1.):
    box('g', 0, 0, -.2, 0, size, size, m, 0)
    t = m.node_tree
    new, L = t.nodes.new, t.links.new
    tc, mp, n, u = new('ShaderNodeTexCoord'), new('ShaderNodeMapping'), new('ShaderNodeTexNoise'), new('ShaderNodeBump')
    mp.inputs['Scale'].default_value = (scale, scale * stretch, scale)
    n.inputs['Scale'].default_value, n.inputs['Detail'].default_value = 1, 5
    u.inputs['Strength'].default_value, u.inputs['Distance'].default_value = bump, .1
    L(tc.outputs['Object'], mp.inputs[0])
    L(mp.outputs[0], n.inputs['Vector'])
    L(n.outputs[0], u.inputs['Height'])
    L(u.outputs[0], b.inputs['Normal'])
    if rough:
        n2, r = new('ShaderNodeTexNoise'), new('ShaderNodeMapRange')
        n2.inputs['Scale'].default_value, n2.inputs['Detail'].default_value = .45, 4
        L(tc.outputs['Object'], n2.inputs['Vector'])
        for i, v in enumerate((.42, .62, *rough)):
            r.inputs[i + 1].default_value = v
        L(n2.outputs[0], r.inputs[0])
        L(r.outputs[0], b.inputs['Roughness'])


def fog(dens, h, size=160, col=(1, 1, 1), g=.3):
    m = bpy.data.materials.new('fog')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    v, o = t.nodes.new('ShaderNodeVolumePrincipled'), t.nodes.new('ShaderNodeOutputMaterial')
    v.inputs['Density'].default_value, v.inputs['Color'].default_value, v.inputs['Anisotropy'].default_value = dens, (*col, 1), g
    t.links.new(v.outputs[0], o.inputs['Volume'])
    box('fog', 0, 0, -.1, h, size, size, m, 0)


def moon(d, rad, depth=300):
    """glowing disc parallel to the image plane, so a wide lens keeps it round"""
    c = sc.camera
    q = c.rotation_euler.to_quaternion()
    d = Vector(d)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=96, radius=rad)
    me = bpy.data.meshes.new('moon')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat('moon', (0, 0, 0), Emission_Color=(.87, .84, 1.), Emission_Strength=9.)[0])
    o = bpy.data.objects.new('moon', me)
    o.rotation_euler = c.rotation_euler
    o.location = c.location + d * (depth / d.dot(q @ Vector((0, 0, -1))))
    sc.collection.objects.link(o)


def glass():
    """one row of glass candles at sunrise, standing in shallow water"""
    R = pick(20, 'up', 3, 2)
    g = [mat(n, c, Roughness=.04, Transmission_Weight=1., IOR=1.45)[0] for n, c in (('u', (.22, .95, .74)), ('d', (1., .25, .2)))]
    w = [mat(n, c, Emission_Color=c, Emission_Strength=1.5, Roughness=.3)[0] for n, c in (('wu', (.1, 1., .65)), ('wd', (1., .14, .08)))]
    for i, (o, h, l, c) in enumerate(R):
        x, H, B, d = (i - 13) * 1.05, 4.7, .62, 0 if c >= o else 1
        a = min(o, c) * H + B
        b = max(max(o, c) * H + B, a + .14)
        box('b', x, 0, a, b, .80, .80, g[d], .05, 4)
        box('w', x, 0, l * H + B - .25, h * H + B, .07, .07, w[d], .02)
    ground(*mat('water', (.012, .010, .03), Roughness=.03, Specular_IOR_Level=.8), .9, .10, stretch=2.6)
    sun = (-.20, 1, .050)
    world([(0, (1., .26, .10)), (.05, (.80, .16, .14)), (.17, (.26, .05, .22)), (.42, (.045, .018, .11)), (1, (.01, .006, .035))], .42, (sun, (16., 6., 1.9), 2600))
    light('SUN', Vector(sun) * 50, (0, 0, 0), 2.2, (1, .52, .26), .02)
    light('AREA', (-9, -12, 9), (0, 0, 3), 380, (.45, .35, 1), 7)
    cam((7.4, -9.6, 1.5), (.7, 0, 2.35), 25, (4, 0, 4), 5.6)


def tower(n, c):
    """dark facade with lit windows"""
    m, b = mat(n, (.012, .012, .02), Roughness=.16, Coat_Weight=.6)
    t = m.node_tree
    new, L = t.nodes.new, t.links.new

    def M(op, *v):
        q = new('ShaderNodeMath')
        q.operation = op
        for i, x in enumerate(v):
            if isinstance(x, (int, float)):
                q.inputs[i].default_value = x
            else:
                L(x, q.inputs[i])
        return q.outputs[0]
    g, s, gn = new('ShaderNodeNewGeometry'), new('ShaderNodeSeparateXYZ'), new('ShaderNodeSeparateXYZ')
    L(g.outputs['Normal'], gn.inputs[0])
    L(g.outputs['Position'], s.inputs[0])
    nx = M('GREATER_THAN', M('ABSOLUTE', gn.outputs[0]), .7)
    nz = M('LESS_THAN', M('ABSOLUTE', gn.outputs[2]), .5)
    h = M('ADD', M('MULTIPLY', s.outputs[1], nx), M('MULTIPLY', s.outputs[0], M('SUBTRACT', 1, nx)))
    u, v = M('MULTIPLY', h, 5.2), M('MULTIPLY', s.outputs[2], 3.6)
    fu, fv = M('FRACT', u), M('FRACT', v)
    pane = M('MULTIPLY', M('MULTIPLY', M('GREATER_THAN', fu, .22), M('LESS_THAN', fu, .80)), M('MULTIPLY', M('GREATER_THAN', fv, .3), M('LESS_THAN', fv, .74)))
    cx, wn = new('ShaderNodeCombineXYZ'), new('ShaderNodeTexWhiteNoise')
    L(M('FLOOR', u), cx.inputs[0])
    L(M('FLOOR', v), cx.inputs[1])
    L(nx, cx.inputs[2])
    L(cx.outputs[0], wn.inputs[0])
    L(M('MULTIPLY', M('MULTIPLY', pane, nz), M('MULTIPLY', M('POWER', wn.outputs['Value'], 3.2), 3.2)), b.inputs['Emission Strength'])
    b.inputs['Emission Color'].default_value = (*c, 1)
    return m


def neon():
    """rainy night street between candle towers"""
    W = [(tower(n, c), mat('e' + n, c, Emission_Color=c, Emission_Strength=1.6)[0]) for n, c in (('u', (.05, 1., .62)), ('d', (1., .10, .07)))]
    for sd in (-1, 1):
        for k in range(3):
            for i, (o, h, l, c) in enumerate(pick(26, None, 11 + sd * 3 + k * 5, 3)):
                x, y, H = sd * (3.1 + k * 3.1), i * 2.9 + (k % 2) * 1.2, 7 + k * 2.6
                a = .9 + min(o, c) * H * .55
                b = a + 1.6 + abs(c - o) * H * 2.2
                m, e = W[0 if c >= o else 1]
                box('b', x, y, a, b, 1.9, 1.9, m, .04, 2)
                box('w', x, y, 0, b + .6 + (h - max(o, c)) * H * 2.5, .085, .085, e, .02)
                for z in (a + .14, b - .14):
                    box('r', x, y, z - .025, z + .025, 1.96, 1.96, e, .01, 1)
    ground(*mat('road', (.010, .010, .016), Roughness=.1, Specular_IOR_Level=.7), 2.4, .22, (.02, .30))
    world([(0, (.075, .016, .10)), (.12, (.030, .010, .065)), (.5, (.006, .004, .02)), (1, (.003, .002, .010))])
    fog(.013, 40, 170, (.85, .75, 1.))
    light('AREA', (0, 78, 8), (0, 0, 3), 5200, (.62, .22, 1.), 14, 16).visible_volume_scatter = True
    cam((-1.5, -5.6, 1.15), (1.5, 20, 4.9), 24)


def gold():
    """gold and obsidian on a black mirror"""
    u = mat('u', (1., .58, .17), Metallic=1., Roughness=.17)[0]
    d = mat('d', (.010, .010, .013), Roughness=.08, Coat_Weight=1.)[0]
    w = mat('w', (1., .62, .22), Metallic=1., Roughness=.12)[0]
    for i, (o, h, l, c) in enumerate(pick(17, 'up', 21, 2)):
        x, y, H, B = -9 + i * 1.22, math.sin(i / 16 * 2.6) * 3.6, 6.4, .5
        a = min(o, c) * H + B
        b = max(max(o, c) * H + B, a + .16)
        box('b', x, y, a, b, 1.0, 1.0, u if c >= o else d, .05, 4)
        box('w', x, y, l * H + B - .3, h * H + B + .1, .085, .085, w, .025)
    ground(*mat('floor', (.006, .005, .005), Roughness=.07, Specular_IOR_Level=.6), 5, .03, (.04, .20))
    world([(0, (.30, .12, .035)), (.07, (.085, .034, .012)), (.28, (.012, .007, .006)), (1, (.003, .003, .004))])
    light('AREA', (-9, -19, 8), (2, 0, 3), 5200, (1, .80, .55), 7, 12)
    light('AREA', (26, 9, 7), (4, 2, 3), 4200, (1, .72, .42), 6, 12)
    light('AREA', (2, 2, 20), (2, 2, 0), 1800, (1, .8, .55), 16, 3)
    light('SUN', (-4.9, 44, 5.5), (0, 0, 0), 2.2, (1, .62, .28), .02)
    fog(.0011, 30, 120, (1, .85, .7))
    cam((8.4, -12.6, 1.5), (1.2, 0, 2.9), 26, (5, 2, 4), 2.8)


def peaks():
    """thousands of candles forming a mountain range under moonlight"""
    u = mat('u', (.012, .40, .27), Roughness=.3, Coat_Weight=.4, Emission_Color=(.04, 1, .65), Emission_Strength=.12)[0]
    d = mat('d', (.70, .028, .03), Roughness=.3, Coat_Weight=.4, Emission_Color=(1, .1, .06), Emission_Strength=.12)[0]
    gu, gd = [mat(n, c, Emission_Color=c, Emission_Strength=1.6)[0] for n, c in (('gu', (.05, 1, .65)), ('gd', (1, .12, .07)))]
    for r in range(30):
        y = r * 1.5
        for i, (o, h, l, c) in enumerate(pick(84, None, 100 + r)):
            x = (i - 42) * .62
            if x < -20 - y * .62 or x > 19 + y * .62:
                continue
            e = (1.1 * math.exp(-((x - 7 - .12 * y) / 6.5) ** 2 - ((y - 17) / 8) ** 2) + .62 * math.exp(-((x + 9) / 6) ** 2 - ((y - 25) / 7) ** 2) + .9 * math.exp(-((x - 20) / 7) ** 2 - ((y - 30) / 8) ** 2) + .13) * 9.5
            k = .5 + e * .30
            b, q = max(.35, e + (max(o, c) - .5) * k * 1.6), c >= o
            a = max(.08, b - .3 - e * .12 - abs(c - o) * k * 6)
            box('b', x, y, a, b, .42, .42, u if q else d, .02, 1)
            box('w', x, y, max(0, a - .15 - (min(o, c) - l) * k * 4), b + .12 + (h - max(o, c)) * k * 4, .045, .045, gu if q else gd, 0)
    ground(*mat('lake', (.006, .008, .022), Roughness=.04, Specular_IOR_Level=.8), .8, .08, stretch=2.2)
    world([(0, (.19, .05, .30)), (.1, (.07, .025, .18)), (.35, (.012, .008, .055)), (1, (.003, .003, .016))], 1., ((.66, 1, .37), (.10, .08, .20), 60))
    fog(.0016, 8, 190, (.75, .7, 1), .4)
    light('SUN', (-26, 10, 24), (0, 0, 0), 4.5, (.74, .76, 1.), .03)
    cam((-3.5, -20.5, 2.6), (1.6, 14, 5.6), 30)
    moon((.66, 1, .37), 11.5)


def clay():
    """soft miniature in dusk light"""
    u = mat('u', (.05, .52, .38), Roughness=.55)[0]
    d = mat('d', (.86, .12, .09), Roughness=.55)[0]
    w = mat('w', (.80, .74, .95), Roughness=.5)[0]
    for r, s in enumerate((5, 8, 13, 21, 34, 55, 89)):
        for i, (o, h, l, c) in enumerate(pick(12, None, s, 3)):
            x, y, k = (i - 5.5) * 1.2, (r - 3) * 1.55, 1.2 + i / 11 * 2.6 + r * .28
            a = .5 + min(o, c) * k
            b = a + .35 + abs(c - o) * k * 1.9
            box('b', x, y, a, b, .8, .8, u if c >= o else d, .11, 6)
            box('w', x, y, 0, b + .25 + (h - max(o, c)) * k * 1.6, .13, .13, w, .05, 4)
    ground(*mat('f', (.085, .04, .26), Roughness=.42), 1, 0)
    world([(0, (.20, .12, .50)), (.5, (.10, .06, .34)), (1, (.07, .05, .26))], .55)
    light('SUN', (-9, -5, 7.5), (0, 0, 0), 4.2, (1, .66, .42), .12)
    light('AREA', (12, 10, 10), (0, 0, 0), 900, (.45, .40, 1), 9)
    cam((-15.5, -18.2, 13.6), (-4.9, 3.5, 2.6), 42, (1, -1, 2), 1.0)


def city():
    """Candle city: layout and camera copied from the old shader (cell() and cit() in ../backgrounds.html), not price data"""
    fr = lambda v: v - math.floor(v)

    def h1(x, y):
        x, y = fr(x * 123.34), fr(y * 456.21)
        k = x * (x + 45.32) + y * (y + 45.32)
        return fr((x + k) * (y + k))
    u = mat('u', (.012, .40, .27), Roughness=.3, Coat_Weight=.4, Emission_Color=(.04, 1, .65), Emission_Strength=.12)[0]
    d = mat('d', (.70, .028, .03), Roughness=.3, Coat_Weight=.4, Emission_Color=(1, .1, .06), Emission_Strength=.12)[0]
    gu, gd = [mat(n, c, Emission_Color=c, Emission_Strength=1.6)[0] for n, c in (('gu', (.05, 1, .65)), ('gd', (1, .12, .07)))]
    tr = lambda x, z: 3.2 + 1.9 * math.sin(x * .21 + z * 1.3) + 1.4 * math.sin(x * .53 + z * 2.1) + z * .30
    for z in range(10):
        for x in range(-60, 45):
            a, b = [tr(x + i, z) + (h1(x + i, z) - .5) * 2.2 for i in (0, 1)]
            lo, hi, w, up = min(a, b), max(a, b) + .16, .2 + h1(x + 7, z + 7) * 1.1, b >= a
            box('b', x * 1.15, z * 4.6, lo - .03, hi + .03, .78, .78, u if up else d, .035, 3)
            box('w', x * 1.15, z * 4.6, lo - w, hi + w, .10, .10, gu if up else gd, .03, 2)
    ground(*mat('lake', (.006, .008, .022), Roughness=.04, Specular_IOR_Level=.8), .8, .08, stretch=2.2)

    def ray(px, py):
        x, y, z = (px - .5) * 2.362 + .34, (.5 - py) * 1.24 + .17, 1.25
        return (.94 * x - .342 * z, .342 * x + .94 * z, y)
    world([(0, (.19, .05, .30)), (.1, (.07, .025, .18)), (.35, (.012, .008, .055)), (1, (.003, .003, .016))], 1., (ray(*MOON), (.10, .08, .20), 60))
    fog(.0016, 8, 190, (.75, .7, 1), .4)
    light('SUN', (-22, -16, 24), (0, 0, 0), 3.4, (.74, .76, 1.), .03)
    p = Vector((-5.2, -7.4, 1.7))
    cam(p, p + Vector((-.342, .94, 0)), 19.05)
    c = sc.camera.data
    c.shift_x, c.shift_y = .144, .072
    moon(ray(*MOON), 18)


def hero():
    """landing hero, 2:1: rows of real gold candles over a lake, each row a clean rise so the left stays low for the headline"""
    u = mat('u', (.012, .40, .27), Roughness=.3, Coat_Weight=.4, Emission_Color=(.04, 1, .65), Emission_Strength=.10)[0]
    d = mat('d', (.70, .028, .03), Roughness=.3, Coat_Weight=.4, Emission_Color=(1, .1, .06), Emission_Strength=.10)[0]
    gu, gd = [mat(n, c, Emission_Color=c, Emission_Strength=1.2)[0] for n, c in (('gu', (.05, 1, .65)), ('gd', (1, .12, .07)))]
    for z in range(7):
        D = 13 + z * 4.8
        n, H = int(D * 1.5 / 1.15) + 3, D * (.30 + z * .035)
        row = min((pick(n, 'up', 40 + z * 20 + s, 3) for s in range(14)), key=lambda R: max(b[1] for b in R[:int(n * .42)]))
        for i, (o, h, l, c) in enumerate(row):
            x, y, B = i * 1.15 - 2.6 - .75 * D, z * 4.8, .6
            a, b, q = B + min(o, c) * H, B + max(o, c) * H + .12, c >= o
            box('b', x, y, a, b, .78, .78, u if q else d, .035, 3)
            box('w', x, y, B + l * H - .04, B + h * H + .12, .10, .10, gu if q else gd, .03, 2)
    ground(*mat('lake', (.006, .008, .022), Roughness=.04, Specular_IOR_Level=.8), .8, .08, stretch=2.2)
    world([(0, (.15, .045, .27)), (.1, (.06, .022, .16)), (.35, (.012, .008, .055)), (1, (.003, .003, .016))])
    fog(.0016, 8, 190, (.75, .7, 1), .4)
    light('SUN', (-22, -16, 24), (0, 0, 0), 3.2, (.74, .76, 1.), .03)
    cam((-1.5, -13, 1.9), (-1.5, 0, 1.9), 24)
    sc.camera.data.shift_y = .13


MOON = (.755, .255)
globals()[N]()
sc.render.engine = 'CYCLES'
cy = sc.cycles
cy.device, cy.samples, cy.use_denoising, cy.denoiser = 'CPU', int(SPP), True, 'OPENIMAGEDENOISE'
cy.max_bounces, cy.transmission_bounces, cy.volume_bounces, cy.sample_clamp_indirect = 14, 14, 1, 8
cy.use_adaptive_sampling, cy.adaptive_threshold = True, .015
r = sc.render
r.resolution_x, r.resolution_y, r.resolution_percentage = *((2400, 1200) if N == 'hero' else (1200, 630)), int(PC)
r.image_settings.file_format, r.image_settings.color_depth, r.filepath = 'OPEN_EXR', '32', str(P / f'{N}.exr')
bpy.ops.render.render(write_still=True)
im = bpy.data.images.load(str(P / f'{N}.exr'))
w, h = im.size
a = np.empty(w * h * 4, np.float32)
im.pixels.foreach_get(a)
np.save(P / f'{N}.npy', a.reshape(h, w, 4)[::-1, :, :3])
