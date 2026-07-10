/* ---------------------------------------------------------
   Air Piano
   Pinch thumb + index / middle / ring / pinky to play notes.
   Left hand = lower octave, right hand = upper octave.
   Vanilla JS + MediaPipe Hands + Web Audio API.
--------------------------------------------------------- */

// ---------- DOM ----------
const canvas = document.getElementById("scene");
const ctx = canvas.getContext("2d");
const video = document.getElementById("webcam");
const previewVideo = document.getElementById("webcam-preview");
const overlay = document.getElementById("hand-overlay");
const overlayCtx = overlay.getContext("2d");
const statusEl = document.getElementById("status");
const handCountEl = document.getElementById("hand-count");
const lastNoteEl = document.getElementById("last-note");

let W = 0, H = 0;

// ---------- Musical setup ----------
// C major, two octaves: left hand = C4..F4, right hand = G4..C5
const NOTES = [
  { name: "C4", freq: 261.63, color: "#f2b84b" },
  { name: "D4", freq: 293.66, color: "#f2b84b" },
  { name: "E4", freq: 329.63, color: "#f2b84b" },
  { name: "F4", freq: 349.23, color: "#f2b84b" },
  { name: "G4", freq: 392.0, color: "#ef7d68" },
  { name: "A4", freq: 440.0, color: "#ef7d68" },
  { name: "B4", freq: 493.88, color: "#ef7d68" },
  { name: "C5", freq: 523.25, color: "#ef7d68" },
];

const FINGER_TIPS = [
  { name: "index", tip: 8 },
  { name: "middle", tip: 12 },
  { name: "ring", tip: 16 },
  { name: "pinky", tip: 20 },
];

const PINCH_RATIO = 0.42;

// key highlight timers, one per note index
const keyGlow = NOTES.map(() => 0);

// ---------- Audio ----------
let audioCtx = null;
function ensureAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}
document.addEventListener("click", ensureAudio, { once: false });

function playNote(index) {
  if (!audioCtx) return;
  const note = NOTES[index];
  const now = audioCtx.currentTime;

  const osc = audioCtx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = note.freq;

  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.28, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

  osc.connect(gain).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.75);

  keyGlow[index] = 1;
  lastNoteEl.textContent = note.name;
}

// ---------- Resize ----------
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  W = canvas.width = rect.width;
  H = canvas.height = rect.height;
}
window.addEventListener("resize", resize);

// ---------- Hand tracking state ----------
// pinchState[handIndex][fingerName] = bool, for edge detection
const pinchState = [{}, {}];
let latestHands = []; // array of {landmarks, handednessLabel}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// ---------- MediaPipe Hands ----------
const hands = new Hands({
  locateFile: (file) =>
    `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`,
});
hands.setOptions({
  maxNumHands: 2,
  modelComplexity: 1,
  minDetectionConfidence: 0.6,
  minTrackingConfidence: 0.6,
});
hands.onResults(onHandResults);

