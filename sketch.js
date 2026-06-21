// 🦠 生物藝術裝置 — DJ 演出流動終極優化控制版
// 控制指令：按 [H] 開關控制面板 | [C] 切換色彩主題 | [R] 重置舞台系統

let capture;
let mic, fft;
let organisms = [];
let glowLayer;
let scaleFactor = 6;
let shockwaves = [];

// 音頻平滑緩衝變數
let smoothVol = 0;
let smoothBass = 0;
let smoothMid = 0;
let smoothTreble = 0;
let volMin = 1.0;
let volMax = 0.05;

// 手部動態追蹤變數
let prevImg;
let handPos;
let handVel;
let handActive = false;

// 參數控制矩陣
let params = {
  colorTheme: 0,
  glowFade: 12,           // 發光層清除率
  handRadius: 200,        // 手部感應半徑
  flowStrength: 0.35,     // 基礎流場強度
  audioGain: 1.0,         // 音頻增益
  maxOrganisms: 450,      // 當前運算粒子上限
  showPanel: true         // 面板顯示開關
};

// DOM 控制元件群
let domElements = [];
let panelContainer;

// VJ 色彩主題矩陣 (HSB)
const COLOR_THEMES = [
  { relax: 195, excite: 345, midTone: 270, name: "Cyberpunk (電馭深藍 ➔ 狂暴紅)" },
  { relax: 145, excite: 20,  midTone: 75,  name: "Bio-Luminescent (螢光綠 ➔ 熔岩橘)" },
  { relax: 260, excite: 55,  midTone: 310, name: "Laser Rave (雷射紫 ➔ 霓虹黃)" }
];

function setup() {
  // 建立全網頁尺寸畫布
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1);

  // 初始化視訊捕捉
  capture = createCapture(VIDEO);
  capture.size(width / scaleFactor, height / scaleFactor);
  capture.hide();

  // 初始化音頻感知
  mic = new p5.AudioIn();
  mic.start();
  fft = new p5.FFT(0.85, 256); 
  fft.setInput(mic);

  // 初始化發光圖層
  glowLayer = createGraphics(width, height);
  glowLayer.colorMode(HSB, 360, 100, 100, 100);

  // 初始化動態追蹤向量
  handPos = createVector(width / 2, height / 2);
  handVel = createVector(0, 0);

  // 預先產生最大上限的粒子
  for (let i = 0; i < 600; i++) {
    organisms.push(new Organism(random(width), random(height)));
  }

  // 建立控制面板 GUI
  createControlPanel();

  colorMode(HSB, 360, 0, 100, 100);
}

