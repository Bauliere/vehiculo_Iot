const number = value => Number.isFinite(value) ? value : null;

export class SensorManager {
  constructor(onOrientation, onScreen, target = globalThis) {
    this.target = target;
    this.screen = () => {
      const angle = target.screen?.orientation?.angle ?? target.orientation ?? 0;
      return ((angle % 360) + 360) % 360;
    };
    this.orientation = event => onOrientation({
      alpha: number(event.alpha), beta: number(event.beta), gamma: number(event.gamma),
      screen: this.screen(), at: target.performance.now()
    });
    this.rotation = () => onScreen(this.screen());
    this.version = 0;
    this.active = false;
  }

  async start() {
    if (this.active) return true;
    const version = ++this.version;
    const { DeviceOrientationEvent: Orientation } = this.target;
    if (!this.target.isSecureContext) throw Error('Abre la página por HTTPS para usar sensores.');
    if (!Orientation) throw Error('Este navegador carece de sensor de orientación.');
    const permitted = typeof Orientation.requestPermission !== 'function'
      || await Orientation.requestPermission() === 'granted';
    if (version !== this.version) return null;
    if (!permitted) {
      throw Error('Permiso de orientación denegado. Actívalo en la configuración del sitio.');
    }
    this.target.addEventListener('deviceorientation', this.orientation);
    this.target.screen?.orientation?.addEventListener?.('change', this.rotation);
    this.target.addEventListener('orientationchange', this.rotation);
    this.active = true;
    return true;
  }

  stop() {
    ++this.version;
    this.target.removeEventListener('deviceorientation', this.orientation);
    this.target.screen?.orientation?.removeEventListener?.('change', this.rotation);
    this.target.removeEventListener('orientationchange', this.rotation);
    this.active = false;
  }
}
