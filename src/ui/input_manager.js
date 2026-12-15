import { createNeutralInput } from '../sim/engine.js';

export const DEFAULT_KEY_BINDINGS = {
  JACKIE: {
    left: 'KeyA',
    right: 'KeyD',
    jab: 'KeyF',
    recto: 'KeyG',
    block: 'KeyS'
  },
  KEN: {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    jab: 'KeyJ',
    recto: 'KeyK',
    block: 'KeyL'
  }
};

const STORAGE_KEY = 'sound_setters_key_bindings_v1';

export function formatKeyCode(code) {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'Space') return 'Espacio';
  return code;
}

export class InputManager {
  constructor() {
    this.bindings = this._loadBindings();
    this.pressedCodes = new Set();
    this.rebindTarget = null; // { actor, action, onDone }

    this._onKeyDown = (e) => {
      // Ignore typing in text/number inputs unless actively rebinding
      const tag = e.target?.tagName;
      if (!this.rebindTarget && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')) {
        return;
      }

      if (this.rebindTarget) {
        e.preventDefault();
        if (e.code !== 'Escape') {
          const { actor, action } = this.rebindTarget;
          this.bindings[actor][action] = e.code;
          this._saveBindings();
        }
        const cb = this.rebindTarget.onDone;
        this.rebindTarget = null;
        if (cb) cb(this.bindings);
        return;
      }

      if (this._isBoundCode(e.code)) {
        e.preventDefault();
      }
      this.pressedCodes.add(e.code);
    };

    this._onKeyUp = (e) => {
      this.pressedCodes.delete(e.code);
    };

    this._onBlur = () => {
      this.pressedCodes.clear();
    };
  }

  attach() {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
  }

  detach() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
  }

  startRebind(actor, action, onDone) {
    this.rebindTarget = { actor, action, onDone };
  }

  resetDefaults() {
    this.bindings = JSON.parse(JSON.stringify(DEFAULT_KEY_BINDINGS));
    this._saveBindings();
    return this.bindings;
  }

  _isBoundCode(code) {
    for (const actor of ['JACKIE', 'KEN']) {
      for (const key of Object.values(this.bindings[actor])) {
        if (key === code) return true;
      }
    }
    return false;
  }

  _loadBindings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.JACKIE && parsed?.KEN) return parsed;
      }
    } catch (_) {
      // ignore storage failure
    }
    return JSON.parse(JSON.stringify(DEFAULT_KEY_BINDINGS));
  }

  _saveBindings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch (_) {
      // ignore storage failure
    }
  }

  sampleInputs() {
    const out = {
      JACKIE: createNeutralInput(),
      KEN: createNeutralInput()
    };

    for (const actor of ['JACKIE', 'KEN']) {
      const b = this.bindings[actor];
      const left = this.pressedCodes.has(b.left);
      const right = this.pressedCodes.has(b.right);
      out[actor].move = (right ? 1 : 0) - (left ? 1 : 0);
      out[actor].jab = this.pressedCodes.has(b.jab);
      out[actor].recto = this.pressedCodes.has(b.recto);
      out[actor].block = this.pressedCodes.has(b.block);
    }
    return out;
  }
}
