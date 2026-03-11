import {
  PoseLandmarker,
  FilesetResolver,
  DrawingUtils
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";

const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

const kneeAngleText = document.getElementById("kneeAngle");
const statusText = document.getElementById("status");
const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const nextSetBtn = document.getElementById("nextSetBtn");
const analysisBtn = document.getElementById("analysisBtn");
const heroStartBtn = document.getElementById("heroStartBtn");

const setCountInput = document.getElementById("setCountInput");
const targetRepsInput = document.getElementById("targetRepsInput");
const currentSetText = document.getElementById("currentSet");
const repCountText = document.getElementById("repCount");
const setSummaryBox = document.getElementById("setSummaryBox");

let poseLandmarker = null;
let running = false;
let lastVideoTime = -1;
let mediaStream = null;

let squatState = "UP";
let currentRepMinAngle = 180;
let currentRepFrames = [];
let lastDirection = "STABLE";

let totalSets = 3;
let targetReps = 10;
let currentSetIndex = 0;

let workoutData = {
  totalSets: 3,
  targetReps: 10,
  sets: []
};

function resetWorkoutData() {
  totalSets = parseInt(setCountInput.value, 10) || 3;
  targetReps = parseInt(targetRepsInput.value, 10) || 10;

  workoutData = {
    totalSets,
    targetReps,
    sets: Array.from({ length: totalSets }, (_, i) => ({
      setNumber: i + 1,
      reps: [],
      summary: null
    }))
  };

  currentSetIndex = 0;
  currentSetText.textContent = "1";
  repCountText.textContent = "0";
  updateSetSummaryBox();
}

function calculateAngle(a, b, c) {
  const radians =
    Math.atan2(c.y - b.y, c.x - b.x) -
    Math.atan2(a.y - b.y, a.x - b.x);

  let angle = Math.abs((radians * 180) / Math.PI);
  if (angle > 180) angle = 360 - angle;
  return angle;
}

function getRepAdvice(rep) {
  const advice = [];

  if (rep.minKneeAngle > 105) {
    advice.push("Go deeper on the squat.");
  }

  if (rep.minKneeAngle >= 90 && rep.minKneeAngle <= 105) {
    advice.push("Depth is acceptable, but you can go slightly deeper.");
  }

  if (rep.frames < 18) {
    advice.push("Slow down the lowering and rising phases.");
  }

  if (rep.frames > 90) {
    advice.push("Try to keep the movement more continuous.");
  }

  if (rep.score >= 85) {
    advice.push("Very solid rep overall.");
  }

  if (advice.length === 0) {
    advice.push("Good rep. Keep the chest stable and drive up evenly.");
  }

  return advice.join(" ");
}

function scoreRep(minKneeAngle, frames) {
  let score = 100;

  if (minKneeAngle > 120) score -= 35;
  else if (minKneeAngle > 105) score -= 20;
  else if (minKneeAngle > 90) score -= 10;

  if (frames < 18) score -= 20;
  else if (frames < 28) score -= 10;

  if (frames > 90) score -= 10;

  return Math.max(40, Math.min(100, score));
}

function qualityLabel(score) {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 70) return "Fair";
  return "Needs Improvement";
}

function updateSetSummaryBox() {
  const lines = workoutData.sets.map((set) => {
    const count = set.reps.length;
    const avgScore =
      count > 0
        ? (set.reps.reduce((sum, rep) => sum + rep.score, 0) / count).toFixed(1)
        : "--";

    return `Set ${set.setNumber}: ${count} reps | Avg Score: ${avgScore}`;
  });

  setSummaryBox.innerHTML = lines.join("<br>");
}

function finalizeSetSummary(setObj) {
  const count = setObj.reps.length;
  if (count === 0) {
    setObj.summary = {
      totalReps: 0,
      averageScore: 0,
      advice: "No reps recorded for this set."
    };
    return;
  }

  const averageScore =
    setObj.reps.reduce((sum, rep) => sum + rep.score, 0) / count;

  let advice = "Good work. Keep your movement controlled.";
  if (averageScore < 75) {
    advice = "Focus on depth and slower control during each rep.";
  } else if (averageScore < 85) {
    advice = "Solid set. Try to improve consistency and squat depth.";
  } else {
    advice = "Strong set. Depth and control look good overall.";
  }

  setObj.summary = {
    totalReps: count,
    averageScore: Number(averageScore.toFixed(1)),
    advice
  };
}

async function createPoseLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );

  poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task"
    },
    runningMode: "VIDEO",
    numPoses: 1
  });
}

async function startCamera() {
  resetWorkoutData();

  mediaStream = await navigator.mediaDevices.getUserMedia({
    video: true
  });

  video.srcObject = mediaStream;

  await new Promise((resolve) => {
    video.onloadedmetadata = () => resolve();
  });

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  running = true;
  lastVideoTime = -1;
  squatState = "UP";
  currentRepMinAngle = 180;
  currentRepFrames = [];

  startBtn.disabled = true;
  heroStartBtn.disabled = true;
  stopBtn.disabled = false;
  nextSetBtn.disabled = false;
  analysisBtn.disabled = true;

  setCountInput.disabled = true;
  targetRepsInput.disabled = true;

  statusText.textContent = "Camera started";
  predict();
}

