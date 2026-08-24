let video;
let handpose;
let predictions = [];
let particles = [];
let modelReady = false;
let prevIndexPos = null;
let currentColor = 0; // 0-6 for different colors
let drawingLayer; // Graphics layer for permanent drawing

// Smoothing variables
let smoothedPos = null;
let positionHistory = [];
const historySize = 10; // Number of frames to average
const smoothingFactor = 0.7; // 0 = no smoothing, 1 = max smoothing

// Tracking-loss grace period: briefly missed frames (a flicker in the
// model's prediction) shouldn't reset smoothing/position state, or the
// stroke breaks constantly while gliding.
let handLostFrames = 0;
const maxHandLostFrames = 8;

// Color palettes
const colorPalettes = [
  { name: "Purple", color: [150, 50, 200] },
  { name: "Blue", color: [50, 150, 255] },
  { name: "Cyan", color: [0, 255, 255] },
  { name: "Green", color: [50, 255, 150] },
  { name: "Pink", color: [255, 100, 200] },
  { name: "Orange", color: [255, 150, 50] },
  { name: "White", color: [255, 255, 255] }
];

// Particle class for drawing trail
class Particle {
  constructor(x, y, color) {
    this.pos = createVector(x, y);
    this.size = random(10, 18);
    this.color = color;
  }

  display() {
    noStroke();
    let [r, g, b] = this.color;

    // Main particle
    fill(r, g, b, 200);
    circle(this.pos.x, this.pos.y, this.size);

    // Glow effect
    fill(r, g, b, 80);
    circle(this.pos.x, this.pos.y, this.size * 1.8);
  }
}

// Function to detect fist pose (all fingers curled)
function isFist(hand) {
  // Get palm center (average of palm landmarks)
  let palmCenter = createVector(0, 0);
  for (let i = 0; i < 5; i++) {
    palmCenter.add(hand[i]);
  }
  palmCenter.div(5);

  // Check if all fingertips are close to palm center (curled fingers)
  let fingertips = [4, 8, 12, 16, 20]; // thumb, index, middle, ring, pinky tips
  let curledCount = 0;

  for (let tip of fingertips) {
    let tipPos = hand[tip];
    let distance = p5.Vector.dist(palmCenter, createVector(tipPos[0], tipPos[1]));
    if (distance < 80) { // threshold for curled finger
      curledCount++;
    }
  }

  return curledCount >= 4; // at least 4 fingers curled (allowing thumb flexibility)
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  
  // Create off-screen graphics layer for permanent drawing
  drawingLayer = createGraphics(windowWidth, windowHeight);
  drawingLayer.clear();
  
  // Create video capture
  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide();
  
  // Initialize handpose model
  handpose = ml5.handpose(video, modelLoaded);
  
  // Listen for predictions
  handpose.on("predict", (results) => {
    predictions = results;
  });
  
  background(0);
}

function modelLoaded() {
  console.log("Handpose model loaded!");
  modelReady = true;
}

