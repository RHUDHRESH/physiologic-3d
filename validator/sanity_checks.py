"""Deterministic physical-scene acceptance checks."""

MIN_TARGET_FRACTION = .012
MIN_CONTRAST_RGB = 24.0
MIN_LOCAL_ENTROPY_BITS = .35


def check_exposure(frames):
    """Require each designated target in at least one camera per frame.

    Target fraction refers to one 384x384 camera image. Contrast is RGB mean
    distance to the one-pixel exterior ring; entropy is local luma entropy,
    including that ring, in 32 bins. No overlay pixels are used in the gates.
    """
    for frame in frames:
        for name in frame["exo"]:
            per_view = [frame[view][name] for view in ("exo", "wrist")]
            exposed = [r for r in per_view if r["fraction"] >= MIN_TARGET_FRACTION]
            if not exposed:
                return "target_area_below_threshold"
            if not any(r["contrast_rgb"] >= MIN_CONTRAST_RGB and r["entropy_bits"] >= MIN_LOCAL_ENTROPY_BITS for r in exposed):
                return "target_low_legibility"
    return None
