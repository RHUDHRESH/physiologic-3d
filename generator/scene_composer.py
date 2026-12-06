"""Deterministic scene factory for the PhysioLogic-3D benchmark."""

from dataclasses import dataclass
from numbers import Real

import numpy as np

from . import physics_verifier as physics
from .som_renderer import mujoco, render_pairs
from validator.sanity_checks import check_exposure

PILLAR_NAMES = {1: "Exo-to-Ego SE(3)", 2: "Stack stability", 3: "Grasp affordance", 4: "Rollout localization"}
OVERRIDE_SPECS = {
    1: {"yaw_deg": {"min": 15, "max": 180, "step": 1}},
    2: {"overhang_ratio": {"min": .15, "max": .55, "step": .01}},
    3: {"clutter_count": {"min": 3, "max": 12, "step": 1}, "clearance_mm": {"min": -8, "max": 25, "step": 1},
        "occlusion_pct": {"min": 0, "max": 65, "step": 1}, "yaw_deg": {"min": 15, "max": 180, "step": 1}},
    4: {"slip_mm": {"min": 8, "max": 35, "step": 1}},
}

COLORS = {"teal": ".12 .72 .66 1", "orange": ".95 .44 .14 1", "blue": ".25 .50 .86 1",
          "yellow": ".93 .70 .23 1", "violet": ".66 .42 .79 1", "steel": ".40 .49 .61 1",
          "white": ".83 .88 .92 1", "red": ".87 .27 .24 1", "dark": ".19 .24 .31 1"}


class RejectedScene(ValueError):
    """A stable reason for rejecting an attempted scene, without retrying it."""


@dataclass
class Item:
    question: str
    caption: str
    choices: tuple
    answer: int
    measurement: float
    unit: str
    measurement_name: str
    explanation: str
    diagnostics: dict
    marks: dict
    targets: tuple
    model: object
    frames: list
    occluders: tuple = ()


def coords(values):
    return " ".join(f"{x:.8f}" for x in values)


def geom(name, size, pos=(0,0,0), color="teal", extra=""):
    return f'<geom name="{name}" type="box" size="{coords(size)}" pos="{coords(pos)}" rgba="{COLORS[color]}" {extra}/>'


def body(name, pos, geoms, kind="free"):
    joint = "<freejoint/>" if kind == "free" else ""
    mocap = 'mocap="true"' if kind == "mocap" else ""
    return f'<body name="{name}" pos="{coords(pos)}" {mocap}>{joint}{geoms}</body>'


def camera(name, angle, tilt, distance, center):
    angle, tilt = np.deg2rad([angle, tilt])
    direction = np.array([np.sin(tilt)*np.cos(angle), np.sin(tilt)*np.sin(angle),np.cos(tilt)])
    eye = np.asarray(center) + distance * direction
    horizontal = np.array([-np.sin(angle), np.cos(angle), 0])
    up = np.cross(direction, horizontal)
    return f'<camera name="{name}" pos="{coords(eye)}" xyaxes="{coords(np.r_[horizontal, up])}" fovy="42"/>'


def world(objects, yaw, center=(0,0,0), distance=.95, tilt=27, pairs=()):
    views = camera("exo", -90, 15, distance, center) + camera("wrist", -90+yaw, tilt, .91*distance, center)
    contacts = ''.join(f'<pair geom1="{a}" geom2="{b}"/>' for a,b in pairs)
    return mujoco.MjModel.from_xml_string(f'''<mujoco>
      <option timestep="0.002" integrator="implicitfast"/>
      <visual><global offwidth="384" offheight="384"/><quality shadowsize="256" offsamples="0"/>
      <headlight ambient=".48 .48 .48" diffuse=".42 .42 .42" specular=".05 .05 .05"/></visual>
      <default><geom friction=".9 .012 .001" condim="4"/></default>
      <asset><texture name="grid" type="2d" builtin="checker" rgb1=".24 .29 .36" rgb2=".29 .34 .41" width="128" height="128"/>
      <material name="board" texture="grid" texrepeat="4 4" texuniform="true" reflectance="0"/>
      <texture name="prop_pattern" type="2d" builtin="checker" rgb1=".95 .75 .35" rgb2=".73 .51 .16" width="64" height="64"/>
      <material name="prop_finish" texture="prop_pattern" texrepeat="2 2" texuniform="false"/></asset>
      <worldbody>{views}
      <light name="key" pos="-.31 -.34 .7" dir=".2 .3 -1" diffuse=".46 .46 .46" castshadow="false"/>
      <geom name="ground" type="plane" size="1 1 .1" material="board"/>{objects}</worldbody>
      <contact>{contacts}</contact></mujoco>''')


