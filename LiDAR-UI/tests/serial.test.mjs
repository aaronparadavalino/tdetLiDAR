import test from 'node:test';
import assert from 'node:assert/strict';
import { SerialConnection } from '../dist/serial.js';

function fakePort({ openError, readError } = {}) {
  let controller;
  const port = {
    opened: 0, closed: 0, canceled: 0, writes: [],
    writable: new WritableStream({ write(bytes) { port.writes.push(new TextDecoder().decode(bytes)); } }),
    readable: new ReadableStream({ start(value) { controller = value; }, cancel() { port.canceled++; } }),
    async open(options) { if (openError) throw openError; this.opened++; this.options = options; },
    async close() { assert.equal(this.readable.locked, false); assert.equal(this.writable.locked, false); this.closed++; },
    async setSignals(signals) { this.signals = signals; },
    getInfo() { return { usbVendorId: 0x1a86 }; },
    send(text) { controller.enqueue(new TextEncoder().encode(text)); },
    fail() { controller.error(readError || new Error('Disconnected')); },
  };
  return port;
}

function setup(port, requestError) {
  const states = [], errors = [], lines = [];
  const serial = new EventTarget();
  serial.requestPort = async () => { if (requestError) throw requestError; return port; };
  const connection = new SerialConnection({ serial, onLine: line => lines.push(line), onState: state => states.push(state), onError: error => errors.push(error) });
  return { connection, states, errors, lines };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('opens at 115200 with DTR/RTS disabled; reads fragmented records and releases on disconnect', async () => {
  const port = fakePort(); const { connection, states, errors, lines } = setup(port);
  await connection.connect();
  assert.equal(port.options.baudRate, 115200);
  assert.deepEqual(port.signals, { dataTerminalReady: false, requestToSend: false });
  port.send('LIDAR: Distan'); port.send('cia = 19 mm\r\n'); await tick();
  assert.deepEqual(lines, ['LIDAR: Distancia = 19 mm']);
  await connection.disconnect();
  assert.equal(port.closed, 1); assert.equal(port.canceled, 1); assert.equal(errors.length, 0);
  assert.deepEqual(states, ['connecting', 'connected', 'idle']);
});

test('canceling the device picker leaves no error and no port lock', async () => {
  const port = fakePort(); const { connection, states, errors } = setup(port, new DOMException('Canceled', 'NotFoundError'));
  await connection.connect();
  assert.deepEqual(states, ['connecting', 'idle']); assert.equal(errors.length, 0); assert.equal(port.opened, 0);
});

test('busy port is reported and the connection is retryable', async () => {
  const port = fakePort({ openError: new DOMException('Busy', 'NetworkError') });
  const { connection, errors } = setup(port);
  await connection.connect();
  assert.equal(connection.state, 'idle'); assert.equal(connection.port, null);
  assert.equal(errors[0].name, 'NetworkError'); assert.equal(port.closed, 0);
});

test('read failure closes the device and releases the reader', async () => {
  const port = fakePort(); const { connection, errors } = setup(port);
  await connection.connect(); port.fail(); await tick();
  assert.equal(connection.state, 'idle'); assert.equal(port.closed, 1); assert.equal(errors.length, 1);
  assert.equal(connection.reader, null);
});

test('writes serialized newline commands and releases the writer before disconnecting', async () => {
  const port = fakePort(); const { connection } = setup(port);
  await assert.rejects(connection.sendLine('RADAR STATUS'));
  await connection.connect();
  await Promise.all([connection.sendLine('RADAR STATUS'), connection.sendLine('RADAR CAPTURE 42 1 0')]);
  assert.deepEqual(port.writes, ['RADAR STATUS\n', 'RADAR CAPTURE 42 1 0\n']);
  assert.equal(port.writable.locked, false);
  await assert.rejects(connection.sendLine('RADAR STATUS\nRADAR CANCEL'));
  await connection.disconnect();
  assert.equal(port.closed, 1);
  await assert.rejects(connection.sendLine('RADAR STATUS'));
});
