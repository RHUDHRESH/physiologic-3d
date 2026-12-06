"""Geometry from persisted native image buffers, independent of MuJoCo state."""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image


@dataclass(frozen=True)
class SensorFrame:
    rgb: np.ndarray
    segmentation: np.ndarray
    depth: np.ndarray
    intrinsics: np.ndarray


def local_asset(case, relative):
    """Resolve an ordinary case-relative asset, refusing path escapes."""
    case = case.resolve()
    path = (case / relative).resolve()
    if not path.is_relative_to(case):
        raise ValueError(f"asset escapes case directory: {relative}")
    return path


def read_rgb(path: Path):
    with Image.open(path) as image:
        if image.format != "PNG" or image.mode != "RGB":
            raise ValueError(f"expected RGB PNG: {path.name}")
        return np.array(image)


def read_sensor(case, spec):
    rgb = read_rgb(local_asset(case, spec["rgb"]))
    segmentation = np.load(local_asset(case, spec["seg_id"]), allow_pickle=False)
    depth = np.load(local_asset(case, spec["depth"]), allow_pickle=False)
    k = np.asarray(spec["K"], dtype=float)
    if (segmentation.ndim != 2 or depth.ndim != 2 or rgb.shape[:2] != segmentation.shape
            or rgb.shape[:2] != depth.shape):
        raise ValueError("RGB, scalar ID segmentation and axial depth dimensions differ")
    if segmentation.dtype.kind not in "iu" or depth.dtype.kind != "f":
        raise ValueError("expected integer segmentation IDs and floating-point depth")
    if not np.isfinite(depth).all() or np.any(depth <= 0):
        raise ValueError("axial depth must be finite and positive")
    if k.shape != (3, 3) or not np.isfinite(k).all() or not np.allclose(k[2], [0, 0, 1]):
        raise ValueError("invalid homogeneous camera intrinsics")
    h, w = depth.shape
    if k[0, 0] <= 0 or k[1, 1] <= 0 or not (0 <= k[0, 2] < w and 0 <= k[1, 2] < h):
        raise ValueError("nonpositive focal length or principal point outside sensor")
    if spec.get("depth_convention") != "axial_z_m":
        raise ValueError("expected axial_z_m depth convention, not ray length")
    if not np.any(np.ptp(rgb, axis=(0, 1)) >= 5):
        raise ValueError("blank or near-constant RGB")
    return SensorFrame(rgb, segmentation, depth, k)


def object_geometry(sensor, geom_id):
    """Return visible footprint and surface points; these are not mass centers."""
    y, x = np.nonzero(sensor.segmentation == geom_id)
    if not x.size:
        return {"pixels": 0, "centroid_px": None, "surface_xyz_m": None, "median_axial_depth_m": None}
    pixels = np.column_stack((x + 0.5, y + 0.5, np.ones_like(x)))
    rays = np.linalg.solve(sensor.intrinsics, pixels.T).T
    axial = sensor.depth[y, x]
    xyz = rays * axial[:, None]
    return {"pixels": int(x.size), "centroid_px": [float(x.mean() + 0.5), float(y.mean() + 0.5)],
            "surface_xyz_m": np.median(xyz, axis=0).tolist(), "median_axial_depth_m": float(np.median(axial)),
            "point_cloud_m": xyz}


def fit_sphere(points):
    """Fit a known sphere primitive by ray-backprojected surface points."""
    if len(points) < 32:
        raise ValueError("too few visible points to fit a sphere")
    origin = points.mean(axis=0)
    centered = points - origin
    matrix = np.column_stack((2 * centered, np.ones(len(points))))
    sq_radius = np.einsum("ij,ij->i", centered, centered)
    fit, _, rank, singular = np.linalg.lstsq(matrix, sq_radius, rcond=None)
    if rank != 4 or singular[-1] < 1e-6 * singular[0]:
        raise ValueError("sphere fit underdetermined")
    radius_sq = fit[3] + (fit[:3] @ fit[:3])
    if not 0.005 ** 2 <= radius_sq <= 0.2 ** 2:
        raise ValueError("implausible fitted radius")
    center = origin + fit[:3]
    radius = float(np.sqrt(radius_sq))
    residual = np.abs(np.linalg.norm(points - center, axis=1) - radius)
    error = float(np.quantile(residual, 0.95))
    if error > 0.0015:
        raise ValueError(f"native depth points do not describe a sphere (p95 error {error:.6f} m)")
    return center, radius, error


def rigid_camera_pose(matrix):
    """Check a right-handed optical-to-world homogeneous transform."""
    pose = np.asarray(matrix, dtype=float)
    if pose.shape != (4, 4) or not np.isfinite(pose).all() or not np.allclose(pose[3], [0, 0, 0, 1]):
        raise ValueError("invalid optical-to-world homogeneous pose")
    rotation = pose[:3, :3]
    if not np.allclose(rotation.T @ rotation, np.eye(3), atol=1e-6) or not np.isclose(np.linalg.det(rotation), 1):
        raise ValueError("optical camera pose must be a right-handed rigid rotation")
    return pose