def compose_p1(rng, tier, p):
    yaw = p.setdefault("yaw_deg", float(rng.uniform(15 + 28*(tier-1), min(180, 65+29*(tier-1)))))
    pitch = p.setdefault("wrist_tilt_deg", float(rng.uniform(18, 31)))
    angle = rng.uniform(0, 2*np.pi)
    sep = rng.uniform(.17,.245)
    axis = np.array([np.cos(angle), np.sin(angle),0.])
    jitter = np.r_[rng.uniform(-.045, .045, size=2), .047]
    a, b = jitter-sep*axis/2, jitter+sep*axis/2
    shapes = geom("reference_a", (.052,.049,.047), a, "orange") + geom("reference_b", (.053,.050,.047), b, "teal")
    # Fixed rails give depth/orientation reference without encoding any relation label.
    shapes += geom("rail",(.055,.008,.023),(.21,.18,.023),"steel")
    shapes += geom("marker",(.020,.064,.022),(-.22,-.17,.022),"violet")
    model = world(shapes, yaw, center=(0,0,.015), distance=.80, tilt=pitch)
    state = physics.settle(model)
    ans, value, info = physics.local_direction(model, state)
    if info["dominance_gap_mm"] < 12:
        raise RejectedScene("direction_near_tie")
    choices = ("Wrist-image right", "Wrist-image left", "Wrist-image up", "Wrist-image down")
    wrist = np.array(info["wrist_to_world"])
    # Use the same SE(3) frame to transform a wrist-relative sweep back to world coordinates.
    path_local = np.linalg.inv(wrist) @ np.r_[b,1]
    transformed_b = (wrist @ path_local)[:3]
    info['conservative_translation_obstacle_hit'] = physics.path_collision(model, state, a, transformed_b, .04, ("rail", "marker"))
    info.update(measurement_method="MuJoCo camera pose; inverse rotation applied to center-to-center vector",
                visible_cue="Compare the two colored blocks along the axes of the right-hand view; exact millimeters require calibrated 3D state.")
    return Item("In the right-hand wrist camera coordinate frame, which direction is the dominant in-plane component from the orange block to the teal block?",
                "The scene contains an orange reference block, a teal reference block, a steel rail and a violet marker. The left camera is elevated and the right camera is wrist-relative.",
                choices, ans, value, "mm", "dominant wrist-plane component magnitude",
                f"The dominant component is {choices[ans].lower()}, with magnitude {value:.3f} mm. The input is the world center-to-center displacement rotated into the wrist basis.",
                info, {"reference_a":"A", "reference_b":"B"}, ("reference_a","reference_b"), model, [state])


def compose_p2(rng, tier, p):
    ratio = p.setdefault("overhang_ratio", float(rng.uniform(.15+.060*(tier-1), .55)))
    width = .15
    lower_edge = .075
    beam_x = lower_edge + (ratio-.5)*width
    h = float(rng.uniform(.032,.095))
    p["pedestal_height_mm"] = 2000*h
    lower = geom("pedestal", (.075,.086,h), (0,0,h), "blue")
    upper = body("beam", (beam_x,0,2*h+.027), geom("beam_top",(width/2,.078,.027),color="orange"))
    cap_x = beam_x + float(rng.uniform(-.033,.052))
    cap2_x = cap_x + float(rng.uniform(-.018,.025))
    cap = body("cap", (cap_x,0,2*h+.078), geom("cap_geom",(.043,.042,.024),color="teal"))
    crown = body("crown", (cap2_x,.006,2*h+.123), geom("crown_geom",(.038,.037,.021),color="violet"))
    prop_x = float(np.clip(beam_x+.054, .087, .12))
    lower += geom("prop",(.012,.073,h),(prop_x,0,h),"yellow", 'material="prop_finish"')
    model = world(lower+upper+cap+crown, float(rng.uniform(65,115)), center=(.04,0,h+.039), distance=.68, tilt=57)
    state = physics.settle(model)
    value, info = physics.stack_counterfactual(model, state, ("beam","cap","crown"), "beam", "prop")
    if info["control_displacement_mm"] > 4:
        raise RejectedScene("unstable_control")
    boundaries = (20, 75, 115)
    if any(abs(value-threshold) <= 3 for threshold in boundaries):
        raise RejectedScene("stack_displacement_dead_zone")
    choices = ("No more than 20 mm", "Over 20 mm and at most 75 mm", "Over 75 mm and at most 115 mm", "Over 115 mm")
    answer = sum(value > threshold for threshold in boundaries)
    info.update(measurement_method="Maximum sampled beam center displacement after removing prop collisions, 500 steps at 2 ms; sampled every 8 ms",
                visible_cue="Inspect the cantilever and the overhanging mass relative to the edge of the blue support; precise displacement also depends on 3D contact and dynamics.",
                overhang_ratio_realized=float((state.geom_xpos[model.geom("beam_top").id,0]+width/2-lower_edge)/width))
    return Item("If the yellow prop is removed without pushing anything else, what range contains the maximum motion of the orange beam’s center during the next second?",
                "A blue pedestal and yellow prop sit below an orange beam. A teal cap and violet block are stacked above the beam.",
                choices, answer, value, "mm", "maximum beam center displacement",
                f"Peak center displacement is {value:.3f} mm ({choices[answer].lower()}) after isolating the prop collision intervention. {info['topple_count']} movable blocks rotated beyond 45 degrees; control displacement is {info['control_displacement_mm']:.3f} mm.",
                info, {"pedestal":"B", "prop":"P", "beam_top":"T", "cap_geom":"C", "crown_geom":"V"}, ("prop", "beam_top"), model, [state])


