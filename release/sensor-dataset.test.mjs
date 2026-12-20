import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sensorFiles} from './sensor-dataset.mjs';
import {zipStore} from './zip.mjs';

const bytes = path => readFileSync(new URL('../site/evidence/' + path, import.meta.url));
const {cases} = JSON.parse(bytes('workspace.json'));
const angles = JSON.parse(bytes('angles/index.json'));
const files = sensorFiles(cases, angles, bytes);
const byName = new Map(files.map(({name, data}) => [name, data]));
const records = byName.get('training.jsonl').trim().split('\n').map(JSON.parse);
const manifest = JSON.parse(byName.get('manifest.json'));

test('all selected sensor files, QA targets and camera rows agree with the pack', () => {
  assert.equal(records.length, 40);
  assert.equal(files.length, 365);
  assert.equal(byName.size, files.length);
  assert.equal(manifest.images, 360);
  assert.equal(manifest.private, true);
  assert.equal(manifest.prior_exposure, 'all');
  for (const [i, record] of records.entries()) {
    const c = cases[i];
    assert.equal(record.case_id, c.case_id);
    assert.deepEqual(byName.get(record.input.image), bytes(c.images.camera));
    assert.equal(record.input.question, c.question);
    assert.equal(record.target.answer, c.answer_text);
    assert.equal(record.input.choices[record.target.answer_index], c.answer_text);
    assert.equal(record.wrist_azimuth_deg, c.parameters.wrist_azimuth_deg);
    assert.equal(record.settled_contact_count, c.telemetry.settled_contact_count);
    for (const [camera, view] of Object.entries(record.views)) {
      assert.deepEqual(view.panel_xywh_px, [camera === 'exo' ? 0 : 512, 0, 512, 512]);
      for (const [field, suffix] of Object.entries({rgb:'rgb', depth_preview:'depth', segmentation:'seg', fit_overlay:'fit'})) {
        const path = angles.cases[c.case_id].files[camera + '_' + suffix].path;
        assert.deepEqual(byName.get(view[field]), bytes('angles/' + path));
      }
    }
  }
  for (const [name, count] of [['cameras.csv', 80], ['measurements.csv', 160]]) {
    const [header, ...rows] = byName.get(name).trim().split('\r\n').map(line => line.split(','));
    assert.equal(rows.length, count);
    assert.equal(new Set(header).size, header.length);
    for (const row of rows) assert.equal(row.length, header.length);
  }
});

function project(T, K, xyz) {
  const p = [0,1,2].map(j => xyz.reduce((sum, x, i) => sum + T[i][j] * (x - T[i][3]), 0));
  return [0,1].map(i => K[i][i] * p[i] / p[2] + K[i][2]);
}

test('fitted and true positions reproject in native and preview images, including the wrist camera', () => {
  let hidden = 0;
  for (const record of records) for (const view of Object.values(record.views)) {
    assert.deepEqual(view.preview_size_px, [384,384]);
    assert.equal(view.K_preview[0][2], 192);
    for (const marker of Object.values(view.markers)) {
      if (!marker.visible) {
        hidden++;
        assert.equal(marker.fitted_world_m, null);
        assert.equal(marker.fitted_preview_px, null);
        assert.equal(marker.surface_depth_median_m, null);
        assert.equal(marker.visible_pixels, 0);
        assert.equal(marker.physics_world_m.length, 3);
        assert.equal(record.target.answer, 'CANNOT_DETERMINE');
        continue;
      }
      for (const key of ['physics', 'fitted']) for (const suffix of ['', '_preview']) {
        const xy = project(view.world_from_optical, view['K' + suffix], marker[key + '_world_m']);
        const uv = marker[key + suffix + '_px'];
        assert.ok(xy.every((v, i) => Math.abs(v - uv[i]) < 0.001));
      }
    }
  }
  assert.equal(hidden, 8);
});

test('group splits are stable across filters and archives contain only requested cases', () => {
  assert.deepEqual(Object.values(manifest.splits).map(ids => ids.length), [26,7,7]);
  const groups = new Map();
  for (const r of records) {
    assert.ok(manifest.splits[r.split].includes(r.case_id));
    assert.equal(groups.get(r.group_id) ?? r.split, r.split);
    groups.set(r.group_id, r.split);
  }
  assert.equal(groups.size, 16);
  const sample = [cases.at(-1), cases[25], cases[0]];
  const chosen = sensorFiles(sample, angles, bytes);
  assert.equal(chosen.length, 32);
  assert.deepEqual(chosen.find(f => f.name === 'training.jsonl').data.trim().split('\n').map(JSON.parse),
    sample.map(c => records.find(r => r.case_id === c.case_id)));
  assert.deepEqual(zipStore(chosen), zipStore(sensorFiles(sample, angles, bytes)));
});

test('reject duplicate cases, mismatched evidence, wrong image dimensions and missing assets', () => {
  const c = cases[0];
  assert.throws(() => sensorFiles([c,c], angles, bytes), /Duplicate/);
  assert.throws(() => sensorFiles([{...c, answer_index:-1}], angles, bytes), /unmatched/);
  assert.throws(() => sensorFiles([c], angles, () => null), /image/);
  assert.throws(() => sensorFiles([c], angles, path => {
    const data = bytes(path);
    if (path.endsWith('wrist_seg.webp')) data[21] = 0;
    return data;
  }), /wrist_seg/);
});
