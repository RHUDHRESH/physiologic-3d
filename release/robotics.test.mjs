import test from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {generate, preset, tasks} from './engine.mjs';
import {roboticsFiles} from './robotics.mjs';
import {fulfillment} from './fulfill.mjs';
import {zipStore} from './zip.mjs';

const world = {width:7, height:5, cell:0.125, robot:2, start:[0,0], goal:[5,3],
  pallet:[2,1], walls:[[3,0],[3,1],[3,2]]};
const blocked = {...world, walls:[...world.walls,[3,3]]};
const small = {...world, cell:0.001, robot:1, walls:[]};
const run = {rows:[world,blocked,small].map((world, idx) => ({
  id:String(1000 + idx).padStart(16,'0'), world,
  tasks:[{...tasks(world).find(t => t.family === 'groups'), id:String(idx).padStart(16,'0')}]
}))};
const files = roboticsFiles(run);
const data = name => files.find(f => f.name === name).data;
const scenes = data('scenes.jsonl').trim().split('\n').map(JSON.parse);

test('map server occupancy maps have north at top and no robot in static obstacles', () => {
  for (const [i, {world, id}] of run.rows.entries()) {
    const map = scenes[i];
    const yaml = data(map.map_yaml);
    assert.ok(yaml.includes('image: ' + id + '.pgm\n'));
    assert.ok(yaml.includes('resolution: ' + world.cell + '\n'));
    assert.match(yaml, /origin: \[0\.0, 0\.0, 0\.0\]\nnegate: 0/);
    const pgm = data('maps/' + id + '.pgm');
    const header = 'P5\n7 5\n255\n';
    assert.equal(Buffer.from(pgm.slice(0, header.length)).toString(), header);
    const pixels = pgm.slice(header.length);
    assert.equal(pixels.length, 35);
    assert.equal(pixels.filter(n => n === 0).length, world.walls.length);
    for (const [x,y] of world.walls) assert.equal(pixels[7 * y + x], 0);
    assert.equal(pixels[0], 254);
  }
});

test('metric footprint centers, shortest paths and unreachable maps agree', () => {
  const [clear, cut, odd] = scenes;
  assert.deepEqual(clear.start_m, [0.125,0.5]);
  assert.deepEqual(clear.goal_m, [0.75,0.125]);
  assert.equal(clear.robot_side_m, 0.25);
  assert.equal(clear.reachable, true);
  assert.equal(clear.distance_m, 1);
  assert.equal(clear.path_m.length, 9);
  assert.deepEqual(clear.path_m[0], clear.start_m);
  assert.deepEqual(clear.path_m.at(-1), clear.goal_m);
  assert.equal(cut.reachable, false);
  assert.equal(cut.distance_m, null);
  assert.deepEqual(cut.path_m, []);
  assert.deepEqual(odd.start_m, [0.0005,0.0045]);
  assert.equal(odd.distance_m, 0.008);
});

function checkBoxes(files) {
  const lookup = name => files.find(f => f.name === name).data;
  const {images, annotations} = JSON.parse(lookup('instances.json'));
  assert.equal(new Set(annotations.map(a => a.id)).size, annotations.length);
  for (const image of images) {
    const png = Buffer.from(lookup(image.file_name));
    const {width, height} = image;
    assert.equal(width, png.readUInt32BE(16));
    assert.equal(height, png.readUInt32BE(20));
    const start = png.indexOf('IDAT');
    const pixels = inflateSync(png.subarray(start + 4, start + 4 + png.readUInt32BE(start - 4)));
    const pixel = (x,y) => pixels[y * (width + 1) + x + 1];
    const rows = annotations.filter(a => a.image_id === image.id);
    assert.equal(rows.filter(a => a.category_id === 2).length, 1);
    assert.equal(rows.filter(a => a.category_id === 3).length, 1);
    for (const {category_id, bbox:[x, y, w, h], area} of rows) {
      assert.equal(area, w * h);
      assert.equal(pixel(x,y), category_id + 1);
      assert.ok([category_id + 1, category_id + 3].includes(pixel(x+w-1,y+h-1)));
      for (const edge of [pixel(x-1,y),pixel(x,y-1),pixel(x+w,y),pixel(x,y+h)]) assert.equal(edge, 1);
    }
  }
}

test('COCO detection boxes match decoded PNG pixels for different scales', () => {
  checkBoxes(files);
  const bigger = {...preset('blank'), width:40, height:29};
  checkBoxes(roboticsFiles(generate(bigger,{count:2,mode:'multi'})));
});

test('private archives deterministic, public exports unchanged, bad inputs rejected', () => {
  assert.deepEqual(zipStore(files),zipStore(roboticsFiles(run)));
  assert.equal(files.length, 3 + run.rows.length * 3);
  assert.doesNotMatch(Buffer.from(fulfillment(run,{format:'png'},null,'public')).toString(),
    /instances\.json|scenes\.jsonl|maps\/|path_m|robot_side_m/);
  const bad = structuredClone(run);
  bad.rows[1].tasks[0].answer = 'tampered';
  assert.throws(() => roboticsFiles(bad), /Verification failed/);
  assert.throws(() => roboticsFiles({rows:Array(2001).fill(run.rows[0])}), /smaller batch/);
  assert.throws(() => roboticsFiles({rows:[]}), /No verified tasks/);
});
