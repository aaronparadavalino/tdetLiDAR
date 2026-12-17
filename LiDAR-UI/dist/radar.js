import { cleanLine, LIMITS } from './model.js';

export const STEP = 10;
export const DEFAULT_CONFIG = Object.freeze({ start: -90, end: 90, radius: 127 });

export function validateConfig({ start, end, radius }) {
  if (![start, end, radius].every(Number.isInteger)) return 'Introduce valores enteros en grados y milímetros.';
  if (start < -180 || start > 350 || end < -170 || end > 360 || end <= start || end - start > 360)
    return 'El final debe superar al inicio, con un recorrido de 10° a 360° (límites: −180° a 360°).';
  if (start % STEP || end % STEP) return 'Los ángulos deben ser múltiplos de 10°.';
  if (radius < 0 || radius > 5000) return 'El radio debe estar entre 0 y 5000 mm.';
  return '';
}

export function scanAngles(config) {
  const error = validateConfig(config);
  if (error) throw new RangeError(error);
  const span = config.end - config.start;
  const count = span / STEP + (span === 360 ? 0 : 1);
  return Array.from({ length: count }, (_, index) => config.start + index * STEP);
}

export function parseRadar(line) {
  const text = cleanLine(line);
  if (!text.startsWith('RADAR ')) return null;
  try {
    const state = JSON.parse(text.slice(6));
    if (!state || ![1, 2].includes(state.v) || state.step !== STEP || validateConfig(state)) return null;
    if (!['boot', 'scan', 'revision'].every(key => Number.isInteger(state[key]) && state[key] >= 0 && state[key] <= 0xffffffff)) return null;
    if (!['idle', 'waiting', 'measuring', 'complete', 'cancelled'].includes(state.phase)) return null;
    if (!['ready', 'position', 'hold', 'complete', 'cancelled', 'retry'].includes(state.message)) return null;
    const angles = scanAngles(state);
    if (state.total !== angles.length || !Number.isInteger(state.count) || state.count < 0 || state.count > state.total) return null;
    if (!Array.isArray(state.points) || state.points.length !== state.count) return null;
    if (!state.points.every(mm => mm === null || (Number.isInteger(mm) && mm >= 0 && mm < LIMITS.invalid))) return null;
    if (state.v === 2 && (![0, 1].includes(state.auto) || !Number.isInteger(state.samples) || state.samples < 1 || state.samples > 31)) return null;
    const bouncing = state.v === 2 && state.auto === 1;
    if (bouncing && !angles.includes(state.angle)) return null;
    if (!bouncing && state.angle !== angles[Math.min(state.count, state.total - 1)]) return null;
    if (state.phase === 'complete' && state.count !== state.total) return null;
    if (!bouncing && ['waiting', 'measuring'].includes(state.phase) && state.count >= state.total) return null;
    if (state.phase === 'idle' && state.count !== 0) return null;
    return state;
  } catch { return null; }
}

export function mapPoint(angle, mm, radius) {
  if (mm === null) return null;
  const distance = mm + radius;
  const radians = angle * Math.PI / 180;
  return { x: distance * Math.sin(radians), y: distance * Math.cos(radians), distance };
}

export function radarCSV(state) {
  const header = 'arranque,barrido,inicio_grados,fin_grados,paso_grados,radio_mm,angulo_grados,distancia_sensor_mm,distancia_centro_mm,x_mm,y_mm,estado';
  const rows = scanAngles(state).map((angle, index) => {
    const captured = index < state.count;
    const mm = captured ? state.points[index] : null;
    const point = mapPoint(angle, mm, state.radius);
    return [state.boot, state.scan, state.start, state.end, STEP, state.radius, angle,
      mm ?? '', point?.distance ?? '', point ? point.x.toFixed(2) : '', point ? point.y.toFixed(2) : '',
      !captured ? 'pendiente' : mm === null ? 'omitido' : 'valido'].join(',');
  });
  return '\uFEFF' + header + '\r\n' + rows.join('\r\n');
}

export function radarCommand(action, state, config) {
  const prefix = `RADAR ${action} ${state.boot} ${state.scan}`;
  if (action === 'START') {
    const error = validateConfig(config);
    if (error) throw new RangeError(error);
    return `${prefix} ${config.start} ${config.end} ${config.radius}`;
  }
  if (action === 'CAPTURE' || action === 'SKIP') return `${prefix} ${state.count}`;
  if (action === 'CANCEL') return prefix;
  throw new Error('Acción de radar desconocida.');
}
