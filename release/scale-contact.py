"""Render an observed inter-sample corner crossing from the scale comparison."""
import argparse
import gzip
import hashlib
import json
from html import escape
from math import hypot
from pathlib import Path


def crossing(p, q, bounds):
    """Clip the segment to an open rectangle. A tangent has no interior."""
    enter, leave = 0.0, 1.0
    for x, y, (low, high) in zip(p, q, bounds):
        if x == y:
            if not low < x < high:
                return None
            continue
        t0, t1 = sorted(((low - x) / (y - x), (high - x) / (y - x)))
        enter, leave = max(enter, t0), min(leave, t1)
    if 0 < enter < leave < 1:
        return enter, leave


def find_case(root):
    for path in sorted((root / "shards").glob("[0-9][0-9][0-9].json.gz")):
        raw = path.read_bytes()
        batch = json.loads(gzip.decompress(raw))
        for episode in batch["episodes"]:
            sweep = episode["replay"]
            if sweep["status"] != "collision" or episode["status"] != "success":
                continue
            wall = sweep["obstacle"]
            if not isinstance(wall, list):
                continue
            world = next(l["world"] for l in batch["layouts"] if l["id"] == episode["layout"])
            index = sweep["index"]
            trace = episode["trace"]
            if wall not in world["walls"] or not 0 < index < len(trace):
                raise ValueError("Inconsistent swept contact metadata")
            bounds = [(a - (world["robot"] - 0.05), a + 1 - 0.05) for a in wall]
            interval = crossing(trace[index - 1], trace[index], bounds)
            if interval:
                return (path.name, hashlib.sha256(raw).hexdigest(), batch["spec"]["family"],
                        episode, world, bounds, interval)
    raise ValueError("No sampled success with an independently confirmed wall crossing in these shards")


def overview(w, ep):
    width, height = w["width"], w["height"]
    cell = min(442 / width, 300 / height)
    ox, oy = (500 - width * cell) / 2, (342 - height * cell) / 2
    def centre(point):
        return (ox + (point[0] + w["robot"] / 2) * cell,
                oy + (point[1] + w["robot"] / 2) * cell)
    svg = [f'<svg viewBox="0 0 500 342" role="img" aria-label="Recorded cart centre path in the layout">',
           f'<defs><pattern id="grid" x="{ox}" y="{oy}" width="{cell}" height="{cell}" patternUnits="userSpaceOnUse">'
           f'<path d="M0 {cell}V0H{cell}" stroke="#c8d5ce" fill="none"/></pattern></defs>',
           f'<rect x="{ox}" y="{oy}" width="{width*cell}" height="{height*cell}" fill="url(#grid)" stroke="#9dafa9"/>']
    for wall in w["walls"]:
        x, y = wall
        colour = "#d36e30" if wall == ep["replay"]["obstacle"] else "#102934"
        svg.append(f'<rect x="{ox+x*cell+0.6}" y="{oy+y*cell+0.6}" width="{cell-1.2}" height="{cell-1.2}" fill="{colour}"/>')
    points = " ".join("%.3f,%.3f" % centre(p) for p in ep["trace"])
    svg.append(f'<polyline points="{points}" fill="none" stroke="#087563" stroke-width="3"/>')
    for point, label in [(ep["trace"][0], "S"), (ep["trace"][-1], "G")]:
        x, y = centre(point)
        svg.append(f'<circle cx="{x}" cy="{y}" r="10" fill="#087563"/>'
                   f'<text x="{x}" y="{y+4.5}" fill="white" text-anchor="middle" font-size="13">{label}</text>')
    return "".join(svg) + "</svg>"


def detail(p, q, bounds, interval, index):
    # Separate x/y scales keep the much smaller horizontal shift visible.
    def position(t):
        return tuple(x + t * (y - x) for x, y in zip(p, q))
    def project(point):
        return tuple(origin + span * (a - min(x, y)) / abs(x - y)
                     for a, x, y, origin, span in zip(point, p, q, (78, 50), (338, 239)))
    def extent(axis):
        lo, hi = bounds[axis]
        x, y = p[axis], q[axis]
        return ((max(lo, min(x, y)) - min(x, y)) / abs(x - y),
                (min(hi, max(x, y)) - min(x, y)) / abs(x - y))
    left, right = extent(0)
    top, bottom = extent(1)
    x0, x1 = (20 if left == 0 else 78 + left * 338), (480 if right == 1 else 78 + right * 338)
    y0, y1 = (12 if top == 0 else 50 + top * 239), (330 if bottom == 1 else 50 + bottom * 239)
    start, end = project(p), project(q)
    a, b = (project(position(t)) for t in interval)
    out = ['<svg viewBox="0 0 500 342" role="img" aria-label="Anchor segment crosses the expanded wall corner between clear samples">',
           f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="#fae1ca" stroke="#d36e30"/>',
           f'<path d="M{start[0]} {start[1]}L{end[0]} {end[1]}" stroke="#087563" stroke-width="3"/>',
           f'<path d="M{a[0]} {a[1]}L{b[0]} {b[1]}" stroke="#d36e30" stroke-width="7"/>']
    for (x, y), label in [(start, index-1), (end, index)]:
        dy = 28 if y > 170 else -17
        out.append(f'<circle cx="{x}" cy="{y}" r="6" fill="#087563"/>'
                   f'<text x="{x}" y="{y+dy}" font-size="16" text-anchor="middle">Sample {label}</text>')
    for x, y in (a, b):
        out.append(f'<circle cx="{x}" cy="{y}" r="5" stroke="#a24512" stroke-width="2" fill="#fffdf8"/>')
    return "".join(out) + "</svg>"


