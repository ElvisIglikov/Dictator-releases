(function () {
  'use strict';
  var TAU = Math.PI * 2;
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function clamp01(v) { return clamp(v, 0, 1); }
  function fin(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function roundAway(v) { return v < 0 ? -Math.round(-v) : Math.round(v); }
  function smooth01(t) { return t * t * (3 - 2 * t); }
  var G = {
    intensityMax: 3, thicknessMax: 100,
    speedDefault: 1, saturationDefault: 1, bendDefault: 0.5, waveHeightDefault: 1, softnessDefault: 1,
    sensitivity: 5.1,
    silence: 1.0,
    shuffleSpeed: 4.0,
    fireflies: 1.0
  };
  var BASE = { thickness: 13, width: 1, bend: 0.5, speed: 1, waveHeight: 1, softness: 1, saturation: 1, offset: 0,
               pulse: 1, intensity: 3, smoothing: 0.12 };
  var BASE_FORM = { thickness: 72, width: 1, bend: 0.8 };
  function knobs(over) {
    var k = {}, key;
    for (key in BASE) k[key] = BASE[key];
    for (key in over) k[key] = over[key];
    return k;
  }
  function merge(a, b) { var k = {}, key; for (key in a) k[key] = a[key]; for (key in b) k[key] = b[key]; return k; }
  var THEMES = [
    { id: 'planet', ru: 'Цветной туман', en: 'Colored fog', v: 13, hue0: 0.16, rate: 1 / 110,
      k: knobs({ thickness: 26, width: 0.45, bend: 0.8, speed: 2.05, waveHeight: 1, softness: 2, saturation: 1.6,
                 offset: 0, pulse: 1.35, intensity: 3, smoothing: 0.12 }) },
    { id: 'fireflies', ru: 'Светлячки в тумане', en: 'Fireflies in the mist', v: 4, hue0: 0.16, rate: 1 / 110,
      k: knobs(merge(BASE_FORM, { bend: 0, saturation: 1.2, softness: 1.6, speed: 0.8 })) },
    { id: 'brightFog', ru: 'Яркий туман', en: 'Bright fog', v: 14, hue0: 0.02, rate: 1 / 80,
      k: knobs(merge(BASE_FORM, { saturation: 1.4, softness: 2, speed: 0.6, waveHeight: 1.1 })) },
    { id: 'circle', ru: 'Плавный круг', en: 'Smooth circle', v: 1, hue0: 0.40, rate: 1 / 40,
      k: knobs(merge(BASE_FORM, { saturation: 1.3, softness: 1.8 })) },
    { id: 'rimWaves', ru: 'Волны по кромке', en: 'Waves along the edge', v: 3, hue0: 0.72, rate: 1 / 90,
      k: knobs(merge(BASE_FORM, { saturation: 1.25, softness: 1.6, waveHeight: 1.3 })) }
  ];
  function themeById(id) {
    for (var i = 0; i < THEMES.length; i++) if (THEMES[i].id === id) return THEMES[i];
    return THEMES[0];
  }
  var PROCESSING = { kind: 'comet', depth: 0.9, swell: 0.8, tempo: 1.0 };
  var LEVEL_KNEE = 0.7, LEVEL_CEIL = 1 - 1e-9;
  function clampSens(v) { return clamp(fin(v, G.sensitivity), 1, 6); }
  function clampSmoothing(v) { return clamp(fin(v, 0.12), 0.12, 0.40); }
  function clampPulse(v) { return clamp(fin(v, 1), 0, 1); }
  function clampPulseSetting(v) { return clamp(fin(v, 1), 0, 5); }
  function level(band, s) {
    if (!isFinite(band)) return 0;
    var x = Math.pow(Math.max(0, band), 0.7) * clampSens(s);
    if (x <= LEVEL_KNEE) return x;
    return 1 - (1 - LEVEL_KNEE) * Math.exp(-(x - LEVEL_KNEE) / (1 - LEVEL_KNEE));
  }
  function bandOf(lv, s) {
    if (!isFinite(lv) || lv <= 0) return 0;
    lv = Math.min(LEVEL_CEIL, lv);
    var x = lv <= LEVEL_KNEE ? lv : LEVEL_KNEE - (1 - LEVEL_KNEE) * Math.log((1 - lv) / (1 - LEVEL_KNEE));
    return Math.min(1, Math.pow(x / clampSens(s), 1 / 0.7));
  }
  function quiet() { return [0, 0, 0, 0, 0, 0, 0, 0, 0]; }
  function loudness(bands, s) { var m = 0; for (var i = 0; i < bands.length; i++) m = Math.max(m, level(bands[i], s)); return m; }
  function Envelope() {
    this.start = quiet(); this.target = quiet(); this.beganAt = 0;
    this.smoothing = 0.12; this.sensitivity = G.sensitivity; this.inner = null;
  }
  Envelope.ATTACK = 0.05;
  Envelope.prototype.light = function (i, t) {
    var s = this.sensitivity, release = clampSmoothing(this.smoothing), A = Envelope.ATTACK;
    var goal = level(this.target[i] || 0, s);
    var shown = level(this.start[i] || 0, s);
    var first = this.inner && isFinite(this.inner[i]) ? this.inner[i] : shown;
    var lead = goal >= first ? A : release;
    var follow = first >= shown ? A : release;
    var near = Math.exp(-t / lead), far = Math.exp(-t / follow);
    var carry = Math.abs(lead - follow) < 1e-9 ? t / lead * near : lead / (lead - follow) * (near - far);
    var next = goal + (first - goal) * near;
    return { shown: Math.min(LEVEL_CEIL, Math.max(0, goal + (shown - goal) * far + (first - goal) * carry)), inner: next };
  };
  Envelope.prototype.values = function (time) {
    var out = [], t = Math.max(0, time - this.beganAt);
    for (var i = 0; i < 9; i++) out.push(bandOf(this.light(i, t).shown, this.sensitivity));
    return out;
  };
  Envelope.prototype.retarget = function (bands, time, smoothing, sensitivity) {
    var elapsed = Math.max(0, time - this.beganAt), now = [], i;
    for (i = 0; i < 9; i++) now.push(this.light(i, elapsed));
    var was = this.sensitivity, next = sensitivity == null ? was : clampSens(sensitivity);
    this.start = now.map(function (n) { return bandOf(n.shown, was); });
    this.inner = now.map(function (n) { return level(bandOf(n.inner, was), next); });
    this.sensitivity = next;
    this.target = [];
    for (i = 0; i < 9; i++) { var b = bands[i]; this.target.push(isFinite(b) ? clamp01(b) : 0); }
    this.beganAt = time;
    this.smoothing = clampSmoothing(smoothing);
  };
  function SpectrumFloor() { this.levels = []; }
  SpectrumFloor.prototype.clean = function (bands) {
    if (this.levels.length !== bands.length) { this.levels = bands.map(function () { return 0; }); }
    var lv = this.levels, out = [];
    for (var i = 0; i < bands.length; i++) {
      var cut = Math.min(0.95, lv[i] * 1.5);
      out.push(Math.max(0, (bands[i] - cut) / (1 - cut)));
    }
    for (i = 0; i < bands.length; i++) lv[i] += (bands[i] - lv[i]) * (bands[i] > lv[i] ? 0.02 : 0.25);
    return out;
  };
  var EDGES = [80, 140, 240, 410, 700, 1200, 2050, 3500, 5800, 7600];
  var FFT_N = 1024;
  var fftRe = new Float64Array(FFT_N), fftIm = new Float64Array(FFT_N);
  function fft(re, im) {
    var n = re.length, i, j = 0, k, len, t;
    for (i = 1; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (len = 2; len <= n; len <<= 1) {
      var ang = -TAU / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        var cr = 1, ci = 0;
        for (k = 0; k < len / 2; k++) {
          var a = i + k, b = a + len / 2;
          var xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
  }
  function spectrumBands(samples) {
    var count = Math.min(samples.length, FFT_N), silence = quiet();
    if (count < 2) return silence;
    var start = samples.length - count, mean = 0, i;
    for (i = 0; i < FFT_N; i++) { fftRe[i] = 0; fftIm[i] = 0; }
    for (i = 0; i < count; i++) { fftRe[i] = samples[start + i]; mean += fftRe[i]; }
    mean /= count;
    var windowEnergy = 0, signalEnergy = 0;
    for (i = 0; i < count; i++) {
      var w = 0.5 - 0.5 * Math.cos(TAU * i / count);
      var s = (fftRe[i] - mean) * w;
      fftRe[i] = s; windowEnergy += w * w; signalEnergy += s * s;
    }
    if (!(signalEnergy > 0)) return silence;
    fft(fftRe, fftIm);
    var powerScale = 2 / (FFT_N * windowEnergy), out = [];
    for (var band = 0; band < 9; band++) {
      var first = Math.ceil(EDGES[band] * FFT_N / 16000), end = Math.ceil(EDGES[band + 1] * FFT_N / 16000), p = 0;
      for (var bin = first; bin < end; bin++) p += fftRe[bin] * fftRe[bin] + fftIm[bin] * fftIm[bin];
      out.push(Math.min(1, Math.sqrt(p * powerScale) * 48));
    }
    return out;
  }
  function voiceLight(voice, pulse, silence) {
    var depth = Math.sqrt(clampPulse(pulse));
    voice = isFinite(voice) ? clamp01(voice) : 0;
    return 1 - (1 - clamp01(silence)) * depth * (1 - voice);
  }
  function boostOpacity(I) { return Math.min(1, I); }
  function boostAmount(I) { return isFinite(I) ? Math.min(1, Math.max(0, (I - 1) / (G.intensityMax - 1))) : 0; }
  function boostAlpha(a, boost) {
    if (!(boost > 0)) return a;
    var layers = 1 + (G.intensityMax - 1) * Math.min(1, boost);
    return 1 - Math.pow(1 - clamp01(a), layers);
  }
  var BOOST_REACH = 0.35, BOOST_CORE = 0.45;
  function FlashGuard(step) { this.step = step == null ? 0.1 : step; this.value = null; this.extreme = 0;
    this.rising = null; this.jumps = []; this.latest = null; }
  FlashGuard.prototype.filter = function (target, time, dim) {
    if (!isFinite(target)) return this.value == null ? 0 : this.value;
    if (this.value == null) { this.value = target; this.extreme = target; this.latest = time; return target; }
    if (this.latest != null && time < this.latest) {
      if (this.latest - time > 1) this.jumps = []; else time = this.latest;
    }
    this.latest = time;
    this.jumps = this.jumps.filter(function (j) { return time - j < 1; });
    var up = target > this.extreme;
    if (this.rising === up) {
      this.extreme = up ? Math.max(this.extreme, target) : Math.min(this.extreme, target);
      this.value = target;
    } else if (Math.abs(target - this.extreme) < this.step) {
      this.value = target;
    } else if (this.jumps.length < 2 * (dim ? 1 : 3)) {
      this.jumps.push(time); this.rising = up; this.extreme = target; this.value = target;
    } else {
      this.value = this.extreme + (up ? 1 : -1) * this.step * 0.99;
    }
    return this.value;
  };
  var BREATH_PERIOD = 2.4, BREATH_DEPTH = 0.3, BREATH_SWELL = 0.2;
  function breath(t) { return 0.5 - 0.5 * Math.cos(TAU * (t / BREATH_PERIOD + 0.25)); }
  var Proc = {
    period: function (s) { return 1.6 / Math.max(0.05, s.tempo); },
    comet: function (turns) { return { at: 0.5 - 0.38 * Math.cos(Math.PI * turns), run: Math.sin(Math.PI * turns) }; },
    spark: function (band, turns) {
      var rate = (6 + (band * 5) % 9) / 12, phase = ((band * 7) % 9) / 9;
      return Math.pow(0.5 + 0.5 * Math.sin(TAU * (rate * turns + phase)), 6);
    },
    frac: function (v) { return v - Math.floor(v); },
    shader: function (s, turns) {
      var comet = s.kind === 'comet' ? 1 + Proc.frac(turns / 2) : 0;
      var sparks = s.kind === 'sparks' ? 1 + 12 * Proc.frac(turns / 12) : 0;
      var strength = s.kind === 'comet' || s.kind === 'sparks' ? 0.5 + 1.25 * s.swell : 0;
      return [0, comet, sparks, strength];
    },
    beat: function (turns) { return 0.5 - 0.5 * Math.cos(TAU * (turns + 0.25)); },
    light: function (s, think, turns) { return s.kind !== 'classic' ? 1 : 1 - s.depth * clamp01(think) * (1 - Proc.beat(turns)); },
    swell: function (s, think, turns) { return s.kind !== 'classic' ? 1 : 1 + 1.2 * s.swell * clamp01(think) * (2 * Proc.beat(turns) - 1); },
    bands: function (bands, s, think, turns, steady) {
      think = clamp01(think);
      if (!(think > 0)) return bands;
      var last = Math.max(1, bands.length - 1), head = Proc.comet(turns), WATER = 0.36;
      return bands.map(function (band, i) {
        var lv;
        if (s.kind === 'comet' && !steady) {
          var away = i / last - head.at;
          var width = away * head.run < 0 ? 0.11 + 0.1 * Math.abs(head.run) : 0.11;
          lv = WATER * (0.6 + (0.4 + 2 * s.swell) * Math.exp(-0.5 * (away / width) * (away / width)));
        } else if (s.kind === 'sparks' && !steady) {
          lv = WATER * (0.7 + (0.3 + 2.5 * s.swell) * Proc.spark(i, turns));
        } else lv = WATER;
        return Math.max(band, think * lv);
      });
    }
  };
  function ShimmerRandom(state) { this.state = state >>> 0; }
  ShimmerRandom.prototype.next = function () {
    this.state = (this.state + 0x6D2B79F5) >>> 0;
    var s = this.state;
    var t = Math.imul(s ^ (s >>> 15), 1 | s) >>> 0;
    t = ((t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  var ASPECT = 1.6, FEED_TIMEOUT = 0.3, FLY_COUNT = 12, THINK_RISE = 0.5, SHUFFLE_LEG = 12.0;
  var stopCache = {};
  function shuffleStop(index) {
    if (stopCache[index] !== undefined) return stopCache[index];
    var M = (BigInt(1) << BigInt(64)) - BigInt(1);
    var mix = (BigInt.asUintN(64, BigInt(index)) + BigInt('0x9E3779B97F4A7C15')) & M;
    mix = ((mix ^ (mix >> BigInt(30))) * BigInt('0xBF58476D1CE4E5B9')) & M;
    mix = ((mix ^ (mix >> BigInt(27))) * BigInt('0x94D049BB133111EB')) & M;
    mix ^= mix >> BigInt(31);
    var chance = Number(mix >> BigInt(11)) / Math.pow(2, 53);
    var stop = 0.62 + index * 0.618034 + 0.12 * chance;
    return (stopCache[index] = stop - Math.floor(stop));
  }
  function shuffleHueAt(clock) {
    var leg = clock / SHUFFLE_LEG, index = Math.floor(leg), part = leg - index;
    var from = shuffleStop(index), to = shuffleStop(index + 1);
    var turn = to - from;
    turn -= roundAway(turn);
    var hue = from + turn * smooth01(part);
    return hue - Math.floor(hue);
  }
  function randomShuffleStart() { return Math.floor(Math.random() * 4096) * SHUFFLE_LEG; }
  function role(index, share) {
    share = clamp(fin(share, 1), 0, 2);
    var count = roundAway(FLY_COUNT * share), base = Math.min(2 * FLY_COUNT, count);
    var extra = Math.min(2 * FLY_COUNT - base, count);
    return index < base ? 'base' : index < base + extra ? 'extra' : 'off';
  }
  function Motion() {
    this.time = 0; this.flow = 0; this.speed = 1; this.speedVelocity = 0;
    this.level = 0; this.onset = 0; this.peak = 0; this.peakGoal = 0; this.slow = 0; this.cooldown = 0;
    this.last = null; this.restedAt = null; this.fedLoudness = 0; this.fedAt = -Infinity;
    this.bands = quiet();
    this.bandWave = new Array(32).fill(0); this.bandVelocity = new Array(32).fill(0);
    this.flies = []; this.random = new ShimmerRandom(164);
    this.think = 0; this.stage = 'rest'; this.stageTime = 0; this.thinkClock = 0;
    this.pulseTurns = 0; this.pulseSeen = 0;
    this.pushClock = 0; this.pushSpot = 0; this.pushSign = 1;
    this.fireflyShare = 1;
    this.shuffleSpeed = G.shuffleSpeed; this.shuffleShift = randomShuffleStart();
    this.levelGuard = new FlashGuard(0.2); this.peakGuard = new FlashGuard(0.3);
    var r = this.random;
    for (var i = 0; i < 2 * FLY_COUNT; i++) {
      var f = { x: (0.1 + 0.8 * r.next()) * ASPECT, y: 1 - 0.04 - 0.12 * r.next(), vx: 0, vy: 0 };
      f.phase = r.next() * TAU; f.blink = 1.2 + 2.2 * r.next();
      f.wander1 = r.next() * 9; f.wander2 = r.next() * 9; f.heading = r.next() * TAU;
      f.hueShift = r.next() * 0.14; f.lift = 0.03 + 0.13 * r.next();
      f.shown = 0; f.on = false; f.launchAt = null; f.fadeAt = null;
      f.loopSpeed = (1.7 + 1.1 * r.next()) * (r.next() < 0.5 ? -1 : 1);
      f.loopRadius = 0.04 + 0.04 * r.next();
      f.loopAngle = r.next() * TAU;
      f.loopDrift = r.next() < 0.5 ? -1 : 1;
      f.loopCenter = 0.8;
      this.flies.push(f);
    }
  }
  Motion.prototype.thinking = function () { var t = this.think; return t * t * (3 - 2 * t); };
  Motion.prototype.rest = function () {
    this.stage = 'rest'; this.stageTime = 0; this.think = 0; this.thinkClock = 0; this.pulseTurns = 0; this.pulseSeen = 0;
    this.restedAt = this.last != null ? this.last : this.restedAt;
    this.last = null;
    if (this.restedAt == null) { this.time = 0; this.flow = 0; this.shuffleShift = randomShuffleStart(); }
    this.speed = 1; this.speedVelocity = 0; this.pushClock = 0;
    for (var i = 0; i < 32; i++) { this.bandWave[i] = 0; this.bandVelocity[i] = 0; }
    this.flies.forEach(function (f) { f.on = false; f.shown = 0; f.launchAt = null; f.fadeAt = null; });
  };
  Motion.prototype.shuffleHue = function (speed) {
    if (speed !== this.shuffleSpeed) { this.shuffleShift += this.time * (this.shuffleSpeed - speed); this.shuffleSpeed = speed; }
    return shuffleHueAt(this.time * speed + this.shuffleShift);
  };
  Motion.prototype.enter = function (next) {
    if (next === this.stage) return;
    this.stage = next; this.stageTime = 0;
    if (next === 'thinking') { this.thinkClock = 0; this.pulseTurns = 0; this.pulseSeen = 0; }
    var order = 0, r = this.random;
    for (var i = 0; i < this.flies.length; i++) {
      var f = this.flies[i], ro = role(i, this.fireflyShare);
      if (next === 'recording' && ro !== 'base') { f.launchAt = null; f.fadeAt = r.next() * 0.5; }
      else if (next === 'recording') {
        f.fadeAt = null;
        if (!f.on && f.launchAt == null) { f.launchAt = 0.25 + order * 0.085 + r.next() * 0.2; order++; }
      } else if (next === 'thinking' && ro === 'off') {
        f.launchAt = null; if (f.on) f.fadeAt = r.next() * 0.5; f.loopCenter = f.x;
      } else if (next === 'thinking') {
        f.fadeAt = null;
        if (!f.on && f.launchAt == null) { f.launchAt = 0.05 + order * 0.055 + r.next() * 0.15; order++; }
        f.loopCenter = f.x;
      } else { f.launchAt = null; f.fadeAt = next === 'ending' ? r.next() * 0.9 : 0; }
    }
  };
  Motion.prototype.setFireflies = function (share) {
    share = clamp(fin(share, 1), 0, 2);
    if (share === this.fireflyShare) return;
    this.fireflyShare = share;
    if (this.stage !== 'recording' && this.stage !== 'thinking') return;
    for (var i = 0; i < this.flies.length; i++) {
      var ro = role(i, share), wanted = this.stage === 'thinking' ? ro !== 'off' : ro === 'base', f = this.flies[i];
      if (wanted) {
        f.fadeAt = null;
        if (!f.on && f.launchAt == null) {
          if (f.shown > 0) f.on = true; else f.launchAt = this.stageTime + 0.05 + this.random.next() * 0.4;
        }
      } else { f.launchAt = null; if (f.on && f.fadeAt == null) f.fadeAt = this.stageTime + this.random.next() * 0.4; }
    }
  };
  Motion.prototype.feed = function (bands, loud, time) {
    this.bands = bands.map(function (b) { return isFinite(b) ? clamp01(b) : 0; });
    this.fedLoudness = isFinite(loud) ? clamp01(loud) : 0;
    this.fedAt = time;
  };
  Motion.prototype.advance = function (now, pace, calm) {
    if (this.last == null || now < this.last) {
      if (this.last == null && this.restedAt != null) {
        if (now - this.restedAt >= 0.5) { this.time = 0; this.flow = 0; this.shuffleShift = randomShuffleStart(); }
        this.restedAt = null;
      }
      if (this.last == null || this.last - now >= 0.1) this.last = now;
      return;
    }
    var dt = Math.min(0.05, now - this.last);
    if (!(dt > 0)) return;
    this.last = now;
    this.step(dt, now - this.fedAt < FEED_TIMEOUT ? this.fedLoudness : 0, pace, calm);
  };
  Motion.prototype.pulse = function (period) {
    this.pulseTurns += Math.max(0, this.thinkClock - this.pulseSeen) / Math.max(0.05, period);
    this.pulseSeen = this.thinkClock;
    return this.pulseTurns;
  };
  Motion.prototype.step = function (dt, loud, pace, calm) {
    var paced = dt * pace;
    this.time += paced; this.stageTime += paced; this.thinkClock += dt;
    this.think = this.stage === 'thinking' ? Math.min(1, this.think + dt / THINK_RISE)
      : Math.max(0, this.think - dt / (this.stage === 'ending' ? 0.9 : THINK_RISE));
    this.level += (loud - this.level) * (1 - Math.exp(-dt / (loud > this.level ? 0.06 : 0.3)));
    this.slow += (loud - this.slow) * (1 - Math.exp(-dt / 0.3));
    this.cooldown -= dt;
    this.onset = 0;
    if (!calm && loud - this.slow > 0.14 && loud > 0.4 && this.cooldown <= 0) { this.onset = loud; this.cooldown = 0.13; }
    var accel = 14 * ((1 + 1.5 * this.level + 1.2 * this.thinking()) - this.speed) - 5 * this.speedVelocity;
    this.speedVelocity += accel * dt;
    this.speed += this.speedVelocity * dt;
    this.flow += this.speed * paced;
    this.peakGoal = Math.max(this.peakGoal * Math.exp(-dt / 0.35), this.onset);
    this.peak += (this.peakGoal - this.peak) * (1 - Math.exp(-dt / 0.06));
    this.stepWaves(paced, calm);
    this.stepFlies(paced);
  };
  Motion.prototype.loudestBand = function () {
    var b = this.bands, best = 0;
    for (var i = 1; i < b.length; i++) if (b[best] < b[i]) best = i;
    return best;
  };
  Motion.prototype.stepWaves = function (dt, calm) {
    if (this.onset > 0.42) {
      pulseWave(this.bandWave, (0.08 + this.loudestBand() * 0.105) * 31,
        (0.5 + 0.6 * this.onset) * (this.random.next() < 0.5 ? -1 : 1));
    }
    this.pushClock += dt;
    var th = this.thinking();
    if (!calm && th > 0.2 && this.pushClock > 0.6) {
      this.pushClock = 0;
      this.pushSpot = (this.pushSpot + 0.085) % 1;
      this.pushSign = -this.pushSign;
      pulseWave(this.bandWave, (0.1 + 0.8 * ((this.pushSpot * 2.3) % 1)) * 31, 0.45 * th * this.pushSign);
    }
    waveStep(this.bandWave, this.bandVelocity, 0.5, dt);
  };
  function pulseWave(y, center, amplitude) {
    for (var i = 0; i < y.length; i++) { var d = i - center; y[i] += amplitude * Math.exp(-d * d / 9.7); }
  }
  function waveStep(y, v, speed, dt) {
    var n = y.length, steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps, k = Math.pow(speed * n, 2), s, i;
    for (s = 0; s < steps; s++) {
      for (i = 0; i < n; i++) {
        var a = y[i > 0 ? i - 1 : 1], b = y[i < n - 1 ? i + 1 : n - 2];
        v[i] += (k * (a + b - 2 * y[i]) - 1.1 * v[i] - 0.4 * y[i]) * h;
      }
      for (i = 0; i < n; i++) y[i] += v[i] * h;
    }
  }
  Motion.prototype.stepFlies = function (dt) {
    var drag = Math.exp(-1.8 * dt), p = this.thinking(), roam = 0.5 * (1 + 0.6 * this.level), r = this.random;
    for (var i = 0; i < this.flies.length; i++) {
      var f = this.flies[i];
      if (f.launchAt != null && this.stageTime >= f.launchAt) {
        f.launchAt = null; f.on = true;
        f.x = (0.1 + 0.8 * r.next()) * ASPECT; f.y = 1 - 0.004;
        f.vx = (r.next() - 0.5) * 0.12; f.vy = -(0.28 + 0.22 * r.next());
        f.loopCenter = f.x;
      }
      if (f.fadeAt != null && this.stageTime >= f.fadeAt && f.on) { f.on = false; f.fadeAt = null; }
      f.shown = f.on ? Math.min(1, f.shown + dt / 0.9) : Math.max(0, f.shown - dt / 0.75);
      var angle = f.heading + 1.9 * Math.sin(this.time * 0.37 + f.wander1) + 1.2 * Math.sin(this.time * 0.83 + f.wander2);
      var ax = roam * Math.cos(angle), ay = roam * Math.sin(angle);
      ay += 7 * (1 - f.lift - 0.05 * this.level - f.y);
      f.loopAngle += f.loopSpeed * dt * (0.5 + 0.5 * p);
      if (p > 0.001) {
        f.loopCenter += f.loopDrift * 0.07 * dt * p;
        if (f.loopCenter < 0.25) f.loopDrift = 1; else if (f.loopCenter > ASPECT - 0.25) f.loopDrift = -1;
      }
      var radius = f.loopRadius * (1 + 0.25 * Math.sin(this.time * 0.9 + f.wander1));
      var gx = f.loopCenter + radius * Math.cos(f.loopAngle);
      var gy = 1 - f.lift - 0.015 + radius * 0.6 * Math.sin(f.loopAngle);
      ax = ax * (1 - p) + (18 * (gx - f.x) + 0.2 * Math.cos(angle)) * p;
      ay = ay * (1 - p) + (18 * (gy - f.y) + 0.2 * Math.sin(angle)) * p;
      if (f.x < 0.12) ax += 20 * (0.12 - f.x);
      if (f.x > ASPECT - 0.12) ax -= 20 * (f.x - ASPECT + 0.12);
      f.vx = (f.vx + ax * dt) * drag;
      f.vy = (f.vy + ay * dt) * drag;
      f.x += f.vx * dt; f.y += f.vy * dt;
    }
  };
  Motion.prototype.brightness = function (phase, blink, index) {
    var flicker = 0.5 + 0.5 * Math.sin(phase + this.time * blink);
    return Math.min(1.2, (0.3 + 0.7 * this.level) * (0.35 + 0.65 * flicker * flicker)
      + 0.22 * this.thinking() + (index % 3 === 0 ? 0.5 * this.peak : 0));
  };
  function Pace() { this.speed = 1; this.offset = 0; }
  Pace.prototype.at = function (time, speed) {
    speed = clamp(fin(speed, 1), 0.25, 3);
    if (speed !== this.speed) { this.offset += time * (this.speed - speed); this.speed = speed; }
    return time * this.speed + this.offset;
  };
  function hump(bend) { return 1 + 1.2 * Math.max(0, clamp01(fin(bend, 0.5)) - 0.5); }
  function flatness(bend) { var t = clamp01(bend / 0.2); return 1 - smooth01(t); }
  function look(k) {
    var pulse = clampPulseSetting(k.pulse);
    return {
      thickness: clamp(k.thickness, 6, 100), width: clamp(k.width, 0.25, 1), bend: clamp(k.bend, 0, 0.8),
      speed: clamp(k.speed, 0.25, 3), saturation: clamp(k.saturation, 0.25, 1.6), softness: clamp(k.softness, 0.5, 2),
      offset: clamp(k.offset, -1, 1), intensity: clamp(k.intensity, 0, 3), pulse: pulse,
      smoothing: clampSmoothing(k.smoothing), waveHeight: clamp(k.waveHeight, 0, 2) * Math.max(1, pulse)
    };
  }
  function geometry(a, W, room) {
    var over = clamp01((a.thickness - 60) / (G.thicknessMax - 60));
    var scale = Math.max(0, Math.min(room * (0.45 + 0.3 * over) / 126, a.thickness / 18));
    var reach = 1 + BOOST_REACH * boostAmount(a.intensity);
    var ceiling = Math.max(1, Math.min(a.waveHeight * hump(a.bend), (room / scale - 30) / (104 * reach)));
    var strip = Math.min(room, Math.ceil((104 * reach * ceiling + 30) * scale));
    var band = a.width < 1 ? W * a.width : W;
    var left = a.width < 1 ? (W - band) / 2 * (1 + clamp(a.offset, -1, 1)) : 0;
    var want = Math.max(1, a.waveHeight * hump(a.bend));
    var squeeze = Math.min(1, Math.max(1, ceiling) / want);
    return { scale: scale, ceiling: ceiling, strip: strip, left: left, width: band, squeeze: squeeze, reach: reach };
  }
  function oklab(L, a, b) {
    var l1 = L + 0.3963377774 * a + 0.2158037573 * b, m1 = L - 0.1055613458 * a - 0.0638541728 * b,
        s1 = L - 0.0894841775 * a - 1.2914855480 * b;
    function rgb(l, m, s) {
      return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
              -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
              -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
    }
    return [rgb(l1 * l1 * l1, m1 * m1 * m1, s1 * s1 * s1), rgb(3 * l1 * l1, 3 * m1 * m1, 3 * s1 * s1)];
  }
  function oklchSRGB(lightness, chroma, hue) {
    var frac = hue - Math.floor(hue), lift = (frac - 0.3) / 0.09;
    var l0 = lightness + 0.1 * Math.exp(-lift * lift);
    var a = chroma * Math.cos(TAU * hue), b = chroma * Math.sin(TAU * hue);
    var r = oklab(l0, a, b), c = r[0], slope = r[1], lowest = l0 - 0.3;
    for (var n = 0; n < 3; n++) {
      var high = Math.max(c[0], c[1], c[2]);
      if (!(high > 1 && l0 > lowest)) break;
      var k = high === c[0] ? slope[0] : high === c[1] ? slope[1] : slope[2];
      l0 = Math.max(lowest, l0 - (high - 1) / Math.max(k, 0.5));
      r = oklab(l0, a, b); c = r[0]; slope = r[1];
    }
    var gray = clamp01(l0 * l0 * l0), low = Math.min(c[0], c[1], c[2]);
    if (low < 0) c = c.map(function (x) { return gray + (x - gray) * (gray / (gray - low)); });
    var hi = Math.max(c[0], c[1], c[2]);
    if (hi > 1) c = c.map(function (x) { return gray + (x - gray) * ((1 - gray) / Math.max(hi - gray, 1e-4)); });
    return c.map(function (x) { x = clamp01(x); return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; });
  }
  function bezier(x1, y1, x2, y2) {
    return function (x) {
      if (x <= 0) return 0; if (x >= 1) return 1;
      var t = x;
      for (var i = 0; i < 8; i++) {
        var cx = 3 * x1 * t * (1 - t) * (1 - t) + 3 * x2 * t * t * (1 - t) + t * t * t - x;
        var d = 3 * (1 - t) * (1 - t) * x1 + 6 * (1 - t) * t * (x2 - x1) + 3 * t * t * (1 - x2);
        if (Math.abs(d) < 1e-6) break;
        t = clamp01(t - cx / d);
      }
      return 3 * y1 * t * (1 - t) * (1 - t) + 3 * y2 * t * t * (1 - t) + t * t * t;
    };
  }
  var easeOut = bezier(0, 0, 0.58, 1), easeInOut = bezier(0.42, 0, 0.58, 1);
  var VERT = 'attribute vec2 aPos; void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }';
  var FRAG = [
    'precision highp float;',
    'uniform vec4 uGeo;    // ширина полосы pt, высота полосы pt, пикселей на pt, вид (0 — вода)',
    'uniform vec4 uClock;  // T, F, H, LV',
    'uniform vec4 uLook;   // свет, PK, тема, светлячков',
    'uniform vec4 uWater;  // scale, reach, depth, breath',
    'uniform vec4 uLayers; // три слоя воды, ядро',
    'uniform vec4 uScene;  // pt на единицу сцены, угол, «думаю» PR, радиус светлячка',
    'uniform vec4 uMisc;   // w — свет светлячков (extra)',
    'uniform float uB[9];  // девять полос голоса',
    'uniform vec4 uKnob;   // B[2].yzw шейдера: изгиб, насыщенность, мягкость',
    'uniform vec4 uP[24];  // светлячки',
    'uniform float uWB[32];// волны по кромке',
    'uniform vec4 uOwn;    // дрейф тумана xy, семя экрана, прямота изгиба',
    'uniform vec4 uBeat;   // светомузыка — на сайте нули',
    'uniform vec4 uTint;   // подкраска: вкл, оттенок; своя крутилка; вся кромка',
    'uniform vec4 uThink;  // обработка: -, 1+фаза кометы, 1+часы искр, сила',
    'uniform vec4 uView;   // слева от полосы pt, высота холста px, высота холста pt, прозрачность панели',
    'uniform vec4 uBloomA; // волна входа: яркость, центр x pt, радиус x pt, радиус y pt',
    'uniform vec4 uBloomB; // центр y pt (сверху), доля края, левый край полосы pt, ширина полосы pt',
    'uniform vec4 uBloomC; // цвет sRGB, мягкость',
    'const float TAU = 6.2831853;',
    'const float PI = 3.14159265;',
    'float sq(float x) { return x * x; }',
    'vec3 m289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }',
    'vec2 m289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }',
    'vec3 perm(vec3 x) { return m289(((x * 34.0) + 1.0) * x); }',
    'float snoise(vec2 v) {',
    '  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);',
    '  vec2 i = floor(v + dot(v, C.yy));',
    '  vec2 x0 = v - i + dot(i, C.xx);',
    '  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);',
    '  vec4 x12 = x0.xyxy + C.xxzz;',
    '  x12.xy -= i1;',
    '  i = m289(i);',
    '  vec3 p = perm(perm(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));',
    '  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);',
    '  m = m * m; m = m * m;',
    '  vec3 x = 2.0 * fract(p * C.www) - 1.0;',
    '  vec3 h = abs(x) - 0.5;',
    '  vec3 ox = floor(x + 0.5);',
    '  vec3 a0 = x - ox;',
    '  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);',
    '  vec3 g;',
    '  g.x = a0.x * x0.x + h.x * x0.y;',
    '  g.yz = a0.yz * x12.xz + h.yz * x12.yw;',
    '  return 130.0 * dot(m, g);',
    '}',
    'vec2 turn(vec2 p) { return vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y); }',
    'float fbm(vec2 p) {',
    '  float f = 0.0, a = 0.5;',
    '  for (int i = 0; i < 4; i++) { f += a * snoise(p); p = turn(p); a *= 0.5; }',
    '  return 0.5 + 0.5 * f / 0.9375;',
    '}',
    'float fbm2(vec2 p) { return 0.5 + 0.5 * (0.667 * snoise(p) + 0.333 * snoise(turn(p))); }',
    'vec3 oklin(float L, float a, float b, out vec3 slope) {',
    '  float l_ = L + 0.3963377774 * a + 0.2158037573 * b;',
    '  float m_ = L - 0.1055613458 * a - 0.0638541728 * b;',
    '  float s_ = L - 0.0894841775 * a - 1.2914855480 * b;',
    '  vec3 d = 3.0 * vec3(l_ * l_, m_ * m_, s_ * s_);',
    '  slope = vec3(4.0767416621 * d.x - 3.3077115913 * d.y + 0.2309699292 * d.z,',
    '               -1.2684380046 * d.x + 2.6097574011 * d.y - 0.3413193965 * d.z,',
    '               -0.0041960863 * d.x - 0.7034186147 * d.y + 1.7076147010 * d.z);',
    '  float l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;',
    '  return vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,',
    '              -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,',
    '              -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);',
    '}',
    'vec3 lch(float L, float C, float h) {',
    '  L += 0.1 * exp(-sq((fract(h) - 0.3) / 0.09));',
    '  float a = C * cos(TAU * h), b = C * sin(TAU * h);',
    '  vec3 slope;',
    '  vec3 c = oklin(L, a, b, slope);',
    '  float floorL = L - 0.3;',
    '  for (int i = 0; i < 3; i++) {',
    '    float hi = max(max(c.r, c.g), c.b);',
    '    if (hi <= 1.0 || L <= floorL) break;',
    '    float k = hi == c.r ? slope.r : hi == c.g ? slope.g : slope.b;',
    '    L = max(floorL, L - (hi - 1.0) / max(k, 0.5));',
    '    c = oklin(L, a, b, slope);',
    '  }',
    '  float g = clamp(L * L * L, 0.0, 1.0);',
    '  float lo = min(min(c.r, c.g), c.b);',
    '  if (lo < 0.0) c = mix(vec3(g), c, g / (g - lo));',
    '  float hi2 = max(max(c.r, c.g), c.b);',
    '  if (hi2 > 1.0) c = mix(vec3(g), c, (1.0 - g) / max(hi2 - g, 1e-4));',
    '  return clamp(c, 0.0, 1.0);',
    '}',
    'float kBend() { return uKnob.y; }',
    'float kSoft() { return max(uKnob.w, 0.01); }',
    'float kFlat() { return uOwn.w; }',
    'float kWhole() { return step(0.5, uTint.w); }',
    'float kFloor() { return max(0.0, uTint.w - 1.0); }',
    'float calm(float s) { return mix(1.0, smoothstep(0.0, 0.12, min(s, 1.0 - s)), kFlat()); }',
    'vec3 lchU(float L, float C, float h) {',
    '  if (uTint.x > 0.5) {',
    '    float tn = TAU * (h - uClock.z);',
    '    h = uTint.y + 0.19 * (sin(tn) + 0.25 * (1.0 - cos(tn)));',
    '  }',
    '  return lch(L, C * uKnob.z, h);',
    '}',
    'vec3 srgb(vec3 c) {',
    '  c = clamp(c, 0.0, 1.0);',
    '  return mix(12.92 * c, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));',
    '}',
    'vec4 pm(vec4 c) { float a = clamp(c.a, 0.0, 1.0); return vec4(srgb(c.rgb) * a, a); }',
    'float wB(float s) {',
    '  float x = clamp(s, 0.0, 1.0) * 31.0; float fi = min(floor(x), 30.0); float a = 0.0, b = 0.0;',
    '  for (int i = 0; i < 32; i++) { float f = float(i); if (f == fi) a = uWB[i]; if (f == fi + 1.0) b = uWB[i]; }',
    '  return mix(a, b, x - fi);',
    '}',
    'float rumbleRing(float x) {',
    '  if (uBeat.w < 0.002) return 0.0;',
    '  float d = abs(x - 0.5) - uBeat.z;',
    '  return uBeat.w * exp(-sq(d / (0.045 + 0.08 * uBeat.z)));',
    '}',
    'float waterH(float x) {',
    '  float tot = 0.0, wt = 0.0, mean = 0.0;',
    '  for (int i = 0; i < 9; i++) {',
    '    float d = (x - (0.08 + float(i) * 0.105)) / 0.096;',
    '    float f = exp(-0.5 * d * d);',
    '    tot += uB[i] * f; wt += f; mean += uB[i] / 9.0;',
    '  }',
    '  float voice = mix(mean, tot / max(1.0, wt), calm(x));',
    '  float s = max(0.0, sin(PI * x)), b = clamp(kBend(), 0.0, 1.0);',
    '  float edge = pow(s, 0.62);',
    '  float fl = kFloor();',
    '  if (b < 0.5) edge = edge + (1.0 - edge) * max(1.0 - 2.0 * b, fl);',
    '  else if (b > 0.5) edge = pow(s, 0.62 * (1.0 + 3.0 * (b - 0.5))) * (1.0 + 1.2 * (b - 0.5)) + fl * (1.0 - edge);',
    '  else edge = edge + fl * (1.0 - edge);',
    '  float v = floor(uLook.z + 0.5);',
    '  float inhale = 1.0 + uBeat.y * ((v == 1.0 || v == 2.0) ? 0.16 : 0.05);',
    '  return edge * ((8.0 * uWater.w + 30.4 * uWater.z * voice) * inhale + 26.0 * uWater.z * rumbleRing(x));',
    '}',
    'float grad4(float t) {',
    '  t = clamp(t, 0.0, 1.0);',
    '  if (t < 0.24) return mix(1.0, 0.7, t / 0.24);',
    '  if (t < 0.76) return mix(0.7, 0.12, (t - 0.24) / 0.52);',
    '  return mix(0.12, 0.0, (t - 0.76) / 0.24);',
    '}',
    'float gradCore(float t) {',
    '  t = clamp(t, 0.0, 1.0);',
    '  if (t < 0.3) return mix(1.0, 0.5, t / 0.3);',
    '  return mix(0.5, 0.0, (t - 0.3) / 0.7);',
    '}',
    'float edgeFade(float x) {',
    '  float w = 0.08 * kSoft() * (1.0 - kFlat()) * (1.0 - kWhole());',
    '  if (w < 1e-4) return 1.0;',
    '  return clamp(x / w, 0.0, 1.0) * clamp((1.0 - x) / w, 0.0, 1.0);',
    '}',
    'float bandMask(float x, float vb, float h) {',
    '  float scale = uWater.x, reach = uWater.y;',
    '  float g = grad4(vb / (104.0 * scale * reach));',
    '  float keep = 1.0;',
    '  vec3 lift = vec3(1.75, 1.25, 0.8);',
    '  vec3 blur = vec3(17.0, 10.0, 6.0);',
    '  for (int l = 0; l < 3; l++) {',
    '    float lf = l == 0 ? lift.x : l == 1 ? lift.y : lift.z;',
    '    float bl = l == 0 ? blur.x : l == 1 ? blur.y : blur.z;',
    '    float la = l == 0 ? uLayers.x : l == 1 ? uLayers.y : uLayers.z;',
    '    float sf = (h * lf * reach - 4.0) * scale;',
    '    float bw = bl * scale * 1.1 * kSoft();',
    '    keep *= 1.0 - la * g * (1.0 - smoothstep(sf - bw, sf + bw, vb));',
    '  }',
    '  return (1.0 - keep) * edgeFade(x);',
    '}',
    'float procGlow(float s) {',
    '  float g = 0.0;',
    '  if (uThink.y >= 1.0) {',
    '    float a = TAU * (uThink.y - 1.0), head = 0.5 - 0.38 * cos(a), run = sin(a), d = s - head;',
    '    float wid = d * run < 0.0 ? 0.06 + 0.08 * abs(run) : 0.05;',
    '    g = exp(-0.5 * sq(d / wid));',
    '  } else if (uThink.z >= 1.0) {',
    '    float t = uThink.z - 1.0;',
    '    float i0 = clamp(floor(s * 8.0), 0.0, 7.0);',
    '    for (int k = 0; k < 9; k++) {',
    '      float fi = float(k);',
    '      if (fi < i0 - 1.0 || fi > i0 + 2.0) continue;',
    '      float rate = (6.0 + mod(fi * 5.0, 9.0)) / 12.0, phase = mod(fi * 7.0, 9.0) / 9.0;',
    '      float flare = pow(0.5 + 0.5 * sin(TAU * (rate * t + phase)), 6.0);',
    '      g = max(g, flare * exp(-0.5 * sq((s - fi / 8.0) / 0.05)));',
    '    }',
    '  } else {',
    '    return 0.0;',
    '  }',
    '  return g * uThink.w * uScene.z;',
    '}',
    'vec4 fxCircle(float s, float m) {',
    '  float F = uClock.y, H = uClock.z, PR = uScene.z;',
    '  float hue = H + s * 0.55 - F * 0.07 + 0.05 * uBeat.x;',
    '  float wv = mix(0.5, 0.5 + 0.5 * sin(TAU * s * 1.1 - uClock.x * 1.8), calm(s));',
    '  float L = 0.79 + 0.025 * sin(F * 0.9 + s * 12.566) + PR * 0.06 * wv + 0.025 * uBeat.y;',
    '  vec3 col = lchU(L, 0.15 + 0.02 * PR, hue);',
    '  return vec4(sqrt(col * col + 0.0004), m * (1.0 + PR * (0.08 + 0.32 * wv)));',
    '}',
    'vec4 fxWaves(float s, float m) {',
    '  float F = uClock.y, H = uClock.z;',
    '  float k = clamp(wB(uOwn.z >= 0.5 ? 1.0 - s : s) * 1.4, -1.0, 1.0) * calm(s);',
    '  float st = sin(TAU * (s * 1.2 - F * 0.025 + uOwn.z)) + 0.9 * k * (1.0 + 0.5 * uBeat.x);',
    '  float t = smoothstep(-0.3, 0.3, st);',
    '  float hue = H + 0.5 * t, PR = uScene.z;',
    '  vec3 col = lchU(0.74 + 0.16 * abs(k) + 0.03 * PR, 0.16 - 0.04 * abs(k), hue);',
    '  return vec4(col, clamp(m * (0.7 + 0.95 * abs(k)) * (1.0 + 0.12 * PR), 0.0, 1.0));',
    '}',
    'vec4 fxFog(vec2 p, float s, float m) {',
    '  float F = uClock.y, H = uClock.z;',
    '  vec2 q = p * 1.6;',
    '  float fog = fbm(q + vec2(F * 0.05, -F * 0.03) + 0.6 * vec2(fbm(q * 0.7 + F * 0.02), 0.0));',
    '  fog = mix(0.5, fog + 0.1 * uBeat.x, calm(s));',
    '  float hue = H + 0.14 * (fog - 0.5) * 2.0, PR = uScene.z;',
    '  return vec4(lchU(0.74 + 0.1 * fog + 0.04 * PR, 0.13, hue), clamp(m * (0.45 + 0.7 * fog) * (1.0 + 0.12 * PR), 0.0, 1.0));',
    '}',
    'vec4 fxColorFog(vec2 p, vec2 e, float s, float m, float h) {',
    '  float F = uClock.y, H = uClock.z, LV = uClock.w;',
    '  vec2 q = p * vec2(1.1, 2.4), d = uOwn.xy;',
    '  float fog = fbm(q + d + 0.6 * vec2(fbm(q * 0.7 + 0.5 * d + vec2(0.0, F * 0.013)), 0.0));',
    '  fog = mix(0.5, fog, calm(s));',
    '  float PR = uScene.z;',
    '  float pg = procGlow(s);',
    '  float ey = e.y / (1.0 + 0.15 * PR + 0.3 * uBeat.x * calm(s) + 0.8 * pg);',
    '  float mm = bandMask(s, ey * (1.0 - 0.2 * (fog - 0.5)) * uScene.x, h) * uLook.x;',
    '  float hue = H + (0.2 + 0.14 * PR) * (fog - 0.5) * 2.0 + 0.05 * uBeat.y;',
    '  vec3 col = lchU(0.81 + 0.08 * fog + 0.04 * LV + 0.03 * PR, 0.14 + 0.02 * PR, hue);',
    '  col = mix(col, vec3(1.0), 0.35 * min(pg, 1.0));',
    '  return vec4(col, clamp(mm * (0.8 + 0.6 * fog) * (1.0 + 0.2 * LV) * (1.0 + 0.6 * pg), 0.0, 1.0));',
    '}',
    'vec4 fxBrightFog(vec2 p, vec2 e, float s, float m, float h) {',
    '  float F = uClock.y, H = uClock.z, LV = uClock.w;',
    '  vec2 q = p * vec2(1.1, 2.4), d = uOwn.xy;',
    '  float fog = fbm(q + d + 0.6 * vec2(fbm(q * 0.7 + 0.5 * d + vec2(0.0, F * 0.013)), 0.0));',
    '  fog = mix(0.5, fog, calm(s));',
    '  float PR = uScene.z;',
    '  float pg = procGlow(s);',
    '  float ey = e.y / (1.0 + 0.15 * PR + 0.3 * uBeat.x * calm(s) + 0.8 * pg);',
    '  float mm = bandMask(s, ey * (1.0 - 0.2 * (fog - 0.5)) * uScene.x, h) * uLook.x;',
    '  float hue = H + 0.16 * sin(TAU * (0.8 * s - 0.012 * F)) * calm(s)',
    '      + (0.22 + 0.1 * PR) * (fog - 0.5) * 2.0 + 0.05 * uBeat.y;',
    '  vec3 col = lchU(0.76 + 0.06 * fog + 0.04 * LV + 0.03 * PR, 0.2 + 0.03 * PR, hue);',
    '  col = mix(col, vec3(1.0), 0.55 * smoothstep(0.62, 0.9, fog));',
    '  col = mix(col, vec3(1.0), 0.35 * min(pg, 1.0));',
    '  return vec4(col, clamp(mm * (0.8 + 0.6 * fog) * (1.0 + 0.2 * LV) * (1.0 + 0.6 * pg), 0.0, 1.0));',
    '}',
    'vec4 fx(vec2 p, vec2 e, float s, float m, float h) {',
    '  float v = floor(uLook.z + 0.5);',
    '  if (v == 5.0 || v == 13.0) return fxColorFog(p, e, s, m, h);',
    '  if (v == 14.0) return fxBrightFog(p, e, s, m, h);',
    '  vec4 c;',
    '  if (v == 1.0) c = fxCircle(s, m);',
    '  else if (v == 3.0) c = fxWaves(s, m);',
    '  else c = fxFog(p, s, m);',
    '  float pg = procGlow(s);',
    '  if (pg > 0.0) {',
    '    c.rgb = mix(c.rgb, vec3(1.0), 0.35 * min(pg, 1.0));',
    '    c.a = clamp(c.a * (1.0 + 0.6 * pg), 0.0, 1.0);',
    '  }',
    '  return c;',
    '}',
    'vec4 exFlies(vec2 p) {',
    '  float H = uClock.z, r2 = uScene.w * uScene.w;',
    '  vec3 L = vec3(0.0);',
    '  float a = 0.0;',
    '  for (int i = 0; i < 24; i++) {',
    '    if (float(i) >= uLook.w - 0.5) break;',
    '    vec4 f = uP[i];',
    '    if (f.z < 0.002) continue;',
    '    vec2 d = p - f.xy;',
    '    float q = dot(d, d);',
    '    if (q > r2 * 60.0) continue;',
    '    float g = f.z * (exp(-q / r2) + 0.28 * exp(-q / (r2 * 10.0)));',
    '    vec3 c = mix(lchU(0.86, 0.14, H + f.w), vec3(1.0), exp(-q / (r2 * 0.25)) * 0.6);',
    '    L += c * g; a += g;',
    '  }',
    '  return vec4(L / max(a, 1e-4), 1.0 - exp(-a * 1.2));',
    '}',
    'bool freeShape() { float v = floor(uLook.z + 0.5); return v == 5.0 || v == 6.0 || v == 13.0 || v == 14.0; }',
    'float softStop(float l) { if (l <= 0.2 || l >= 1.0) return l; return 0.2 + 0.8 * pow((l - 0.2) / 0.8, 1.0 / uBloomC.w); }',
    'float bloomAlpha(vec2 fp) {',
    '  if (uBloomA.x <= 0.001) return 0.0;',
    '  float r = length((fp - vec2(uBloomA.y, uBloomB.x)) / vec2(uBloomA.z, uBloomA.w));',
    '  if (r >= 1.0) return 0.0;',
    '  float s1 = softStop(0.2), s2 = softStop(0.48), s3 = softStop(0.76), a;',
    '  if (r < s1) a = mix(0.95, 0.8, r / s1);',
    '  else if (r < s2) a = mix(0.8, 0.36, (r - s1) / (s2 - s1));',
    '  else if (r < s3) a = mix(0.36, 0.075, (r - s2) / (s3 - s2));',
    '  else a = mix(0.075, 0.0, (r - s3) / (1.0 - s3));',
    '  if (uBloomB.y > 0.0) {',
    '    float t = (fp.x - uBloomB.z) / uBloomB.w, f = uBloomB.y;',
    '    a *= clamp(t < f ? t / f : t > 1.0 - f ? (1.0 - t) / f : 1.0, 0.0, 1.0);',
    '  }',
    '  return a * uBloomA.x;',
    '}',
    'void main() {',
    '  vec2 fp = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y) / uGeo.z;',
    '  float W = uGeo.x, Hh = uGeo.y;',
    '  float unit = uScene.x, LT = uLook.x;',
    '  vec4 acc = vec4(0.0);',
    '  float px = fp.x - uView.x, vb = uView.z - fp.y;',
    '  float x = px / W;',
    '  if (x >= 0.0 && x <= 1.0 && vb <= Hh) {',
    '    vec2 p = vec2(px / unit, 1.0 - vb / unit);',
    '    float sd = uOwn.z;',
    '    vec2 pn = p + vec2(31.7, 11.3) * sd;',
    '    vec2 e = vec2(x * W / unit + 23.1 * sd, vb / unit);',
    '    float scale = uWater.x, reach = uWater.y;',
    '    float lim = (104.0 * reach + 30.0) * scale;',
    '    bool own = freeShape();',
    '    if (vb < lim) {',
    '      float h = waterH(x);',
    '      float m = bandMask(x, vb, h) * LT * (1.0 + 0.2 * rumbleRing(x));',
    '      float coreA = 0.0;',
    '      if (uLayers.w > 0.0) {',
    '        float sf = (h * 0.4 * reach - 4.0) * scale;',
    '        float bw = 10.0 * scale * 1.1 * kSoft();',
    '        coreA = uLayers.w * gradCore(vb / (60.0 * scale * reach)) * (1.0 - smoothstep(sf - bw, sf + bw, vb)) * edgeFade(x) * LT;',
    '      }',
    '      float top = own ? 1.0 - smoothstep(0.5 * lim, 0.9 * lim, vb) : 1.0 - smoothstep(0.8 * lim, lim, vb);',
    '      if (m > 0.002 || coreA > 0.002 || own) {',
    '        vec4 c = fx(pn, e, x, m, h);',
    '        c.a *= top;',
    '        acc = pm(c);',
    '        vec3 rgb = srgb(c.rgb);',
    '        acc.rgb += rgb * coreA;',
    '        acc.a = min(1.0, acc.a + coreA);',
    '      }',
    '    }',
    '    if (uLook.w > 0.5) {',
    '      vec4 fl = exFlies(p);',
    '      float xa = clamp(fl.a * uMisc.w, 0.0, 1.0);',
    '      xa *= mix(smoothstep(0.0, 0.06, min(x, 1.0 - x)), 1.0, kWhole());',
    '      if (xa > 0.001) { vec4 q = vec4(srgb(fl.rgb) * xa, xa); acc = q + acc * (1.0 - q.a); }',
    '    }',
    '  }',
    '  float ba = bloomAlpha(fp);',
    '  if (ba > 0.0) acc = vec4(uBloomC.rgb * ba, ba) + acc * (1.0 - ba);',
    '  gl_FragColor = acc * uView.w;',
    '}'
  ].join('\n');
  var CHUNK = 4096 / 48000;
  var PROCESS_SECONDS = 3.2;
  var THEME_FADE = 1.5;
  var SHOW_FADE = 0.32;
  var ENTRY = { rise: 0.26, settle: 0.55, peak: 0.85, spread: 1.8 };
  var LANDING = { rise: 0.26, fade: 0.7, peak: 0.85, drop: 1.2 };
  var SEED = 0.3;
  var S = {
    canvas: null, gl: null, prog: null, loc: {}, ctx2d: null,
    theme: THEMES[0], motion: null, env: null, pace: null, lightGuard: null,
    state: 'idle', listeners: [],
    start: 0, manual: null, raf: 0, visible: true,
    audio: null, floor: null, nextChunk: 0, fakeLevel: null,
    phase: 'recording', phaseAt: 0, panel: 1, panelFrom: 1, panelTo: 1, panelAt: 0, panelDur: 0,
    entryAt: -10, landingAt: -10, restartTimer: 0, ppp: null, still: false, seed: SEED
  };
  function now() { return S.manual != null ? S.manual : performance.now() / 1000 + S.start; }
  function emit(state, detail) {
    S.state = state;
    S.listeners.forEach(function (fn) { try { fn(state, detail); } catch (e) {  } });
  }
  function fadePanel(to, dur) { S.panelFrom = panelAlpha(now()); S.panelTo = to; S.panelAt = now(); S.panelDur = dur; }
  function panelAlpha(t) {
    if (S.panelDur <= 0) return S.panelTo;
    var u = clamp01((t - S.panelAt) / S.panelDur);
    return S.panelFrom + (S.panelTo - S.panelFrom) * easeInOut(u);
  }
  function beginRecording(t) {
    S.phase = 'recording'; S.phaseAt = t;
    S.panelFrom = 0; S.panelTo = 1; S.panelAt = t; S.panelDur = SHOW_FADE;
    S.entryAt = t;
    S.motion.enter('recording');
  }
  function setupGL(canvas) {
    var opts = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
                 preserveDrawingBuffer: false, powerPreference: 'low-power' };
    var gl = null;
    try { gl = canvas.getContext('webgl2', opts) || canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts); }
    catch (e) { gl = null; }
    if (!gl) return false;
    function sh(type, src) {
      var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { S.glError = gl.getShaderInfoLog(s); return null; }
      return s;
    }
    var vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return false;
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { S.glError = gl.getProgramInfoLog(prog); return false; }
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ['uGeo', 'uClock', 'uLook', 'uWater', 'uLayers', 'uScene', 'uMisc', 'uB', 'uKnob', 'uP', 'uWB', 'uOwn',
     'uBeat', 'uTint', 'uThink', 'uView', 'uBloomA', 'uBloomB', 'uBloomC'].forEach(function (n) {
      S.loc[n] = gl.getUniformLocation(prog, n);
    });
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); S.gl = null; });
    S.gl = gl; S.prog = prog;
    return true;
  }
  function resize() {
    var c = S.canvas, cw = Math.max(1, c.clientWidth), ch = Math.max(1, c.clientHeight);
    var ppp = S.ppp != null ? S.ppp : (window.devicePixelRatio || 1) * 0.5;
    var w = Math.max(1, Math.round(cw * ppp)), h = Math.max(1, Math.round(ch * ppp));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return { cw: cw, ch: ch, ppp: w / cw, w: w, h: h };
  }
  function frame(t) {
    var th = S.theme, a = look(th.k), m = S.motion, sens = G.sensitivity, still = S.still;
    var size = resize();
    var geo = geometry(a, size.cw, size.ch);
    var thinking = S.phase === 'thinking', ending = S.phase === 'ending';
    feedVoice(t, a);
    var values = S.env.values(t);
    var bands = values.map(function (v) { return level(v, sens); });
    var loud = loudness(values, sens);
    if (S.phase !== 'rest') {
      m.enter(ending ? 'ending' : thinking ? 'thinking' : 'recording');
      m.setFireflies(G.fireflies);
      m.feed(bands, loud, t);
      m.advance(t, a.speed, still);
    }
    var think = m.thinking();
    var turns = m.pulse(Proc.period(PROCESSING));
    var steady = still;
    bands = Proc.bands(bands, PROCESSING, think, turns, steady);
    var processing = steady ? [0, 0, 0, 0] : Proc.shader(PROCESSING, turns);
    var boost = boostAmount(a.intensity), depth = clampPulse(a.pulse);
    var light = boostOpacity(a.intensity) * (voiceLight(loud, a.pulse, G.silence) + (1 - voiceLight(loud, a.pulse, G.silence)) * think)
      * (1 + (1.3 - 1) * think);
    var swell = Proc.swell(PROCESSING, think, turns);
    light *= Proc.light(PROCESSING, think, turns);
    light = S.lightGuard.filter(light, t, false);
    var ceiling = geo.ceiling, squeeze = geo.squeeze;
    var water = [geo.scale, (1 + BOOST_REACH * boost) * ceiling, depth * a.waveHeight * swell * squeeze / ceiling,
      (1 + 0.025 * depth * Math.sin(t * 0.6)) * swell * squeeze / ceiling];
    var layers = [boostAlpha(0.34, boost), boostAlpha(0.47, boost), boostAlpha(0.6, boost), BOOST_CORE * boost];
    var unit = Math.max(1, geo.scale / 0.003);
    var whole = a.width >= 1;
    var flies = [];
    if (th.id === 'fireflies') {
      var inset = whole ? 0.14 * Math.min(1, 2 * Math.max(0, a.bend)) : 0.14;
      var widthU = geo.width / unit, shift = S.seed;
      var along = function (x) {
        if (!(widthU > 0)) return x;
        var tt = x / widthU;
        if (shift !== 0) { tt = (((tt + shift) / 2) % 1) * 2; if (tt < 0) tt += 2; if (tt > 1) tt = 2 - tt; }
        return (inset + tt * (1 - 2 * inset)) * widthU;
      };
      m.flies.forEach(function (f, i) {
        var shown = f.shown * f.shown * (3 - 2 * f.shown);
        flies.push(along(f.x / ASPECT * widthU), f.y, shown * m.brightness(f.phase, f.blink, i), f.hueShift);
      });
    }
    var flat = whole ? flatness(a.bend) : 0;
    var turn = TAU, phase = S.seed * turn, fl = m.flow;
    var drift = [0.9 * Math.sin(turn * fl / 140 + phase) + 0.3 * Math.sin(turn * fl / 67 + 1.7 * phase + 1.3),
                 0.3 * Math.sin(turn * fl / 97 + 2.3 * phase + 0.4) + 0.1 * Math.sin(turn * fl / 53 + 0.6 * phase + 2.1)];
    var hueT = th.hue0 + S.pace.at(t, a.speed) * th.rate;
    var hue = hueT - Math.floor(hueT);
    var tint = m.shuffleHue(G.shuffleSpeed);
    var U = {
      geo: [geo.width, geo.strip, size.ppp, 0],
      clock: [m.time + 7 * S.seed, m.flow + 1.2 * S.seed, hue, m.levelGuard.filter(Math.max(m.level, 0.45 * think), t, false)],
      look: [light, m.peakGuard.filter(m.peak, t, false), th.v, flies.length / 4],
      water: water, layers: layers,
      scene: [unit, 0, think, 0.0075],
      misc: [0, 0, 0, boostOpacity(a.intensity)],
      knob: [0, a.bend, a.saturation, Math.max(0.01, a.softness)],
      own: [drift[0], drift[1], S.seed, flat],
      tint: [1, tint, 1, whole ? 1 + 0.3 : 0],
      think: processing, bands: bands, flies: flies, wave: m.bandWave, geom: geo, look_: a, size: size
    };
    return U;
  }
  function feedVoice(t, a) {
    if (S.phase !== 'recording') return;
    var listening = S.audio && S.audio.ready;
    if (!listening && S.fakeLevel == null) return;
    var guard = 0;
    while (t >= S.nextChunk && guard++ < 8) {
      var at = S.nextChunk;
      S.nextChunk += CHUNK;
      var bands;
      if (S.fakeLevel != null) bands = fakeBands(S.fakeLevel);
      else bands = S.floor.clean(spectrumBands(readSamples()));
      S.env.retarget(bands, at, a.smoothing, G.sensitivity);
    }
    if (t - S.nextChunk > 1) S.nextChunk = t + CHUNK;
  }
  function fakeBands(x) {
    var out = [];
    for (var i = 0; i < 9; i++) {
      var shape = 0.6 + 0.4 * Math.cos(Math.PI / 2 * (i - 4) / 4);
      out.push(bandOf(Math.min(0.85, x * shape), G.sensitivity));
    }
    return out;
  }
  function bloomUniforms(t, U) {
    var th = S.theme, a = U.look_, geo = U.geom, ch = U.size.ch, cw = U.size.cw;
    var amp = 0, drop = 0, spread = ENTRY.spread;
    var e = t - S.entryAt;
    if (e >= 0 && e < ENTRY.rise) amp = ENTRY.peak * easeOut(e / ENTRY.rise);
    else if (e >= ENTRY.rise && e < ENTRY.rise + ENTRY.settle) amp = ENTRY.peak * (1 - easeInOut((e - ENTRY.rise) / ENTRY.settle));
    var l = t - S.landingAt;
    if (l > 0 && l < LANDING.rise + LANDING.fade) {
      if (l < LANDING.rise) { var u = l / LANDING.rise; amp = Math.max(amp, LANDING.peak * (3 * (1 - u) * u * u + u * u * u)); }
      else {
        var v = Math.min(1, (l - LANDING.rise) / LANDING.fade), s = v * v * (3 - 2 * v);
        amp = Math.max(amp, LANDING.peak * (1 - s));
        drop = LANDING.drop * a.thickness * s;
      }
    }
    if (amp <= 0.001) return { a: [0, 0, 1, 1], b: [0, 0, 0, 1], c: [0, 0, 0, 1] };
    var b = a.bend, bx = b < 0.5 ? 4 - 3 * (2 * b) : 1 - 0.4 * (2 * b - 1), by = b > 0.5 ? 1 + 0.5 * (2 * b - 1) : 1;
    var wholeSpan = a.width >= 1, flat = wholeSpan ? flatness(b) : 0;
    var bendX = (wholeSpan ? bx : Math.min(bx, 1)) / (1 - 0.98 * flat);
    var height = Math.min(ch * 0.45, Math.min(ch * 0.28, a.thickness * 4.8) * spread * 1 * by);
    var width = geo.width, cx = geo.left + width / 2;
    var radiusX = width * bendX * (wholeSpan ? 0.75 : 0.5);
    var fade = Math.min(0.08 * a.softness, Math.max(0, 1 - a.width));
    var col = oklchSRGB(0.78, 0.15 * a.saturation, (th.hue0 + S.pace.at(t, a.speed) * th.rate) % 1);
    return { a: [amp, cx, radiusX, height], b: [ch + height * 0.08 + drop, fade, geo.left, width], c: [col[0], col[1], col[2], a.softness] };
  }
  function draw(t) {
    var U = frame(t);
    var alpha = panelAlpha(t);
    if (S.gl) {
      var gl = S.gl, L = S.loc, sz = U.size;
      gl.viewport(0, 0, sz.w, sz.h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform4fv(L.uGeo, U.geo); gl.uniform4fv(L.uClock, U.clock); gl.uniform4fv(L.uLook, U.look);
      gl.uniform4fv(L.uWater, U.water); gl.uniform4fv(L.uLayers, U.layers); gl.uniform4fv(L.uScene, U.scene);
      gl.uniform4fv(L.uMisc, U.misc); gl.uniform1fv(L.uB, U.bands); gl.uniform4fv(L.uKnob, U.knob);
      var P = new Float32Array(96); for (var i = 0; i < U.flies.length && i < 96; i++) P[i] = U.flies[i];
      gl.uniform4fv(L.uP, P); gl.uniform1fv(L.uWB, U.wave); gl.uniform4fv(L.uOwn, U.own);
      gl.uniform4fv(L.uBeat, [0, 0, 0, 0]); gl.uniform4fv(L.uTint, U.tint); gl.uniform4fv(L.uThink, U.think);
      gl.uniform4fv(L.uView, [U.geom.left, sz.h, sz.ch, alpha]);
      var bl = bloomUniforms(t, U);
      gl.uniform4fv(L.uBloomA, bl.a); gl.uniform4fv(L.uBloomB, bl.b); gl.uniform4fv(L.uBloomC, bl.c);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else if (S.ctx2d) {
      drawCanvas2D(t, U, alpha);
    }
    return U;
  }
  function drawCanvas2D(t, U, alpha) {
    var ctx = S.ctx2d, sz = U.size, a = U.look_, geo = U.geom, th = S.theme;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, sz.w, sz.h);
    if (alpha <= 0) return;
    ctx.setTransform(sz.ppp, 0, 0, sz.ppp, 0, 0);
    var think = U.scene[2], since = t - S.phaseAt;
    var breathAt = S.phase === 'thinking' ? since : 0;
    var lightK = 1 - BREATH_DEPTH * think * (1 - breath(breathAt));
    var swell = 1 + BREATH_SWELL * think * (2 * breath(breathAt) - 1);
    var boost = boostAmount(a.intensity), reach = 1 + BOOST_REACH * boost, scale = geo.scale;
    var depth = clampPulse(a.pulse), wh = a.waveHeight * swell, waterTime = S.pace.at(t, a.speed);
    var hueT = th.hue0 + waterTime * th.rate, col = oklchSRGB(0.78, 0.15 * a.saturation, hueT - Math.floor(hueT));
    var rgb = col.map(function (c) { return Math.round(c * 255); }).join(',');
    var W = geo.width, H = sz.ch, left = geo.left, straight = a.width < 1 ? 1 : 0, bendV = a.bend;
    var bands = U.bands.map(function (b) { return bandOf(b, G.sensitivity); });
    function height(x) {
      var total = 0, weight = 0;
      for (var i = 0; i < 9; i++) {
        var d = (x - (0.08 + i * 0.105)) / 0.096, inf = Math.exp(-0.5 * d * d);
        total += level(bands[i], G.sensitivity) * inf; weight += inf;
      }
      var s = Math.max(0, Math.sin(Math.PI * x)), b = clamp01(bendV), arc = Math.pow(s, 0.62), fl = a.width >= 1 ? 0.3 : 0, edge;
      if (b < 0.5) edge = arc + (1 - arc) * Math.max(1 - 2 * b, fl);
      else if (b > 0.5) edge = Math.pow(s, 0.62 * (1 + 3 * (b - 0.5))) * (1 + 1.2 * (b - 0.5)) + fl * (1 - arc);
      else edge = arc + fl * (1 - arc);
      return edge * (8 * (1 + 0.025 * depth * Math.sin(waterTime * 0.6)) + 30.4 * depth * wh * total / Math.max(1, weight));
    }
    ctx.save();
    ctx.beginPath(); ctx.rect(left, 0, W, H); ctx.clip();
    ctx.globalAlpha = clamp01(boostOpacity(a.intensity) * lightK * alpha);
    var pad = 64 * (1 - straight);
    function surface(lift) {
      ctx.beginPath();
      ctx.moveTo(left - pad - 20 * scale, H + 22 * scale);
      for (var n = 0; n <= 90; n++) {
        var x = n / 90;
        ctx.lineTo(left - pad + x * (W + 2 * pad), H - height(x) * geo.squeeze * lift * scale + 4 * scale);
      }
      ctx.lineTo(left + W + pad + 20 * scale, H + 22 * scale);
      ctx.closePath();
    }
    var lifts = [1.75, 1.25, 0.8], alphas = [0.34, 0.47, 0.6], blurs = [17, 10, 6];
    for (var l = 0; l < 3; l++) {
      var g = ctx.createLinearGradient(0, H, 0, H - 104 * scale * reach * geo.ceiling);
      var al = alphas[l];
      g.addColorStop(0, 'rgba(' + rgb + ',' + boostAlpha(al, boost) + ')');
      g.addColorStop(0.24, 'rgba(' + rgb + ',' + boostAlpha(al * 0.7, boost) + ')');
      g.addColorStop(0.76, 'rgba(' + rgb + ',' + boostAlpha(al * 0.12, boost) + ')');
      g.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.filter = 'blur(' + (blurs[l] * scale * a.softness) + 'px)';
      ctx.fillStyle = g; surface(lifts[l] * reach); ctx.fill();
    }
    if (boost > 0) {
      var core = BOOST_CORE * boost, gc = ctx.createLinearGradient(0, H, 0, H - 60 * scale * reach * geo.ceiling);
      gc.addColorStop(0, 'rgba(' + rgb + ',' + core + ')');
      gc.addColorStop(0.3, 'rgba(' + rgb + ',' + core * 0.5 + ')');
      gc.addColorStop(1, 'rgba(' + rgb + ',0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.filter = 'blur(' + (10 * scale * a.softness) + 'px)';
      ctx.fillStyle = gc; surface(0.4 * reach); ctx.fill();
    }
    ctx.filter = 'none';
    if (straight) {
      ctx.globalCompositeOperation = 'destination-in'; ctx.globalAlpha = 1;
      var f = 0.08 * a.softness, mg = ctx.createLinearGradient(left, 0, left + W, 0);
      mg.addColorStop(0, 'rgba(0,0,0,0)'); mg.addColorStop(f, 'rgba(0,0,0,1)');
      mg.addColorStop(1 - f, 'rgba(0,0,0,1)'); mg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = mg; ctx.fillRect(left, 0, W, H);
    }
    ctx.restore();
  }
  function loop() {
    S.raf = 0;
    if (!S.canvas || S.manual != null) return;
    var t = now();
    tickPhases(t);
    draw(t);
    if (S.visible) S.raf = requestAnimationFrame(loop);
  }
  function kick() { if (!S.raf && S.visible && S.manual == null && S.canvas) S.raf = requestAnimationFrame(loop); }
  function tickPhases(t) {
    if (S.phase === 'thinking' && t - S.phaseAt >= PROCESS_SECONDS) {
      S.phase = 'ending'; S.phaseAt = t; S.landingAt = t;
      fadePanel(0, THEME_FADE);
    } else if (S.phase === 'ending' && t - S.phaseAt >= THEME_FADE) {
      S.phase = 'rest'; S.phaseAt = t;
      S.motion.rest();
      S.env = new Envelope();
      emit('idle');
    } else if (S.phase === 'rest' && t - S.phaseAt >= 0.8) {
      beginRecording(t);
    }
  }
  function readSamples() {
    var au = S.audio;
    if (!au || !au.analyser) return [];
    au.analyser.getFloatTimeDomainData(au.buf);
    var rate = au.ctx.sampleRate;
    if (Math.abs(rate - 16000) < 1) return au.buf.subarray(au.buf.length - 1024);
    var n = Math.min(au.buf.length, Math.round(rate * 0.064)), start = au.buf.length - n, out = au.out;
    for (var k = 0; k < 1024; k++) {
      var a0 = start + k * n / 1024, a1 = start + (k + 1) * n / 1024, i0 = Math.floor(a0), i1 = Math.max(i0 + 1, Math.floor(a1)), s = 0;
      for (var i = i0; i < i1; i++) s += au.buf[i];
      out[k] = s / (i1 - i0);
    }
    return out;
  }
  function listen() {
    if (!S.canvas) return Promise.resolve(false);
    if (S.audio) return Promise.resolve(true);
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia || !(window.AudioContext || window.webkitAudioContext)) {
      emit('error', 'unsupported');
      return Promise.resolve(false);
    }
    emit('asking');
    var token = {};
    S.audio = { token: token, ready: false };
    return md.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(function (stream) {
        if (!S.audio || S.audio.token !== token) { stream.getTracks().forEach(function (tr) { tr.stop(); }); return false; }
        var AC = window.AudioContext || window.webkitAudioContext, ctx, src;
        try { ctx = new AC({ sampleRate: 16000 }); src = ctx.createMediaStreamSource(stream); }
        catch (e) {
          if (ctx) { try { ctx.close(); } catch (e2) {  } }
          ctx = new AC(); src = ctx.createMediaStreamSource(stream);
        }
        var an = ctx.createAnalyser();
        an.fftSize = ctx.sampleRate <= 16001 ? 1024 : (ctx.sampleRate <= 32000 ? 2048 : 4096);
        an.smoothingTimeConstant = 0;
        src.connect(an);
        if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
        var au = S.audio;
        au.stream = stream; au.ctx = ctx; au.src = src; au.analyser = an;
        au.buf = new Float32Array(an.fftSize); au.out = new Float32Array(1024);
        au.ready = true;
        S.floor = new SpectrumFloor();
        clearTimeout(S.restartTimer);
        var t = now();
        if (S.phase !== 'recording') beginRecording(t);
        S.nextChunk = t;
        emit('listening');
        kick();
        return true;
      }, function (err) {
        S.audio = null;
        emit('error', err && err.name === 'NotAllowedError' ? 'denied' : err && err.name === 'NotFoundError' ? 'nomic' : 'failed');
        return false;
      });
  }
  function closeAudio() {
    var au = S.audio;
    S.audio = null;
    if (!au) return;
    if (au.stream) au.stream.getTracks().forEach(function (tr) { tr.stop(); });
    if (au.src) { try { au.src.disconnect(); } catch (e) {  } }
    if (au.ctx && au.ctx.close) { try { au.ctx.close(); } catch (e) {  } }
  }
  function stop() {
    closeAudio();
    if (!S.canvas) return;
    var t = now();
    if (S.phase === 'thinking' || S.phase === 'ending') return;
    if (S.phase === 'rest') beginRecording(t);
    S.env.retarget(quiet(), t, look(S.theme.k).smoothing, G.sensitivity);
    S.phase = 'thinking'; S.phaseAt = t;
    S.panelTo = 1; S.panelDur = 0;
    emit('processing');
    kick();
  }
  function mount(canvas, opts) {
    if (!canvas) return false;
    opts = opts || {};
    S.canvas = canvas;
    S.theme = themeById(opts.theme || 'planet');
    S.motion = new Motion(); S.env = new Envelope(); S.pace = new Pace(); S.lightGuard = new FlashGuard();
    S.still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var q = /[?&]level=([0-9.]+)/.exec(location.search || '');
    if (q) S.fakeLevel = clamp01(parseFloat(q[1]));
    if (!setupGL(canvas)) {
      S.gl = null;
      try { S.ctx2d = canvas.getContext('2d'); } catch (e) { S.ctx2d = null; }
    }
    S.start = 1000 - performance.now() / 1000;
    var t = now();
    S.nextChunk = t;
    beginRecording(t);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        S.visible = es[es.length - 1].isIntersecting;
        kick();
      }).observe(canvas);
    }
    document.addEventListener('visibilitychange', kick);
    kick();
    return !!(S.gl || S.ctx2d);
  }
  function setTheme(id) {
    S.theme = themeById(id);
    kick();
    return S.theme.id;
  }
  window.SvetDemo = {
    mount: mount,
    listen: listen,
    stop: stop,
    setTheme: setTheme,
    themes: THEMES.map(function (t) { return { id: t.id, ru: t.ru, en: t.en }; }),
    get theme() { return S.theme.id; },
    get state() { return S.state; },
    get renderer() { return S.gl ? (typeof WebGL2RenderingContext !== 'undefined' && S.gl instanceof WebGL2RenderingContext ? 'webgl2' : 'webgl') : S.ctx2d ? 'canvas2d' : 'none'; },
    onState: function (fn) { if (typeof fn === 'function') S.listeners.push(fn); },
    _debugLevel: function (x) { S.fakeLevel = x == null ? null : clamp01(x); if (x != null && S.phase === 'recording' && S.nextChunk < now() - 1) S.nextChunk = now(); },
    _debug: {
      manual: function (t0) { S.manual = t0; if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
        S.motion = new Motion(); S.env = new Envelope(); S.pace = new Pace(); S.lightGuard = new FlashGuard();
        S.nextChunk = t0; S.phase = 'recording'; S.phaseAt = t0; S.panelTo = 1; S.panelDur = 0; S.entryAt = -10; S.landingAt = -10;
        S.motion.enter('recording'); },
      step: function (dt) { S.manual += dt; tickPhases(S.manual); return draw(S.manual); },
      shuffle: function (v) { S.motion.shuffleShift = v; },
      ppp: function (v) { S.ppp = v; },
      seed: function (v) { S.seed = v; },
      phase: function () { return S.phase; },
      error: function () { return S.glError || null; }
    }
  };
})();