function draw() {
  // Draw black background
  background(0);
  
  // Draw the permanent drawing layer
  image(drawingLayer, 0, 0);
  
  // Display current particles
  for (let particle of particles) {
    particle.display();
  }
  
  // Drawing with index finger
  if (predictions.length > 0) {
    let hand = predictions[0].landmarks;

    // Check for fist pose to clear canvas
    if (isFist(hand)) {
      drawingLayer.clear();
      particles = [];
      // Reset drawing state
      prevIndexPos = null;
      positionHistory = [];
      smoothedPos = null;
      handLostFrames = 0;
    } else {
      handLostFrames = 0;

      let indexTip = hand[8];
      // Handpose landmarks are in the video's native capture resolution,
      // which can differ from the display size set via video.size(). Using
      // the wrong source range here scales finger movement incorrectly and
      // makes frame-to-frame jumps look much bigger than they really are.
      let vidW = video.elt.videoWidth || 640;
      let vidH = video.elt.videoHeight || 480;

      // Map video coordinates to full canvas size and mirror horizontally
      let rawX = map(indexTip[0], 0, vidW, width, 0);
      let rawY = map(indexTip[1], 0, vidH, 0, height);

      let rawPos = createVector(rawX, rawY);

      // Add to position history
      positionHistory.push(rawPos);
      if (positionHistory.length > historySize) {
        positionHistory.shift();
      }

      // Calculate average position for smoothing
      let avgX = 0;
      let avgY = 0;
      for (let pos of positionHistory) {
        avgX += pos.x;
        avgY += pos.y;
      }
      avgX /= positionHistory.length;
      avgY /= positionHistory.length;

      let avgPos = createVector(avgX, avgY);

      // Apply exponential smoothing
      if (smoothedPos === null) {
        smoothedPos = avgPos.copy();
      } else {
        smoothedPos.x = lerp(avgPos.x, smoothedPos.x, smoothingFactor);
        smoothedPos.y = lerp(avgPos.y, smoothedPos.y, smoothingFactor);
      }

      let x = smoothedPos.x;
      let y = smoothedPos.y;

      // Create current position vector
      let currentPos = createVector(x, y);

      // If we have a previous position, draw between them
      if (prevIndexPos) {
        let distance = p5.Vector.dist(currentPos, prevIndexPos);

        // Draw continuously if not jumping too far (guards against real
        // teleports, e.g. hand tracking snapping to a different hand).
        // Scaled to canvas size so a fast glide isn't mistaken for a jump.
        let maxJumpDistance = dist(0, 0, width, height) * 0.12;
        if (distance < maxJumpDistance) {
          let [r, g, b] = colorPalettes[currentColor].color;

          // Draw on permanent layer with smooth line
          drawingLayer.strokeWeight(12);
          drawingLayer.stroke(r, g, b, 220);
          drawingLayer.line(prevIndexPos.x, prevIndexPos.y, currentPos.x, currentPos.y);

          // Add subtle glow
          drawingLayer.strokeWeight(18);
          drawingLayer.stroke(r, g, b, 60);
          drawingLayer.line(prevIndexPos.x, prevIndexPos.y, currentPos.x, currentPos.y);
        }
      }

      // Update previous position
      prevIndexPos = currentPos.copy();

      // Draw cursor indicator at fingertip
      noFill();
      let [r, g, b] = colorPalettes[currentColor].color;
      stroke(r, g, b, 200);
      strokeWeight(3);
      circle(x, y, 30);

      // Inner cursor dot
      fill(r, g, b);
      noStroke();
      circle(x, y, 10);
    }
  } else {
    // Keep previous position if no hand detected briefly to avoid gaps.
    // Only reset smoothing/position state once the hand has been missing
    // for several consecutive frames, so a single dropped detection
    // (common while gliding quickly) doesn't cut the stroke.
    handLostFrames++;
    if (handLostFrames > maxHandLostFrames) {
      positionHistory = [];
      smoothedPos = null;
      prevIndexPos = null;
    }
    particles = [];
  }
  
  // Draw webcam preview in bottom-right corner
  let previewWidth = 160;
  let previewHeight = 120;
  let margin = 20;

  push();
  translate(width - previewWidth - margin, height - previewHeight - margin);

  // Border
  let [r, g, b] = colorPalettes[currentColor].color;
  stroke(r, g, b, 200);
  strokeWeight(3);
  noFill();
  rect(-2, -2, previewWidth + 4, previewHeight + 4);

  // Mirrored video
  push();
  translate(previewWidth, 0);
  scale(-1, 1);
  image(video, 0, 0, previewWidth, previewHeight);
  pop();
  pop();
  
// Display color palette selector at top
let paletteY = 30;
let paletteX = width / 2 - (colorPalettes.length * 45) / 2;

  for (let i = 0; i < colorPalettes.length; i++) {
    let [r, g, b] = colorPalettes[i].color;

    // Color swatch
    if (i === currentColor) {
      // Highlight current color
      stroke(255);
      strokeWeight(3);
    } else {
      stroke(100);
      strokeWeight(1);
    }
    fill(r, g, b);
    circle(paletteX + i * 45, paletteY, 30);

    // Color name
    noStroke();
    fill(255, 150);
    textSize(10);
    textAlign(CENTER);
    text(i + 1, paletteX + i * 45, paletteY + 25);
  }

  // Instructions
  if (!modelReady) {
    fill(255);
    noStroke();
    textSize(20);
    textAlign(CENTER, CENTER);
    text("Loading hand tracking model...", width / 2, height / 2);
  } else if (predictions.length === 0) {
    fill(255, 200);
    noStroke();
    textSize(18);
    textAlign(CENTER, CENTER);
    text("✋ Show your hand to start drawing", width / 2, height / 2);
    textSize(14);
    text("Press 1-7 to change colors • Make a fist ✊ to clear", width / 2, height / 2 + 30);
  }

  // Info
  fill(255, 150);
  noStroke();
  textSize(12);
  textAlign(LEFT, TOP);
  text(`Color: ${colorPalettes[currentColor].name} | Press 1-7 to change | Make a fist ✊ to clear`, 10, 10);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  // Recreate drawing layer with new size
  let oldLayer = drawingLayer;
  drawingLayer = createGraphics(windowWidth, windowHeight);
  drawingLayer.image(oldLayer, 0, 0);
}

// Keyboard controls
function keyPressed() {
  // Clear canvas
  if (key === 'c' || key === 'C') {
    drawingLayer.clear();
    particles = [];
    background(0);
  }
  
  // Change colors with number keys 1-7
  if (key >= '1' && key <= '7') {
    currentColor = parseInt(key) - 1;
  }
}