def render(name, digest, family, ep, world, bounds, interval):
    index = ep["replay"]["index"]
    p, q = ep["trace"][index - 1:index + 1]
    dt = ep["stepSeconds"]
    enter, leave = interval
    ms = dt * 1000
    duration = (leave - enter) * ms
    length = hypot(q[0] - p[0], q[1] - p[1]) * world["cell"] * 1000 * (leave - enter)
    wall = tuple(ep["replay"]["obstacle"])
    def event(label, t):
        x, y = (a + (b - a) * t for a, b in zip(p, q))
        return (f'<tr><th>{label}</th><td>{(index-1+t)*dt:.7f}</td>'
                f'<td>{x:.9f}</td><td>{y:.9f}</td></tr>')
    return f"""<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Between two samples | Contact audit</title>
<style>
*{{box-sizing:border-box}}body{{margin:0;background:#fffdf8;color:#102934;font:17px/1.5 system-ui,sans-serif}}
main{{max-width:1100px;padding:4vw 5%;margin:auto}}header,footer{{border-top:2px solid #102934;padding-top:15px}}
header{{display:flex;justify-content:space-between;flex-wrap:wrap;font:600 13px monospace;letter-spacing:.07em;text-transform:uppercase}}
h1{{font:normal clamp(36px,6vw,68px)/1.08 Georgia,serif;margin:.55em 0 .35em;letter-spacing:-.035em}}
h2{{font-size:19px;margin:0 0 10px}}p{{max-width:82ch;margin:12px 0 20px}}b,header{{color:#087563}}
.lead{{font-size:20px}}strong{{color:#a24512}}section{{display:grid;grid-template-columns:1fr 1fr;gap:3%;margin:28px 0}}
figure{{margin:0;border-block:1px solid #a7bab4;padding:15px 0}}svg{{width:100%;display:block}}
figcaption,footer{{font-size:14px;color:#36525a}}footer{{margin-top:30px;overflow-wrap:anywhere}}
table{{font:15px/1.6 monospace;width:100%;border-collapse:collapse;text-align:right}}td,th{{padding:6px 0;border-bottom:1px solid #d7dfdc}}
th:first-child{{text-align:left}}.scroll{{overflow:auto}}code{{font-size:.92em}}
@media(max-width:720px){{section{{display:block}}figure+figure{{border-top:0}}table{{font-size:12px;min-width:380px}}}}
@media print{{main{{padding:0}}body,.lead{{font-size:12px}}h1{{font-size:36px}}figure,table{{break-inside:avoid}}}}
</style>
<main><header><span>Contact audit &nbsp; / &nbsp; {escape(family)}</span><span>Episode {escape(ep['id'])}</span></header>
<h1>Between two samples</h1>
<p class="lead">MuJoCo recorded <b>success at {ep['seconds']:.2f} s</b>. The swept check reported
<strong>collision</strong>. A straight line between two clear poses passes through a wall corner
for <strong>{duration:.3f} ms</strong> of the {ms:g} ms step.</p>
<section>
<figure><h2>Recorded path</h2>{overview(world, ep)}
<figcaption>The teal line follows the cart centre from start (S) to goal (G). The orange cell marks wall {wall}.
Each grid cell spans {world['cell']*1000:g} mm.</figcaption></figure>
<figure><h2>Corner crossing</h2>{detail(p,q,bounds,interval,index)}
<figcaption>The shaded rectangle marks anchor positions that overlap the wall. The orange segment lies inside.
The axes use different scales to show the crossing. Positive y points down.</figcaption></figure>
</section>
<h2>Where the anchor crossed</h2>
<div class="scroll"><table><thead><tr><th>Event</th><th>Time (s)</th><th>x (cells)</th><th>y (cells)</th></tr></thead><tbody>
{event('Sample '+str(index-1), 0)}{event('Entry', enter)}{event('Exit', leave)}{event('Sample '+str(index), 1)}
</tbody></table></div>
<p>The trace stores the top-left anchor of a {world['robot']}-cell square with a 0.05-cell inset on each side.
The cart overlaps this wall when <b>{bounds[0][0]:g} &lt; x &lt; {bounds[0][1]:g}</b> and
<b>{bounds[1][0]:g} &lt; y &lt; {bounds[1][1]:g}</b> at the same time. An edge touch alone falls outside this test.</p>
<p>Linear interpolation puts the anchor inside both limits from {ms*enter:.4f} to {ms*leave:.4f} ms after sample {index-1}.
That is {length:.3f} mm of travel along the segment. Entry and exit are inferred from the saved endpoints.
MuJoCo checked contact at the recorded poses. The trace cannot establish the exact path between them.</p>
<p>Here the two checks assign different outcomes. In other trials both may report collision and disagree only on which sample first detected it.</p>
<footer>{escape(ep['engine'])} · {escape(ep['policy'])} policy · requested speed {ep['speed']:g} cells/s · layout <code>{escape(ep['layout'])}</code>
<br>Source <code>shards/{name}</code> · SHA-256 <code>{digest}</code></footer></main></html>"""


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.destination.suffix.lower() != ".html":
        parser.error("Choose an HTML destination")
    case = find_case(args.root)
    args.destination.parent.mkdir(parents=True, exist_ok=True)
    args.destination.write_text(render(*case), encoding="utf-8")
    print(case[0], case[3]["id"], args.destination)
