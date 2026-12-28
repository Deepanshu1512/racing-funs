import { CARS, AI_RIVALS, TRACKS } from './data.js';
import { Track } from './track.js';
import { createRacer, computeAIInput, stepCarPhysics, resolveCarCollisions } from './physics.js';
import { Renderer, drawCarPreviewSvg } from './renderer.js';
import { sound } from './audio.js';
import { cg } from './crazygames.js';

const DEFAULT_SAVE = {
  coins: 120,
  unlockedCars: ['apex-gt', 'vortex-rs'],
  selectedCar: 'apex-gt',
  selectedTrack: 'sunlit-coast',
  bestLaps: {},
};

const ORDINAL = ['st', 'nd', 'rd', 'th'];
// Base coin payout per winning position: 1st, 2nd, 3rd, 4th
const POSITION_REWARDS = [200, 120, 70, 30];
const DIFFICULTY_MULT = { EASY: 1.0, MEDIUM: 1.25, HARD: 1.5 };
const BEST_LAP_BONUS = 40;

function getTrackPositionPayouts(trackDef) {
  const mult = DIFFICULTY_MULT[trackDef.difficulty] || 1.0;
  return POSITION_REWARDS.map((base) => Math.round(base * mult));
}

const dom = {
  canvas: document.getElementById('game-canvas'),
  minimap: document.getElementById('minimap-canvas'),
  hud: document.getElementById('hud'),
  hudPos: document.getElementById('hud-pos'),
  hudLap: document.getElementById('hud-lap'),
  hudTime: document.getElementById('hud-time'),
  hudBest: document.getElementById('hud-best'),
  hudSpeed: document.getElementById('hud-speed'),
  hudDrift: document.getElementById('hud-drift-badge'),
  hudNitro: document.getElementById('hud-nitro-fill'),
  wrongWay: document.getElementById('wrong-way'),
  lapToast: document.getElementById('lap-toast'),
  countdownOverlay: document.getElementById('countdown-overlay'),
  countdownText: document.getElementById('countdown-text'),
  menuOverlay: document.getElementById('menu-overlay'),
  menuCoins: document.getElementById('menu-coins'),
  menuMuteBtn: document.getElementById('menu-mute-btn'),
  summaryCar: document.getElementById('summary-car'),
  summaryTrack: document.getElementById('summary-track'),
  summaryCam: document.getElementById('summary-cam'),
  btnCam: document.getElementById('btn-cam'),
  btnTouchToggle: document.getElementById('btn-touch-toggle'),
  deviceStatus: document.getElementById('device-status'),
  garageOverlay: document.getElementById('garage-overlay'),
  garageCoins: document.getElementById('garage-coins'),
  carGrid: document.getElementById('car-grid'),
  tracksOverlay: document.getElementById('tracks-overlay'),
  trackGrid: document.getElementById('track-grid'),
  pauseOverlay: document.getElementById('pause-overlay'),
  finishOverlay: document.getElementById('finish-overlay'),
  finishRank: document.getElementById('finish-rank'),
  finishTrackName: document.getElementById('finish-track-name'),
  finishTime: document.getElementById('finish-time'),
  finishBestLap: document.getElementById('finish-best-lap'),
  finishReward: document.getElementById('finish-reward'),
  rewardBreakdown: document.getElementById('reward-breakdown'),
  standingsList: document.getElementById('standings-list'),
  btnMute: document.getElementById('btn-mute'),
  touchControls: document.getElementById('touch-controls'),
};

