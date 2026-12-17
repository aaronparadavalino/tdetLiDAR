import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, MAX_SAMPLES, LineBuffer, Session, parseLine, proximity } from '../dist/model.js';

test('recognizes actual ESP-IDF output, including ANSI colors and error frames', () => {
  assert.deepEqual(parseLine('\x1b[0;32mI (2345) LIDAR: Distancia = 19 mm\x1b[0m\r'), { type: 'measurement', mm: 19 });
  assert.deepEqual(parseLine('I (2345) LIDAR: Distancia = 300 mm'), { type: 'measurement', mm: 300 });
  for (const mm of [8190, 8191, 65535]) assert.equal(parseLine(`LIDAR: Distancia = ${mm} mm`).type, 'invalid');
  assert.equal(parseLine('LIDAR: Distancia fuera de rango').type, 'invalid');
  assert.equal(parseLine('LIDAR: Timeout midiendo VL53L0X').message, 'Timeout del sensor');
  assert.equal(parseLine('LIDAR: Error I2C midiendo VL53L0X').type, 'invalid');
  assert.equal(parseLine('LIDAR: Error inicializando VL53L0X: timeout').type, 'invalid');
  assert.equal(parseLine('LIDAR: Iniciando escaner LiDAR').type, 'boot');
  assert.equal(parseLine('OLED: OLED no disponible; continuando por consola'), null);
  assert.equal(parseLine('Writing at 0x00010000'), null);
  assert.equal(parseLine('Distancia = NaN mm'), null);
});

test('serial framing preserves split lines and discards oversized records completely', () => {
  const buffer = new LineBuffer();
  assert.deepEqual(buffer.push('I (4) LIDAR: Distan'), []);
  assert.deepEqual(buffer.push('cia = 20 mm\r'), []);
  assert.deepEqual(buffer.push('\nLIDAR: Distancia = 30 mm\npartial'), ['I (4) LIDAR: Distancia = 20 mm', 'LIDAR: Distancia = 30 mm']);
  assert.deepEqual(buffer.push(' end\n'), ['partial end']);
  const limited = new LineBuffer(10);
  assert.deepEqual(limited.push('x'.repeat(100)), []);
  assert.deepEqual(limited.push('discard\nvalid\n'), ['valid']);
});

test('19–300 mm scale is monotonic, clamped, and turns red at close range', () => {
  assert.equal(proximity(19).percent, 100);
  assert.equal(proximity(0).percent, 100);
  assert.equal(proximity(300).percent, 0);
  assert.equal(proximity(2000).percent, 0);
  assert.equal(proximity(19).color, 'rgb(218, 88, 72)');
  assert.equal(proximity(300).color, 'rgb(22, 129, 106)');
  assert.equal(proximity(49).label, 'Muy cerca');
  assert.notEqual(proximity(50).label, 'Muy cerca');
  let previous = 100;
  for (let mm = 19; mm <= 300; mm++) { assert.ok(proximity(mm).percent <= previous); previous = proximity(mm).percent; }
});

test('session statistics ignore missing readings and exports mark simulated data', () => {
  const session = new Session();
  session.record(19, 1000, 'usb'); session.record(null, 1100, 'usb'); session.record(300, 1250, 'usb');
  assert.equal(session.count, 2); assert.equal(session.min, 19); assert.equal(session.max, 300);
  assert.equal(session.rate(1250), 4);
  assert.equal(session.rate(1250 + LIMITS.staleMs + 1), 0);
  session.record(80, 1500, 'demo');
  assert.match(session.csv(), /,80,valida,simulado/);
  assert.match(session.csv(), /,,sin_lectura,usb/);
  session.clear();
  assert.equal(session.count, 0); assert.equal(session.samples.length, 0); assert.equal(session.min, null);
});

test('session retention is bounded without silently changing cumulative statistics', () => {
  const session = new Session();
  for (let index = 0; index < MAX_SAMPLES + 10; index++) session.record(index % 100, index, 'usb');
  assert.equal(session.samples.length, MAX_SAMPLES);
  assert.equal(session.count, MAX_SAMPLES + 10);
  assert.equal(session.min, 0); assert.equal(session.max, 99);
  assert.equal(session.samples[0].at, 10);
});