function draw() {
  background(0, 0, 3, 15); 

  // 1. 音頻數據非線性處理
  let bass = fft.getEnergy("bass");
  let mid = fft.getEnergy("mid");
  let treble = fft.getEnergy("treble");
  let vol = mic.getLevel();

  volMin = min(volMin * 0.999 + vol * 0.001, vol);
  volMax = max(volMax * 0.995, vol, 0.06);
  let normVol = constrain(map(vol, volMin, volMax, 0, 1), 0, 1);

  // 套用面板音頻增益
  normVol = constrain(normVol * params.audioGain, 0, 1);
  bass = constrain(bass * params.audioGain, 0, 255);
  mid = constrain(mid * params.audioGain, 0, 255);
  treble = constrain(treble * params.audioGain, 0, 255);

  smoothVol = lerp(smoothVol, normVol, 0.15);
  smoothBass = lerp(smoothBass, bass, 0.18);
  smoothMid = lerp(smoothMid, mid, 0.15);
  smoothTreble = lerp(smoothTreble, treble, 0.12);

  let isBeat = (bass > 205 && frameCount % 6 === 0);

  // 2. 影像更新與手部視覺運算
  let img = capture.get();
  img.loadPixels();
  processHandTracking(img);
  
  // 同步面板即時數值
  if (params.showPanel) {
    updateSliderValues();
  }

  glowLayer.background(0, 0, 0, params.glowFade);

  // 3. 有機衝擊波生成
  if (isBeat) {
    if (handActive && random(1) > 0.3) {
      shockwaves.push(new Shockwave(handPos.x, handPos.y, smoothBass));
    } else if (random(1) > 0.5) {
      shockwaves.push(new Shockwave(random(width * 0.2, width * 0.8), random(height * 0.2, height * 0.8), smoothBass));
    }
  }
  
  for (let i = shockwaves.length - 1; i >= 0; i--) {
    shockwaves[i].update();
    if (shockwaves[i].isDead()) shockwaves.splice(i, 1);
  }

  // 4. 生物群體計算與分層渲染（依據 Slider 限制渲染數量）
  if (img.pixels.length > 0) {
    for (let i = 0; i < params.maxOrganisms; i++) {
      organisms[i].update(img, smoothBass, smoothMid, smoothTreble, smoothVol, shockwaves);
      organisms[i].display(glowLayer, smoothBass, smoothMid, smoothTreble, smoothVol);
    }
  }

  // 5. 渲染衝擊波到發光層
  for (let sw of shockwaves) {
    sw.display(glowLayer, smoothMid);
  }

  // 6. 混合模式疊加
  blendMode(ADD);
  image(glowLayer, 0, 0);
  blendMode(BLEND); 

  // 繪製手部追蹤提示點（僅在面板開啟時顯示，便於 VJ 現場對位）
  if (params.showPanel && handActive) {
    fill(COLOR_THEMES[params.colorTheme].excite, 90, 100, 50);
    noStroke();
    ellipse(handPos.x, handPos.y, 20 + handVel.mag() * 2);
    stroke(COLOR_THEMES[params.colorTheme].excite, 90, 100, 30);
    noFill();
    ellipse(handPos.x, handPos.y, params.handRadius * 2);
  }
}

// ── 🎯 高階差分動態追蹤演算法 ─────────────────────────────────────
function processHandTracking(currentImg) {
  if (!prevImg) {
    prevImg = currentImg.get();
    return;
  }
  prevImg.loadPixels();

  let sumX = 0, sumY = 0, motionPixelsCount = 0;
  let camW = currentImg.width;
  let camH = currentImg.height;

  // 跨步幅掃描，降低 CPU 消耗，過濾現場高頻雜訊
  for (let y = 0; y < camH; y += 3) { 
    for (let x = 0; x < camW; x += 3) {
      let loc = (x + y * camW) * 4;
      let diff = dist(currentImg.pixels[loc], currentImg.pixels[loc+1], currentImg.pixels[loc+2], 
                      prevImg.pixels[loc], prevImg.pixels[loc+1], prevImg.pixels[loc+2]);
      if (diff > 55) { 
        sumX += (camW - x - 1); // 鏡像修正
        sumY += y;
        motionPixelsCount++;
      }
    }
  }

  // 若動態像素超過閾值，代表捕捉到舞者/DJ 手部揮動
  if (motionPixelsCount > 20) {
    let targetX = (sumX / motionPixelsCount) * scaleFactor;
    let targetY = (sumY / motionPixelsCount) * scaleFactor;
    let nextHandPos = createVector(targetX, targetY);
    let currentVel = p5.Vector.sub(nextHandPos, handPos);
    currentVel.limit(40); 
    
    handVel = p5.Vector.lerp(handVel, currentVel, 0.25);
    handPos = p5.Vector.lerp(handPos, nextHandPos, 0.2);
    handActive = true;
  } else {
    handVel.mult(0.8); 
    handActive = false;
  }
  prevImg = currentImg.get();
}

