import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, validateConfig, scanAngles, mapPoint, parseRadar, radarCSV, radarCommand } from '../dist/radar.js';

const snapshot = overrides => ({ v: 1, boot: 42, scan: 1, revision: 3, phase: 'waiting',
  start: -90, end: 90, step: 10, radius: 127, total: 19, count: 2, angle: -70,
  points: [100, null], message: 'position', ...overrides });

test('partial ranges include both ends, complete circles never repeat a direction', () => {
  assert.deepEqual(scanAngles(DEFAULT_CONFIG), Array.from({ length: 19 }, (_, i) => -90 + i * 10));
  for (const [start, end] of [[0, 360], [-180, 180]]) {
    const angles = scanAngles({ start, end, radius: 127 });
    assert.equal(angles.length, 36);
    assert.equal(angles.at(-1), end - 10);
    assert.equal(new Set(angles.map(a => (a + 360) % 360)).size, 36);
  }
  assert.deepEqual(scanAngles({ start: 20, end: 30, radius: 0 }), [20, 30]);
});

test('invalid configurations are blocked before sending to firmware', () => {
  for (const bad of [{ start: -95 }, { end: 95 }, { start: 90 }, { start: -180, end: 190 },
    { radius: -1 }, { radius: 5001 }, { radius: NaN }, { end: Infinity }, { radius: '' }]) {
    assert.ok(validateConfig({ ...DEFAULT_CONFIG, ...bad }));
    assert.throws(() => scanAngles({ ...DEFAULT_CONFIG, ...bad }), RangeError);
  }
});

test('radial offset maps relative to the wheel center with positive x to the right', () => {
  assert.deepEqual(mapPoint(0, 100, 127), { x: 0, y: 227, distance: 227 });
  for (const [angle, x, y] of [[-90, -227, 0], [90, 227, 0], [180, 0, -227], [270, -227, 0]]) {
    const point = mapPoint(angle, 100, 127);
    assert.ok(Math.abs(point.x - x) < 1e-8); assert.ok(Math.abs(point.y - y) < 1e-8);
  }
  assert.equal(mapPoint(10, null, 127), null);
});

test('snapshots are validated including errors, progress and unsupported firmware', () => {
  const state = snapshot();
  assert.deepEqual(parseRadar(`RADAR ${JSON.stringify(state)}`), state);
  assert.equal(parseRadar('LIDAR: Distancia = 100 mm'), null);
  assert.equal(parseRadar('RADAR {broken'), null);
  for (const bad of [{ v: 2 }, { step: 5 }, { points: [8190, null] }, { points: [100] },
    { angle: 90 }, { total: 20 }, { phase: 'complete' }, { count: -1 }, { boot: -1 }, { message: '<script>' }])
    assert.equal(parseRadar(`RADAR ${JSON.stringify(snapshot(bad))}`), null);
});

test('commands bind captures to boot, scan and index, and CSV retains missing directions', () => {
  const state = snapshot();
  assert.equal(radarCommand('CAPTURE', state), 'RADAR CAPTURE 42 1 2');
  assert.equal(radarCommand('START', state, DEFAULT_CONFIG), 'RADAR START 42 1 -90 90 127');
  assert.equal(radarCommand('SKIP', state), 'RADAR SKIP 42 1 2');
  assert.equal(radarCommand('CANCEL', state), 'RADAR CANCEL 42 1');
  const csv = radarCSV(state);
  assert.match(csv, /-90,100,227,-227.00,0.00,valido/);
  assert.match(csv, /-80,,,,,omitido/);
  assert.match(csv, /-70,,,,,pendiente/);
  assert.equal(csv.split('\r\n').length, 20);
});
