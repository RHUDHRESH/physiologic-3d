// Fixed for the seed-42 pack so even a single-case export keeps its original split.
function sensorSplit(group) {
  if (['triplet-008', 'triplet-009', 'occluded-002'].includes(group)) return 'validation';
  if (['triplet-010', 'triplet-011', 'occluded-003'].includes(group)) return 'test';
  return 'train';
}

const sensorReadme = `# PRIVATE · Synthetic robot vision training data

Keep this archive separate from public tasks. It includes answers and hidden simulator truth.
All 40 source cases have prior exposure. The grouped split is for development only.
Use fresh scenes for a blind evaluation. Filtering preserves the full pack's assignments,
so a small selection can omit entire splits. Keep all views and edits of each group together.

## Loading

Read training.jsonl one line per case and filter on split before fitting a model.
For visual QA, load input.image relative to the archive root and present the decoded
pixels with input.question and input.choices. Predict target.answer or its zero-based
target.answer_index. CANNOT_DETERMINE is the intended response when evidence is hidden.
Never supply paths, IDs, variants, measurements, fit overlays or truth as QA features.
Use the per-view RGB WebPs for aligned perception tasks. See manifest.json for the
segmentation palette and split membership. Join cameras.csv and measurements.csv by
case_id and camera. Blank measurements and JSON null mean unavailable.

## Frames and measurements

The original 1024 × 512 RGB PNG has an exo panel on the left and a wrist panel on
the right, each 512 × 512 with a title burned into the upper left. panel_xywh_px
gives the crop. The separate 384 × 384 RGB WebPs omit those titles. K and point
coordinates are panel-local at 512 × 512. For the combined PNG add the panel's
x offset. K_preview and *_preview_px apply to all aligned WebPs at 384 × 384.
Coordinates start at the upper left with pixel centers at (column + 0.5, row + 0.5).

World +Z is up. Optical axes point right, down and forward. world_from_optical
maps homogeneous column vectors to world coordinates in meters. Project with
K times the optical XYZ vector and divide by optical Z. Matrices use row-major
order in the CSV. Wrist azimuth describes camera position from world +X toward
+Y in degrees. There are no robot joint angles or actions. Contacts count settled
MuJoCo contacts only. No contact points or forces were recorded here.

Depth WebPs are clipped, colorized previews (yellow near, blue far). Only summary
depths in meters are supplied, with no raw Z buffer. The lossless segmentation
WebPs use nearest-neighbor sampling and white marker outlines. Ignore white pixels
in semantic loss. Counts and surface medians come from the original 512 × 512
buffers. Fits use the original depth and segmentation. The overlay shows fitted
centers as dots and physics centers as crosses. error_mm compares the fit with
the rendered 2 ms simulation. error_vs_1ms_replay_mm uses a separate 1 ms replay.
Hidden markers have no fitted center. Their world coordinates remain private truth.
`;

