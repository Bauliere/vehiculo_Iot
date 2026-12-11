const WAKE_WORD = /^[\s¿¡"“]*(?:fausto)\b[\s,.:;!?¿¡]*/iu;
const COMMAND_SILENCE_MS = 2500;
const WAKE_TIMEOUT_MS = 7000;
const RESTART_MS = 350;

export class FaustoWake {
  constructor({ Recognition, onStatus, onCommand }) {
    Object.assign(this, { Recognition, onStatus, onCommand });
    this.enabled = false;
    this.paused = false;
    this.command = null;
  }

  enable() {
    if (!this.Recognition || this.enabled) return;
    this.enabled = true;
    this.paused = false;
    this.onStatus('Iniciando escucha por voz…', false);
    this.listen();
  }

  disable(message = 'Escucha por voz desactivada.') {
    if (!this.enabled) return;
    this.enabled = false;
    this.clear();
    this.onStatus(message, false);
  }

  pause(paused) {
    if (!this.enabled || this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      this.clear();
      this.onStatus('Escucha por voz en pausa.', false);
    } else {
      this.listen();
    }
  }

  clear() {
    clearTimeout(this.restartTimer);
    clearTimeout(this.commandTimer);
    this.command = null;
    const recognition = this.recognition;
    this.recognition = null;
    recognition?.abort();
  }

  listen() {
    if (!this.enabled || this.paused || this.recognition) return;
    try {
      const recognition = new this.Recognition();
      this.recognition = recognition;
      recognition.lang = 'es-MX';
      recognition.continuous = true;
      recognition.interimResults = true;
      const current = () => this.recognition === recognition;
      recognition.onstart = () => {
        if (current()) this.onStatus(this.command === null ? 'Escuchando «Fausto»…' : 'Fausto te escucha…', true);
      };
      recognition.onresult = event => { if (current()) this.read(event); };
      recognition.onerror = event => {
        if (!current() || event.error === 'no-speech') return;
        this.disable(['not-allowed', 'service-not-allowed'].includes(event.error)
          ? 'Escucha desactivada. Revisa el permiso o usa el botón del micrófono.'
          : 'Reconocimiento interrumpido. Puedes reactivarlo o usar el micrófono.');
      };
      recognition.onend = () => {
        if (!current()) return;
        this.recognition = null;
        this.onStatus('Reconectando la escucha por voz…', false);
        this.restartTimer = setTimeout(() => this.listen(), RESTART_MS);
      };
      recognition.start();
    } catch {
      this.disable('El navegador no pudo iniciar la escucha por voz. Usa el micrófono.');
    }
  }

  read(event) {
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      const spoken = result[0]?.transcript.trim() ?? '';
      if (!spoken) continue;
      if (result.isFinal) {
        if (WAKE_WORD.test(spoken)) {
          this.command = spoken.replace(WAKE_WORD, '').slice(0, 500);
          this.onStatus('Fausto te escucha…', true);
        } else if (this.command !== null) {
          this.command = (this.command + ' ' + spoken).trim().slice(0, 500);
        }
      }
      if (this.command === null) continue;
      clearTimeout(this.commandTimer);
      this.commandTimer = setTimeout(() => {
        const text = this.command;
        this.command = null;
        if (text) this.onCommand(text);
        else if (this.recognition) this.onStatus('Escuchando «Fausto»…', true);
      }, this.command ? COMMAND_SILENCE_MS : WAKE_TIMEOUT_MS);
    }
  }
}
