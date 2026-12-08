"""Proof-specific MuJoCo scenes; no changes to the legacy benchmark."""

import os

os.environ.setdefault("MUJOCO_GL", "egl")
os.environ.setdefault("LP_NUM_THREADS", "1")

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .objects import BALL_COLORS, PILLAR_COLORS, PILLAR_HALF_WIDTH_M, to_hex
from .optical import COLORS, VIEWS

RADIUS = .032
CLASSIC_PILLAR = (.46, .56, .69)
CLASSIC_SLEEVE = (.078, .080, .306)  # half-width x, half-width y, top height
CLASSIC_INK = {'A': '#b84216', 'B': '#00776b'}  # blueprint fill per ball in the classic look
SIZE = 512
FOVY = 42.
GRAVITY = (0., 0., -9.81)


def xyz(v):
    return ' '.join(f'{float(x):.10f}' for x in v)


def camera_xml(name, degrees, tilt, distance=.87):
    az, polar = np.deg2rad([degrees, tilt])
    back = np.array([np.sin(polar)*np.cos(az), np.sin(polar)*np.sin(az), np.cos(polar)])
    right = np.array([-np.sin(az), np.cos(az), 0.])
    up = np.cross(back, right)
    eye = np.array([0.,0.,.113]) + distance*back
    return f'<camera name="{name}" pos="{xyz(eye)}" xyaxes="{xyz(np.r_[right,up])}" fovy="{FOVY}"/>'


def grid_xml():
    # Non-colliding paint strokes. Grid pitch is exactly 20 mm; lines lie in the ground plane.
    result = []
    for i in range(-18,19):
        pos = i*.02
        for center, dims in (((pos,0,.00021),(.00068,.36,.0002)), ((0,pos,.00022),(.36,.00068,.0002))):
            result.append(f'<geom type="box" pos="{xyz(center)}" size="{xyz(dims)}" rgba=".49 .54 .62 1" contype="0" conaffinity="0"/>')
    return ''.join(result)


GRID = grid_xml()


def look(params):
    """(ball radius m, {tag: ball RGB}, pillar shape, pillar RGB) of a scene; the classic look without params['objects']."""
    spec = params.get('objects')
    if spec is None:
        return RADIUS, dict(COLORS), 'round', CLASSIC_PILLAR
    return (spec['ball_radius_m'], {tag: BALL_COLORS[spec['ball_colors'][tag]] for tag in COLORS},
            spec['pillar_shape'], PILLAR_COLORS[spec['pillar_color']])


def sleeve_box(params):
    """(half-width x, half-width y, top height) of the opaque box hiding ball A in a hidden-ball puzzle.

    Outside the classic look the box clears the wider of pillar and ball by 19 mm on every side, and its top
    clears ball A's drop height by 10 mm in both worlds: the published one and the alternative, whose A stand
    is mirrored about B's (generate.nuisance_or_critical). Both worlds therefore get the same box.
    """
    if params.get('objects') is None:
        return CLASSIC_SLEEVE
    radius = look(params)[0]
    half = max(PILLAR_HALF_WIDTH_M, radius) + .019
    stands = (params['height']['A'], 2*params['height']['B'] - params['height']['A'])
    return half, half, max(stands) + 2*radius + .015 + .01


