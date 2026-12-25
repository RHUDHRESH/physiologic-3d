import { audit } from './delivery.mjs';
import { path, tasks } from './engine.mjs';
import { gridPng } from './fulfill.mjs';

const readme = `PRIVATE robotics data

These synthetic layouts include solutions. Keep the entire archive separate from blind evaluation inputs.

scenes.jsonl contains one record per layout. Join question_ids with the original questions. Each scene is a separate local map frame. Open map_yaml in ROS map_server or Nav2 and keep the adjacent PGM in place. The PGM has one pixel per cell, 0 for occupied and 254 for free. It contains only static obstacles. Apply the robot footprint separately.

Grid anchors are zero-based [column, row] from the upper left. Rows increase downward. The map origin is the lower left corner with zero yaw. Map x increases rightward and y upward. For an anchor [c, r] and a square of side s cells, its center in meters is [(c + s/2) * resolution, (height - r - s/2) * resolution]. The robot starts at start_m and finishes at goal_m.

path_m lists robot centers including both endpoints of one shortest path for an axis-aligned square taking four-directional steps. Each step is one cell. An unreachable goal has an empty path and null distance. The exporter checks footprint clearance, endpoints and step count against the verified distance. These are kinematic grid paths. No time, dynamics, localization uncertainty or safety margins are modeled. Do not use them as robot commands.

instances.json is a COCO detection file. Resolve file_name relative to the archive root. The annotated PNGs are rendered plans, distinct from the PGM maps. Each obstacle cell has one box. Robot and goal boxes cover the full square footprints at start and finish, including their internal grid lines. Boxes are [left, top, width, height] in pixels from the upper left. Area is rectangular box area. No segmentation masks are supplied.
`;

function occupancy({width, height, walls}) {
  const header = new TextEncoder().encode('P5\n' + width + ' ' + height + '\n255\n');
  const pgm = new Uint8Array(header.length + width * height).fill(254);
  pgm.set(header);
  for (const [x, y] of walls) pgm[header.length + y * width + x] = 0;
  return pgm;
}

function trace(world) {
  const {start, goal, width, height, robot, cell, walls} = world;
  const meters = n => n * Math.round(cell * 1000) / 1000;
  const center = ([x, y]) => [meters(x + robot / 2), meters(height - y - robot / 2)];
  const route = path(world);
  const length = route.length ? meters(route.length - 1) : null;
  // tasks() independently verifies the BFS distance, even on runs about other families.
  const distance = tasks(world).find(t => t.family === 'distance');
  if (!distance.verified || distance.answer !== String(length ?? 'impossible')) throw Error('Unverified route length.');
  if (route.length) {
    const occupied = new Set(walls.map(String));
    if (String(route[0]) !== String(start) || String(route[route.length - 1]) !== String(goal)) {
      throw Error('Path endpoints differ from the layout.');
    }
    for (const [i, [x, y]] of route.entries()) {
      if (i && Math.abs(route[i - 1][0] - x) + Math.abs(route[i - 1][1] - y) !== 1) throw Error('Invalid step.');
      if (x < 0 || y < 0 || x + robot > width || y + robot > height) throw Error('Path leaves bounds.');
      for (let dx = 0; dx < robot; dx++) for (let dy = 0; dy < robot; dy++) {
        if (occupied.has([x + dx, y + dy].join(','))) throw Error('Path intersects an obstacle.');
      }
    }
  }
  return {
    frame_id:'map', width_cells:width, height_cells:height, resolution_m:cell,
    robot_side_cells:robot, robot_side_m:meters(robot),
    start_anchor:start, goal_anchor:goal, start_m:center(start), goal_m:center(goal),
    reachable:!!route.length, distance_m:length, path_m:route.map(center)
  };
}

export function roboticsFiles(run) {
  // Limit peak memory while encoding annotations and the store-only ZIP in a browser.
  if (run.rows.length > 2000 || run.rows.reduce((n, r) => n + r.world.walls.length + 2, 0) > 200000) {
    throw Error('Export a smaller batch of up to 2,000 layouts and 200,000 detection boxes.');
  }
  if (run.rows.some(row => !row.tasks.length)) throw Error('Each map needs a verified question.');
  audit(run);
  const files = [{name:'README.txt', data:readme}], scenes = [], images = [], annotations = [];
  const categories = ['obstacle','robot','goal'].map((name, i) => ({id:i + 1, name, supercategory:'grid'}));
  for (const {id, world, tasks:questions} of run.rows) {
    const map_yaml = 'maps/' + id + '.yaml', image_id = images.length + 1;
    const yaml = ['image: ' + id + '.pgm', 'mode: trinary', 'resolution: ' + world.cell,
      'origin: [0.0, 0.0, 0.0]', 'negate: 0', 'occupied_thresh: 0.65', 'free_thresh: 0.196', ''].join('\n');
    files.push({name:map_yaml, data:yaml}, {name:'maps/' + id + '.pgm', data:occupancy(world)});
    const file_name = 'plans/' + id + '.png', data = gridPng(world);
    const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const width = header.getUint32(16), height = header.getUint32(20);
    // gridPng surrounds its grid with 8 px of white and one leading grid line.
    const pitch = (width - 17) / world.width;
    if (!Number.isInteger(pitch) || pitch < 2 || height !== world.height * pitch + 17) throw Error('Unexpected plan size.');
    files.push({name:file_name, data});
    images.push({id:image_id, file_name, width, height});
    function box(category_id, [x, y], cells) {
      const side = cells * pitch - 1;
      const bbox = [9 + x * pitch, 9 + y * pitch, side, side];
      annotations.push({id:annotations.length + 1, image_id, category_id, bbox, area:side * side, iscrowd:0});
    }
    for (const wall of world.walls) box(1, wall, 1);
    box(2, world.start, world.robot);
    box(3, world.goal, world.robot);
    scenes.push(JSON.stringify({id, map_yaml, image_id, question_ids:questions.map(t => t.id), ...trace(world)}));
  }
  files.push({name:'instances.json', data:JSON.stringify({info:{description:'Grid detection'}, images, categories, annotations})},
    {name:'scenes.jsonl', data:scenes.join('\n') + '\n'});
  return files;
}
