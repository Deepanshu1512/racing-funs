import { CARS, AI_RIVALS, TRACKS, SEASONS, TIMES_OF_DAY } from './data.js';
import { SplineTrack3D } from './world/spline3d.js';
import { buildTrackGroup } from './world/trackBuilder.js';
import { buildEnvironment } from './world/environment.js';
import { InfiniteHighwayMode } from './world/highwayMode.js';
import { createVehicleMesh, updateVehicleVisuals } from './vehicle/vehicleFactory.js';
import { createRacer, stepVehiclePhysics, resolveVehicleCollisions } from './vehicle/vehiclePhysics.js';
import { computeAIInput } from './vehicle/aiController.js';
import { Renderer3D } from './render/renderer3d.js';
import { CameraController3D } from './render/camera3d.js';
import { VFXSystem3D } from './render/vfx3d.js';
import { Minimap } from './minimap.js';
import { InputManager } from './input.js';
import {
  DEFAULT_SAVE,
  ORDINAL,
  UPGRADE_DEFS,
  getUpgradeCost,
  applyUpgradesToSpec,
  getTrackPositionPayouts,
  calculateRaceReward,
} from './economy.js';
import { sound } from './audio.js';
import { cg } from './crazygames.js';

function formatTime(sec) {
  if (sec === null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const cs = Math.floor((sec % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function drawCarPreviewSvg(car) {
  return `
    <svg width="108" height="54" viewBox="-40 -22 80 44">
      <ellipse cx="2" cy="8" rx="31" ry="11" fill="rgba(0,0,0,0.38)"/>
      <rect x="-24" y="-14" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="-24" y="8" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="11" y="-14" width="12" height="6" rx="2" fill="#0f172a"/>
      <rect x="11" y="8" width="12" height="6" rx="2" fill="#0f172a"/>
      <path d="M 28 -7 Q 31 0 28 7 L 17 13 L -25 13 Q -28 0 -25 -13 L 17 -13 Z" fill="${car.color}" stroke="rgba(0,0,0,0.45)" stroke-width="1.6"/>
      <rect x="-23" y="-3" width="49" height="6" fill="${car.accent}"/>
      <path d="M 8 -8.5 L 14 -6.5 L 14 6.5 L 8 8.5 L -10 8 L -10 -8 Z" fill="#0f172a"/>
      <path d="M 7 -6 L 12 -5 L 12 5 L 7 6 L 2 5 L 2 -5 Z" fill="rgba(186,230,253,0.72)"/>
      <rect x="-27" y="-13" width="6" height="26" rx="1.5" fill="#0f172a"/>
      <rect x="24" y="-10" width="3.5" height="5" fill="#fef08a"/>
      <rect x="24" y="5" width="3.5" height="5" fill="#fef08a"/>
    </svg>
  `;
}

export class Game {
  constructor() {
    this.dom = {
      canvas: document.getElementById('game-canvas'),
      minimap: document.getElementById('minimap-canvas'),
      hud: document.getElementById('hud'),
      hudPos: document.getElementById('hud-pos'),
      hudLap: document.getElementById('hud-lap'),
      hudTime: document.getElementById('hud-time'),
      hudBest: document.getElementById('hud-best'),
      hudSpeed: document.getElementById('hud-speed'),
      hudRpm: document.getElementById('hud-rpm-fill'),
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
      btnSeason: document.getElementById('btn-season'),
      btnTime: document.getElementById('btn-time'),
      btnQuality: document.getElementById('btn-quality'),
      btnTouchToggle: document.getElementById('btn-touch-toggle'),
      deviceStatus: document.getElementById('device-status'),
      garageOverlay: document.getElementById('garage-overlay'),
      garageCoins: document.getElementById('garage-coins'),
      carGrid: document.getElementById('car-grid'),
      upgradeGrid: document.getElementById('upgrade-grid'),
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

    this.save = { ...DEFAULT_SAVE, unlockedCars: [...DEFAULT_SAVE.unlockedCars], bestLaps: {} };
    this.renderer3d = new Renderer3D(this.dom.canvas);
    this.cameraCtrl = new CameraController3D(this.renderer3d.camera);
    this.vfx = new VFXSystem3D(this.renderer3d.scene);
    this.minimap = new Minimap(this.dom.minimap);

    this.track = null;
    this.envUpdate = null;
    this.padTex = null;
    this.cars = [];
    this.carMeshes = new Map();
    this.player = null;

    this.state = 'menu';
    this.mode = 'circuit'; // 'circuit' | 'highway'
    this.highway = new InfiniteHighwayMode(this.renderer3d.scene);
    this.seasonIndex = 1; // SUMMER default
    this.timeIndex = 2;   // DUSK default
    this.drafting = false;
    this.raceTime = 0;
    this.worldTime = 0;
    this.countdownTimer = 0;
    this.lastCountdownNum = 4;
    this.lapToastTimer = 0;
    this.statusTimer = 0;
    this.racesCompleted = 0;
    this.lastFrame = performance.now();

    this.input = new InputManager({
      onUserGesture: () => sound.unlock(),
      onPause: () => {
        if (this.state === 'racing' || this.state === 'paused') this.togglePause();
      },
      onRestart: () => {
        if (this.state === 'racing' || this.state === 'paused' || this.state === 'finished') {
          this.startRace();
        }
      },
      onMute: () => {
        sound.toggleMute();
        this._syncUI();
      },
      onCamera: () => {
        const mode = this.cameraCtrl.cycleMode();
        sound.playClick();
        this._showStatus(`CAM: ${mode.label}`);
        this._syncUI();
      },
      onGamepadStatus: (msg) => this._showStatus(msg),
    });

    this._bindButtons();
    this._boot();
  }

  async _boot() {
    cg.loadingStart();
    await cg.init();
    this.save = cg.loadSave(DEFAULT_SAVE);
    if (!CARS.some((c) => c.id === this.save.selectedCar)) this.save.selectedCar = CARS[0].id;
    if (!TRACKS.some((t) => t.id === this.save.selectedTrack)) this.save.selectedTrack = TRACKS[0].id;

    this._loadTrack3D(this.save.selectedTrack);
    this._spawnRace(true);
    this._syncUI();
    cg.loadingStop();
    requestAnimationFrame((t) => this._loop(t));
  }

  _getCarSpec(id) {
    return CARS.find((c) => c.id === id) || CARS[0];
  }

  _getTrackDef(id) {
    return TRACKS.find((t) => t.id === id) || TRACKS[0];
  }

  _loadTrack3D(id) {
    this.renderer3d.clearWorld();
    const def = this._getTrackDef(id);
    this.track = new SplineTrack3D(def);

    const season = SEASONS[this.seasonIndex];
    const tod = TIMES_OF_DAY[this.timeIndex];

    const { group: trackGroup, padTex } = buildTrackGroup(this.track);
    this.padTex = padTex;
    this.renderer3d.worldGroup.add(trackGroup);

    const { group: envGroup, update, cityStats, duskParams } = buildEnvironment(this.track, this.renderer3d.qualityKey, season, tod);
    this.envUpdate = update;
    this.renderer3d.worldGroup.add(envGroup);
    if (cityStats) {
      console.info('[Apex Drift GP] City Avenue Instanced Stats:', cityStats);
    }

    // Apply Season & Time-of-Day sky dome cubemap + CSM + Fog
    this.renderer3d.applyTrackTheme(def.theme, tod.isNight, duskParams);

    const ambientType = tod.isNight && def.propType !== 'volcano'
      ? 'neon'
      : (season.particle !== 'none' ? season.particle : def.propType);
    this.vfx.setBiome(ambientType);
  }

  _spawnRace(attractMode = false) {
    this.renderer3d.clearCars();
    this.carMeshes.clear();
    this.raceTime = 0;
    this.lapToastTimer = 0;
    this.dom.lapToast.classList.add('hidden');
    this.dom.wrongWay.classList.add('hidden');

    const baseSpec = this._getCarSpec(this.save.selectedCar);
    const playerSpec = applyUpgradesToSpec(baseSpec, this.save.upgrades);
    this.player = createRacer({
      id: 0,
      name: 'YOU',
      spec: playerSpec,
      spawn: this.track.getSpawnState(3),
      isPlayer: !attractMode,
      aiSkill: 0.95,
      laneOffset: 0,
    });

    const rivalsDef = [...AI_RIVALS].sort(() => Math.random() - 0.5).slice(0, 3);
    const rivals = rivalsDef.map((r, i) => {
      const spec = {
        ...CARS[(i + 1) % CARS.length],
        bodyClass: r.bodyClass,
        color: r.color,
        accent: r.accent,
        maxSpeed: playerSpec.maxSpeed * 0.985 + (i === 0 ? 1.2 : i === 1 ? 0 : -1.5),
        accel: playerSpec.accel * 0.98,
        nitroCap: 100,
      };
      return createRacer({
        id: i + 1,
        name: r.name,
        spec,
        spawn: this.track.getSpawnState(i),
        isPlayer: false,
        aiSkill: r.skill,
        laneOffset: (i - 1) * 3.8,
      });
    });

    this.cars = [...rivals, this.player];
    for (const car of this.cars) {
      const meshSet = createVehicleMesh(car.spec);
      this.carMeshes.set(car.id, meshSet);
      this.renderer3d.carsGroup.add(meshSet.root);
      updateVehicleVisuals(meshSet, car, 0.016, this.track.night);
    }

    this.cameraCtrl.snap(this.player);
  }

  _showStatus(msg) {
    if (!this.dom.deviceStatus) return;
    this.dom.deviceStatus.textContent = msg;
    this.dom.deviceStatus.classList.remove('hidden');
    this.statusTimer = 2.6;
  }

  _tryLockLandscape() {
    try {
      if (this.input.isTouchDevice) {
        document.documentElement.requestFullscreen?.().catch?.(() => {});
        screen.orientation?.lock?.('landscape').catch?.(() => {});
      }
    } catch {}
  }

  startRace() {
    sound.unlock();
    sound.playClick();
    this._tryLockLandscape();
    this.mode = 'circuit';
    this.highway.detach();
    this.renderer3d.worldGroup.visible = true;
    this.dom.minimap.classList.remove('hidden');
    if (!this.track || this.track.id !== this.save.selectedTrack) {
      this._loadTrack3D(this.save.selectedTrack);
    }
    this._spawnRace(false);

    this.state = 'countdown';
    this.countdownTimer = 3.2;
    this.lastCountdownNum = 4;

    this.dom.menuOverlay.classList.add('hidden');
    this.dom.garageOverlay.classList.add('hidden');
    this.dom.tracksOverlay.classList.add('hidden');
    this.dom.pauseOverlay.classList.add('hidden');
    this.dom.finishOverlay.classList.add('hidden');
    this.dom.hud.classList.remove('hidden');
    this.dom.countdownOverlay.classList.remove('hidden');
    this.dom.touchControls.classList.toggle('hidden', !this.input.forceTouch);

    const savedBest = this.save.bestLaps[this.track.id] ?? null;
    this.dom.hudBest.textContent = `BEST ${formatTime(savedBest)}`;
    cg.gameplayStart();
  }

  startHighway() {
    sound.unlock();
    sound.playClick();
    this._tryLockLandscape();
    this.mode = 'highway';
    this.renderer3d.worldGroup.visible = false;
    this.renderer3d.clearCars();
    this.carMeshes.clear();

    const tod = TIMES_OF_DAY[3]; // Dramatic neon night highway!
    this.renderer3d.applyTrackTheme(this._getTrackDef('neon-harbor').theme, true, {
      duskSunDir: tod.sunDir,
      skyTop: tod.skyTop,
      skyMid: tod.skyMid,
      skyHor: tod.skyHor,
      skyGlow: tod.skyGlow,
      effectiveNight: true,
      tod,
    });
    this.vfx.setBiome('neon');

    const baseSpec = this._getCarSpec(this.save.selectedCar);
    const playerSpec = applyUpgradesToSpec(baseSpec, this.save.upgrades);
    this.player = createRacer({
      id: 0,
      name: 'YOU',
      spec: playerSpec,
      spawn: { x: 0, y: 0, z: 0, yaw: Math.PI * 0.5, trackIndex: 0, point: { ux: 0, uy: 1, uz: 0 } },
      isPlayer: true,
    });
    this.cars = [this.player];
    const meshSet = createVehicleMesh(playerSpec);
    this.carMeshes.set(0, meshSet);
    this.renderer3d.carsGroup.add(meshSet.root);

    this.highway.reset(playerSpec);
    this.highway.attach();
    this.cameraCtrl.snap(this.player);

    this.state = 'racing';
    this.raceTime = 0;
    this.dom.menuOverlay.classList.add('hidden');
    this.dom.garageOverlay.classList.add('hidden');
    this.dom.tracksOverlay.classList.add('hidden');
    this.dom.pauseOverlay.classList.add('hidden');
    this.dom.finishOverlay.classList.add('hidden');
    this.dom.countdownOverlay.classList.add('hidden');
    this.dom.hud.classList.remove('hidden');
    this.dom.minimap.classList.add('hidden');
    this.dom.wrongWay.classList.add('hidden');
    this.dom.touchControls.classList.toggle('hidden', !this.input.forceTouch);
    this._showToast('INFINITE HIGHWAY!');
    cg.gameplayStart();
  }

  goToMenu() {
    sound.playClick();
    sound.updateContinuous({ active: false });
    cg.gameplayStop();
    this.mode = 'circuit';
    this.highway.detach();
    this.renderer3d.worldGroup.visible = true;
    this.dom.minimap.classList.remove('hidden');
    this.state = 'menu';
    this._loadTrack3D(this.save.selectedTrack);
    this._spawnRace(true);
    this.dom.hud.classList.add('hidden');
    this.dom.countdownOverlay.classList.add('hidden');
    this.dom.pauseOverlay.classList.add('hidden');
    this.dom.finishOverlay.classList.add('hidden');
    this.dom.garageOverlay.classList.add('hidden');
    this.dom.tracksOverlay.classList.add('hidden');
    this.dom.menuOverlay.classList.remove('hidden');
    this._syncUI();
  }

  togglePause() {
    if (this.state === 'racing') {
      this.state = 'paused';
      sound.updateContinuous({ active: false });
      this.dom.pauseOverlay.classList.remove('hidden');
      cg.gameplayStop();
    } else if (this.state === 'paused') {
      this.state = 'racing';
      this.dom.pauseOverlay.classList.add('hidden');
      this.lastFrame = performance.now();
      cg.gameplayStart();
    }
  }

  openGarage(fromFinish = false) {
    sound.playClick();
    this._garageReturn = fromFinish ? 'finish' : 'menu';
    this.dom.finishOverlay.classList.add('hidden');
    this.dom.menuOverlay.classList.add('hidden');
    this.dom.garageOverlay.classList.remove('hidden');
    this._renderGarage();
  }

  openTracks() {
    sound.playClick();
    this.dom.menuOverlay.classList.add('hidden');
    this.dom.tracksOverlay.classList.remove('hidden');
    this._renderTracks();
  }

  _syncUI() {
    const car = this._getCarSpec(this.save.selectedCar);
    const tr = this._getTrackDef(this.save.selectedTrack);
    this.dom.menuCoins.textContent = String(this.save.coins);
    this.dom.garageCoins.textContent = String(this.save.coins);
    this.dom.summaryCar.textContent = car.name;
    this.dom.summaryTrack.textContent = tr.name;
    if (this.dom.summaryCam) this.dom.summaryCam.textContent = `${this.cameraCtrl.mode.label} CAM`;
    if (this.dom.btnSeason) this.dom.btnSeason.textContent = SEASONS[this.seasonIndex].label;
    if (this.dom.btnTime) this.dom.btnTime.textContent = TIMES_OF_DAY[this.timeIndex].label;
    if (this.dom.btnQuality) this.dom.btnQuality.textContent = this.renderer3d.qualityKey.toUpperCase();
    const icon = sound.muted ? 'MUTE' : 'SND';
    this.dom.btnMute.textContent = icon;
    this.dom.menuMuteBtn.textContent = sound.muted ? '🔇' : '🔊';
  }

  _renderGarage() {
    this.dom.garageCoins.textContent = String(this.save.coins);
    this.dom.carGrid.innerHTML = '';
    for (const car of CARS) {
      const unlocked = this.save.unlockedCars.includes(car.id);
      const selected = this.save.selectedCar === car.id;
      const card = document.createElement('div');
      card.className = `car-card${selected ? ' selected' : ''}`;
      card.innerHTML = `
        <div class="car-preview">${drawCarPreviewSvg(car)}</div>
        <div class="car-name">${car.name} <small style="opacity:.6;font-size:10px">${car.bodyClass.toUpperCase()}</small></div>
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
          this._spawnRace(true);
          this._renderGarage();
          this._syncUI();
        } else if (this.save.coins >= car.price) {
          this.save.coins -= car.price;
          this.save.unlockedCars.push(car.id);
          this.save.selectedCar = car.id;
          cg.writeSave(this.save);
          sound.playLap(true);
          this._spawnRace(true);
          this._renderGarage();
          this._syncUI();
        }
      });
      this.dom.carGrid.appendChild(card);
    }

    // Performance Upgrades Grid
    if (this.dom.upgradeGrid) {
      if (!this.save.upgrades) this.save.upgrades = { engine: 0, tires: 0, nitro: 0, brakes: 0 };
      this.dom.upgradeGrid.innerHTML = '';
      for (const u of UPGRADE_DEFS) {
        const lvl = this.save.upgrades[u.key] || 0;
        const cost = getUpgradeCost(u.key, lvl);
        const maxed = lvl >= u.max;
        const el = document.createElement('div');
        el.className = 'upgrade-card';
        const pips = Array.from({ length: u.max }, (_, i) => `<span class="upgrade-pip${i < lvl ? ' filled' : ''}"></span>`).join('');
        el.innerHTML = `
          <div class="upgrade-top"><span>${u.label}</span><span>LV ${lvl}/${u.max}</span></div>
          <div class="upgrade-pips">${pips}</div>
          <button class="upgrade-btn"${maxed || this.save.coins < cost ? ' disabled' : ''}>
            ${maxed ? 'MAXED' : `UPGRADE • ${cost} ●`}
          </button>
        `;
        el.querySelector('button').addEventListener('click', () => {
          if (maxed || this.save.coins < cost) return;
          this.save.coins -= cost;
          this.save.upgrades[u.key] = lvl + 1;
          cg.writeSave(this.save);
          sound.playLap(true);
          this._renderGarage();
          this._syncUI();
        });
        this.dom.upgradeGrid.appendChild(el);
      }
    }
  }

  _renderTracks() {
    this.dom.trackGrid.innerHTML = '';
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
        this._loadTrack3D(tr.id);
        this._spawnRace(true);
        this._renderTracks();
        this._syncUI();
      });
      this.dom.trackGrid.appendChild(card);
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

  _onRaceFinished() {
    this.state = 'finished';
    this.racesCompleted += 1;
    sound.updateContinuous({ active: false });
    cg.gameplayStop();

    const standings = this._getStandings();
    const rank = Math.max(1, standings.findIndex((c) => c === this.player) + 1);

    let isNewBestLap = false;
    if (this.player.bestLap !== null) {
      const prev = this.save.bestLaps[this.track.id];
      if (prev === undefined || this.player.bestLap < prev) {
        this.save.bestLaps[this.track.id] = this.player.bestLap;
        isNewBestLap = true;
      }
    }

    const reward = calculateRaceReward(rank, this.track.def, isNewBestLap, this.player.driftScore);
    this.save.coins += reward.totalReward;
    cg.writeSave(this.save);
    this._syncUI();

    sound.playFinish(rank === 1);
    if (rank === 1) {
      cg.happytime();
      this.vfx.emitConfetti(this.player.x, this.player.y, this.player.z, 75);
    }

    this.dom.finishRank.textContent = `${rank}${ORDINAL[rank - 1] || 'TH'} PLACE`.toUpperCase();
    this.dom.finishTrackName.textContent = this.track.name;
    this.dom.finishTime.textContent = formatTime(this.player.finishTime ?? this.raceTime);
    this.dom.finishBestLap.textContent = formatTime(this.player.bestLap);
    this.dom.finishReward.textContent = `+${reward.totalReward} ●`;

    const lines = [
      `<div class="reward-line"><span>${rank}${ORDINAL[rank - 1].toUpperCase()} PLACE PAYOUT</span><span>+${reward.baseReward} ●</span></div>`,
    ];
    if (reward.diffBonus > 0) lines.push(`<div class="reward-line"><span>${reward.diffName} TRACK BONUS</span><span>+${reward.diffBonus} ●</span></div>`);
    if (reward.lapBonus > 0) lines.push(`<div class="reward-line"><span>NEW BEST LAP BONUS</span><span>+${reward.lapBonus} ●</span></div>`);
    if (reward.driftBonus > 0) lines.push(`<div class="reward-line"><span>DRIFT BONUS (${this.player.driftScore} PTS)</span><span>+${reward.driftBonus} ●</span></div>`);
    lines.push(`<div class="reward-line total"><span>BANK BALANCE</span><span>${this.save.coins} ●</span></div>`);
    this.dom.rewardBreakdown.innerHTML = lines.join('');

    const payouts = getTrackPositionPayouts(this.track.def);
    this.dom.standingsList.innerHTML = standings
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

    this.dom.touchControls.classList.add('hidden');
    this.dom.finishOverlay.classList.remove('hidden');

    if (this.racesCompleted % 2 === 0) cg.requestMidgameAd();
  }

  _update(dt) {
    this.worldTime += dt;
    if (this.statusTimer > 0) {
      this.statusTimer -= dt;
      if (this.statusTimer <= 0 && this.dom.deviceStatus) {
        this.dom.deviceStatus.classList.add('hidden');
      }
    }

    if (this.input.pollPauseEdge() && (this.state === 'racing' || this.state === 'paused')) {
      this.togglePause();
    }

    if (this.state === 'paused') return;

    if (this.lapToastTimer > 0) {
      this.lapToastTimer -= dt;
      if (this.lapToastTimer <= 0) this.dom.lapToast.classList.add('hidden');
    }

    // Animate environment (water, crowd cheering, city pooled lights) & boost pad UV scroll
    this.envUpdate?.(this.worldTime, this.player);
    if (this.padTex) {
      this.padTex.offset.y = -(this.worldTime * 0.9) % 1;
    }

    if (this.state === 'countdown') {
      this.countdownTimer -= dt;
      const num = Math.ceil(this.countdownTimer);
      if (num !== this.lastCountdownNum && num >= 1 && num <= 3) {
        this.lastCountdownNum = num;
        this.dom.countdownText.textContent = String(num);
        sound.playCountdown(false);
      }
      if (this.countdownTimer <= 0) {
        this.state = 'racing';
        this.dom.countdownText.textContent = 'GO!';
        sound.playCountdown(true);
        setTimeout(() => {
          if (this.state === 'racing') this.dom.countdownOverlay.classList.add('hidden');
        }, 550);
      }
      sound.updateContinuous({ active: true, speedRatio: 0.08, drifting: false, nitro: false, offroad: false });
      this.cameraCtrl.update(this.player, dt, false);
      this.vfx.update(dt, this.player);
      this.renderer3d.followSunShadow(this.player, this.track.theme);
      this.minimap.render(this.track, this.cars, this.player);
      return;
    }

    // INFINITE HIGHWAY branch
    if (this.mode === 'highway' && this.state === 'racing') {
      this.raceTime += dt;
      const input = this.input.read();
      this.highway.update(this.player, input, dt, {
        onNearMiss: (pts, combo) => {
          sound.playNearMiss(combo);
          this.cameraCtrl.addShake(0.28);
          this.input.triggerRumble(0.25, 70);
          this._showToast(`NEAR MISS! +${pts} ×${combo}`);
        },
        onCrash: (shieldLeft) => {
          sound.playBump(0.95);
          this.cameraCtrl.addShake(0.9);
          this.input.triggerRumble(0.9, 260);
          this.vfx.emitSparks(this.player.x, 0.5, this.player.z, 12);
          this._showToast(shieldLeft > 0 ? `SHIELD: ${'♥'.repeat(shieldLeft)}` : 'CRASHED!');
        },
        onConeHit: (cx, cz) => {
          sound.playConePop();
          this.vfx.emitSparks(cx, 0.4, cz, 4);
        },
        onGameOver: (stats) => {
          this.state = 'finished';
          sound.updateContinuous({ active: false });
          cg.gameplayStop();
          const reward = Math.max(40, Math.round(stats.score / 22));
          this.save.coins += reward;
          if (stats.score > (this.save.highwayBest || 0)) this.save.highwayBest = stats.score;
          cg.writeSave(this.save);
          this._syncUI();
          this.dom.finishRank.textContent = 'HIGHWAY RUN OVER';
          this.dom.finishTrackName.textContent = `BEST SCORE: ${this.save.highwayBest}`;
          this.dom.finishTime.textContent = `${(stats.distance / 1000).toFixed(2)} KM`;
          this.dom.finishBestLap.textContent = `${stats.topSpeed} KM/H`;
          this.dom.finishReward.textContent = `+${reward} ●`;
          this.dom.rewardBreakdown.innerHTML = `
            <div class="reward-line"><span>HIGHWAY SCORE</span><span>${stats.score}</span></div>
            <div class="reward-line"><span>NEAR MISSES</span><span>${stats.nearMisses}</span></div>
            <div class="reward-line total"><span>COINS EARNED</span><span>+${reward} ●</span></div>
          `;
          this.dom.standingsList.innerHTML = '';
          this.dom.touchControls.classList.add('hidden');
          this.dom.finishOverlay.classList.remove('hidden');
        },
      });
      const meshSet = this.carMeshes.get(0);
      if (meshSet) updateVehicleVisuals(meshSet, this.player, dt, true);
      this.vfx.update(dt, this.player);
      this.cameraCtrl.update(this.player, dt, false);
      this.renderer3d.followSunShadow();
      sound.updateContinuous({
        active: true,
        speedRatio: this.player.speed / this.player.spec.maxSpeed,
        drifting: this.player.drifting,
        driftIntensity: this.player.driftIntensity,
        nitro: this.player.nitroActive,
        offroad: false,
      });
      this.dom.hudPos.innerHTML = `${'♥'.repeat(Math.max(0, this.highway.shield))}`;
      this.dom.hudLap.innerHTML = `${(this.highway.distance / 1000).toFixed(2)}<small>KM</small>`;
      this.dom.hudTime.textContent = `${Math.round(this.highway.score)}`;
      this.dom.hudBest.textContent = `COMBO ×${this.highway.combo} • MISS ${this.highway.nearMisses}`;
      this.dom.hudSpeed.textContent = String(Math.round(this.player.speed * 3.6));
      if (this.dom.hudRpm) {
        const rpm = Math.min(100, ((this.player.speed / this.player.spec.maxSpeed) * 90) + (this.player.nitroActive ? 10 : 0));
        this.dom.hudRpm.style.width = `${rpm}%`;
      }
      this.dom.hudNitro.style.width = `${Math.max(0, Math.min(100, (this.player.nitro / this.player.spec.nitroCap) * 100))}%`;
      return;
    }

    if (this.state === 'racing') this.raceTime += dt;

    const callbacks = {
      onBoost: (car) => {
        if (car.isPlayer && this.state === 'racing') {
          sound.playBoostPad();
          this.cameraCtrl.addShake(0.65);
          this._showToast('BOOST PAD!');
        }
      },
      onWallHit: (car, strength) => {
        this.vfx.emitSparks(car.x, car.y, car.z, 6);
        if (car.isPlayer && this.state === 'racing') {
          sound.playBump(strength);
          this.cameraCtrl.addShake(strength * 0.85);
        }
      },
      onLap: (car, finalLap) => {
        if (car.isPlayer && this.state === 'racing') {
          sound.playLap(finalLap);
          this._showToast(finalLap ? 'FINAL LAP!' : `LAP ${car.lap}`);
          if (car.bestLap !== null) {
            const saved = this.save.bestLaps[this.track.id];
            const best = saved !== undefined ? Math.min(saved, car.bestLap) : car.bestLap;
            this.dom.hudBest.textContent = `BEST ${formatTime(best)}`;
          }
        }
      },
      onFinish: (car) => {
        if (car.isPlayer && this.state === 'racing') this._onRaceFinished();
      },
      onDriftEnd: (car, pts) => {
        if (car.isPlayer && this.state === 'racing' && pts >= 120) {
          this._showToast(`DRIFT +${pts}`);
        }
      },
    };

    for (const car of this.cars) {
      const useAI = !car.isPlayer || this.state !== 'racing';
      const input = useAI
        ? computeAIInput(car, this.track, this.player, this.raceTime, dt)
        : this.input.read();
      stepVehiclePhysics(car, input, this.track, dt, this.raceTime, callbacks);

      const meshSet = this.carMeshes.get(car.id);
      if (meshSet) updateVehicleVisuals(meshSet, car, dt, this.track.night);

      if ((car.drifting && car.driftIntensity > 0.22) || (car.offroad && car.speed > 10)) {
        if (Math.random() < 0.45) this.vfx.emitTireSmoke(car, this.track.def.propType);
      }
    }

    // Slipstreaming / Drafting detection behind AI rivals in circuit race!
    this.drafting = false;
    if (this.state === 'racing' && this.player.speed > 20) {
      const pfx = Math.cos(this.player.yaw);
      const pfz = Math.sin(this.player.yaw);
      for (const other of this.cars) {
        if (other === this.player) continue;
        const dx = other.x - this.player.x;
        const dz = other.z - this.player.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 4 && dist < 26) {
          const dot = (dx * pfx + dz * pfz) / dist;
          if (dot > 0.92) {
            this.drafting = true;
            this.player.vx += pfx * 7.5 * dt;
            this.player.vz += pfz * 7.5 * dt;
            break;
          }
        }
      }
    }

    resolveVehicleCollisions(this.cars, (a, b, strength) => {
      this.vfx.emitSparks((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5, 5);
      if ((a.isPlayer || b.isPlayer) && this.state === 'racing') {
        sound.playBump(strength);
        this.cameraCtrl.addShake(strength * 0.7);
        this.input.triggerRumble(strength, 140);
      }
    });

    this.vfx.update(dt, this.player);
    this.cameraCtrl.update(this.player, dt, this.state === 'menu');
    this.renderer3d.followSunShadow(this.player, this.track.theme);

    if (this.state === 'racing') {
      sound.updateContinuous({
        active: true,
        speedRatio: this.player.speed / this.player.spec.maxSpeed,
        drifting: this.player.drifting && this.player.driftIntensity > 0.2,
        driftIntensity: this.player.driftIntensity,
        nitro: this.player.nitroActive || this.player.boostTimer > 0,
        offroad: this.player.offroad,
      });
      this._updateHUD();
      this.minimap.render(this.track, this.cars, this.player);
    } else {
      sound.updateContinuous({ active: false });
    }
  }

  _showToast(text) {
    this.dom.lapToast.textContent = text;
    this.dom.lapToast.classList.remove('hidden');
    this.lapToastTimer = 1.6;
  }

  _updateHUD() {
    const standings = this._getStandings();
    const pos = standings.findIndex((c) => c === this.player) + 1;
    this.dom.hudPos.innerHTML = `${pos}<small>${ORDINAL[pos - 1] || 'th'}</small>`;
    this.dom.hudLap.innerHTML = `${Math.min(this.track.laps, this.player.lap)}<small>/${this.track.laps}</small>`;
    this.dom.hudTime.textContent = formatTime(this.raceTime);
    this.dom.hudSpeed.textContent = String(Math.round(this.player.speed * 3.6));
    if (this.dom.hudRpm) {
      const r = this.player.speed / Math.max(1, this.player.spec.maxSpeed);
      const gearPct = Math.min(100, (((r * 4.2) % 1) * 68 + r * 32) + (this.player.nitroActive ? 12 : 0));
      this.dom.hudRpm.style.width = `${Math.max(8, gearPct)}%`;
    }
    this.dom.hudNitro.style.width = `${Math.max(0, Math.min(100, (this.player.nitro / this.player.spec.nitroCap) * 100))}%`;
    const showBadge = (this.player.drifting && this.player.driftIntensity > 0.2) || this.drafting;
    this.dom.hudDrift.textContent = this.drafting ? 'DRAFTING +SPEED' : 'DRIFT +NITRO';
    this.dom.hudDrift.classList.toggle('hidden', !showBadge);
    this.dom.wrongWay.classList.toggle('hidden', !this.player.wrongWay);
  }

  _loop(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this._update(dt);
    const speedRatio = this.player ? this.player.speed / Math.max(1, this.player.spec.maxSpeed) : 0;
    this.renderer3d.render(this.worldTime, speedRatio, this.player);
    requestAnimationFrame((t) => this._loop(t));
  }

  _bindButtons() {
    window.addEventListener('resize', () => this.renderer3d.resize());
    window.addEventListener('orientationchange', () => setTimeout(() => this.renderer3d.resize(), 120));
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyO') {
        const ao = this.renderer3d.post.toggleAOView();
        this._showStatus(ao ? 'VIEW: GTAO ONLY (B&W)' : 'VIEW: FINAL COMPOSITE');
      } else if (e.code === 'KeyL') {
        const raw = this.renderer3d.post.toggleRawLevel0();
        this._showStatus(raw ? 'VIEW: LEVEL 0 RAW' : 'VIEW: LEVEL 9 FINAL');
      } else if (e.code === 'KeyV') {
        this._cycleSeason();
      } else if (e.code === 'KeyT') {
        this._cycleTimeOfDay();
      }
    });

    document.getElementById('btn-play').addEventListener('click', () => this.startRace());
    document.getElementById('btn-dismiss-rotate')?.addEventListener('click', () => {
      document.getElementById('rotate-overlay')?.classList.add('dismissed');
    });
    document.getElementById('btn-highway')?.addEventListener('click', () => this.startHighway());
    document.getElementById('btn-restart').addEventListener('click', () => {
      if (this.mode === 'highway') this.startHighway();
      else this.startRace();
    });
    document.getElementById('btn-race-again').addEventListener('click', () => {
      if (this.mode === 'highway') this.startHighway();
      else this.startRace();
    });
    document.getElementById('btn-garage').addEventListener('click', () => this.openGarage(false));
    document.getElementById('btn-tracks').addEventListener('click', () => this.openTracks());
    document.getElementById('btn-garage-close').addEventListener('click', () => {
      sound.playClick();
      this.dom.garageOverlay.classList.add('hidden');
      if (this._garageReturn === 'finish') this.dom.finishOverlay.classList.remove('hidden');
      else this.dom.menuOverlay.classList.remove('hidden');
      this._syncUI();
    });
    document.getElementById('btn-tracks-close').addEventListener('click', () => {
      sound.playClick();
      this.dom.tracksOverlay.classList.add('hidden');
      this.dom.menuOverlay.classList.remove('hidden');
      this._syncUI();
    });
    document.getElementById('btn-pause').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-resume').addEventListener('click', () => this.togglePause());
    document.getElementById('btn-menu').addEventListener('click', () => this.goToMenu());
    document.getElementById('btn-finish-garage').addEventListener('click', () => this.openGarage(true));
    document.getElementById('btn-finish-menu').addEventListener('click', () => this.goToMenu());
    document.getElementById('btn-next-track').addEventListener('click', () => {
      const idx = TRACKS.findIndex((t) => t.id === this.save.selectedTrack);
      this.save.selectedTrack = TRACKS[(idx + 1) % TRACKS.length].id;
      cg.writeSave(this.save);
      this._loadTrack3D(this.save.selectedTrack);
      this.startRace();
    });

    this.dom.btnCam?.addEventListener('click', () => {
      sound.playClick();
      const mode = this.cameraCtrl.cycleMode();
      this._showStatus(`CAM: ${mode.label}`);
      this._syncUI();
    });

    this.dom.btnSeason?.addEventListener('click', () => {
      sound.playClick();
      this._cycleSeason();
    });

    this.dom.btnTime?.addEventListener('click', () => {
      sound.playClick();
      this._cycleTimeOfDay();
    });

    this.dom.btnQuality?.addEventListener('click', () => {
      sound.playClick();
      const q = this.renderer3d.cycleQuality();
      this._loadTrack3D(this.save.selectedTrack);
      this._showStatus(`QUALITY: ${q.label}`);
      this._syncUI();
    });

    this.dom.btnTouchToggle?.addEventListener('click', () => {
      sound.playClick();
      this.input.forceTouch = !this.input.forceTouch;
      this.dom.touchControls.classList.toggle('hidden', !this.input.forceTouch);
    });

    const toggleMute = () => {
      sound.unlock();
      sound.toggleMute();
      this._syncUI();
    };
    this.dom.btnMute.addEventListener('click', toggleMute);
    this.dom.menuMuteBtn.addEventListener('click', toggleMute);

    this.input.bindTouchButton(document.getElementById('touch-left-btn'), 'left');
    this.input.bindTouchButton(document.getElementById('touch-right-btn'), 'right');
    this.input.bindTouchButton(document.getElementById('touch-gas-btn'), 'gas');
    this.input.bindTouchButton(document.getElementById('touch-brake-btn'), 'brake');
    this.input.bindTouchButton(document.getElementById('touch-nitro-btn'), 'nitro');
  }

  _cycleSeason() {
    this.seasonIndex = (this.seasonIndex + 1) % SEASONS.length;
    this._loadTrack3D(this.save.selectedTrack);
    this._showStatus(`SEASON: ${SEASONS[this.seasonIndex].label}`);
    this._syncUI();
  }

  _cycleTimeOfDay() {
    this.timeIndex = (this.timeIndex + 1) % TIMES_OF_DAY.length;
    this._loadTrack3D(this.save.selectedTrack);
    this._showStatus(`TIME: ${TIMES_OF_DAY[this.timeIndex].label}`);
    this._syncUI();
  }
}