def model_for(params, dt=.002):
    objects = []
    radius, balls, shape, pillar = look(params)
    for tag in COLORS:
        x,y = params['xy'][tag]
        height = params['height'][tag]
        color = (*balls[tag], 1.)
        center_z = height+radius+.015
        if shape == 'round':
            stand = f'type="cylinder" pos="{xyz((x,y,height/2))}" size="{PILLAR_HALF_WIDTH_M} {height/2:.10f}"'
        else:
            stand = f'type="box" pos="{xyz((x,y,height/2))}" size="{PILLAR_HALF_WIDTH_M} {PILLAR_HALF_WIDTH_M} {height/2:.10f}"'
        objects.append(f'''<geom name="pedestal_{tag}" {stand} rgba="{xyz((*pillar, 1.))}"/>
            <body name="body_{tag}" pos="{xyz((x,y,center_z))}"><freejoint/>
            <geom name="marker_{tag}" type="sphere" size="{radius}" rgba="{xyz(color)}"/></body>''')
    if params.get('occluded'):
        x,y = params['xy']['A']
        half_x, half_y, top = sleeve_box(params)
        objects.append(f'<geom name="sleeve" type="box" pos="{xyz((x,y,top/2))}" size="{xyz((half_x,half_y,top/2))}" rgba=".33 .43 .58 1" contype="0" conaffinity="0"/>')
    cameras = camera_xml('exo', -90., 35.) + camera_xml('wrist', params['wrist_azimuth_deg'], 55.)
    light = params['light_position']
    return mujoco.MjModel.from_xml_string(f'''<mujoco>
        <option timestep="{dt}" gravity="{xyz(GRAVITY)}" integrator="implicitfast"/>
        <visual><global offwidth="512" offheight="512"/><quality offsamples="0"/>
        <headlight ambient=".43 .43 .43" diffuse=".38 .38 .38" specular=".02 .02 .02"/></visual>
        <default><geom friction=".95 .012 .001" condim="4"/></default>
        <worldbody>{cameras}<light pos="{xyz(light)}" dir="0 0 -1" diffuse=".60 .60 .60" castshadow="false"/>
        <geom name="table" type="plane" size="1 1 .05" rgba=".22 .27 .34 1"/>{GRID}{''.join(objects)}</worldbody></mujoco>''')


def settle(model):
    data = mujoco.MjData(model)
    mujoco.mj_forward(model,data)
    mujoco.mj_step(model,data,nstep=round(.2/model.opt.timestep))
    mujoco.mj_forward(model,data)
    return data


def camera_metadata(model, data, view):
    cid = model.camera(view).id
    camera_to_world = np.eye(4)
    camera_to_world[:3,:3] = data.cam_xmat[cid].reshape(3,3) @ np.diag([1,-1,-1])
    camera_to_world[:3,3] = data.cam_xpos[cid]
    focal = SIZE/(2*np.tan(np.deg2rad(model.cam_fovy[cid])/2))
    return {'K': [[focal,0.,SIZE/2],[0.,focal,SIZE/2],[0.,0.,1.]],
            'world_from_optical': camera_to_world.tolist(), 'width_px': SIZE, 'height_px': SIZE,
            'pixel_center': 'index_plus_0.5', 'depth_unit': 'm', 'depth_convention': 'positive_optical_z'}


def capture(model, state, target_ids, reference=True):
    renderer = mujoco.Renderer(model, height=SIZE, width=SIZE)
    captured, full = {}, {}
    try:
        for view in VIEWS:
            renderer.update_scene(state, camera=view)
            rgb = renderer.render().copy()
            renderer.enable_depth_rendering()
            depth = renderer.render().copy()
            renderer.disable_depth_rendering()
            renderer.enable_segmentation_rendering()
            native = renderer.render().copy()
            seg = np.where(native[:,:,1] == int(mujoco.mjtObj.mjOBJ_GEOM), native[:,:,0], -1).astype(np.int32)
            if reference:
                full[view] = {}
                for tag, gid in target_ids.items():
                    renderer.update_scene(state,camera=view)
                    for j in range(renderer.scene.ngeom):
                        geom = renderer.scene.geoms[j]
                        if geom.objid != gid:
                            geom.size[:] = 0
                    reference_native = renderer.render()
                    full[view][tag] = int(np.count_nonzero((reference_native[:,:,0] == gid) & (reference_native[:,:,1] == int(mujoco.mjtObj.mjOBJ_GEOM))))
            renderer.disable_segmentation_rendering()
            captured[view] = (rgb, seg, depth, camera_metadata(model,state,view))
    finally:
        renderer.close()
    return captured, full


def center_measurements(model, state):
    return {tag: state.geom_xpos[model.geom('marker_'+tag).id].copy() for tag in COLORS}


def difference(route, centers, wrist):
    diff = centers['A']-centers['B']
    return float(wrist[:3,0] @ diff) if route == 'wrist_horizontal_order' else float(diff[2])


def process_value(route, centers):
    dim = 2 if route == 'wrist_horizontal_order' else 1
    return 'A' if centers['A'][dim] > centers['B'][dim] else 'B'


def font(size):
    try:
        return ImageFont.truetype("DejaVuSans.ttf",size)
    except OSError:
        return ImageFont.load_default()


