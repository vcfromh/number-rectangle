(function () {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const DEFAULT_VOLUME = 0.7;
  const MIN_GAP_MS = {
    draw: 40,
    delete: 55,
    success: 75,
    error: 120,
    win: 500,
    click: 20,
  };

  let context = null;
  let masterGain = null;
  let enabled = true;
  let volume = DEFAULT_VOLUME;
  let resumePending = false;
  const lastPlayed = new Map();

  function isSupported() {
    return Boolean(AudioContextClass);
  }

  function ensureRunning() {
    init();
    if (!context) return false;
    if (context.state === "suspended" && !resumePending) {
      resumePending = true;
      context.resume().then(() => { resumePending = false; }).catch(() => { resumePending = false; });
      return false;
    }
    return context.state === "running";
  }

  function init() {
    if (!isSupported() || context) return;
    try {
      context = new AudioContextClass();
      masterGain = context.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(context.destination);
      // Resume if browser auto-suspended on creation
      if (context.state === "suspended") {
        resumePending = true;
        context.resume().then(() => { resumePending = false; }).catch(() => { resumePending = false; });
      }
    } catch (error) {
      context = null;
      masterGain = null;
    }
  }

  function unlock() {
    init();
    if (!context) return;
    if (context.state === "suspended" && !resumePending) {
      resumePending = true;
      context.resume().then(() => { resumePending = false; }).catch(() => { resumePending = false; });
    }
  }

  function setEnabled(nextEnabled) {
    enabled = Boolean(nextEnabled);
  }

  function setVolume(value) {
    const parsed = Number(value);
    volume = Math.max(0, Math.min(1, Number.isFinite(parsed) ? parsed : DEFAULT_VOLUME));
    if (masterGain) {
      masterGain.gain.setTargetAtTime(volume, context.currentTime, 0.015);
    }
  }

  function canPlay(name) {
    if (!enabled || volume <= 0 || !isSupported()) return false;
    init();
    if (!context || !masterGain) return false;
    // Best-effort resume if suspended, but still play regardless
    if (context.state === "suspended" && !resumePending) {
      resumePending = true;
      context.resume().then(() => { resumePending = false; }).catch(() => { resumePending = false; });
    }

    const now = performance.now();
    const last = lastPlayed.get(name) || 0;
    if (now - last < (MIN_GAP_MS[name] || 60)) return false;

    lastPlayed.set(name, now);
    return true;
  }

  function envelope(gainNode, startTime, peak, attack, release) {
    gainNode.gain.cancelScheduledValues(startTime);
    gainNode.gain.setValueAtTime(0, startTime);
    gainNode.gain.linearRampToValueAtTime(Math.max(0, peak), startTime + attack);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + attack + release);
  }

  function tone({ name, type = "sine", frequency = 700, endFrequency = frequency, start = 0, duration = 0.08, gain = 0.08 }) {
    if (!canPlay(name)) return;

    const startTime = context.currentTime + start;
    const oscillator = context.createOscillator();
    const gainNode = context.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startTime);
    oscillator.frequency.linearRampToValueAtTime(endFrequency, startTime + duration);
    envelope(gainNode, startTime, gain, Math.min(0.008, duration * 0.22), duration);

    oscillator.connect(gainNode);
    gainNode.connect(masterGain);
    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.015);
  }

  function chord(name, notes, gain = 0.075) {
    if (!canPlay(name)) return;
    const startTime = context.currentTime;

    notes.forEach((note, index) => {
      const oscillator = context.createOscillator();
      const gainNode = context.createGain();
      const noteStart = startTime + index * 0.07;
      const duration = 0.09;

      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note, noteStart);
      envelope(gainNode, noteStart, gain, 0.006, duration);

      oscillator.connect(gainNode);
      gainNode.connect(masterGain);
      oscillator.start(noteStart);
      oscillator.stop(noteStart + duration + 0.015);
    });
  }

  function drawSound() {
    tone({ name: "draw", type: "sine", frequency: 500, endFrequency: 700, duration: 0.06, gain: 0.07 });
  }

  function deleteSound() {
    tone({ name: "delete", type: "sine", frequency: 600, endFrequency: 450, duration: 0.05, gain: 0.06 });
  }

  function successSound() {
    tone({ name: "success", type: "sine", frequency: 700, endFrequency: 1100, duration: 0.08, gain: 0.075 });
  }

  function errorSound() {
    tone({ name: "error", type: "triangle", frequency: 450, endFrequency: 350, duration: 0.07, gain: 0.055 });
  }

  function winSound() {
    chord("win", [700, 900, 1200], 0.07);
  }

  function clickSound() {
    tone({ name: "click", type: "sine", frequency: 800, endFrequency: 400, duration: 0.05, gain: 0.07 });
  }

  window.AudioManager = {
    init,
    unlock,
    setEnabled,
    setVolume,
    drawSound,
    deleteSound,
    successSound,
    errorSound,
    winSound,
    clickSound,
  };
})();
