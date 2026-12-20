import { readFileSync, writeFileSync } from 'node:fs'
import { crc32, inflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const root = new URL('../site/study-v2/', import.meta.url)
const read = path => readFileSync(new URL(path, root))
const width = 512, height = 384, banner = 30
const stride = width * 2 * 4

// Frozen composites are non-interlaced RGBA8. Reverse each PNG row filter.
function decode(file) {
  if (file.toString('hex', 0, 8) !== '89504e470d0a1a0a' ||
      file.toString('ascii', 12, 16) !== 'IHDR' ||
      file.readUInt32BE(16) !== width * 2 || file.readUInt32BE(20) !== height + banner ||
      file.toString('hex', 24, 29) !== '0806000000') throw Error('Unexpected PNG format')
  const chunks = []
  let type
  for (let i = 8; i < file.length;) {
    const end = i + 8 + file.readUInt32BE(i)
    if (crc32(file.subarray(i + 4, end)) !== file.readUInt32BE(end)) throw Error('PNG CRC mismatch')
    type = file.toString('ascii', i + 4, i + 8)
    if (type === 'IDAT') chunks.push(file.subarray(i + 8, end))
    i = end + 4
  }
  if (type !== 'IEND') throw Error('Incomplete PNG')
  const size = (stride + 1) * (height + banner)
  const raw = inflateSync(Buffer.concat(chunks), {maxOutputLength: size})
  if (raw.length !== size) throw Error('Wrong PNG length')
  const pixels = Buffer.alloc(stride * (height + banner))
  let p = 0, i = 0
  while (p < size) {
    const filter = raw[p++]
    if (filter > 4) throw Error('Unsupported PNG filter')
    for (let x = 0; x < stride; x++, i++) {
      const a = x < 4 ? 0 : pixels[i - 4]
      const b = pixels[i - stride] ?? 0
      const c = x < 4 ? 0 : pixels[i - stride - 4] ?? 0
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2*c)
      const predictor = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b :
        filter === 3 ? (a+b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      pixels[i] = raw[p++] + predictor
    }
  }
  return pixels
}

function classify(r, g, b) {
  const max = Math.max(r,g,b), range = max - Math.min(r,g,b)
  if (!range || range < 0.45 * max) return null
  const hue = (360 + 60 * (max === r ? (g-b)/range :
    max === g ? 2 + (b-r)/range : 4 + (r-g)/range)) % 360
  if (hue >= 340 || hue < 14) return 'red'
  if (hue < 37) return 'orange'
  if (hue < 70) return 'yellow'
  if (hue < 150) return 'green'
  if (hue < 195) return 'teal'
  if (hue < 255) return 'blue'
}

const round = n => Math.round(n * 1000) / 1000
function measure(pixels, offset, colors) {
  const masks = colors.map(() => ({count:0, x:0, y:0}))
  for (let y = 0; y < height; y++) {
    let i = (y + banner) * stride + offset * 4
    for (let x = 0; x < width; x++, i+=4) {
      if (pixels[i+3] !== 255) throw Error('Unexpected transparency')
      const mask = masks[colors.indexOf(classify(pixels[i],pixels[i+1],pixels[i+2]))]
      if (mask) {
        mask.count++
        mask.x += x + 0.5
        mask.y += y + 0.5
      }
    }
  }
  return masks.map(({count,x,y}) => ({count, center:count ? [round(x/count),round(y/count)] : null}))
}

const rad = deg => deg * Math.PI / 180
export function auditPair(ref, prompt, png) {
  const [,a,b] = prompt.question.match(/Marker A is the (\w+) sphere and marker B is the (\w+) sphere/)
  const wristTask = prompt.question.includes('farther right')
  if (!wristTask && !prompt.question.includes('higher along world')) throw Error('Unknown task')
  const pixels = decode(png)
  const views = {}
  const delta = {}
  const missing = []
  for (const view of ['room','wrist']) {
    const [A,B] = measure(pixels, view === 'room' ? 0 : width, [a,b])
    const scale = ref.proof[view].pixelsPerMetre / 1000
    views[view] = {A,B}
    missing.push([!A.count,!B.count])
    if (A.count && B.count) delta[view] = A.center.map((v,i) => (v-B.center[i])/scale)
  }
  let derived = null, signedMm = null
  if (delta.room && delta.wrist) {
    const [x,down] = delta.room
    const angle = rad(ref.wrist.azimuth - ref.room.azimuth)
    const elevation = rad(ref.room.elevation)
    // Under orthographic projection the wrist horizontal displacement is
    // x*cos(angle) + depth*sin(angle), with depth positive away from room camera.
    const depth = (delta.wrist[0] - x*Math.cos(angle)) / Math.sin(angle)
    const z = (-down - depth*Math.sin(elevation)) / Math.cos(elevation)
    const gap = wristTask ? delta.wrist[0] : z
    if (!Number.isFinite(gap)) throw Error('Degenerate calibration')
    signedMm = round(gap)
    derived = Math.abs(gap) <= 25 ? 'SAME_WITHIN_25_MM' : gap > 0 ? 'A' : 'B'
  } else if (missing[0].filter(Boolean).length === 1 &&
             missing[0].every((v,i) => v === missing[1][i])) {
    derived = 'CANNOT_DETERMINE'
  }
  return {id:ref.id, sha256:createHash('sha256').update(png).digest('hex'),
    colors:[a,b], ...views, signedMm, derived, reference:ref.answer, match:derived === ref.answer}
}

export function audit() {
  const prompts = JSON.parse(read('public/manifest.json'))
  const refs = JSON.parse(read('references.json'))
  const scenes = refs.map(ref => auditPair(ref, prompts.find(p => p.id === ref.id), read('public/'+ref.id+'.png')))
  return {
    method:'Counts are saturated color-mask pixels per marker in each decoded panel, excluding the 30 px header. Centers are pixel centroids. Public questions supply colors and task. Signed mm is A minus B, with a 25 mm inclusive tie band.',
    dependencies:'Assumes orthographic cameras. Uses reference pixelsPerMetre per view, camera azimuths and room elevation. Wrist uses horizontal separation. Height uses both horizontal separations to correct room vertical displacement for depth. No reference marker locations, object settings or visibility flags enter inference.',
    limitations:'Calibration is shared, not re-estimated from the grid. Masks depend on these colors and lighting. Counts can exclude highlights and differ from renderer segmentation. A single color missing in both panels implies CANNOT_DETERMINE and does not establish the physical cause. Other missing patterns remain unresolved.',
    total:scenes.length, matched:scenes.filter(s => s.match).length, scenes
  }
}

if (import.meta.main) {
  const report = audit()
  writeFileSync(new URL('pixel-audit.json', root), JSON.stringify(report,null,2)+'\n')
  console.log(report.matched + '/' + report.total + ' pixel-derived answers match')
  if (report.matched !== report.total) process.exitCode = 1
}
