import { commandLabel } from '../domain/catalog.js';

const LIFETIME_MS = 30_000;
const PROVIDERS = { local: 'Interpretación local', gemini: 'Gemini', groq: 'Groq', openai: 'OpenAI' };
const EXAMPLES = Object.freeze({
  avanza: 'AVANZAR', adelante: 'AVANZAR',
  retrocede: 'RETROCEDER', 'haz lo contrario de ir hacia delante': 'RETROCEDER',
  'haz lo contrario de ir hacia adelante': 'RETROCEDER',
  'gira a la izquierda': 'GIRAR_IZQUIERDA', 'hazte un poquito a la izquierda': 'GIRAR_IZQUIERDA',
  'gira a la derecha': 'GIRAR_DERECHA', 'hazte un poquito a la derecha': 'GIRAR_DERECHA',
  'sube la caja': 'SUBIR_CAJA', 'baja la caja': 'BAJAR_CAJA',
  'enciende las luces': 'ALTERNAR_LUCES', 'apaga las luces': 'ALTERNAR_LUCES',
  'enciende el sonido': 'ALTERNAR_SONIDO', 'apaga el sonido': 'ALTERNAR_SONIDO',
  detente: 'DETENER', 'deten el carrito': 'DETENER',
});

export async function interpretLocalText(text, getCommands) {
  const phrase = text.toLocaleLowerCase('es-MX').normalize('NFD').replace(/\p{M}/gu, '')
    .trim().replace(/[.!]+$/, '').replace(/^(?:a ver|aver)\b[ ,.…]*(?:este\b[ ,.…]*)?/, '');
  const name = Object.hasOwn(EXAMPLES, phrase) ? EXAMPLES[phrase] : null;
  const catalog = name ? await getCommands() : [];
  const row = catalog.find(command => command.activo && command.nombre === name && Number.isInteger(command.codigo));
  return {
    valido: Boolean(row), codigo: row ? String(row.codigo) : null, comando: row?.nombre ?? null,
    duracion_ms: row && name !== 'DETENER' ? 500 : 0, proveedor: 'local', transcripcion: text,
    respuesta: row ? 'Propuesta lista.' : 'Prueba «Avanza», «Sube la caja» o elige un proveedor de IA para otras frases.',
  };
}

export class VoicePractice {
  constructor(get, { interrupt, log }) {
    this.get = get;
    this.interrupt = interrupt;
    this.log = log;
    this.toggle = get('practice-toggle');
    this.provider = get('provider');
    this.armButton = get('practice-arm');
    this.confirmButton = get('practice-confirm');
    this.cancelButton = get('practice-cancel');
    this.toggle.addEventListener('change', () => {
      this.interrupt();
      this.reset();
      get('practice-panel').hidden = !this.enabled;
      get('provider-label').hidden = !this.enabled;
      get('mic-note').textContent = this.enabled
        ? 'Audio de hasta 8 s enviado al proveedor elegido.'
        : 'Micrófono · audio enviado al proveedor de IA';
    });
    this.provider.addEventListener('change', () => {
      this.interrupt();
      this.reset('Proveedor cambiado. Habilita la simulación.');
    });
    this.armButton.addEventListener('click', () => {
      this.armed = !this.armed;
      if (!this.armed) this.cancel('Desarmado');
      else this.render(this.proposal ? 'Propuesta' : 'Simulación habilitada');
    });
    this.confirmButton.addEventListener('click', () => this.confirm());
    this.cancelButton.addEventListener('click', () => this.cancel('Propuesta cancelada'));
  }

  get enabled() { return this.toggle.checked; }

  reset(message = 'Desarmado') {
    this.armed = false;
    this.get('practice-meta').textContent = '';
    this.cancel(message);
  }

  cancel(message) {
    clearTimeout(this.timer);
    this.proposal = null;
    this.running = false;
    this.render(message);
  }

  render(message) {
    this.get('practice-state').textContent = message;
    const preview = this.get('practice-proposal');
    preview.hidden = !this.proposal;
    preview.textContent = this.proposal?.label ?? '';
    this.armButton.setAttribute('aria-pressed', String(Boolean(this.armed)));
    this.armButton.textContent = this.armed ? 'Desarmar' : 'Habilitar simulación';
    this.confirmButton.disabled = !this.armed || !this.proposal || this.running;
    this.cancelButton.disabled = !this.proposal && !this.running;
  }

  propose(data, elapsed) {
    const { valido, codigo, comando, duracion_ms: duration, proveedor } = data ?? {};
    if (typeof valido !== 'boolean' || !Object.hasOwn(PROVIDERS, proveedor)
        || typeof data.transcripcion !== 'string') throw Error('Respuesta inesperada de Fausto.IA.');
    const apiStatus = data.lectura_local ? 'Catálogo por REST' : 'HTTP 200';
    this.get('practice-meta').textContent = `${apiStatus} · ${PROVIDERS[proveedor]} · ${(elapsed / 1000).toFixed(2)} s`;
    if (!valido) {
      this.cancel('Instrucción rechazada');
      return;
    }
    if (!/^-?\d+$/.test(codigo ?? '') || typeof comando !== 'string' || !comando
        || !Number.isInteger(duration) || (comando === 'DETENER' ? duration !== 0 : duration < 500 || duration > 1000)) {
      throw Error('El comando propuesto no pasó la validación.');
    }
    const label = `${commandLabel(comando)} · código ${codigo} · ${duration} ms`;
    this.proposal = { label, duration, expires: performance.now() + LIFETIME_MS };
    this.timer = setTimeout(() => this.cancel('Propuesta vencida'), LIFETIME_MS);
    this.render('Propuesta');
  }

  confirm() {
    const proposal = this.proposal;
    if (!this.armed || !proposal || performance.now() >= proposal.expires) return;
    clearTimeout(this.timer);
    this.proposal = null;
    this.running = true;
    this.render('Confirmado · simulando');
    this.log(`${labelTime()} · Simulado · ${proposal.label}`);
    this.timer = setTimeout(() => {
      this.running = false;
      this.render('Simulación terminada');
    }, proposal.duration);
  }
}

function labelTime() {
  return new Date().toLocaleTimeString('es-MX', { hour12: false });
}