def compose_p3(rng, tier, p):
    n = int(p.setdefault("clutter_count", int(rng.integers(3+tier-1, min(13, 6+2*tier)))))
    clearance = p.setdefault("clearance_mm", float(rng.uniform(-8 + (5-tier)*1.5, 25)))
    occ = p.setdefault("occlusion_pct", float(rng.uniform(0, 5+12*tier)))
    yaw = p.setdefault("yaw_deg", float(rng.uniform(15,180)))
    width = .10
    objects = geom("grasp_target", (width/2,width/2,.04),(0,0,.04),"teal")
    # Four axial paths; choose blocked corridors independently of the answer permutation.
    blocks = int(rng.integers(1,min(n,4)+1))
    axial = np.array([[1,0],[0,1],[-1,0],[0,-1]])[rng.permutation(4)]
    blockers, marks = [], {"grasp_target":"T"}
    for k in range(n):
        name = f"clutter_{k}"
        if k < blocks:
            pos = np.r_[axial[k]*rng.uniform(.128,.170), .035]
            dimensions = (.027,.080,.035) if axial[k,0] else (.080,.027,.035)
        else:
            # Outer corners avoid ambiguous marginal intrusions into a marked approach.
            signs = ((1,1), (1,-1),(-1,1),(-1,-1))[(k-blocks)%4]
            corner = .148 + .067*((k-blocks)//4)
            pos = np.r_[np.asarray(signs)*corner + rng.uniform(-.011,.011,size=2), .028]
            dimensions = (.022,.023,.028)
        objects += geom(name, dimensions, pos, ("orange","blue","violet","yellow")[k%4])
        blockers.append(name)
        marks[name] = f"D{k+1}"
    # A face-width jaw gauge in both inputs; its opening uses the same clearance as the probes.
    jaw = (width + clearance/1000)/2 + .006
    for k, sign in enumerate((-1,1)):
        objects += geom(f"gauge_{k}",(.028,.006,.017),(-.205,.197+sign*jaw,.017),"white",'contype="0" conaffinity="0"')
    for name in ("left","right"):
        objects += body(f"proxy_{name}", (0,0,3), geom(f"probe_{name}",(.024,.006,.016),color="white",extra='group="5"'), "mocap")
    # Shelf above the right side of the target, out of the candidate finger volume.
    occ_parts = ()
    if occ > 0:
        half = max(.003, width*occ/200)
        objects += geom("screen",(half,.061,.007),(.052-half,0,.106),"steel",'contype="0" conaffinity="0"')
        occ_parts = ("screen",)
        marks["screen"] = "S"
    pairs = [(probe, neighbor) for probe in ("probe_left", "probe_right") for neighbor in (*blockers, "grasp_target")]
    model = world(objects, yaw, center=(0,0,.018), distance=.80, tilt=4, pairs=pairs)
    state = physics.settle(model)
    tested, normals = physics.grasp_candidates(model, state, blockers, clearance, width)
    safe = sum(tested.values())
    choices = ("Zero approaches", "One approach", "Two approaches", "Three or more approaches")
    info = {"collision_free_approaches": [k for k,v in tested.items() if v], "contact_normals": normals,
            "measurement_method": "Candidate count from MuJoCo finger contact normals plus conservative ray/AABB clearance",
            "visible_cue": "Look for open axial corridors and compare the two white gauge jaws with the width of the teal target. Exact contact normals are not in the pixels.",
            "grasp_family": "Four straight horizontal table-axis approaches, fixed z and roll; samples every 9.5 mm with an expanded-box segment check, no continuous wrist planner or force closure."}
    return Item("How many of the four straight table-axis approaches allow the white parallel jaws to reach around the central teal block without a collision or a too-narrow jaw opening?",
                f"A central teal block is surrounded by {n} distractor blocks. A pair of white jaws sits to one side." + (" An elevated steel plate partly covers the central area." if occ_parts else ""),
                choices, min(3,safe), float(safe), "approaches", "collision-free constrained grasp candidates",
                f"{safe} of four prescribed approaches pass: {', '.join(info['collision_free_approaches']) or 'none'}. The modeled jaw opening differs from the target width by {clearance:+.3f} mm.",
                info, marks, ("grasp_target",), model, [state], occ_parts)


def compose_p4(rng, tier, p, overrides):
    variant_sample = str(rng.choice(["slip","hover","closure","graze"]))
    variant = "slip" if "slip_mm" in overrides else variant_sample
    slip = float(rng.uniform(8+2*(5-tier),35))
    if variant == "slip":
        p.setdefault("slip_mm", slip)
    hover = float(rng.uniform(15+2*(5-tier),40))
    gap = float(rng.uniform(10+2*(5-tier),31))
    excursion = float(rng.uniform(18+2*(5-tier),38))
    payload = [np.array(x) for x in [(-.147,-.02,.04),(-.147,-.02,.12),(.078,-.02,.054),(.078,-.02,.054)]]
    gripper = [point + np.array([0,0,.068]) for point in payload]
    drawer = [np.array(x) for x in [(.20,.125,.04),(.20,.125,.04),(.20,.125,.04),(.14,.125,.04)]]
    desired = [{"payload": x.copy(), "drawer_x": d[0]+.074} for x,d in zip(payload,drawer)]
    if variant == "slip":
        payload[1] = payload[1] + [0,p['slip_mm']/1000,0]
    elif variant == "hover":
        p["hover_mm"] = hover
        payload[2] = payload[2] + [0,0,hover/1000]
        gripper[2] = gripper[2] + [0,0,hover/1000]
    elif variant == "closure":
        p["drawer_gap_mm"] = gap
        drawer[3] = drawer[3] + [gap/1000,0,0]
    else:
        p["lateral_excursion_mm"] = excursion
        payload[2] = payload[2] + [0,excursion/1000,0]
        gripper[2] = gripper[2] + [0,excursion/1000,0]
    start = geom("start",(.061,.065,.004),(-.147,-.02,.004),"dark")
    tray = geom("tray",(.070,.069,.005),(.078,-.02,.009),"blue")
    tray += geom("tray_rail",(.071,.007,.017),(.078,-.082,.03),"white")
    tray += geom("obstacle",(.063,.009,.029),(.078,.066,.044),"red")
    drawer_shell = geom("cabinet",(.075,.043,.053),(.140,.126,.055),"steel")
    drawer_body = geom("drawer_bottom",(.072,.030,.013),(0,0,-.016),"yellow",'contype="0" conaffinity="0"')
    drawer_body += geom("drawer_front",(.010,.039,.032),(.074,0,0),"yellow",'contype="0" conaffinity="0"')
    fingers = geom("palm",(.025,.079,.012),(-.042,0,.008),"steel")
    fingers += geom("finger_left",(.043,.007,.044),(0,-.065,-.024),"white")
    fingers += geom("finger_right",(.043,.007,.044),(0,.065,-.024),"white")
    objects = start + tray + drawer_shell + body("gripper",gripper[0], fingers)
    objects += body("load",payload[0],geom("payload",(.046,.037,.040),color="orange"))
    slide = '<joint name="drawer_slide" type="slide" axis="1 0 0" damping="1"/>'
    objects += body("drawer",drawer[0],slide+drawer_body,"fixed")
    pairs = [(part, "obstacle") for part in ("payload", "finger_left", "finger_right")]
    model = world(objects, float(rng.uniform(24,49)), center=(.013,.005,.065), distance=.79, tilt=56., pairs=pairs)
    state = physics.settle(model)
    frames = physics.rollout_states(model, state, {"load":payload,"gripper":gripper}, [d[0]-drawer[0][0] for d in drawer])
    failure = physics.rollout_errors(model, frames, desired)
    if failure is None or failure[1] != variant:
        raise RejectedScene("rollout_failure_not_resolved")
    frame, cls, delta, normals = failure
    choices = ("Frame 2: payload slips at pickup", "Frame 3: insertion stops above tray", "Frame 3: gripper or load grazes tray obstacle", "Frame 4: drawer stays partly open")
    answer = ("slip","hover","graze","closure").index(cls)
    amount = float(1000*np.linalg.norm(delta))
    info = {"first_failure_frame": frame+1,"failure_class": cls, "corrective_translation_mm": (1000*delta).tolist(),
            "corrective_rotation_deg": [0.,0.,0.], "obstacle_contact_normals": normals,
            "measurement_method": "First sample violating pose bounds or producing a MuJoCo obstacle contact, with corrective translation to nominal pose",
            "visible_cue": "Compare alignment in frames 2 and 3 and drawer separation in frame 4; the exact corrective vector is a state-derived target.",
            "rollout_model": "Four authored kinematic keyframes; no continuous arm dynamics, commanded rotations, or drawer force model."}
    return Item("Across frames 1–4 (setup, pickup, insertion, and closure), where does the first failure occur and what type is it?",
                "The episode contains a steel gripper, orange load, blue tray, red tray-side obstacle and yellow drawer. Four paired views show setup, pickup, insertion and closure.",
                choices, answer, amount, "mm", "magnitude of nominal corrective translation",
                f"The first fault is {choices[answer]}. A {amount:.3f} mm corrective translation in the world frame returns the affected object to its nominal pose, without a rotation change.",
                info, {"payload":"L", "obstacle":"O", "tray":"T", "drawer_front":"D"}, ("payload",), model, frames)


def generate_task(seed: int, pillar_id: int, difficulty_level: int, overrides: dict | None = None) -> dict:
    """Build one validated scene; invalid scenes raise RejectedScene with no retry."""
    if seed < 0 or pillar_id not in PILLAR_NAMES or not 1 <= difficulty_level <= 5:
        raise RejectedScene("scene_config_out_of_range")
    tweaks = overrides or {}
    specs = OVERRIDE_SPECS[pillar_id]
    if set(tweaks) - set(specs):
        raise RejectedScene("unknown_override")
    for key, value in tweaks.items():
        if not isinstance(value, Real) or not np.isfinite(value) or not specs[key]["min"] <= value <= specs[key]["max"]:
            raise RejectedScene("override_out_of_range")
        if key == "clutter_count" and int(value) != value:
            raise RejectedScene("override_out_of_range")
    parameters = dict(tweaks)
    rng = np.random.default_rng([seed, pillar_id, difficulty_level])
    functions = (compose_p1, compose_p2, compose_p3, compose_p4)
    extras = (tweaks,) if pillar_id == 4 else ()
    item = functions[pillar_id-1](rng, difficulty_level, parameters, *extras)
    raw, som, metrics, visible = render_pairs(item.model, item.frames, item.marks, item.targets, item.occluders)
    reason = check_exposure(metrics)
    if reason:
        raise RejectedScene(reason)
    if pillar_id == 1:
        marks = visible[0]["wrist"]
        if not {"A", "B"}.issubset(marks):
            raise RejectedScene("wrist_reference_marks_missing")
        dx, dy = np.asarray(marks["B"]) - marks["A"]
        candidates = np.array([dx, -dx, -dy, dy])
        ranked = np.sort(candidates)
        if np.argmax(candidates) != item.answer or ranked[-1]-ranked[-2] < 5:
            raise RejectedScene("projected_wrist_direction_ambiguous")
    item.diagnostics["view_exposure"] = metrics
    item.diagnostics["settle_steps"] = 100
    item.diagnostics["timestep_s"] = physics.DT
    if pillar_id == 3:
        item.diagnostics["occlusion_pct_realized"] = metrics[0]["wrist"]["grasp_target"].get("occlusion_pct", 0.)
    # Shuffle after rendering, using an independent stream to avoid geometry or mark-order leakage.
    order = np.random.default_rng([seed, pillar_id, difficulty_level, 911]).permutation(4)
    return {"seed": int(seed), "pillar_id": pillar_id, "difficulty_level": difficulty_level, "question": item.question,
            "caption": item.caption, "choices": [item.choices[i] for i in order], "answer_index": int(np.where(order == item.answer)[0][0]),
            "measurement": float(item.measurement), "unit": item.unit, "measurement_name": item.measurement_name,
            "parameters": parameters, "diagnostics": item.diagnostics, "verdict_explanation": item.explanation,
            "prompt_context": {"visible_marks": visible, "mark_roles": {tag: name.replace('_', ' ') for name, tag in item.marks.items()}},
            "raw_frames": raw, "som_frames": som}
