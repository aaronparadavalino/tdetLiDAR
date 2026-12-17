import { DEFAULT_CONFIG, validateConfig, scanAngles, parseRadar, radarCommand, radarCSV, mapPoint } from './radar.js';
import { drawRadar } from './radar-chart.js';

const $ = id => document.getElementById(id);
const angleLabel = angle => `${angle > 0 ? '+' : ''}${angle}°`;
const text = (id, value) => { if ($(id).textContent !== value) $(id).textContent = value; };

export function createRadarPanel(sendLine) {
  let state = null, connected = false, synchronized = false;
  let receivedAt = 0, connectedAt = 0, pending = null, tableKey = '';
  let error = '';
  function config() {
    return { start: $('scan-start').valueAsNumber, end: $('scan-end').valueAsNumber, radius: $('scan-radius').valueAsNumber };
  }
  function fresh() {
    return connected && synchronized && Date.now() - receivedAt < (state?.phase === 'measuring' ? 12000 : 3500);
  }
  function renderTable() {
    const key = state ? JSON.stringify([state.boot, state.scan, state.count, state.points]) : '';
    if (key === tableKey) return;
    tableKey = key;
    const rows = state ? scanAngles(state).map((angle, index) => {
      const mm = index < state.count ? state.points[index] : null;
      const point = mapPoint(angle, mm, state.radius);
      const row = document.createElement('tr');
      [angleLabel(angle), mm === null ? '—' : `${mm}`, point ? `${point.distance}` : '—',
        index >= state.count ? 'Pendiente' : mm === null ? 'Omitido' : 'Capturado'].forEach(value => {
        const cell = document.createElement('td'); cell.textContent = value; row.append(cell);
      });
      return row;
    }) : [];
    $('radar-table-body').replaceChildren(...rows);
  }
  function render() {
    const ready = fresh();
    const active = state && ['waiting', 'measuring'].includes(state.phase);
    const values = config();
    const configError = validateConfig(values);
    const count = configError ? null : scanAngles(values).length;
    if (pending && Date.now() - pending.at > 12000) {
      pending = null;
      error = 'La placa no confirmó la orden. Comprueba el USB y espera a recuperar el estado antes de reintentar.';
    }
    $('scan-config').disabled = !!active || !!pending;
    $('scan-start-button').disabled = !ready || !!active || !!pending || !!configError;
    $('scan-capture').disabled = !ready || state?.phase !== 'waiting' || !!pending;
    $('scan-skip').disabled = $('scan-capture').disabled;
    $('scan-cancel').disabled = !ready || !active || state?.phase === 'measuring' || !!pending;
    $('scan-export').disabled = !state?.count;
    text('scan-config-summary', configError || `${count} posiciones · paso fijo de 10°${values.end - values.start === 360 ? ' · final sin repetir' : ''}`);
    text('scan-error', error);
    $('scan-error').hidden = !error;
    text('scan-progress', `${state?.count ?? 0} / ${state?.total ?? count ?? 19}`);
    $('scan-progress-bar').max = state?.total ?? count ?? 19;
    $('scan-progress-bar').value = state?.count ?? 0;
    let title = 'Prepara el barrido';
    let instruction = 'Conecta el ESP32 por USB para configurar y ver el mapa.';
    let status = 'USB desconectado';
    if (connected && !ready) {
      title = 'Esperando al ESP32'; status = 'Sin sincronizar';
      instruction = synchronized ? 'No llega el estado del radar. Comprueba el cable; el mapa recibido se conserva.'
        : Date.now() - connectedAt > 3000 ? 'Si solo llegan distancias, graba el nuevo firmware de radar en el ESP32.' : 'Recibiendo la configuración y el mapa de la placa…';
    } else if (ready) {
      status = 'Web y OLED sincronizadas';
      if (state.phase === 'waiting') {
        title = `Coloca la rueda en ${angleLabel(state.angle)}`;
        instruction = state.message === 'retry'
          ? 'No hubo suficientes lecturas válidas. Mantén este ángulo y reintenta, u omite la posición.'
          : `${state.count ? 'Gira 10° hacia la derecha. ' : 'Sitúa el sensor en el ángulo inicial. '}Deja la rueda quieta y pulsa Capturar o el botón físico.`;
      } else if (state.phase === 'measuring') {
        title = `Midiendo en ${angleLabel(state.angle)}`;
        instruction = 'No muevas la rueda. Tomando cinco lecturas para calcular la mediana.';
      } else if (state.phase === 'complete') {
        title = 'Barrido completo';
        instruction = `${state.points.filter(mm => mm !== null).length} puntos válidos; ${state.points.filter(mm => mm === null).length} posiciones omitidas. Exporta el mapa o inicia otro barrido.`;
      } else if (state.phase === 'cancelled') {
        title = 'Barrido cancelado'; instruction = 'El mapa parcial sigue disponible para exportar. Puedes iniciar un nuevo barrido.';
      } else instruction = 'Ajusta el rango y pulsa Iniciar barrido. El pulsador físico inicia la configuración de la placa: −90° a +90°, radio 127 mm al arrancar.';
    } else if (state?.count) {
      title = 'Mapa guardado en esta pestaña'; instruction = 'Puedes exportarlo sin conexión. Al reconectar se recuperará el estado actual de la placa.';
    }
    if (pending && ready) instruction = 'Esperando confirmación del ESP32…';
    text('scan-instruction-title', title); text('scan-instruction', instruction); text('scan-sync', status);
    text('scan-start-button', state && state.phase !== 'idle' ? 'Iniciar nuevo barrido' : 'Iniciar barrido');
    text('scan-capture', state?.message === 'retry' ? 'Reintentar captura' : 'Capturar posición');
    const maximum = drawRadar($('radar-map'), state, configError ? DEFAULT_CONFIG : values);
    text('radar-scale', `Escala desde el eje: ${maximum ?? 1000} mm`);
    renderTable();
  }
  async function act(action) {
    if (!fresh() || pending) return;
    if (action === 'START' && !['idle', 'complete', 'cancelled'].includes(state.phase)) return;
    if (['CAPTURE', 'SKIP'].includes(action) && state.phase !== 'waiting') return;
    if (action === 'CANCEL' && state.phase !== 'waiting') return;
    error = '';
    try {
      const command = radarCommand(action, state, config());
      pending = { at: Date.now(), boot: state.boot, scan: state.scan, revision: state.revision };
      render();
      await sendLine(command);
    } catch (failure) { pending = null; error = failure.message; render(); }
  }
  for (const [id, action] of [['scan-start-button', 'START'], ['scan-capture', 'CAPTURE'], ['scan-skip', 'SKIP'], ['scan-cancel', 'CANCEL']])
    $(id).addEventListener('click', () => void act(action));
  for (const id of ['scan-start', 'scan-end', 'scan-radius']) $(id).addEventListener('input', render);
  $('scan-demo').addEventListener('click', () => { $('scan-start').value = -90; $('scan-end').value = 90; render(); });
  $('scan-full').addEventListener('click', () => { $('scan-start').value = 0; $('scan-end').value = 360; render(); });
  $('scan-export').addEventListener('click', () => {
    if (!state?.count) return;
    const url = URL.createObjectURL(new Blob([radarCSV(state)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url;
    link.download = `radar-${state.scan}-${new Date().toISOString().replaceAll(':', '-')}.csv`;
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  new ResizeObserver(render).observe($('radar-map').parentElement);
  render();
  return {
    render,
    accept(line) {
      const next = parseRadar(line);
      if (!next) return false;
      const replaced = !synchronized || !state || state.boot !== next.boot || state.scan !== next.scan;
      if (synchronized && state?.boot === next.boot && next.revision < state.revision) return true;
      if (pending && (pending.boot !== next.boot || pending.scan !== next.scan || pending.revision !== next.revision)) { pending = null; error = ''; }
      state = next; receivedAt = Date.now(); synchronized = true;
      if (replaced) {
        $('scan-start').value = next.start; $('scan-end').value = next.end; $('scan-radius').value = next.radius;
      }
      render(); return true;
    },
    connection(isConnected) {
      connected = isConnected; synchronized = false; pending = null; error = ''; connectedAt = Date.now(); render();
      if (connected) void sendLine('RADAR STATUS').catch(failure => { error = failure.message; render(); });
    }
  };
}