// ── 🛠️ 原生 DOM 高階控制面板建立 ──────────────────────────────────
function createControlPanel() {
  panelContainer = createDiv('');
  panelContainer.position(20, 20);
  panelContainer.style('background-color', 'rgba(0, 0, 5, 0.82)');
  panelContainer.style('padding', '20px');
  panelContainer.style('border-radius', '10px');
  panelContainer.style('font-family', 'monospace');
  panelContainer.style('color', '#fff');
  panelContainer.style('border', '1px solid rgba(255,255,255,0.15)');
  panelContainer.style('width', '320px');
  panelContainer.style('z-index', '9999');

  createLabel("🧬 VJ LIVE CONTROLLER PANEL", true);
  createLabel("快捷鍵: [H] 隱藏面板 | [C] 切換色系 | [R] 重置");

  // 1. 煙霧殘影感
  createLabel("煙霧殘影感 (Glow Fade):", false, "fade-lbl");
  let fadeSlider = createSlider(2, 45, params.glowFade, 1);
  fadeSlider.parent(panelContainer);
  fadeSlider.input(() => params.glowFade = fadeSlider.value());
  domElements.push(fadeSlider);

  // 2. 手部排斥半徑
  createLabel("手部感應半徑 (Hand Radius):", false, "hand-lbl");
  let handSlider = createSlider(50, 450, params.handRadius, 5);
  handSlider.parent(panelContainer);
  handSlider.input(() => params.handRadius = handSlider.value());
  domElements.push(handSlider);

  // 3. 流場驅動強度
  createLabel("有機流動強度 (Flow Force):", false, "flow-lbl");
  let flowSlider = createSlider(0.05, 1.2, params.flowStrength, 0.05);
  flowSlider.parent(panelContainer);
  flowSlider.input(() => params.flowStrength = flowSlider.value());
  domElements.push(flowSlider);

  // 4. 現場音頻增益
  createLabel("現場音頻增益 (Audio Gain):", false, "gain-lbl");
  let gainSlider = createSlider(0.5, 3.0, params.audioGain, 0.1);
  gainSlider.parent(panelContainer);
  gainSlider.input(() => params.audioGain = gainSlider.value());
  domElements.push(gainSlider);

  // 5. 畫面粒子總量
  createLabel("生態細胞總量 (Organisms):", false, "num-lbl");
  let numSlider = createSlider(50, 600, params.maxOrganisms, 10);
  numSlider.parent(panelContainer);
  numSlider.input(() => params.maxOrganisms = numSlider.value());
  domElements.push(numSlider);
  
  // 加上色系提示
  let themeLabel = createDiv(`當前色系主題: ${COLOR_THEMES[params.colorTheme].name}`);
  themeLabel.parent(panelContainer);
  themeLabel.id("theme-display-lbl");
  themeLabel.style('margin-top', '15px');
  themeLabel.style('color', '#00ffcc');
}

function createLabel(txt, isTitle = false, id = null) {
  let lbl = createDiv(txt);
  lbl.parent(panelContainer);
  if (id) lbl.id(id);
  lbl.style('margin-bottom', '5px');
  lbl.style('margin-top', '10px');
  if (isTitle) {
    lbl.style('font-weight', 'bold');
    lbl.style('border-bottom', '1px solid #444');
    lbl.style('padding-bottom', '5px');
    lbl.style('color', '#ff0055');
  } else {
    lbl.style('color', '#bbb');
  }
}

function updateSliderValues() {
  select("#fade-lbl").html(`煙霧殘影感 (Glow Fade): <b>${params.glowFade}</b>`);
  select("#hand-lbl").html(`手部感應半徑 (Hand Radius): <b>${params.handRadius} px</b>`);
  select("#flow-lbl").html(`有機流動強度 (Flow Force): <b>${params.flowStrength.toFixed(2)}</b>`);
  select("#gain-lbl").html(`現場音頻增益 (Audio Gain): <b>${params.audioGain.toFixed(1)}x</b>`);
  select("#num-lbl").html(`生態細胞總量 (Organisms): <b>${params.maxOrganisms}</b>`);
  select("#theme-display-lbl").html(`當前色系主題: <br><span style='color:#fff'>${COLOR_THEMES[params.colorTheme].name}</span>`);
}

