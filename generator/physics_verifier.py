"""Narrow physical verifier for the four constrained scene families."""

from copy import copy

import numpy as np

from .som_renderer import mujoco

DT = 0.002


def settle(model, steps=100):
    state = mujoco.MjData(model)
    mujoco.mj_forward(model, state)
    mujoco.mj_step(model, state, nstep=steps)
    mujoco.mj_forward(model, state)
    return state


def wrist_transform(model, state):
    camera = model.camera("wrist").id
    transform = np.eye(4)
    transform[:3, :3] = state.cam_xmat[camera].reshape(3, 3)
    transform[:3, 3] = state.cam_xpos[camera]
    return transform


def local_direction(model, state):
    wrist = wrist_transform(model, state)
    relative = state.geom_xpos[model.geom("reference_b").id] - state.geom_xpos[model.geom("reference_a").id]
    x, y, z = wrist[:3, :3].T @ relative
    components = np.array([x, -x, y, -y])
    order = np.argsort(components)
    return int(order[-1]), float(1000 * components[order[-1]]), {
        "wrist_to_world": wrist.tolist(), "wrist_local_relative_mm": (1000*np.array([x, y, z])).tolist(),
        "dominance_gap_mm": float(1000 * (components[order[-1]]-components[order[-2]])),
    }


def path_collision(model, state, start, end, radius, obstacle_names):
    """Swept sphere conservative test against expanded world-axis-aligned boxes."""
    delta = np.asarray(end) - start
    for name in obstacle_names:
        gid = model.geom(name).id
        center = state.geom_xpos[gid]
        half = abs(state.geom_xmat[gid].reshape(3,3)) @ model.geom_size[gid] + radius
        enter, leave = 0., 1.
        for axis in range(3):
            offset = start[axis] - center[axis]
            if abs(delta[axis]) < 1e-10:
                if abs(offset) > half[axis]:
                    break
                continue
            t0, t1 = sorted(((-half[axis]-offset)/delta[axis], (half[axis]-offset)/delta[axis]))
            enter, leave = max(enter, t0), min(leave, t1)
            if enter > leave:
                break
        else:
            return True
    return False


def stack_counterfactual(model, state, names, monitored, removed):
    ids = [model.body(n).id for n in names]
    index = model.body(monitored).id
    prop = model.geom(removed).id
    counter_model = copy(model)
    counter_model.geom_contype[prop] = 0
    counter_model.geom_conaffinity[prop] = 0
    counter = copy(state)
    origin = state.xpos.copy()
    mujoco.mj_forward(counter_model, counter)
    maximum = 0.
    toppled = set()
    for _ in range(125):
        mujoco.mj_step(counter_model, counter, nstep=4)
        mujoco.mj_forward(counter_model, counter)
        maximum = max(maximum, float(np.linalg.norm(counter.xpos[index]-origin[index])))
        toppled.update(bid for bid in ids if counter.xmat[bid,8] < np.cos(np.pi/4))
    control = copy(state)
    mujoco.mj_step(model, control, nstep=500)
    mujoco.mj_forward(model, control)
    baseline = float(np.linalg.norm(control.xpos[index]-origin[index]))
    return maximum*1000, {"topple_count": len(toppled), "final_displacement_mm": float(1000*np.linalg.norm(counter.xpos[index]-origin[index])),
                         "control_displacement_mm": baseline*1000, "duration_s": 500*DT, "displacement_over_20_mm": maximum > .02}


def contacts_between(model, state, a, others):
    first = {model.geom(n).id for n in a}
    second = {model.geom(n).id for n in others}
    normals = []
    for k in range(state.ncon):
        c = state.contact[k]
        i, j = c.geom
        if (i in first and j in second) or (j in first and i in second):
            if c.dist <= 0:
                normals.append((c.frame[:3] * (1 if i in first else -1)).tolist())
    return normals


def grasp_candidates(model, state, blockers, clearance_mm, width):
    data = copy(state)
    ids = [model.body(n).mocapid[0] for n in ("proxy_left", "proxy_right")]
    marked = ("probe_left", "probe_right")
    normals, tested = {}, {}
    for direction, vector in zip(("east", "north", "west", "south"), np.c_[np.array([[1,0],[0,1],[-1,0],[0,-1]]), np.zeros(4)]):
        side = np.array([-vector[1], vector[0], 0.])
        contact_normals = []
        ray_hit = False
        offset = width/2 + clearance_mm/2000 + .006
        target = np.array([0., 0., .04])
        for i, sign in enumerate((-1, 1)):
            end = target + sign * offset * side
            ray_hit |= path_collision(model, state, end + .19 * vector, end, .006, blockers)
        theta = np.arctan2(vector[1], vector[0])
        for distance in np.linspace(.19, 0., 21):
            for i, sign in enumerate((-1, 1)):
                data.mocap_pos[ids[i]] = target + distance*vector + sign*offset*side
                data.mocap_quat[ids[i]] = [np.cos(theta/2), 0, 0, np.sin(theta/2)]
            mujoco.mj_forward(model, data)
            contact_normals.extend(contacts_between(model, data, marked, (*blockers,"grasp_target")))
        normals[direction] = contact_normals[:3]
        tested[direction] = not (clearance_mm < 0 or contact_normals or ray_hit)
    return tested, normals


def rollout_states(model, state, trajectories, drawer_positions):
    """Kinematically authored keyframes forwarded through MuJoCo contact detection."""
    indices = {n: model.jnt_qposadr[model.body(n).jntadr[0]] for n in trajectories}
    slide = model.joint("drawer_slide").qposadr[0]
    frames = []
    for i in range(4):
        frame = copy(state)
        frame.qvel[:] = 0
        frame.qpos[slide] = drawer_positions[i]
        for name, positions in trajectories.items():
            start = indices[name]
            frame.qpos[start:start+3] = positions[i]
            frame.qpos[start+3:start+7] = (1,0,0,0)
        mujoco.mj_forward(model, frame)
        frames.append(frame)
    return frames


def rollout_errors(model, frames, desired):
    for i, (frame, goal) in enumerate(zip(frames, desired)):
        slip = frame.geom_xpos[model.geom("payload").id] - np.asarray(goal["payload"])
        closure = frame.geom_xpos[model.geom("drawer_front").id][0] - goal["drawer_x"]
        normals = contacts_between(model, frame, ("payload", "finger_left", "finger_right"), ("obstacle",))
        if i == 1 and abs(slip[1]) >= .007:
            return i, "slip", -slip, normals
        if i == 2 and slip[2] >= .014:
            return i, "hover", -slip, normals
        if i == 2 and normals:
            # Reverse the imposed lateral excursion to return to the nominal insertion path.
            return i, "graze", -slip, normals
        if i == 3 and abs(closure) >= .008:
            return i, "closure", np.array([-closure, 0., 0.]), normals
    return None