function onHandResults(results) {
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  latestHands = [];

  const count = results.multiHandLandmarks ? results.multiHandLandmarks.length : 0;
  handCountEl.textContent = count;

  if (!count) {
    return;
  }

  for (let h = 0; h < results.multiHandLandmarks.length; h++) {
    const lm = results.multiHandLandmarks[h];
    const label = results.multiHandedness[h].label; // "Left" or "Right"
    latestHands.push({ landmarks: lm, label });

    // draw skeleton in the PIP overlay
    overlayCtx.strokeStyle = label === "Left" ? "rgba(242,184,75,0.7)" : "rgba(239,125,104,0.7)";
    overlayCtx.fillStyle = overlayCtx.strokeStyle;
    overlayCtx.lineWidth = 1.5;
    const CONNECTIONS = [
      [0, 1], [1, 2], [2, 3], [3, 4],
      [0, 5], [5, 6], [6, 7], [7, 8],
      [0, 9], [9, 10], [10, 11], [11, 12],
      [0, 13], [13, 14], [14, 15], [15, 16],
      [0, 17], [17, 18], [18, 19], [19, 20],
      [5, 9], [9, 13], [13, 17],
    ];
    CONNECTIONS.forEach(([a, b]) => {
      overlayCtx.beginPath();
      overlayCtx.moveTo(lm[a].x * overlay.width, lm[a].y * overlay.height);
      overlayCtx.lineTo(lm[b].x * overlay.width, lm[b].y * overlay.height);
      overlayCtx.stroke();
    });
    lm.forEach((p) => {
      overlayCtx.beginPath();
      overlayCtx.arc(p.x * overlay.width, p.y * overlay.height, 2, 0, Math.PI * 2);
      overlayCtx.fill();
    });
  }

  // pinch edge-detection -> trigger notes
  for (let h = 0; h < latestHands.length && h < 2; h++) {
    const { landmarks: lm, label } = latestHands[h];
    const handSize = dist(lm[0], lm[9]);
    const octaveOffset = label === "Left" ? 0 : 4;

    FINGER_TIPS.forEach((finger, i) => {
      const d = dist(lm[4], lm[finger.tip]);
      const isPinching = d < handSize * PINCH_RATIO;
      const key = `${label}-${finger.name}`;
      const wasPinching = pinchState[h][key];

      if (isPinching && !wasPinching) {
        ensureAudio();
        playNote(octaveOffset + i);
      }
      pinchState[h][key] = isPinching;
    });
  }
}

// ---------- Camera ----------
const camera = new Camera(video, {
  onFrame: async () => {
    await hands.send({ image: video });
  },
  width: 640,
  height: 480,
});

camera
  .start()
  .then(() => {
    previewVideo.srcObject = video.srcObject;
    statusEl.classList.add("hidden");
  })
  .catch((err) => {
    statusEl.querySelector(".status-title").textContent = "Camera unavailable";
    statusEl.querySelector(".status-sub").textContent =
      "Check camera permissions and reload the page.";
    console.error(err);
  });

// ---------- Rendering: piano keys + hand dots on main canvas ----------
function drawKeys() {
  const margin = 40;
  const keyGap = 10;
  const keyAreaW = W - margin * 2;
  const keyW = (keyAreaW - keyGap * (NOTES.length - 1)) / NOTES.length;
  const keyH = Math.min(180, H * 0.32);
  const keyY = H - keyH - 30;

  NOTES.forEach((note, i) => {
    const x = margin + i * (keyW + keyGap);
    const glow = keyGlow[i];

    ctx.save();
    ctx.shadowColor = note.color;
    ctx.shadowBlur = glow * 30;

    ctx.fillStyle = glow > 0.05
      ? shadeColor(note.color, glow)
      : "rgba(238,233,247,0.06)";
    ctx.strokeStyle = "rgba(238,233,247,0.18)";
    ctx.lineWidth = 1;

    roundRect(ctx, x, keyY, keyW, keyH, 10);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = "rgba(238,233,247,0.55)";
    ctx.font = "600 13px 'IBM Plex Mono', monospace";
    ctx.textAlign = "center";
    ctx.fillText(note.name, x + keyW / 2, keyY + keyH - 14);

    if (keyGlow[i] > 0) {
      keyGlow[i] = Math.max(0, keyGlow[i] - 0.035);
    }
  });
}

function shadeColor(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${0.18 + alpha * 0.5})`;
}

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawHands() {
  latestHands.forEach(({ landmarks: lm, label }) => {
    const color = label === "Left" ? "#f2b84b" : "#ef7d68";
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.85;

    // thumb tip + fingertips only, mirrored for intuitive display
    const points = [4, 8, 12, 16, 20];
    points.forEach((idx) => {
      const p = lm[idx];
      const x = (1 - p.x) * W;
      const y = p.y * H;
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  });
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  drawHands();
  drawKeys();
}

function loop() {
  draw();
  requestAnimationFrame(loop);
}

resize();
requestAnimationFrame(loop);