// ── 🦠 最佳化生物群落類別 ──────────────────────────────────────────
class Organism {
  constructor(x, y) {
    this.pos = createVector(x, y);
    this.vel = p5.Vector.random2D();
    this.acc = createVector(0, 0);
    this.handDivergence = random(0.6, 1.4);
    
    let depthRand = random(1);
    if (depthRand > 0.88) {
      this.layerType = "foreground"; 
      this.zScale = random(1.6, 2.4); 
    } else if (depthRand > 0.35) {
      this.layerType = "midground";  
      this.zScale = random(0.8, 1.2); 
    } else {
      this.layerType = "background"; 
      this.zScale = random(0.2, 0.5);
    }

    this.dna = {
      maxSpeed: random(1.2, 3.0) * this.zScale,
      baseSize: random(5, 8) * this.zScale,
      angleOffset: random(TWO_PI),
      noiseScale: random(0.002, 0.005),
      whipLength: floor(random(4, 8)) 
    };

    this.history = []; 
    this.localHueOffset = 0; 
  }

  applyForce(force) {
    this.acc.add(force);
  }

  update(img, bass, mid, treble, vol, sWaves) {
    // A. 流場驅動 (套用面板 flowStrength)
    let angle = noise(this.pos.x * this.dna.noiseScale, this.pos.y * this.dna.noiseScale, frameCount * 0.003 + this.dna.angleOffset) * TWO_PI * 2.5;
    let flow = p5.Vector.fromAngle(angle).mult(params.flowStrength * 1.5 * this.zScale);
    this.applyForce(flow);

    // B. 精準相機差分/手部物理感應
    let currentHandRadius = params.handRadius;
    let handDist = dist(handPos.x, handPos.y, this.pos.x, this.pos.y);
    
    if (handActive && handDist < currentHandRadius && this.layerType !== "background") {
      let speedMag = handVel.mag();
      
      // 1. 動能排斥
      let push = p5.Vector.sub(this.pos, handPos);
      let forceStrength = map(handDist, 0, currentHandRadius, 6 * this.zScale, 0);
      push.setMag(forceStrength + speedMag * 0.3);
      this.applyForce(push);

      // 2. 切向渦流力
      let tangent = createVector(-push.y, push.x).normalize();
      let dot = handVel.dot(tangent);
      tangent.mult((dot > 0 ? 1 : -1) * speedMag * 0.25 * this.zScale);
      this.applyForce(tangent);

      this.localHueOffset = lerp(this.localHueOffset, map(speedMag, 0, 30, 40, 140), 0.25);
    } else {
      this.localHueOffset = lerp(this.localHueOffset, 0, 0.04);
    }

    // C. 衝擊波物理推力
    for (let sw of sWaves) {
      let d = dist(this.pos.x, this.pos.y, sw.pos.x, sw.pos.y);
      if (d > sw.radius - 30 && d < sw.radius + 30) {
        let pushForce = p5.Vector.sub(this.pos, sw.pos);
        pushForce.setMag(map(d, sw.radius - 30, sw.radius + 30, sw.speed * 0.6, 0.1));
        this.applyForce(pushForce);
      }
    }

    // D. Bass 爆發瞬態
    if (bass > 195 && this.layerType !== "background") {
      this.applyForce(p5.Vector.random2D().mult(bass * 0.04 * this.zScale));
    }

    // 幾何更新
    this.vel.add(this.acc);
    let currentMaxSpeed = this.dna.maxSpeed + (vol * 8) + (bass * 0.01);
    this.vel.limit(currentMaxSpeed);
    this.pos.add(this.vel);
    this.acc.mult(0);

    // 螢幕尺寸穿梭自適應
    if (this.pos.x < 0) { this.pos.x = width; this.history = []; }
    if (this.pos.x > width) { this.pos.x = 0; this.history = []; }
    if (this.pos.y < 0) { this.pos.y = height; this.history = []; }
    if (this.pos.y > height) { this.pos.y = 0; this.history = []; }

    if (this.layerType !== "background") {
      this.history.push(this.pos.copy());
      if (this.history.length > this.dna.whipLength) this.history.shift();
    }
  }

