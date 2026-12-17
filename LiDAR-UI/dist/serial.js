import { LineBuffer } from './model.js';

export class SerialConnection {
  constructor({ serial = globalThis.navigator?.serial, onLine, onState, onError, onWarning }) {
    this.serial = serial;
    this.onLine = onLine;
    this.onState = onState;
    this.onError = onError;
    this.onWarning = onWarning;
    this.state = 'idle';
    this.port = null;
    this.reader = null;
    this.readTask = null;
    this.stopping = false;
    this.writer = null;
    this.writeTask = Promise.resolve();
    this.onDisconnect = event => {
      if (event.target === this.port || event.port === this.port) void this.disconnect();
    };
    serial?.addEventListener('disconnect', this.onDisconnect);
  }
  setState(state, info) { this.state = state; this.onState?.(state, info); }
  async connect() {
    if (!this.serial || this.state !== 'idle') return;
    this.setState('connecting');
    let selected;
    let opened = false;
    try {
      selected = await this.serial.requestPort();
      await selected.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none', bufferSize: 16384 });
      opened = true;
      this.port = selected;
      this.stopping = false;
      try { await selected.setSignals({ dataTerminalReady: false, requestToSend: false }); }
      catch { this.onWarning?.('El adaptador no permitió ajustar DTR/RTS. Si no llegan datos, pulsa EN.'); }
      this.setState('connected', selected.getInfo());
      this.readTask = this.readLoop(selected);
    } catch (error) {
      if (opened) { try { await selected.close(); } catch {} }
      this.port = null;
      this.setState('idle');
      if (error.name !== 'NotFoundError') this.onError?.(error);
    }
  }
  async readLoop(port) {
    const decoder = new TextDecoder();
    const lines = new LineBuffer();
    try {
      if (!port.readable) throw new Error('El puerto no ofrece un flujo de lectura.');
      this.reader = port.readable.getReader();
      while (!this.stopping) {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (value) for (const line of lines.push(decoder.decode(value, { stream: true }))) this.onLine?.(line);
      }
    } catch (error) {
      if (!this.stopping) this.onError?.(error);
    } finally {
      this.stopping = true;
      this.reader?.releaseLock();
      this.reader = null;
      try { await this.writer?.abort(); } catch {}
      await this.writeTask.catch(() => {});
      try { await port.close(); } catch {}
      this.port = null;
      this.readTask = null;
      this.setState('idle');
    }
  }
  sendLine(line) {
    if (typeof line !== 'string' || /[\r\n]/.test(line) || line.length > 120)
      return Promise.reject(new Error('Comando serie no válido.'));
    const port = this.port;
    const task = this.writeTask.catch(() => {}).then(async () => {
      if (this.state !== 'connected' || this.stopping || this.port !== port || !port?.writable)
        throw new Error('Conecta el ESP32 antes de enviar comandos.');
      const writer = port.writable.getWriter();
      this.writer = writer;
      try { await writer.write(new TextEncoder().encode(line + '\n')); }
      finally { writer.releaseLock(); this.writer = null; }
    });
    this.writeTask = task;
    return task;
  }
  async disconnect() {
    if (!this.port) return;
    this.stopping = true;
    try { await this.reader?.cancel(); } catch {}
    await this.readTask;
  }
  async destroy() {
    await this.disconnect();
    this.serial?.removeEventListener('disconnect', this.onDisconnect);
  }
}

export function serialErrorMessage(error) {
  if (error.name === 'SecurityError' || error.name === 'NotAllowedError')
    return 'El navegador ha bloqueado el acceso al USB. Abre la página en una pestaña propia de Chrome o Edge y concede permiso al dispositivo.';
  if (error.name === 'NetworkError' || error.name === 'InvalidStateError')
    return 'No se pudo abrir el puerto. Cierra el monitor de VS Code y miniterm (Ctrl+]), comprueba el cable y vuelve a conectar.';
  return 'Se interrumpió la conexión USB. Comprueba el cable, libera el puerto y pulsa «Conectar ESP32» para reintentarlo.';
}
