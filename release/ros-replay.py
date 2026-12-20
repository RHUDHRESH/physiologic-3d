"""Replay exported MuJoCo samples as RViz markers. No controller topics."""
import json
import time
from pathlib import Path


def samples(record):
    bodies = {b["id"]: b for b in record["spec"]["bodies"]}
    for frame in record["run"]["frames"]:
        markers = []
        for i, p in enumerate(frame["poses"]):
            b = bodies[p["id"]]
            w, x, y, z = p["quat"]
            rgb = bytes.fromhex(b["color"][1:])
            markers.append((i, b["shape"], p["position"], (x, y, z, w),
                            b["size"], [v / 255 for v in rgb] + [1.0]))
        goal = record["spec"]["goal"]
        diameter = goal["radius"] * 2
        markers.append((len(bodies), "cylinder", [*goal["center"], .001],
                        [0, 0, 0, 1], [diameter, diameter, .002], [.05, .75, .5, .35]))
        yield frame["t"], markers


def main():
    import rclpy
    from visualization_msgs.msg import Marker, MarkerArray
    frames = list(samples(json.loads(Path(__file__).with_name("replay.json").read_text(encoding="utf8"))))
    kinds = {"sphere": Marker.SPHERE, "box": Marker.CUBE, "cylinder": Marker.CYLINDER}
    rclpy.init()
    node = rclpy.create_node("physiologic_replay")
    pub = node.create_publisher(MarkerArray, "/physiologic/replay", 5)
    start = time.monotonic()
    index = 0

    def update():
        nonlocal index, start
        now = time.monotonic()
        if now - start > frames[-1][0] + 1:
            start, index = now, 0
        while index + 1 < len(frames) and frames[index + 1][0] <= now - start:
            index += 1
        out = MarkerArray()
        stamp = node.get_clock().now().to_msg()
        for i, kind, xyz, xyzw, size, rgba in frames[index][1]:
            m = Marker()
            m.header.frame_id = "world"
            m.header.stamp = stamp
            m.ns, m.id, m.type, m.action = "physiologic", i, kinds[kind], Marker.ADD
            m.pose.position.x, m.pose.position.y, m.pose.position.z = map(float, xyz)
            q = m.pose.orientation
            q.x, q.y, q.z, q.w = map(float, xyzw)
            m.scale.x, m.scale.y, m.scale.z = map(float, size)
            m.color.r, m.color.g, m.color.b, m.color.a = rgba
            m.lifetime.nanosec = 500000000
            out.markers.append(m)
        pub.publish(out)

    node.create_timer(.02, update)
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == "__main__":
    main()