function sensorCsv(rows) {
  const cell = value => {
    const s = String(value ?? '');
    return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
  };
  return rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

function checkSensorImage(data, name, size, expectedBytes) {
  const fail = () => { throw Error('Missing or invalid sensor image: ' + name); };
  if (!(data instanceof Uint8Array) || data.length < 30) fail();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (name.endsWith('.png')) {
    if (view.getUint32(0) !== 0x89504e47 || view.getUint32(16) !== 1024 || view.getUint32(20) !== 512) fail();
    return;
  }
  // The renderer writes simple VP8 for RGB/depth/fit and lossless VP8L for segmentation.
  if (data.length !== expectedBytes || view.getUint32(0) !== 0x52494646 || view.getUint32(8) !== 0x57454250) fail();
  if (name.endsWith('_seg.webp')) {
    const packed = view.getUint32(21, true);
    if (data[20] !== 0x2f || (packed & 16383) + 1 !== size || ((packed >>> 14) & 16383) + 1 !== size) fail();
  } else if (view.getUint16(26, true) !== size || view.getUint16(28, true) !== size) fail();
}

export function sensorFiles(cases, angles, bytes) {
  const size = angles.image.size_px;
  if (angles.pack_seed !== 42 || size !== 384 || !cases.length) throw Error('Select cases from the seed-42 sensor pack.');
  const files = [], records = [], seen = new Set();
  const splits = {train: [], validation: [], test: []};
  const keys = ['case_id', 'group_id', 'split', 'camera'];
  const cameras = [[...keys, 'wrist_azimuth_deg', 'panel_x_px', 'panel_width_px', 'panel_height_px',
    'fx_px', 'fy_px', 'cx_px', 'cy_px', 'preview_width_px', 'preview_height_px',
    'preview_fx_px', 'preview_fy_px', 'preview_cx_px', 'preview_cy_px',
    ...Array.from({length:16}, (_, i) => 'world_from_optical_' + Math.floor(i / 4) + i % 4),
    'depth_near_m', 'depth_far_m', 'camera_png', 'rgb', 'depth_preview', 'segmentation', 'fit_overlay']];
  const measurements = [[...keys, 'marker', 'visible', 'visible_pixels', 'reference_pixels', 'surface_depth_median_m',
    'fitted_u_px', 'fitted_v_px', 'physics_u_px', 'physics_v_px', 'fitted_x_m', 'fitted_y_m', 'fitted_z_m',
    'physics_x_m', 'physics_y_m', 'physics_z_m', 'fitted_radius_mm', 'error_mm', 'error_vs_1ms_replay_mm',
    'gap_px', 'surface_residual_mm', 'settled_contact_count', 'wrist_azimuth_deg', 'route', 'answer']];
  const preview = point => point ? point.map(x => x * size / 512) : null;
  const intrinsics = K => [K[0][0], K[1][1], K[0][2], K[1][2]];

  for (const c of cases) {
    const {case_id:id, triplet_id, seed, variant, route, question, choices, answer_index, answer_text} = c;
    const group_id = triplet_id ?? id;
    const entry = angles.cases[id];
    const {match, scene} = entry ?? {};
    const wrist_azimuth_deg = c.parameters.wrist_azimuth_deg;
    if (!/^(triplet-\d{3}-(base|critical_flip|nuisance_keep)|occluded-\d{3})$/.test(id) ||
        seen.has(id) || !match?.exact || !match.choices_match || !match.answer_matches_pack ||
        entry.seed !== seed || entry.variant !== variant || entry.triplet_id !== triplet_id ||
        scene.parameters.wrist_azimuth_deg !== wrist_azimuth_deg || scene.contacts !== c.telemetry.settled_contact_count ||
        scene.answer !== answer_text || choices[answer_index] !== answer_text ||
        JSON.stringify(scene.choices) !== JSON.stringify(choices)) throw Error('Duplicate or unmatched sensor case: ' + id);
    seen.add(id);
    const split = sensorSplit(group_id);
    splits[split].push(id);
    function addImage(key) {
      const file = key ? key + '.webp' : 'camera.png';
      const local = id + '/' + file;
      const meta = entry.files[key];
      if (key ? meta?.path !== local : c.images.camera !== 'pack40/' + local) throw Error('Unmatched file: ' + local);
      const data = bytes((key ? 'angles/' : 'pack40/') + local);
      checkSensorImage(data, local, size, meta?.bytes);
      const name = 'images/' + local;
      files.push({name, data});
      return name;
    }
    const image = addImage(), views = {};
    for (const camera of ['exo', 'wrist']) {
      const row = [id, group_id, split, camera];
      const {K, world_from_optical, depth_colour_range_m} = entry.cameras[camera];
      const {near_m, far_m} = depth_colour_range_m;
      const stats = entry.picture_stats[camera];
      if (stats.resolution_px.join() !== '512,512') throw Error('Unexpected camera resolution for ' + id);
      const offset = camera === 'exo' ? 0 : 512;
      const K_preview = [preview(K[0]), preview(K[1]), K[2]];
      const rgb = addImage(camera + '_rgb'), depth_preview = addImage(camera + '_depth');
      const segmentation = addImage(camera + '_seg'), fit_overlay = addImage(camera + '_fit');
      cameras.push([...row, wrist_azimuth_deg, offset, 512, 512, ...intrinsics(K), size, size,
        ...intrinsics(K_preview), ...world_from_optical.flat(), near_m, far_m, image, rgb, depth_preview, segmentation, fit_overlay]);
      const markers = {};
      for (const tag of ['A', 'B']) {
        const f = entry.fit[camera][tag];
        const reference_pixels = c.telemetry.reference_pixels[camera][tag];
        const surface_depth_median_m = stats.ball_surface_depth_median_m[tag];
        const physics_world_m = scene.physics_centres_m[tag];
        if (f.visible_pixels !== c.telemetry.visible_pixels[camera][tag] || f.visible_pixels !== stats.pixels_by_object[tag] ||
            f.visible !== Boolean(f.fitted_world_m)) throw Error('Inconsistent marker data for ' + id);
        markers[tag] = {...f, reference_pixels, surface_depth_median_m, physics_world_m,
          fitted_world_m:f.fitted_world_m ?? null, fitted_px:f.fitted_px ?? null, physics_px:f.physics_px ?? null,
          fitted_preview_px:preview(f.fitted_px), physics_preview_px:preview(f.physics_px)};
        measurements.push([...row, tag, f.visible, f.visible_pixels, reference_pixels, surface_depth_median_m,
          ...(f.fitted_px ?? [null,null]), ...(f.physics_px ?? [null,null]), ...(f.fitted_world_m ?? [null,null,null]),
          ...physics_world_m, f.fitted_radius_mm, f.error_mm, f.error_vs_1ms_replay_mm, f.gap_px, f.surface_residual_mm,
          scene.contacts, wrist_azimuth_deg, route, answer_text]);
      }
      views[camera] = {panel_xywh_px:[offset, 0, 512, 512], preview_size_px:[size, size], K, K_preview,
        world_from_optical, depth_colour_range_m, rgb, depth_preview, segmentation, fit_overlay, markers};
    }
    records.push(JSON.stringify({case_id:id, group_id, split, seed, variant, route,
      input:{image, question, choices}, target:{answer:answer_text, answer_index},
      wrist_azimuth_deg, views, settled_contact_count:scene.contacts, settle_steps:scene.settle_steps,
      gravity_m_s2:c.telemetry.gravity_m_s2, optical_margin_mm:entry.margin_mm,
      matched_rgb_sha256:match.pack_pixels_sha256}));
  }
  const manifest = {schema_version:1, private:true, prior_exposure:'all', pack_seed:angles.pack_seed,
    mujoco_version:angles.mujoco_version, generator:angles.generator, timestep_ms:2,
    cases:records.length, images:files.length, splits, group_by:'group_id',
    segmentation_rgb:{A:[217,115,26], B:[19,138,138], pedestal:[150,160,170], sleeve:[82,107,134],
      table:[36,44,54], background:[12,16,20], ignore:[255,255,255]}};
  return [{name:'README.md', data:sensorReadme}, {name:'manifest.json', data:JSON.stringify(manifest, null, 2) + '\n'},
    {name:'training.jsonl', data:records.join('\n') + '\n'}, {name:'cameras.csv', data:sensorCsv(cameras)},
    {name:'measurements.csv', data:sensorCsv(measurements)}, ...files];
}
