// Unified Keyboard, HTML5 Gamepad API, and Mobile Touch input manager.
export class InputManager {
  constructor(onEvent = {}) {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, nitro: false };
    this.isTouchDevice =
      ('ontouchstart' in window) ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia?.('(pointer: coarse)')?.matches ||
      false;
    this.forceTouch = this.isTouchDevice;
    this.gpPauseHeld = false;
    this.onEvent = onEvent;

    this._onKeyDown = (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      this.keys.add(e.code);
      this.onEvent.onUserGesture?.();

      if (e.code === 'Escape' || e.code === 'KeyP') this.onEvent.onPause?.();
      else if (e.code === 'KeyR') this.onEvent.onRestart?.();
      else if (e.code === 'KeyM') this.onEvent.onMute?.();
      else if (e.code === 'KeyC') this.onEvent.onCamera?.();
    };

    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };

    this._onGpConnect = (e) => {
      this.onEvent.onGamepadStatus?.(`CONTROLLER P${(e.gamepad.index || 0) + 1} READY`);
    };

    this._onGpDisconnect = () => {
      this.onEvent.onGamepadStatus?.('CONTROLLER DISCONNECTED');
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('gamepadconnected', this._onGpConnect);
    window.addEventListener('gamepaddisconnected', this._onGpDisconnect);
  }

  bindTouchButton(el, key) {
    if (!el) return;
    const setOn = (e) => {
      e.preventDefault();
      this.onEvent.onUserGesture?.();
      this.touch[key] = true;
      el.classList.add('active');
    };
    const setOff = (e) => {
      e.preventDefault();
      this.touch[key] = false;
      el.classList.remove('active');
    };
    el.addEventListener('touchstart', setOn, { passive: false });
    el.addEventListener('touchend', setOff, { passive: false });
    el.addEventListener('touchcancel', setOff, { passive: false });
    el.addEventListener('mousedown', setOn);
    el.addEventListener('mouseup', setOff);
    el.addEventListener('mouseleave', setOff);
  }

  getGamepad(padIndex = 0) {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const gp = pads[padIndex];
    if (!gp || !gp.connected) return null;

    const rawSteer = gp.axes[0] || 0;
    let steer = Math.abs(rawSteer) > 0.14 ? rawSteer : 0;
    if (gp.buttons[14]?.pressed) steer = -1;
    if (gp.buttons[15]?.pressed) steer = 1;

    const rtVal = gp.buttons[7]?.value || 0;
    const ltVal = gp.buttons[6]?.value || 0;
    const throttle = Math.max(rtVal, gp.buttons[0]?.pressed ? 1 : 0, gp.buttons[12]?.pressed ? 1 : 0);
    const brake = Math.max(ltVal, gp.buttons[1]?.pressed ? 1 : 0, gp.buttons[13]?.pressed ? 1 : 0);
    const nitro = !!(gp.buttons[2]?.pressed || gp.buttons[3]?.pressed || gp.buttons[4]?.pressed || gp.buttons[5]?.pressed);
    const pausePressed = !!gp.buttons[9]?.pressed;

    return { throttle, brake, steer, nitro, pausePressed };
  }

  pollPauseEdge() {
    const gp = this.getGamepad(0);
    const pressed = !!gp?.pausePressed;
    const edge = pressed && !this.gpPauseHeld;
    this.gpPauseHeld = pressed;
    return edge;
  }

  triggerRumble(strength = 0.5, duration = 120) {
    try {
      const pads = navigator.getGamepads?.() || [];
      const gp = pads[0];
      gp?.vibrationActuator?.playEffect?.('dual-rumble', {
        startDelay: 0,
        duration,
        weakMagnitude: Math.min(1, strength * 0.7),
        strongMagnitude: Math.min(1, strength),
      });
    } catch {}
  }

  read() {
    const gp = this.getGamepad(0);
    const gas = this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touch.gas;
    const brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touch.brake;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touch.left;
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touch.right;
    const nitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Space') || this.touch.nitro;
    const kbSteer = (right ? 1 : 0) - (left ? 1 : 0);

    if (gp) {
      return {
        throttle: Math.max(gas ? 1 : 0, gp.throttle),
        brake: Math.max(brake ? 1 : 0, gp.brake),
        steer: Math.abs(gp.steer) > 0.14 ? gp.steer : kbSteer,
        nitro: nitro || gp.nitro,
      };
    }

    return {
      throttle: gas ? 1 : 0,
      brake: brake ? 1 : 0,
      steer: kbSteer,
      nitro,
    };
  }
}
