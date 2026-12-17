

export function drawChart(canvas, samples, now) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const ratio = Math.min(globalThis.devicePixelRatio || 1, 2);
  const width = bounds.width, height = bounds.height;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const left = 37, right = width - 13, top = 12, bottom = height - 27;
  const visible = samples.filter(point => point.at >= now - 60000 && point.at <= now);
  const valid = visible.filter(point => point.mm !== null);
  const highest = valid.reduce((max, point) => Math.max(max, point.mm), 0);
  const maximum = highest <= 300 ? 300 : highest <= 1000 ? 1000 : highest <= 2000 ? 2000 : Math.ceil(highest / 1000) * 1000;
  ctx.font = '9px ui-monospace, SFMono-Regular, Consolas, monospace';
  for (let step = 0; step <= 4; step++) {
    const y = top + (bottom - top) * step / 4;
    ctx.beginPath(); ctx.setLineDash([3, 5]); ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)'; ctx.lineWidth = 1;
    ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'; ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(maximum * (1 - step / 4))), left - 9, y + 3);
  }
  ctx.setLineDash([]);
  for (let step = 0; step <= 4; step++) {
    const x = left + (right - left) * step / 4;
    ctx.textAlign = step === 0 ? 'left' : step === 4 ? 'right' : 'center';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fillText(step === 4 ? 'ahora' : String(60 - step * 15) + ' s', x, height - 7);
  }
  const pointX = point => left + (point.at - (now - 60000)) / 60000 * (right - left);
  const pointY = point => bottom - point.mm / maximum * (bottom - top);
  let segment = [];
  const drawSegment = () => {
    if (!segment.length) return;
    for (let index = 1; index < segment.length; index++) {
      ctx.beginPath(); ctx.lineWidth = 2; ctx.lineJoin = 'round';
      ctx.strokeStyle = '#00ff66';
      ctx.moveTo(pointX(segment[index - 1]), pointY(segment[index - 1]));
      ctx.lineTo(pointX(segment[index]), pointY(segment[index])); ctx.stroke();
    }
    const last = segment.at(-1);
    ctx.beginPath(); ctx.arc(pointX(last), pointY(last), 3, 0, Math.PI * 2);
    ctx.fillStyle = '#00ff66'; ctx.fill();
    segment = [];
  };
  for (const point of visible) {
    if (point.mm === null) { drawSegment(); continue; }
    if (segment.length && point.at - segment.at(-1).at > 2000) drawSegment();
    segment.push(point);
  }
  drawSegment();
  return { hasData: valid.length > 0, maximum };
}