function formatTime(sec) {
  if (sec === null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

class Game {
  constructor() {
    this.save = { ...DEFAULT_SAVE };
    this.renderer = new Renderer(dom.canvas, dom.minimap);
    this.trackCache = new Map();
    this.track = null;
    this.cars = [];
    this.player = null;
    this.particles = [];

    this.state = 'menu'; // menu | countdown | racing | paused | finished
    this.raceTime = 0;
    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.lapToastTimer = 0;
    this.racesCompleted = 0;
    this.lastFrame = performance.now();

    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, nitro: false };
    this.isTouchDevice = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.forceTouch = this.isTouchDevice;
    this.deviceStatusTimer = 0;
    this.gpPauseHeld = false;

    this._bindEvents();
    this._boot();
  }

  async _boot() {
    cg.loadingStart();
    await cg.init();
    this.save = cg.loadSave(DEFAULT_SAVE);
    if (!CARS.some((c) => c.id === this.save.selectedCar)) {
      this.save.selectedCar = CARS[0].id;
    }
    if (!TRACKS.some((t) => t.id === this.save.selectedTrack)) {
      this.save.selectedTrack = TRACKS[0].id;
    }
    this._loadTrack(this.save.selectedTrack);
    this._spawnRace(true);
    this._syncMenuUI();
    cg.loadingStop();
    requestAnimationFrame((t) => this._loop(t));
  }

  _getCarSpec(id) {
    return CARS.find((c) => c.id === id) || CARS[0];
  }

  _getTrackDef(id) {
    return TRACKS.find((t) => t.id === id) || TRACKS[0];
  }

  _loadTrack(id) {
    if (!this.trackCache.has(id)) {
      this.trackCache.set(id, new Track(this._getTrackDef(id)));
    }
    this.track = this.trackCache.get(id);
    this.track.clearSkids();
  }

  _spawnRace(attractMode = false) {
    this.track.clearSkids();
    this.particles = [];
    this.raceTime = 0;
    this.lapToastTimer = 0;
    this.driftPopupCooldown = 0;
    dom.lapToast.classList.add('hidden');
    dom.wrongWay.classList.add('hidden');

    const playerSpec = this._getCarSpec(this.save.selectedCar);
    const playerSpawn = this.track.getSpawnState(3);
    this.player = createRacer({
      id: 0,
      name: 'YOU',
      spec: playerSpec,
      spawn: playerSpawn,
      isPlayer: !attractMode,
      playerIndex: attractMode ? 0 : 1,
      aiSkill: 0.96,
      laneOffset: 0,
    });

    const shuffledRivals = [...AI_RIVALS].sort(() => Math.random() - 0.5).slice(0, 3);
    const rivals = shuffledRivals.map((r, i) => {
      const spawn = this.track.getSpawnState(i);
      const spec = {
        ...CARS[(i + 1) % CARS.length],
        color: r.color,
        accent: r.accent,
        maxSpeed: playerSpec.maxSpeed * 0.985 + (i === 0 ? 12 : i === 1 ? 0 : -14),
        accel: playerSpec.accel * 0.98,
        nitroCap: 100,
      };
      return createRacer({
        id: i + 1,
        name: r.name,
        spec,
        spawn,
        isPlayer: false,
        playerIndex: 0,
        aiSkill: r.skill,
        laneOffset: (i - 1) * 44,
      });
    });

    this.cars = [...rivals, this.player];
    this.renderer.snapCamera(this.player);
  }

  startRace() {
    sound.unlock();
    sound.playClick();
    this._loadTrack(this.save.selectedTrack);
    this._spawnRace(false);

    this.state = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownNum = 4;

    dom.menuOverlay.classList.add('hidden');
    dom.garageOverlay.classList.add('hidden');
    dom.tracksOverlay.classList.add('hidden');
    dom.pauseOverlay.classList.add('hidden');
    dom.finishOverlay.classList.add('hidden');
    dom.hud.classList.remove('hidden');
    dom.countdownOverlay.classList.remove('hidden');
    dom.touchControls.classList.toggle('hidden', !this.forceTouch);

    const savedBest = this.save.bestLaps[this.track.id] ?? null;
    dom.hudBest.textContent = `BEST ${formatTime(savedBest)}`;
    cg.gameplayStart();
  }

  goToMenu() {
    sound.playClick();
    sound.updateContinuous({ active: false });
    cg.gameplayStop();
    this.state = 'menu';
    this._spawnRace(true);
    dom.hud.classList.add('hidden');
    dom.countdownOverlay.classList.add('hidden');
    dom.pauseOverlay.classList.add('hidden');
    dom.finishOverlay.classList.add('hidden');
    dom.garageOverlay.classList.add('hidden');
    dom.tracksOverlay.classList.add('hidden');
    dom.menuOverlay.classList.remove('hidden');
    this._syncMenuUI();
  }

  togglePause() {
    if (this.state === 'racing') {
      this.state = 'paused';
      sound.updateContinuous({ active: false });
      dom.pauseOverlay.classList.remove('hidden');
      cg.gameplayStop();
    } else if (this.state === 'paused') {
      this.state = 'racing';
      dom.pauseOverlay.classList.add('hidden');
      this.lastFrame = performance.now();
      cg.gameplayStart();
    }
  }

  openGarage(fromFinish = false) {
    sound.playClick();
    this._garageReturn = fromFinish ? 'finish' : 'menu';
    dom.finishOverlay.classList.add('hidden');
    dom.menuOverlay.classList.add('hidden');
    dom.garageOverlay.classList.remove('hidden');
    this._renderGarage();
  }

  openTracks() {
    sound.playClick();
    dom.menuOverlay.classList.add('hidden');
    dom.tracksOverlay.classList.remove('hidden');
    this._renderTracks();
  }

  _syncMenuUI() {
    const car = this._getCarSpec(this.save.selectedCar);
    const tr = this._getTrackDef(this.save.selectedTrack);
    dom.menuCoins.textContent = String(this.save.coins);
    dom.garageCoins.textContent = String(this.save.coins);
    dom.summaryCar.textContent = car.name;
    dom.summaryTrack.textContent = tr.name;
    if (dom.summaryCam) {
      dom.summaryCam.textContent = this.renderer.camMode === 'chase' ? 'CHASE CAM' : 'TOP-DOWN CAM';
    }
    if (dom.btnCam) {
      dom.btnCam.title = `Camera Mode (C): ${this.renderer.camMode === 'chase' ? 'Chase' : 'Top-Down'}`;
    }
    const icon = sound.muted ? '🔇' : '🔊';
    dom.btnMute.textContent = icon;
    dom.menuMuteBtn.textContent = icon;
  }

  _renderGarage() {
    dom.garageCoins.textContent = String(this.save.coins);
    dom.carGrid.innerHTML = '';
    for (const car of CARS) {
      const unlocked = this.save.unlockedCars.includes(car.id);
      const selected = this.save.selectedCar === car.id;
      const card = document.createElement('div');
      card.className = `car-card${selected ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="car-preview">${drawCarPreviewSvg(car)}</div>
        <div class="car-name">${car.name}</div>
        <div class="stat-row"><span>SPEED</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${car.stats.speed}%"></div></div></div>
        <div class="stat-row"><span>ACCEL</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${car.stats.accel}%"></div></div></div>
        <div class="stat-row"><span>DRIFT</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${car.stats.handling}%"></div></div></div>
        <div class="stat-row"><span>NITRO</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${car.stats.nitro}%"></div></div></div>
        <div class="card-badge ${selected ? 'selected' : unlocked ? '' : 'locked'}">
          ${selected ? 'EQUIPPED' : unlocked ? 'SELECT' : `BUY • ${car.price} ●`}
        </div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        if (unlocked) {
          this.save.selectedCar = car.id;
          cg.writeSave(this.save);
          this._renderGarage();
          this._syncMenuUI();
        } else if (this.save.coins >= car.price) {
          this.save.coins -= car.price;
          this.save.unlockedCars.push(car.id);
          this.save.selectedCar = car.id;
          cg.writeSave(this.save);
          sound.playLap(true);
          this._renderGarage();
          this._syncMenuUI();
        }
      });
      dom.carGrid.appendChild(card);
    }
  }

  _renderTracks() {
    dom.trackGrid.innerHTML = '';
    for (const tr of TRACKS) {
      const selected = this.save.selectedTrack === tr.id;
      const best = this.save.bestLaps[tr.id] ?? null;
      const payouts = getTrackPositionPayouts(tr);
      const card = document.createElement('div');
      card.className = `track-card${selected ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="track-swatch" style="background:${tr.theme.swatchGrad}"></div>
        <div class="track-name">${tr.name}</div>
        <div class="track-meta">${tr.subtitle}</div>
        <div class="track-meta">${tr.laps} LAPS • ${tr.difficulty} • BEST ${formatTime(best)}</div>
        <div class="track-meta" style="color:#ffb703">1st ${payouts[0]} • 2nd ${payouts[1]} • 3rd ${payouts[2]} • 4th ${payouts[3]} ●</div>
        <div class="card-badge ${selected ? 'selected' : ''}">${selected ? 'SELECTED' : 'SELECT TRACK'}</div>
      `;
      card.addEventListener('click', () => {
        sound.playClick();
        this.save.selectedTrack = tr.id;
        cg.writeSave(this.save);
        this._loadTrack(tr.id);
        this._spawnRace(true);
        this._renderTracks();
        this._syncMenuUI();
      });
      dom.trackGrid.appendChild(card);
    }
  }

  _getStandings() {
    return [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
  }

  _getGamepadInput(padIndex = 0) {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    const gp = pads[padIndex];
    if (!gp || !gp.connected) return null;

    // Deadzone for smooth analog steering
    const rawSteer = gp.axes[0] || 0;
    let steer = Math.abs(rawSteer) > 0.14 ? rawSteer : 0;
    if (gp.buttons[14]?.pressed) steer = -1; // D-pad Left
    if (gp.buttons[15]?.pressed) steer = 1;  // D-pad Right

    const rtVal = gp.buttons[7]?.value || 0;
    const ltVal = gp.buttons[6]?.value || 0;
    const throttle = Math.max(rtVal, gp.buttons[0]?.pressed ? 1 : 0, gp.buttons[12]?.pressed ? 1 : 0);
    const brake = Math.max(ltVal, gp.buttons[1]?.pressed ? 1 : 0, gp.buttons[13]?.pressed ? 1 : 0);
    const nitro = !!(gp.buttons[2]?.pressed || gp.buttons[3]?.pressed || gp.buttons[4]?.pressed || gp.buttons[5]?.pressed);
    const pausePressed = !!gp.buttons[9]?.pressed;

    return { throttle, brake, steer, nitro, pausePressed };
  }

  _getPlayerInput() {
    const gp = this._getGamepadInput(0);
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

  _onRaceFinished() {
    this.state = 'finished';
    this.racesCompleted += 1;
    sound.updateContinuous({ active: false });
    cg.gameplayStop();

    const standings = this._getStandings();
    const p1Idx = standings.findIndex((c) => c === this.player);
    const rank = p1Idx >= 0 ? p1Idx + 1 : 4;
    const baseReward = POSITION_REWARDS[Math.min(POSITION_REWARDS.length - 1, rank - 1)];
    const diffName = this.track.def.difficulty || 'EASY';
    const mult = DIFFICULTY_MULT[diffName] || 1.0;
    const diffBonus = Math.round(baseReward * (mult - 1));

    let isNewBestLap = false;
    if (this.player.bestLap !== null) {
      const prevBest = this.save.bestLaps[this.track.id];
      if (prevBest === undefined || this.player.bestLap < prevBest) {
        this.save.bestLaps[this.track.id] = this.player.bestLap;
        isNewBestLap = true;
      }
    }
    const lapBonus = isNewBestLap ? BEST_LAP_BONUS : 0;
    const totalReward = baseReward + diffBonus + lapBonus;

    this.save.coins += totalReward;
    cg.writeSave(this.save);
    this._syncMenuUI();

    const won = rank === 1;
    sound.playFinish(won);
    if (won) {
      cg.happytime();
      for (let i = 0; i < 95; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 80 + Math.random() * 280;
        this.particles.push({
          x: this.player.x,
          y: this.player.y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd,
          life: 1.4 + Math.random() * 1.1,
          maxLife: 2.5,
          size: 6 + Math.random() * 5,
          color: ['#ff5e2b', '#ffb703', '#00e5ff', '#22c55e', '#f43f5e'][i % 5],
          kind: 'confetti',
        });
      }
    }

    dom.finishRank.textContent = `${rank}${ORDINAL[rank - 1] || 'TH'} PLACE`.toUpperCase();
    dom.finishTrackName.textContent = this.track.name;
    dom.finishTime.textContent = formatTime(this.player.finishTime ?? this.raceTime);
    dom.finishBestLap.textContent = formatTime(this.player.bestLap);
    dom.finishReward.textContent = `+${totalReward} ●`;

    const breakdownLines = [
      `<div class="reward-line"><span>${rank}${ORDINAL[rank - 1].toUpperCase()} PLACE PAYOUT</span><span>+${baseReward} ●</span></div>`,
    ];
    if (diffBonus > 0) {
      breakdownLines.push(`<div class="reward-line"><span>${diffName} TRACK BONUS</span><span>+${diffBonus} ●</span></div>`);
    }
    if (lapBonus > 0) {
      breakdownLines.push(`<div class="reward-line"><span>NEW BEST LAP BONUS</span><span>+${lapBonus} ●</span></div>`);
    }
    breakdownLines.push(`<div class="reward-line total"><span>BANK BALANCE</span><span>${this.save.coins} ●</span></div>`);
    dom.rewardBreakdown.innerHTML = breakdownLines.join('');

    const payouts = getTrackPositionPayouts(this.track.def);
    dom.standingsList.innerHTML = standings
      .map((c, idx) => `
        <div class="standing-row${c.isPlayer ? ' player' : ''}">
          <div class="standing-left">
            <span>${idx + 1}.</span>
            <span class="color-dot" style="background:${c.color}"></span>
            <span>${c.name}</span>
          </div>
          <span>${c.finished ? formatTime(c.finishTime) : `LAP ${c.lap}/${this.track.laps}`} • +${payouts[Math.min(payouts.length - 1, idx)]} ●</span>
        </div>
      `)
      .join('');

    dom.touchControls.classList.add('hidden');
    dom.finishOverlay.classList.remove('hidden');

    if (this.racesCompleted % 2 === 0) {
      cg.requestMidgameAd();
    }
  }

  _update(dt) {
    if (this.deviceStatusTimer > 0) {
      this.deviceStatusTimer -= dt;
      if (this.deviceStatusTimer <= 0 && dom.deviceStatus) {
        dom.deviceStatus.classList.add('hidden');
      }
    }

    // Check gamepad Start button for pause/resume on controllers
    const gp0 = this._getGamepadInput(0);
    if (gp0?.pausePressed && !this.gpPauseHeld) {
      if (this.state === 'racing' || this.state === 'paused') {
        this.togglePause();
      }
    }
    this.gpPauseHeld = !!gp0?.pausePressed;

    if (this.state === 'paused') return;

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'smoke') {
        p.vx *= Math.exp(-3.2 * dt);
        p.vy *= Math.exp(-3.2 * dt);
      } else if (p.kind === 'confetti') {
        p.vx *= Math.exp(-1.8 * dt);
        p.vy *= Math.exp(-1.8 * dt);
      }
    }

    if (this.lapToastTimer > 0) {
      this.lapToastTimer -= dt;
      if (this.lapToastTimer <= 0) dom.lapToast.classList.add('hidden');
    }

    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const num = Math.ceil(this.countdownTimer);
      if (num !== this.lastCountdownNum && num >= 1 && num <= 3) {
        this.lastCountdownNum = num;
        dom.countdownText.textContent = String(num);
        sound.playCountdown(false);
      }
      if (this.countdownTimer <= 0) {
        this.state = 'racing';
        dom.countdownText.textContent = 'GO!';
        sound.playCountdown(true);
        setTimeout(() => {
          if (this.state === 'racing') dom.countdownOverlay.classList.add('hidden');
        }, 550);
      }
      sound.updateContinuous({ active: true, speedRatio: 0.08, drifting: false, nitro: false });
      return;
    }

    if (this.state === 'racing' || this.state === 'menu' || this.state === 'finished') {
      if (this.state === 'racing') {
        this.raceTime += dt;
      }

      const callbacks = {
        onBoost: (car) => {
          if (car.isPlayer && this.state === 'racing') {
            sound.playBoostPad();
            this.renderer.addShake(6);
            this.renderer.addPopup(car.x, car.y, 'BOOST!', '#ffb703');
          }
        },
        onWallHit: (car, strength) => {
          if (car.isPlayer && this.state === 'racing') {
            sound.playBump(strength);
            this.renderer.addShake(strength * 9);
          }
        },
        onLap: (car, finalLap) => {
          if (car.isPlayer && this.state === 'racing') {
            sound.playLap(finalLap);
            dom.lapToast.textContent = finalLap ? 'FINAL LAP!' : `LAP ${car.lap}`;
            dom.lapToast.classList.remove('hidden');
            this.lapToastTimer = 1.9;
            this.renderer.addPopup(car.x, car.y, finalLap ? 'FINAL LAP!' : `LAP ${car.lap}!`, '#00e5ff');
            if (car.bestLap !== null) {
              const saved = this.save.bestLaps[this.track.id];
              const displayBest = saved !== undefined ? Math.min(saved, car.bestLap) : car.bestLap;
              dom.hudBest.textContent = `BEST ${formatTime(displayBest)}`;
            }
          }
        },
        onFinish: (car) => {
          if (car.isPlayer && this.state === 'racing') {
            this._onRaceFinished();
          }
        },
        onParticle: (p) => {
          if (this.particles.length < 360) this.particles.push(p);
        },
      };

      for (const car of this.cars) {
        const useAI = !car.isPlayer || this.state !== 'racing';
        const input = useAI
          ? computeAIInput(car, this.track, this.player, this.raceTime, dt)
          : this._getPlayerInput();
        stepCarPhysics(car, input, this.track, dt, this.raceTime, callbacks);
      }

      if (this.driftPopupCooldown > 0) this.driftPopupCooldown -= dt;
      if (this.state === 'racing' && this.player.drifting && this.player.driftIntensity > 0.6 && this.driftPopupCooldown <= 0) {
        this.renderer.addPopup(this.player.x, this.player.y, 'DRIFT +NITRO', '#00e5ff');
        this.driftPopupCooldown = 1.4;
      }

      resolveCarCollisions(
        this.cars,
        (a, b, strength) => {
          if ((a.isPlayer || b.isPlayer) && this.state === 'racing') {
            sound.playBump(strength);
            this.renderer.addShake(strength * 7);
          }
        },
        callbacks.onParticle
      );

      if (this.state === 'racing') {
        sound.updateContinuous({
          active: true,
          speedRatio: this.player.speed / this.player.spec.maxSpeed,
          drifting: this.player.drifting && this.player.driftIntensity > 0.2,
          driftIntensity: this.player.driftIntensity,
          nitro: this.player.nitroActive || this.player.boostTimer > 0,
        });
        this._updateHUD();
      } else {
        sound.updateContinuous({ active: false });
      }
    }
  }

  _updateHUD() {
    const standings = this._getStandings();
    const pos = standings.findIndex((c) => c === this.player) + 1;
    dom.hudPos.innerHTML = `${pos}<small>${ORDINAL[pos - 1] || 'th'}</small>`;
    dom.hudLap.innerHTML = `${Math.min(this.track.laps, this.player.lap)}<small>/${this.track.laps}</small>`;
    dom.hudTime.textContent = formatTime(this.raceTime);
    dom.hudSpeed.textContent = String(Math.round(this.player.speed * 0.42));
    dom.hudNitro.style.width = `${Math.max(0, Math.min(100, (this.player.nitro / this.player.spec.nitroCap) * 100))}%`;
    dom.hudDrift.classList.toggle('hidden', !(this.player.drifting && this.player.driftIntensity > 0.22));
    dom.wrongWay.classList.toggle('hidden', !this.player.wrongWay);
  }

  _loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;

    this._update(dt);
    this.renderer.render(this.track, this.cars, this.player, this.particles, dt, this.state === 'menu');

    requestAnimationFrame((t) => this._loop(t));
  }

  _bindEvents() {
    window.addEventListener('resize', () => this.renderer.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.renderer.resize(), 120));

    window.addEventListener('gamepadconnected', (e) => {
      if (dom.deviceStatus) {
        dom.deviceStatus.textContent = `CONTROLLER P${(e.gamepad.index || 0) + 1} READY`;
        dom.deviceStatus.classList.remove('hidden');
        this.deviceStatusTimer = 3.2;
      }
    });
    window.addEventListener('gamepaddisconnected', () => {
      if (dom.deviceStatus) {
        dom.deviceStatus.textContent = 'CONTROLLER DISCONNECTED';
        dom.deviceStatus.classList.remove('hidden');
        this.deviceStatusTimer = 2.5;
      }
    });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      sound.unlock();
      this.keys.add(e.code);

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'racing' || this.state === 'paused') {
          this.togglePause();
        }
      } else if (e.code === 'KeyR' && (this.state === 'racing' || this.state === 'paused' || this.state === 'finished')) {
        this.startRace();
      } else if (e.code === 'KeyM') {
        sound.toggleMute();
        this._syncMenuUI();
      } else if (e.code === 'KeyC') {
        this.renderer.toggleCamMode();
        sound.playClick();
        this._syncMenuUI();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    // Buttons
    document.getElementById('btn-play').addEventListener('click', () => this.startRace());
    document.getElementById('btn-cam').addEventListener('click', () => {
      sound.playClick();
      this.renderer.toggleCamMode();
      this._syncMenuUI();
    });
    if (dom.btnTouchToggle) {
      dom.btnTouchToggle.addEventListener('click', () => {
        sound.playClick();
        this.forceTouch = !this.forceTouch;
        dom.touchControls.classList.toggle('hidden', !this.forceTouch);
      });
    }
    document.getElementById('btn-garage').addEventListener('click', () => this.openGarage(false));
    document.getElementById('btn-tracks').addEventListener('click', () => this.openTracks());
    document.getElementById('btn-garage-close').addEventListener('click', () => {
      sound.playClick();
      dom.garageOverlay.classList.add('hidden');
      if (this._garageReturn === 'finish') {
        dom.finishOverlay.classList.remove('hidden');
      } else {
        dom.menuOverlay.classList.remove('hidden');
      }
      this._syncMenuUI();
    });
    document.getElementById('btn-tracks-close').addEventListener('click', () => {
      sound.playClick();
      dom.tracksOverlay.classList.add('hidden');
      dom.menuOverlay.classList.remove('hidden');
      this._syncMenuUI();
    });
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-restart').addEventListener('click', () => this.startRace());
    document.getElementById('btn-menu').addEventListener('click', () => this.goToMenu());
    document.getElementById('btn-race-again').addEventListener('click', () => this.startRace());
    document.getElementById('btn-finish-garage').addEventListener('click', () => this.openGarage(true));
    document.getElementById('btn-finish-menu').addEventListener('click', () => this.goToMenu());
    document.getElementById('btn-next-track').addEventListener('click', () => {
      const idx = TRACKS.findIndex((t) => t.id === this.save.selectedTrack);
      this.save.selectedTrack = TRACKS[(idx + 1) % TRACKS.length].id;
      cg.writeSave(this.save);
      this.startRace();
    });

    const toggleMuteHandler = () => {
      sound.unlock();
      sound.toggleMute();
      this._syncMenuUI();
    };
    dom.btnMute.addEventListener('click', toggleMuteHandler);
    dom.menuMuteBtn.addEventListener('click', toggleMuteHandler);

    // Touch controls binding
    const bindTouch = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      const setOn = (e) => {
        e.preventDefault();
        sound.unlock();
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
    };
    bindTouch('touch-left-btn', 'left');
    bindTouch('touch-right-btn', 'right');
    bindTouch('touch-gas-btn', 'gas');
    bindTouch('touch-brake-btn', 'brake');
    bindTouch('touch-nitro-btn', 'nitro');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new Game();
});
