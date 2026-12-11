const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const EDGE = 8;

export class FloatingTwin {
  constructor(document, panel) {
    this.panel = panel;
    this.host = document.getElementById('twin-floating');
    this.home = this.host.parentElement;
    this.monitorLog = document.getElementById('monitor-log');
    this.handle = document.getElementById('twin-move');
    this.sizeHandle = document.getElementById('twin-resize');
    this.toggle = document.getElementById('twin-collapse');
    this.openMonitor = document.getElementById('twin-open-monitor');
    this.collapsed = false;
    this.position = null;
    this.width = null;
    this.bindPointer(this.handle, false);
    this.bindPointer(this.sizeHandle, true);
    this.handle.addEventListener('keydown', event => this.keyboard(event, false));
    this.sizeHandle.addEventListener('keydown', event => this.keyboard(event, true));
    document.getElementById('twin-smaller').addEventListener('click', () => this.adjust(-48));
    document.getElementById('twin-larger').addEventListener('click', () => this.adjust(48));
    this.toggle.addEventListener('click', () => this.collapse());
    window.addEventListener('resize', () => this.fit());
    window.visualViewport?.addEventListener('resize', () => this.fit());
  }

  bounds() {
    return { width: document.documentElement.clientWidth, height: window.visualViewport?.height ?? innerHeight };
  }

  size() {
    const { width, height } = this.bounds();
    const max = Math.max(145, Math.min(600, width - 2 * EDGE, (height - 60) * 1.64));
    return { width: Math.min(this.width ?? (width < 600 ? 176 : 270), max), max,
      min: Math.min(max, width < 600 ? 145 : 185) };
  }

  fit() {
    if (this.host.hidden) return;
    const { width, height } = this.bounds();
    const size = this.size();
    const widgetWidth = this.collapsed ? 146 : clamp(size.width, size.min, size.max);
    this.host.style.width = widgetWidth + 'px';
    const maxX = width - widgetWidth - EDGE;
    const maxY = height - this.host.offsetHeight - EDGE;
    const x = clamp(this.position?.x ?? maxX - 7, EDGE, maxX);
    const y = clamp(this.position?.y ?? (width < 600 ? 136 : maxY - 70), EDGE, maxY);
    this.location = { x, y };
    this.host.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
  }

  bindPointer(handle, resize) {
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.drag) return;
      const box = this.host.getBoundingClientRect();
      this.drag = { pointer: event.pointerId, handle, x: event.clientX, y: event.clientY,
        fromX: this.location.x, fromY: this.location.y, width: box.width };
      handle.setPointerCapture(event.pointerId);
      this.host.dataset.manipulating = '';
    });
    handle.addEventListener('pointermove', event => {
      const drag = this.drag;
      if (drag?.pointer !== event.pointerId || drag.handle !== handle) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (resize) {
        const change = Math.abs(dx) > Math.abs(dy) ? dx : dy * 1.7;
        this.width = clamp(drag.width + change, this.size().min, this.size().max);
      } else this.position = { x: drag.fromX + dx, y: drag.fromY + dy };
      this.fit();
    });
    const finish = event => {
      if (event.pointerId !== this.drag?.pointer) return;
      this.drag = null;
      this.position = { ...this.location };
      delete this.host.dataset.manipulating;
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(type, finish);
  }

  keyboard(event, resize) {
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = arrows[event.key];
    if (!direction) return;
    event.preventDefault();
    if (resize) this.adjust((direction[0] || direction[1]) * 24);
    else {
      this.position = { x: this.location.x + direction[0] * 16, y: this.location.y + direction[1] * 16 };
      this.fit();
      this.position = { ...this.location };
    }
  }

  adjust(amount) {
    this.position = { ...this.location };
    const { width, min, max } = this.size();
    this.width = clamp(width + amount, min, max);
    this.fit();
  }

  collapse() {
    this.position = { ...this.location };
    this.collapsed = !this.collapsed;
    this.toggle.setAttribute('aria-expanded', String(!this.collapsed));
    this.toggle.setAttribute('aria-label', this.collapsed ? 'Restaurar gemelo flotante' : 'Minimizar gemelo flotante');
    this.toggle.title = this.toggle.getAttribute('aria-label');
    this.host.toggleAttribute('data-minimized', this.collapsed);
    this.panel.root.hidden = this.collapsed;
    this.fit();
    this.panel.show(!this.collapsed);
  }

  placeAbove(dialog) {
    const parent = dialog ?? this.home;
    if (this.host.parentElement === parent) return;
    if (this.host.hasAttribute('popover')) {
      this.host.hidePopover?.();
      this.host.removeAttribute('popover');
    }
    parent.append(this.host);
    if (dialog && !this.host.hidden && typeof this.host.showPopover === 'function') {
      this.host.setAttribute('popover', 'manual');
      try { this.host.showPopover(); }
      catch { this.host.removeAttribute('popover'); }
    }
    this.fit();
  }

  reveal() {
    if (!this.host.hidden && this.collapsed) this.collapse();
  }

  display(view, { access, allowMonitor }) {
    const placement = view + '|' + access + '|' + allowMonitor;
    if (placement === this.placement) return;
    this.placement = placement;
    if (!access) {
      this.host.hidden = true;
      this.panel.root.hidden = true;
      this.panel.show(false);
      return;
    }
    const monitor = view === 'monitor';
    this.host.hidden = monitor;
    this.openMonitor.hidden = !allowMonitor;
    if (monitor) {
      if (this.panel.root.parentElement !== this.monitorLog.parentElement) this.monitorLog.before(this.panel.root);
      this.panel.root.hidden = false;
      this.panel.show(true);
    } else {
      if (this.panel.root.parentElement !== this.host) this.host.insertBefore(this.panel.root, this.sizeHandle);
      this.panel.root.hidden = this.collapsed;
      this.fit();
      this.panel.show(!this.collapsed);
    }
  }
}