  display(layer, bass, mid, treble, vol) {
    let theme = COLOR_THEMES[params.colorTheme];
    let emotionFactor = constrain(pow(vol, 1.2) + (mid * 0.001), 0, 1);
    let baseHue = lerp(theme.relax, theme.excite, emotionFactor);
    let hue = (baseHue + this.localHueOffset) % 360;

    if (treble > 190 && random(1) > 0.7) {
      hue = theme.midTone;
    }

    let outerSize = this.dna.baseSize + (vol * 35 * this.zScale) + (bass * 0.03);
    let nucleusSize = outerSize * 0.35;

    // 1. 能量鞭毛
    if (this.layerType !== "background" && this.history.length > 1) {
      layer.noFill();
      layer.stroke(hue, 90, 100, map(treble, 0, 255, 20, 70));
      layer.strokeWeight(map(treble, 0, 255, 1, 3.5) * this.zScale);
      layer.beginShape();
      for (let i = 0; i < this.history.length; i++) {
        let wave = sin(frameCount * 0.3 + i) * map(treble, 0, 255, 0, 4);
        layer.vertex(this.history[i].x + wave, this.history[i].y + wave);
      }
      layer.endShape();
    }

    // 2. 細胞質發光
    layer.noStroke();
    if (this.layerType === "background") {
      layer.fill(hue, 80, 80, 15);
      layer.ellipse(this.pos.x, this.pos.y, outerSize * 0.8);
    } else {
      layer.fill(hue, 90, 100, map(vol, 0, 1, 40, 80));
      layer.ellipse(this.pos.x, this.pos.y, outerSize);
    }

    // 3. 亮點核心
    if (this.layerType !== "background") {
      noStroke();
      fill(hue, 15, 100, 95);
      let jitter = (bass > 200) ? random(-2, 2) : 0;
      ellipse(this.pos.x + jitter, this.pos.y + jitter, nucleusSize);
    }
  }
}

// ── ⚡ 撕裂感節奏衝擊波 ───────────────────────────────────────
class Shockwave {
  constructor(x, y, bass) {
    this.pos = createVector(x, y);
    this.radius = 10;
    this.maxRadius = random(200, 400) + (bass * 0.5);
    this.alpha = 100;
    this.speed = map(bass, 0, 255, 12, 24);
    this.seed = random(1000);
  }

  update() {
    this.radius += this.speed;
    this.alpha = map(this.radius, 10, this.maxRadius, 100, 0);
  }

  isDead() {
    return this.radius >= this.maxRadius || this.alpha <= 0;
  }

  display(layer, mid) {
    layer.noFill();
    layer.strokeWeight(random(3, 6));
    layer.stroke(COLOR_THEMES[params.colorTheme].excite, 90, 100, this.alpha);
    
    layer.beginShape();
    let totalPoints = 45;
    for (let i = 0; i < totalPoints; i++) {
      let angle = map(i, 0, totalPoints, 0, TWO_PI);
      let rOffset = noise(cos(angle) + this.seed, sin(angle) + this.seed, frameCount * 0.04) * map(mid, 0, 255, 0, 50);
      let r = this.radius + rOffset;
      layer.vertex(this.pos.x + cos(angle) * r, this.pos.y + sin(angle) * r);
    }
    layer.endShape(CLOSE);
  }
}

// ── ⌨️ 控制交互映射 ───────────────────────────────────────────
function keyPressed() {
  if (key === 'h' || key === 'H') {
    params.showPanel = !params.showPanel;
    if (params.showPanel) panelContainer.show();
    else panelContainer.hide();
  }
  if (key === 'c' || key === 'C') {
    params.colorTheme = (params.colorTheme + 1) % COLOR_THEMES.length;
  }
  if (key === 'r' || key === 'R') {
    for (let o of organisms) o.pos.set(random(width), random(height));
    shockwaves = [];
  }
}

// ── 📐 全網頁自適應幾何縮放 ──────────────────────────────────────
function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  glowLayer.resizeCanvas(windowWidth, windowHeight);
  
  // 重新錨定相機流體像素維度，防止投影拉伸變形
  capture.size(width / scaleFactor, height / scaleFactor);
}