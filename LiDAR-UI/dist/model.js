export const LIMITS = Object.freeze({ near: 19, far: 300, warning: 50, invalid: 8190, staleMs: 2000 });
export const MAX_SAMPLES = 10000;

export function cleanLine(line) {
  return line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r/g, '');
}

export function parseLine(input) {
  const line = cleanLine(input);
  const measurement = line.match(/\bDistancia\s*=\s*(\d+)\s*mm\b/i);
  if (measurement) {
    const mm = Number(measurement[1]);
    return Number.isSafeInteger(mm) && mm >= 0 && mm < LIMITS.invalid
      ? { type: 'measurement', mm }
      : { type: 'invalid', message: 'Fuera de rango' };
  }
  if (/Distancia fuera de rango/i.test(line)) return { type: 'invalid', message: 'Fuera de rango' };
  if (/Timeout midiendo VL53L0X/i.test(line)) return { type: 'invalid', message: 'Timeout del sensor' };
  if (/Error I2C midiendo VL53L0X/i.test(line)) return { type: 'invalid', message: 'Error de comunicación I²C' };
  if (/Error (inicializando|configurando) VL53L0X|Error creando bus I2C/i.test(line)) return { type: 'invalid', message: 'Error al iniciar el sensor' };
  if (/Iniciando escaner LiDAR/i.test(line)) return { type: 'boot', message: 'La placa se está iniciando' };
  return null;
}

export class LineBuffer {
  constructor(maxLength = 8192) { this.buffer = ''; this.maxLength = maxLength; this.dropping = false; }
  push(chunk) {
    const lines = [];
    const pieces = String(chunk).split('\n');
    for (let index = 0; index < pieces.length; index++) {
      const piece = pieces[index];
      if (!this.dropping) {
        if (this.buffer.length + piece.length > this.maxLength) { this.buffer = ''; this.dropping = true; }
        else this.buffer += piece;
      }
      if (index < pieces.length - 1) {
        if (!this.dropping) lines.push(this.buffer.replace(/\r$/, ''));
        this.buffer = '';
        this.dropping = false;
      }
    }
    return lines;
  }
}

function mix(a, b, fraction) {
  return a.map((channel, index) => Math.round(channel + (b[index] - channel) * fraction));
}

export function proximity(mm) {
  const amount = Math.max(0, Math.min(1, (LIMITS.far - mm) / (LIMITS.far - LIMITS.near)));
  const rgb = amount < 0.5 ? mix([22, 129, 106], [202, 164, 54], amount * 2)
    : mix([202, 164, 54], [218, 88, 72], (amount - 0.5) * 2);
  return { percent: Math.round(amount * 100), color: `rgb(${rgb.join(', ')})`, label:
    mm < LIMITS.warning ? 'Muy cerca' : mm < 160 ? 'Acercándose' : mm < LIMITS.far ? 'En zona' : 'Lejos' };
}

export class Session {
  constructor() { this.clear(); }
  clear() { this.samples = []; this.count = 0; this.min = null; this.max = null; }
  record(mm, at, source) {
    this.samples.push({ mm, at, source });
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
    if (mm !== null) {
      this.count++;
      this.min = this.min === null ? mm : Math.min(this.min, mm);
      this.max = this.max === null ? mm : Math.max(this.max, mm);
    }
  }
  rate(now) {
    const points = this.samples.filter(point => point.mm !== null && point.at >= now - 5000);
    if (points.length < 2 || now - points.at(-1).at > LIMITS.staleMs) return 0;
    const span = points.at(-1).at - points[0].at;
    return span > 0 ? (points.length - 1) * 1000 / span : 0;
  }
  csv() {
    return '\uFEFFfecha_iso,distancia_mm,estado,origen\r\n' + this.samples.map(point =>
      `${new Date(point.at).toISOString()},${point.mm ?? ''},${point.mm === null ? 'sin_lectura' : 'valida'},${point.source === 'demo' ? 'simulado' : 'usb'}`
    ).join('\r\n');
  }
}
