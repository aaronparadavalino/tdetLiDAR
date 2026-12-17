import { mapPoint } from './radar.js';

export function drawRadar(canvas, state, config) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
  const width = bounds.width, height = bounds.height;
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const cx = width / 2, cy = height / 2;
  const radius = Math.max(20, Math.min(width, height) / 2 - 34);
  const points = state?.points ?? [];
  const current = state ?? config;
  const threshold = state?.threshold ?? config.threshold ?? 1300;
  const maximum = threshold + current.radius;
  const radians = angle => angle * Math.PI / 180 - Math.PI / 2;
  ctx.fillStyle = 'rgba(0, 255, 102, 0.08)';
  ctx.beginPath(); ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, radius, radians(current.start), radians(current.end)); ctx.closePath(); ctx.fill();
  ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0, 255, 102, 0.32)';
  for (let step = 1; step <= 4; step++) {
    ctx.beginPath(); ctx.arc(cx, cy, radius * step / 4, 0, Math.PI * 2); ctx.stroke();
  }
  for (let angle = 0; angle < 360; angle += 10) {
    const a = radians(angle), inner = radius * (angle % 30 ? .97 : .94);
    ctx.beginPath(); ctx.moveTo(cx + inner * Math.cos(a), cy + inner * Math.sin(a));
    ctx.lineTo(cx + radius * Math.cos(a), cy + radius * Math.sin(a)); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(cx - radius, cy); ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius); ctx.lineTo(cx, cy + radius); ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.78)'; ctx.font = '12px Consolas, monospace'; ctx.textAlign = 'center';
  ctx.fillText('0° · FRENTE', cx, cy - radius - 14);
  ctx.fillText('180°', cx, cy + radius + 24);
  ctx.textAlign = 'left'; ctx.fillText('−90°', cx - radius, cy + 18);
  ctx.textAlign = 'right'; ctx.fillText('+90°', cx + radius, cy + 18);
  ctx.textAlign = 'left'; ctx.fillText(String(maximum) + ' mm', cx + 7, cy - radius + 16);
  if (state && ['waiting', 'measuring'].includes(state.phase)) {
    const a = radians(state.angle);
    ctx.strokeStyle = '#00ff66'; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + radius * Math.cos(a), cy + radius * Math.sin(a)); ctx.stroke(); ctx.setLineDash([]);
  }
  points.forEach((mm, index) => {
    if (mm === null || mm > threshold) return;
    const point = mapPoint(current.start + index * 10, mm, current.radius);
    if (!point) return;
    ctx.fillStyle = '#00ff66'; ctx.beginPath();
    ctx.arc(cx + point.x / maximum * radius, cy - point.y / maximum * radius, 4, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
  return maximum;
}