function stopCamera() {
  running = false;

  if (mediaStream) {
    mediaStream.getTracks().forEach((track) => track.stop());
    mediaStream = null;
  }

  video.srcObject = null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  kneeAngleText.textContent = "--";
  statusText.textContent = "Camera stopped";

  startBtn.disabled = false;
  heroStartBtn.disabled = false;
  stopBtn.disabled = true;
  nextSetBtn.disabled = true;
  analysisBtn.disabled = false;

  setCountInput.disabled = false;
  targetRepsInput.disabled = false;

  workoutData.sets.forEach(finalizeSetSummary);
  localStorage.setItem("afSportWorkoutData", JSON.stringify(workoutData));
  updateSetSummaryBox();
}

function moveToNextSet() {
  finalizeSetSummary(workoutData.sets[currentSetIndex]);

  if (currentSetIndex < totalSets - 1) {
    currentSetIndex += 1;
    currentSetText.textContent = String(currentSetIndex + 1);
    repCountText.textContent = String(workoutData.sets[currentSetIndex].reps.length);
    statusText.textContent = `Moved to Set ${currentSetIndex + 1}`;
    squatState = "UP";
    currentRepMinAngle = 180;
    currentRepFrames = [];
  } else {
    statusText.textContent = "All sets completed. Stop camera to view analysis.";
  }

  updateSetSummaryBox();
}

function analyzeSquatRep(minAngle, frames) {
  const score = scoreRep(minAngle, frames);
  const rep = {
    repNumber: workoutData.sets[currentSetIndex].reps.length + 1,
    minKneeAngle: Number(minAngle.toFixed(1)),
    frames,
    quality: qualityLabel(score),
    score,
    advice: getRepAdvice({
      minKneeAngle: minAngle,
      frames,
      score
    })
  };

  workoutData.sets[currentSetIndex].reps.push(rep);
  repCountText.textContent = String(workoutData.sets[currentSetIndex].reps.length);
  updateSetSummaryBox();
}

function detectSquatCycle(angle) {
  currentRepMinAngle = Math.min(currentRepMinAngle, angle);
  currentRepFrames.push(angle);

  if (angle > 155 && squatState === "UP") {
    statusText.textContent = "Standing";
  }

  if (angle < 105 && squatState === "UP") {
    squatState = "DOWN";
    statusText.textContent = "Going Down";
  }

  if (angle < 90) {
    statusText.textContent = "Good Depth";
  }

  if (angle > 155 && squatState === "DOWN") {
    squatState = "UP";
    analyzeSquatRep(currentRepMinAngle, currentRepFrames.length);
    currentRepMinAngle = 180;
    currentRepFrames = [];
    statusText.textContent = "Rep Counted";
  }
}

function drawResults(result) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  const drawingUtils = new DrawingUtils(ctx);

  if (!result.landmarks || result.landmarks.length === 0) {
    ctx.restore();
    kneeAngleText.textContent = "--";
    statusText.textContent = "No person detected";
    return;
  }

  const landmarks = result.landmarks[0];

  drawingUtils.drawLandmarks(landmarks, {
    radius: 4,
    color: "#00FF00"
  });

  drawingUtils.drawConnectors(
    landmarks,
    PoseLandmarker.POSE_CONNECTIONS,
    {
      lineWidth: 3,
      color: "#FFFFFF"
    }
  );

  const leftHip = landmarks[23];
  const leftKnee = landmarks[25];
  const leftAnkle = landmarks[27];

  const angle = calculateAngle(leftHip, leftKnee, leftAnkle);
  kneeAngleText.textContent = angle.toFixed(1) + "°";

  detectSquatCycle(angle);

  const kneeX = leftKnee.x * canvas.width;
  const kneeY = leftKnee.y * canvas.height;

  ctx.save();
  ctx.translate(kneeX, kneeY);
  ctx.scale(-1, 1);
  ctx.fillStyle = "yellow";
  ctx.font = "24px Arial";
  ctx.fillText(`Knee: ${angle.toFixed(0)}°`, 10, 0);
  ctx.restore();

  ctx.restore();
}

async function predict() {
  if (!running) return;

  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const result = poseLandmarker.detectForVideo(video, performance.now());
    drawResults(result);
  }

  requestAnimationFrame(predict);
}

async function handleStart() {
  try {
    statusText.textContent = "Loading model...";
    if (!poseLandmarker) {
      await createPoseLandmarker();
    }
    await startCamera();
  } catch (error) {
    console.error(error);
    statusText.textContent = "Camera start failed";
  }
}

startBtn.addEventListener("click", handleStart);
heroStartBtn.addEventListener("click", handleStart);

stopBtn.addEventListener("click", () => {
  stopCamera();
});

nextSetBtn.addEventListener("click", () => {
  moveToNextSet();
});

analysisBtn.addEventListener("click", () => {
  localStorage.setItem("afSportWorkoutData", JSON.stringify(workoutData));
  window.location.href = "analysis.html";
});

resetWorkoutData();