def rgb_pair(captured):
    result = Image.new("RGB", (SIZE*2,SIZE))
    for i,view in enumerate(VIEWS):
        result.paste(Image.fromarray(captured[view][0]),(i*SIZE,0))
    draw = ImageDraw.Draw(result)
    for i, label in enumerate(("EXO  /  WORLD VIEW", "WRIST  /  EGO VIEW")):
        x = i*SIZE+12
        draw.rectangle((x,12,x+205,42),fill="#142033")
        draw.text((x+10,17),label,fill="#f2f8ff",font=font(16))
    return result


def blueprint(params, centers, camera):
    result = Image.new('RGB',(1024,512),'#eff5fa')
    draw = ImageDraw.Draw(result)
    ink, grid, muted = '#18324b','#c7d7e6','#455f78'
    scale = 615
    z_base = 403
    centers_x = [256,768]
    for i,label in enumerate(('PLAN / WORLD XY','ELEVATION / WORLD XZ')):
        x = centers_x[i]
        draw.text((x-225,22),label,fill=ink,font=font(23))
        draw.text((x-225,54),'1 square = 20 mm     +X is page right',fill=muted,font=font(14))
        top = 106 if i == 0 else 194
        bottom = 451 if i == 0 else z_base
        draw.rectangle((x-221,top,x+221,bottom),outline=grid,width=2)
        for k in range(-17,18):
            xx = x+scale*k*.02
            draw.line((xx,top,xx,bottom),fill=grid,width=1)
        origin = 278 if i == 0 else z_base
        for k in range(-18,19):
            yy = origin+scale*k*.02
            if top < yy < bottom:
                draw.line((x-221,yy,x+221,yy),fill=grid,width=1)
        draw.text((x-221,top+7),'+Y upward' if i == 0 else '+Z upward',fill=muted,font=font(14))
        draw.line((x-220,origin,x+220,origin),fill=muted,width=2)
    radius, balls, shape, _ = look(params)
    classic = params.get('objects') is None
    for tag, center in centers.items():
        if params.get('occluded') and tag == 'A':
            continue
        x,y,z = center
        palette = CLASSIC_INK[tag] if classic else to_hex(np.multiply(balls[tag], .75))
        pd = PILLAR_HALF_WIDTH_M*scale
        for i, vertical in enumerate((y,z)):
            xx = centers_x[i]+scale*x
            yy = (278 if i==0 else z_base)-scale*vertical
            if i == 0:
                outline = draw.ellipse if shape == 'round' else draw.rectangle
                outline((xx-pd,yy-pd,xx+pd,yy+pd),outline=muted,width=2)
            else:
                top = z_base-scale*params['height'][tag]
                draw.rectangle((xx-pd,top,xx+pd,z_base),outline=muted,width=2,fill='#dae5ef')
            rad = radius*scale
            draw.ellipse((xx-rad,yy-rad,xx+rad,yy+rad),fill=palette,outline=ink,width=2)
            draw.line((xx-7,yy,xx+7,yy),fill='white',width=2)
            draw.line((xx,yy-7,xx,yy+7),fill='white',width=2)
            draw.text((xx+rad+5,yy-13),tag,fill=ink,font=font(19))
    if params.get('occluded'):
        x,y = params['xy']['A']
        half_x, half_y, sleeve_top = sleeve_box(params)
        xx = centers_x[0]+scale*x
        yy = 278-scale*y
        box = (xx-scale*half_x,yy-scale*half_y,xx+scale*half_x,yy+scale*half_y)
        box_side = (centers_x[1]+scale*(x-half_x),z_base-scale*sleeve_top,centers_x[1]+scale*(x+half_x),z_base)
        for box_coords in (box,box_side):
            draw.rectangle(box_coords,fill='#526b86',outline=ink,width=2)
        draw.text((xx-40,yy-9),'OPAQUE',fill='white',font=font(14))
    basis = np.asarray(camera['world_from_optical'])[:3,0]
    start = np.array([160.,477.])
    tip = start + 45*np.array([basis[0],-basis[1]])
    draw.line([tuple(start),tuple(tip)],fill='#942e64',width=4)
    orth = 7*np.array([basis[1],basis[0]])
    shaft = 11*np.array([basis[0],-basis[1]])
    draw.polygon([tuple(tip),tuple(tip-shaft+orth),tuple(tip-shaft-orth)],fill='#942e64')
    draw.text((220,467),'Wrist +X (camera right)',fill=ink,font=font(15))
    draw.text((670,452),'Crosshair: marker center of mass',fill=ink,font=font(15))
    return result
