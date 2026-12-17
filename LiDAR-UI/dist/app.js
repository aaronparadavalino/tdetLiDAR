import { LIMITS, Session, parseLine } from './model.js';
import { SerialConnection, serialErrorMessage } from './serial.js';
import { drawChart } from './chart.js';
import { drawRadar } from './radar-chart.js';
import { validateConfig, parseRadar } from './radar.js';

const el = id => document.getElementById(id);
const session = new Session();
const fields = ['start','end','radius','samples'];
let snapshot, lastSeen = 0, latest = null, edited = false, pending = '', sentAt = 0, error = '';
let readingAt = 0, readingMessage = '';
const config = () => Object.fromEntries([...fields,'threshold'].map(key => [key, el(key).valueAsNumber]));
const same = (s,c) => fields.every(key => s[key] === c[key]) && (s.threshold === undefined || s.threshold === c.threshold) && s.auto === Number(el('mode').value);
function validation(c) {
  if (!Number.isInteger(c.threshold) || c.threshold < 1 || c.threshold > 2000) return 'El umbral debe estar entre 1 y 2000 mm.';
  return validateConfig(c) || (Number.isInteger(c.samples) && c.samples >= 1 && c.samples <= 31 ? '' : 'Elige entre 1 y 31 muestras.');
}
function send(line) {
  pending = line; sentAt = Date.now();
  connection.sendLine(line).catch(e => { pending = ''; error = serialErrorMessage(e); render(); });
}
function configCommand(c) {
  const args = ['RADAR CONFIG',snapshot.boot,snapshot.scan,c.start,c.end,c.radius,c.samples,el('mode').value];
  if (snapshot.threshold !== undefined) args.push(c.threshold);
  return args.join(' ');
}
function apply() {
  const c = config();
  if (!snapshot || validation(c) || pending || !edited) return;
  if (same(snapshot,c)) { edited = false; return; }
  send(configCommand(c));
}
function receive(line) {
  const s = parseRadar(line);
  if (s?.v === 2) {
    const changed = !snapshot || s.boot !== snapshot.boot || s.scan !== snapshot.scan || s.revision !== snapshot.revision;
    snapshot = s; lastSeen = Date.now();
    if (changed || Date.now()-sentAt > 2500) {
      if (!changed && pending?.startsWith('RADAR STOP'))
        error = 'El firmware no confirmó la parada. Vuelve a grabar la versión actualizada en el ESP32.';
      pending = '';
    }
    if (!edited) {
      for (const key of fields) if (document.activeElement !== el(key)) el(key).value = s[key];
      if (s.threshold !== undefined && document.activeElement !== el('threshold')) el('threshold').value = s.threshold;
      el('mode').value = s.auto;
    }
    apply();
  } else {
    const reading = parseLine(line);
    if (!reading) return;
    latest = reading.mm ?? null;
    readingMessage = reading.message ?? '';
    readingAt = Date.now();
    session.record(latest, readingAt, 'usb');
  }
  render();
}
const compatible = !!navigator.serial && window.isSecureContext && (document.permissionsPolicy?.allowsFeature('serial') ?? true);
const connection = new SerialConnection({onLine:receive,onError:e=>{error=serialErrorMessage(e);render()},onWarning:m=>{error=m;render()},
  onState:state=>{
    if (state==='connected') {session.clear(); latest=null; readingAt=0; readingMessage=''; lastSeen=Date.now(); error='';}
    else {snapshot=null;pending='';}
    render();
  }});
function render() {
  const c=config(), invalid=validation(c), connected=connection.state==='connected';
  const synced=connected && snapshot && Date.now()-lastSeen<3500;
  const auto=el('mode').value==='1';
  const stale=connected && !synced && Date.now()-lastSeen>3500;
  el('status').textContent=invalid || error || (!compatible?'USB requiere Chrome o Edge de escritorio':stale?'Sin datos del radar · comprueba el firmware':connected?(synced?'USB conectado':'Esperando al radar…'):'USB desconectado');
  el('connect').textContent=connected?'Desconectar':'Conectar USB';
  el('connect').disabled=!compatible || connection.state==='connecting';
  const phase=snapshot?.phase;
  const angle=snapshot?.angle ?? (Number.isFinite(c.start)?c.start:0);
  const finished=['complete','cancelled'].includes(phase);
  el('instruction').textContent=auto?'Ángulo asignado '+angle+'°':finished?(phase==='complete'?'Barrido completo':'Barrido cancelado'):phase==='measuring'?'Midiendo a '+angle+'°':'Coloca el plato a '+angle+'°';
  el('detail').textContent=(auto?'Giro simulado':'Paso 10°')+' · '+(c.samples===1?'Lectura única':'Mediana de '+(c.samples||'—')+' muestras')+(snapshot?' · '+snapshot.count+'/'+snapshot.total:'');
  el('accept').hidden=auto;
  el('accept').textContent=finished?'Aceptar nuevo barrido':'Aceptar posición';
  el('accept').disabled=!synced || !!pending || !!invalid || edited || phase==='measuring';
  const active=['waiting','measuring'].includes(phase);
  el('stop-measure').hidden=!auto;
  el('stop-measure').disabled=!auto || !synced || !!pending || !!invalid || edited || !active;
  el('restart-auto').hidden=false;
  el('restart-auto').disabled=!synced || !!pending || !!invalid || edited || (auto && active);
  drawRadar(el('radar'),snapshot,invalid?{start:-90,end:90,radius:127,threshold:1300}:c);
  drawChart(el('history'),session.samples,Date.now());
  const recent = connected && readingAt && Date.now() - readingAt < LIMITS.staleMs;
  el('latest').textContent = recent ? (readingMessage || latest + ' mm') : connected && readingAt ? 'Sin señal' : '—';
  for(const [id,value] of [['min',session.min],['max',session.max]]) el(id).textContent=value===null?'—':value+' mm';
  el('count').textContent=session.count;
}
el('settings').onsubmit=e=>e.preventDefault();
el('settings').onchange=()=>{edited=true;apply();render()};
el('connect').onclick=()=>{error='';return connection.state==='connected'?connection.disconnect():connection.connect()};
el('accept').onclick=()=>{
  if (!el('accept').disabled) send(['RADAR ACCEPT',snapshot.boot,snapshot.scan,snapshot.revision].join(' '));
  render();
};
el('stop-measure').onclick=()=>{
  if (el('stop-measure').disabled || !snapshot) return;
  send(['RADAR STOP',snapshot.boot,snapshot.scan].join(' '));
  render();
};
el('restart-auto').onclick=()=>{
  const c=config();
  if (el('restart-auto').disabled || !snapshot || validation(c)) return;
  send(configCommand(c));
  render();
};
window.addEventListener('pagehide',()=>void connection.destroy());
setInterval(render,250); render();
