import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {existsSync, readFileSync} from 'node:fs';
import {isAbsolute, join, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const output = join(fileURLToPath(new URL('../tmp/', import.meta.url)), 'mcp-test-' + randomUUID());
const client = new Client({name: 'factory-integration', version: '1.0.0'});
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('./server.mjs', import.meta.url))],
  env: {PHYSIOLOGIC_OUTPUT: output}
});
const recipes = {
  arm: {seed: 42, count: 12, family: 'mixed', link1: 300, link2: 240, shoulder: 135,
    elbow: 145, wrist: 165, stroke: 160, grip: 65, thickness: 38, fixtureRadius: 45, samples: 21},
  floor: {seed: 123, count: 3, preset: 'warehouse', family: 'route'},
  vision: {seed: 379, count: 6, family: 'mixed', objects: 6, angle: -45, spread: 55}
};

async function call(name, args, picture = false) {
  const response = await client.callTool({name, arguments: args});
  const [message, image] = response.content;
  assert.ok(!response.isError, name + ' failed: ' + message?.text);
  assert.equal(message.type, 'text');
  const data = JSON.parse(message.text);
  if (!picture) return data;
  assert.equal(image.type, 'image');
  assert.equal(image.mimeType, 'image/png');
  const png = Buffer.from(image.data, 'base64');
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(16) && png.readUInt32BE(20));
  return {data, png};
}

async function rejected(name, args) {
  const response = await client.callTool({name, arguments: args});
  assert.equal(response.isError, true, name + ' accepted invalid arguments');
  assert.ok(response.content[0].text.trim());
}

async function exercise(kind, input) {
  const preview = await call('preview_' + kind, input, true);
  assert.equal(preview.data.kind, kind);
  assert.ok(preview.data.question.trim());
  assert.equal(preview.data.settings.count, input.count);
  assert.ok(!Object.hasOwn(preview.data, 'answer'));
  const {runId, count, files} = await call('generate_' + kind, input);
  assert.equal(count, input.count);
  assert.ok(runId);
  for (const key of ['blind', 'private', 'train', 'csv', 'preview', 'report']) {
    assert.ok(isAbsolute(files[key]));
    assert.equal(dirname(files[key]), join(output, runId));
    const bytes = readFileSync(files[key]);
    if (key === 'preview') assert.deepEqual(bytes, preview.png);
    else if (key === 'report') {
      const report = JSON.parse(bytes.toString('utf8'));
      assert.equal(report.runId, runId);
      assert.equal(report.checked, count);
      assert.deepEqual(report.input, input);
    } else assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  }
  const verified = await call('verify_run', {runId});
  assert.equal(verified.verified, true);
  assert.equal(verified.count, count);
  const {data: item} = await call('inspect_test', {runId, index: 1}, true);
  assert.equal(item.question, preview.data.question);
  const prediction = {id: item.id, prediction: item.answer.toLowerCase()};
  const score = await call('grade_run', {runId, predictions: [prediction]});
  assert.equal(score.correct, 1);
  assert.equal(score.total, count);
  assert.equal(score.missed.length, count - 1);
  assert.ok(!score.missed.includes(item.id));
  await rejected('grade_run', {runId, predictions: [prediction, prediction]});
  console.log(kind, count, 'questions verified and graded', runId);
}

try {
  if(process.argv.includes('--memory')){
    process.env.PHYSIOLOGIC_OUTPUT=output;
    const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
    const {connectFactory}=await import('./server.mjs');
    const [local,remote]=InMemoryTransport.createLinkedPair();
    await connectFactory(remote);
    await client.connect(local);
  }else await client.connect(transport);
  const {tools} = await client.listTools();
  const names = new Set(tools.map(t => t.name));
  for (const name of ['preview_arm', 'generate_arm', 'preview_vision', 'generate_vision',
    'preview_floor', 'generate_floor', 'verify_run', 'grade_run', 'inspect_test']) {
    assert.ok(names.has(name), 'Missing tool ' + name);
  }
  await rejected('generate_arm', {...recipes.arm, samples: 1});
  await rejected('generate_vision', {count: -1});
  await rejected('generate_floor', {preset: 'unknown'});
  await call('preview_arm', recipes.arm, true);
  assert.ok(!existsSync(output), 'Invalid orders or preview created an output directory');
  console.log('Test artifacts retained in', output);
  for (const [kind, input] of Object.entries(recipes)) await exercise(kind, input);
} finally {
  await client.close();
}
