const engine = document.getElementById('engine-status');
const indicator = document.getElementById('runtime-indicator');
const light = document.getElementById('engine-light');
let previousConfig;

function showStatus(label, detail, ready) {
  if (indicator.textContent !== label) indicator.textContent = label;
  engine.title = detail;
  light.classList.toggle('ready', ready);
}

async function monitorRuntime() {
  try {
    const response = await fetch('/camera/runtime', {cache: 'no-store'});
    if (!response.ok) throw new Error('Camera runtime status unavailable.');
    const runtime = await response.json();
    const missing = runtime.model_names.length;
    const label = runtime.ready ? (missing ? 'Models needed' : 'Engine ready') : 'Connecting…';
    const detail = runtime.ready && missing ? runtime.model_names.join(', ') : runtime.message;
    showStatus(label, detail, runtime.ready && !missing);

    const configuration = runtime.ready ? JSON.stringify([runtime.model_names, runtime.downloading]) : null;
    if (configuration && configuration !== previousConfig) {
      document.dispatchEvent(new Event('camera-config-changed'));
    }
    previousConfig = configuration;
  } catch (error) {
    previousConfig = null;
    showStatus('Disconnected', error.message, false);
  } finally {
    setTimeout(monitorRuntime, 3000);
  }
}

void monitorRuntime();
