/* 만천초 3D 참석/불참 문 — Three.js 로비 씬
 * three@0.160.0 (index.html importmap) 기반 WebGL.
 *
 * 구성
 *  - 문 밖(gate): 정면 양문 입구와 간판. 이름을 넣으면 문이 열리며 카메라가 로비로 들어간다.
 *  - 로비(lobby): 정면 상단 플랜카드, 왼쪽 ⭕ 참석문(골드/에메랄드), 오른쪽 ❌ 불참문(블루/바이올렛).
 *  - 캐릭터: 기존 만천초 교육시청의 걷기 스프라이트(char_boy_* / char_girl_*)를 빌보드로 사용.
 *  - 문 선택 연출: 문 열림 + 포털 빛 + 3D 반짝 파티클(불참은 캐릭터가 문 너머로 달려 나감).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

const FONT = '"Noto Sans KR","Noto Sans CJK KR","Malgun Gothic","Apple SD Gothic Neo","NanumGothic",sans-serif';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function texFromCanvas(c, { aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}
function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
function fitFont(g, text, maxW, startSize, minSize, weight, family) {
  let size = startSize;
  for (;;) {
    g.font = `${weight} ${size}px ${family}`;
    if (g.measureText(text).width <= maxW || size <= minSize) break;
    size -= 2;
  }
  return size;
}
function drawBulb(g, x, y, r, color) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r * 3.4);
  gr.addColorStop(0, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.35, color);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.beginPath(); g.arc(x, y, r * 3.4, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fffdf0';
  g.beginPath(); g.arc(x, y, r * 0.75, 0, Math.PI * 2); g.fill();
}
function drawStar(g, cx, cy, r, color, glow) {
  g.save();
  if (glow) { g.shadowColor = glow; g.shadowBlur = 16; }
  g.fillStyle = color;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.36;
    const px = cx + Math.cos(a) * rr, py = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath(); g.fill();
  g.restore();
}

/* 레이아웃 프리셋: 화면 비율에 따라 무대 배치와 카메라 거리를 맞춘다. */
const STAGE_BASE = {
  L: { WW: 20.0, WH: 8.8, DX: 5.65, DW: 2.95, DH: 3.9, PW: 3.1, PH: 1.0, NW: 3.15, NH: 0.40, BW: 9.4, BH: 2.5, BWY: 7.13, MED: 1.55, WELW: 3.9, WELH: 0.62 },
  M: { WW: 14.4, WH: 8.8, DX: 4.15, DW: 2.15, DH: 3.65, PW: 2.5, PH: 0.9, NW: 2.55, NH: 0.37, BW: 7.6, BH: 2.3, BWY: 6.95, MED: 1.3, WELW: 3.2, WELH: 0.56 },
  P: { WW: 8.4, WH: 7.5, DX: 2.2, DW: 1.5, DH: 3.2, PW: 1.98, PH: 0.76, NW: 2.05, NH: 0.32, BW: 5.45, BH: 1.66, BWY: 5.68, MED: 1.0, WELW: 2.55, WELH: 0.44 },
};
const WALL_Z = -12;

function computeLayout(w, h) {
  const aspect = w / Math.max(1, h);
  const bucket = aspect < 0.9 ? 'P' : (aspect < 1.35 ? 'M' : 'L');
  const B = STAGE_BASE[bucket];
  const L = Object.assign({}, B, { bucket, aspect });
  // 문 위 명판 위치: 문 꼭대기 바로 위 → 네온 간판 → 플랜카드
  L.PY = L.DH + 0.42 + L.PH / 2;
  L.NY = L.DH + 0.42 + L.PH + 0.07 + L.NH / 2;
  L.MEDY = L.DH * 0.60;
  L.WELY = L.MEDY - L.MED / 2 - 0.35 - L.WELH / 2;
  if (bucket === 'L') { L.MEDY = 3.75; L.WELY = 2.3; }
  if (bucket === 'M') { L.MEDY = 3.6; L.WELY = 2.25; }
  /* 카메라 구도: 폭(무대 전체)과 높이(최소 12.6m) 중 큰 쪽을 맞춰 거리를 정하고,
     화면 맨 위에는 HUD·플랜카드 윗변이 들어오도록 시선(lookY)을 잡는다. */
  const fovIn = bucket === 'P' ? 50 : 46;
  const halfTan = Math.tan((fovIn * Math.PI / 180) / 2);
  const fitW = bucket === 'P' ? 2 * (L.DX + L.DW / 2) + 0.5 : L.WW + (bucket === 'L' ? 2.3 : 0.9);
  const visHmin = bucket === 'P' ? 12.4 : 12.6;
  const D = Math.max(fitW / (2 * halfTan * aspect), visHmin / (2 * halfTan));
  const visH = D * 2 * halfTan;
  L.camZ = WALL_Z + D;
  L.fovIn = fovIn;
  L.camY = bucket === 'P' ? 2.6 : 2.9;
  const topEdgeTarget = bucket === 'P' ? 8.9 : L.WH + 1.05;
  L.lookY = topEdgeTarget - visH / 2;
  L.boundX = L.WW / 2 - 0.85;
  const slope = (L.lookY - L.camY) / D;
  const kBot = Math.max(0.05, halfTan - slope);
  const dMin = (L.camY + 0.05) / kBot;            // 발끝이 화면 안에 들어오는 가장 가까운 거리
  const dCenter = (L.camY + 0.35) / kBot;
  L.zMax = L.camZ - dMin;
  L.centerZ = Math.max(-9.0, Math.min(L.camZ - dCenter, L.zMax - 0.35));

  const fovOut = 46;
  const fitWOut = aspect < 0.9 ? 6.8 : 11.0;
  const dOut = fitWOut / (2 * Math.tan((fovOut * Math.PI / 180) / 2) * aspect);
  L.fovOut = fovOut;
  L.camOutZ = 5 + Math.max(7.0, dOut);
  L.camOutY = 2.35;
  L.camOutLookY = aspect < 0.9 ? -1.4 : 3.22;
  L.camOutLookX = aspect < 0.9 ? 0 : -1.15;
  return L;
}

export function createLobbyScene(container, opts = {}) {
  /* ───────────────────────── renderer / scene ───────────────────────── */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  if (!renderer.getContext()) throw new Error('WebGL을 시작하지 못했습니다.');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = false;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1);

  const scene = new THREE.Scene();
  scene.background = makeSkyTexture();

  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 220);
  const camPos = new THREE.Vector3(0, 2.35, 20);
  const camLook = new THREE.Vector3(0, 3.0, 5);

  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();
  } catch (e) { /* env 없이도 동작 */ }

  /* ───────────────────────── 캔버스 텍스처 ───────────────────────── */
  const logoImage = new Image();
  let logoReady = false;
  logoImage.onload = () => { logoReady = true; redrawLogoTextures(); };
  logoImage.src = opts.logoUrl || './assets/mancheon-logo.png';

  const T = {};
  const bannerInfo = { title: '2027년 송년회', dateText: '2027. 12. 24. (금) 18:00', location: '만천초등학교 체육관', note: '', example: false };

  T.bannerCanvas = makeCanvas(1400, 400);
  T.banner = texFromCanvas(T.bannerCanvas, { aniso });
  T.plaque = { attend: makeCanvas(768, 260), absent: makeCanvas(768, 260) };
  T.plaqueTex = { attend: texFromCanvas(T.plaque.attend, { aniso }), absent: texFromCanvas(T.plaque.absent, { aniso }) };
  T.neon = { attend: makeCanvas(1024, 140), absent: makeCanvas(1024, 140) };
  T.neonTex = { attend: texFromCanvas(T.neon.attend, { aniso }), absent: texFromCanvas(T.neon.absent, { aniso }) };
  T.leaf = {
    attend: { L: makeCanvas(384, 1024), R: makeCanvas(384, 1024) },
    absent: { L: makeCanvas(384, 1024), R: makeCanvas(384, 1024) },
  };
  T.leafTex = {
    attend: { L: texFromCanvas(T.leaf.attend.L, { aniso }), R: texFromCanvas(T.leaf.attend.R, { aniso }) },
    absent: { L: texFromCanvas(T.leaf.absent.L, { aniso }), R: texFromCanvas(T.leaf.absent.R, { aniso }) },
  };
  T.portal = { attend: makeCanvas(512, 512), absent: makeCanvas(512, 512) };
  T.portalTex = { attend: texFromCanvas(T.portal.attend), absent: texFromCanvas(T.portal.absent) };
  T.glowCanvas = makeCanvas(256, 256);
  T.glow = texFromCanvas(T.glowCanvas);
  T.welcomeCanvas = makeCanvas(1024, 168);
  T.welcome = texFromCanvas(T.welcomeCanvas, { aniso });
  T.medalCanvas = makeCanvas(512, 512);
  T.medal = texFromCanvas(T.medalCanvas, { aniso });
  T.signCanvas = makeCanvas(1400, 320);
  T.sign = texFromCanvas(T.signCanvas, { aniso });
  T.entLeafCanvas = { L: makeCanvas(384, 1024), R: makeCanvas(384, 1024) };
  T.entLeaf = { L: texFromCanvas(T.entLeafCanvas.L, { aniso }), R: texFromCanvas(T.entLeafCanvas.R, { aniso }) };

  drawGlow();
  drawPlaque('attend'); drawPlaque('absent');
  drawNeon('attend'); drawNeon('absent');
  drawLeaf('attend'); drawLeaf('absent');
  drawPortal('attend'); drawPortal('absent');
  drawWelcome(); drawMedallion();
  drawEntranceLeaf('L'); drawEntranceLeaf('R');
  drawBanner(); drawSign();

  /* ───────────────────────── 텍스처 그리기 ───────────────────────── */
  function drawGlow() {
    const g = T.glowCanvas.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.22)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    T.glow.needsUpdate = true;
  }

  function drawBanner() {
    const c = T.bannerCanvas, g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0d1b3a'); bg.addColorStop(0.52, '#1b2c58'); bg.addColorStop(1, '#2c1b52');
    roundRect(g, 0, 0, W, H, 26); g.fillStyle = bg; g.fill();
    const rg = g.createRadialGradient(W * 0.52, H * 0.42, 30, W * 0.52, H * 0.42, W * 0.55);
    rg.addColorStop(0, 'rgba(255,222,140,0.24)');
    rg.addColorStop(0.5, 'rgba(120,160,255,0.07)');
    rg.addColorStop(1, 'rgba(0,0,0,0.30)');
    g.fillStyle = rg; roundRect(g, 0, 0, W, H, 26); g.fill();
    g.lineWidth = 9; g.strokeStyle = '#f1c869'; roundRect(g, 12, 12, W - 24, H - 24, 20); g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,224,150,0.55)'; roundRect(g, 27, 27, W - 54, H - 54, 14); g.stroke();
    const cols = ['#ffd86b', '#ff8f7a', '#8ce7ff', '#a8ff9c', '#ffb86b'];
    for (let i = 0, x = 52; x < W - 40; x += 58, i++) {
      drawBulb(g, x, 34, 5.5, cols[i % cols.length]);
      drawBulb(g, x, H - 34, 5.5, cols[(i + 2) % cols.length]);
    }
    // 왼쪽 교표
    g.save();
    g.beginPath(); g.arc(122, H / 2, 80, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.96)'; g.fill();
    g.lineWidth = 6; g.strokeStyle = '#f1c869'; g.stroke();
    g.restore();
    if (logoReady) {
      g.drawImage(logoImage, 122 - 52, H / 2 - 64, 104, 128);
    } else {
      drawStar(g, 122, H / 2, 40, '#f1c869', '#ffb84d');
    }

    const tX = 224, tW = W - tX - 44;
    const title = String(bannerInfo.title || '2027년 송년회');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // 제목 한 줄이 너무 길면 두 줄로 나눈다
    let lines = [title];
    g.font = `900 100px ${FONT}`;
    if (g.measureText(title).width > tW) {
      let cut = -1;
      const amp = title.indexOf('&');
      if (amp > 1 && amp < title.length - 1) cut = amp;
      else {
        const mid = title.length / 2;
        let best = -1;
        for (let i = 0; i < title.length; i++) {
          if (title[i] === ' ' && (best < 0 || Math.abs(i - mid) < Math.abs(best - mid))) best = i;
        }
        cut = best;
      }
      if (cut > 0) lines = [title.slice(0, cut).trim(), title.slice(cut).trim()];
    }
    const gold = g.createLinearGradient(0, 80, 0, 250);
    gold.addColorStop(0, '#fff8d8'); gold.addColorStop(0.5, '#ffd869'); gold.addColorStop(1, '#f0a63e');
    const cx = tX + tW / 2;
    if (lines.length === 1) {
      const size = fitFont(g, lines[0], tW, 104, 44, 900, FONT);
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 14; g.shadowOffsetY = 5;
      g.fillStyle = gold;
      g.fillText(lines[0], cx, 158);
      g.restore();
      g.lineWidth = Math.max(2, size * 0.035);
      g.strokeStyle = 'rgba(120,70,10,0.35)';
      g.strokeText(lines[0], cx, 158);
    } else {
      const size = Math.min(fitFont(g, lines[0], tW, 82, 40, 900, FONT), fitFont(g, lines[1], tW, 82, 40, 900, FONT));
      g.font = `900 ${size}px ${FONT}`;
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 12; g.shadowOffsetY = 4;
      g.fillStyle = gold;
      g.fillText(lines[0], cx, 112);
      g.fillText(lines[1], cx, 112 + size * 1.08);
      g.restore();
    }
    // 서브 문구 (날짜 · 장소)
    const subParts = [];
    if (bannerInfo.dateText) subParts.push(bannerInfo.dateText);
    if (bannerInfo.location) subParts.push(bannerInfo.location);
    const sub = subParts.join('   ·   ');
    if (sub) {
      fitFont(g, sub, tW, 42, 22, 700, FONT);
      g.fillStyle = '#f3f7ff';
      g.save(); g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 8; g.shadowOffsetY = 2;
      g.fillText(sub, cx, 292); g.restore();
    }
    // 하단 작은 문구
    const foot = bannerInfo.note ? bannerInfo.note : '만천초등학교 전직원 모임';
    fitFont(g, foot, tW, 27, 16, 600, FONT);
    g.fillStyle = 'rgba(255,233,180,0.88)';
    g.fillText(foot, cx, 336);
    if (bannerInfo.example) {
      g.font = `800 24px ${FONT}`;
      const tw = g.measureText('예시 플랜카드').width + 34;
      roundRect(g, W - 44 - tw, 46, tw, 42, 21);
      g.fillStyle = 'rgba(241,200,105,0.95)'; g.fill();
      g.fillStyle = '#2a1c05'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('예시 플랜카드', W - 44 - tw / 2, 68);
      g.textAlign = 'center';
    }
    T.banner.needsUpdate = true;
  }

  function drawPlaque(kind) {
    const c = T.plaque[kind], g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, 0, W, H);
    let border, glow;
    if (kind === 'attend') {
      bg.addColorStop(0, '#073d2b'); bg.addColorStop(0.5, '#0e7d5b'); bg.addColorStop(1, '#0a5640');
      border = '#f4cf72'; glow = '#9dff5c';
    } else {
      bg.addColorStop(0, '#1a1150'); bg.addColorStop(0.5, '#3d2b9c'); bg.addColorStop(1, '#1c3185');
      border = '#86e9ff'; glow = '#ff7ac8';
    }
    roundRect(g, 5, 5, W - 10, H - 10, 34); g.fillStyle = bg; g.fill();
    g.lineWidth = 10; g.strokeStyle = border; roundRect(g, 9, 9, W - 18, H - 18, 30); g.stroke();
    g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.26)'; roundRect(g, 22, 22, W - 44, H - 44, 22); g.stroke();
    const ix = 112, iy = H / 2;
    g.save();
    if (kind === 'attend') {
      g.shadowColor = glow; g.shadowBlur = 26;
      g.strokeStyle = '#a6ff6b'; g.lineWidth = 22;
      g.beginPath(); g.arc(ix, iy, 58, 0, Math.PI * 2); g.stroke();
      g.restore();
      g.strokeStyle = 'rgba(255,255,255,0.30)'; g.lineWidth = 3;
      g.beginPath(); g.arc(ix, iy, 72, 0, Math.PI * 2); g.stroke();
    } else {
      g.lineCap = 'round';
      g.shadowColor = glow; g.shadowBlur = 24;
      g.strokeStyle = '#ff8ac6'; g.lineWidth = 24;
      g.beginPath();
      g.moveTo(ix - 44, iy - 44); g.lineTo(ix + 44, iy + 44);
      g.moveTo(ix + 44, iy - 44); g.lineTo(ix - 44, iy + 44);
      g.stroke();
      g.restore();
    }
    const label = kind === 'attend' ? '참석' : '불참';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 172;
    g.font = `900 ${size}px ${FONT}`;
    while (g.measureText(label).width > W - 460 && size > 70) { size -= 4; g.font = `900 ${size}px ${FONT}`; }
    if (kind === 'attend') {
      const tg = g.createLinearGradient(0, 40, 0, H - 40);
      tg.addColorStop(0, '#fff9dc'); tg.addColorStop(0.5, '#ffd869'); tg.addColorStop(1, '#f0a63e');
      g.fillStyle = tg;
    } else {
      g.fillStyle = '#eef4ff';
    }
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 10; g.shadowOffsetY = 5;
    g.fillText(label, 494, H / 2 + 6);
    g.restore();
    if (kind === 'attend') {
      drawStar(g, 700, 46, 15, '#ffe89a', '#ffcf5c');
      drawStar(g, 742, 206, 12, '#ffe89a', '#ffcf5c');
    } else {
      drawStar(g, 700, 46, 14, '#9fe9ff', '#6fd6ff');
      drawStar(g, 744, 204, 11, '#ffa8d8', '#ff7ac8');
    }
    T.plaqueTex[kind].needsUpdate = true;
  }

  function drawNeon(kind) {
    const c = T.neon[kind], g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const color = kind === 'attend' ? '#ffe9a8' : '#b8f4ff';
    const glow = kind === 'attend' ? '#ffb84d' : '#6fd6ff';
    g.fillStyle = 'rgba(6,10,24,0.72)';
    roundRect(g, 6, 10, W - 12, H - 20, 28); g.fill();
    g.save();
    g.lineWidth = 4; g.strokeStyle = glow; g.shadowColor = glow; g.shadowBlur = 18;
    roundRect(g, 10, 14, W - 20, H - 28, 24); g.stroke();
    g.restore();
    const text = kind === 'attend' ? '함께해요! 환영해요!' : '더 맛있는거 드시러 가시는건가요~~~?';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    fitFont(g, text, W - 150, 66, 30, 800, FONT);
    g.save();
    g.shadowColor = glow; g.shadowBlur = 24;
    g.fillStyle = color;
    g.fillText(text, W / 2, H / 2 + 3);
    g.shadowBlur = 8;
    g.fillStyle = '#ffffff';
    g.fillText(text, W / 2, H / 2 + 3);
    g.restore();
    drawBulb(g, 44, H / 2, 5, kind === 'attend' ? '#ffd86b' : '#8ce7ff');
    drawBulb(g, W - 44, H / 2, 5, kind === 'attend' ? '#ff8f7a' : '#ff8fe0');
    T.neonTex[kind].needsUpdate = true;
  }

  function drawLeaf(kind) {
    const chars = kind === 'attend' ? ['환', '영'] : ['퇴', '근'];
    for (const side of ['L', 'R']) {
      const c = T.leaf[kind][side], g = c.getContext('2d');
      const W = c.width, H = c.height;
      g.clearRect(0, 0, W, H);
      const bg = g.createLinearGradient(0, 0, W * 0.4, H);
      let frame, glow, inkTop, inkBot;
      if (kind === 'attend') {
        bg.addColorStop(0, '#0b6147'); bg.addColorStop(0.5, '#0f8c63'); bg.addColorStop(1, '#07503c');
        frame = '#f2cd74'; glow = '#ffd76a'; inkTop = '#fff6d0'; inkBot = '#f2b24a';
      } else {
        bg.addColorStop(0, '#23175e'); bg.addColorStop(0.5, '#3d2ca4'); bg.addColorStop(1, '#1a2b7d');
        frame = '#8fe8ff'; glow = '#66d6ff'; inkTop = '#e8fbff'; inkBot = '#7fdcff';
      }
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.save(); g.globalAlpha = 0.10; g.fillStyle = '#ffffff';
      g.beginPath(); g.moveTo(0, 0); g.lineTo(W * 0.6, 0); g.lineTo(0, H * 0.42); g.closePath(); g.fill(); g.restore();
      // 패널 테두리
      g.lineWidth = 10; g.strokeStyle = frame; g.strokeRect(20, 28, W - 40, H - 56);
      g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.28)'; g.strokeRect(40, 52, W - 80, H - 104);
      // 위·아래 장식
      drawStar(g, W / 2, 128, 26, frame, glow);
      drawStar(g, W / 2, H - 128, 26, frame, glow);
      // 큰 글씨 (상단·중단 사이)
      const ch = chars[side === 'L' ? 0 : 1];
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 196px ${FONT}`;
      const tg = g.createLinearGradient(0, H * 0.32, 0, H * 0.7);
      tg.addColorStop(0, inkTop); tg.addColorStop(1, inkBot);
      g.save();
      g.shadowColor = glow; g.shadowBlur = 26;
      g.fillStyle = tg;
      g.fillText(ch, W / 2, H * 0.5);
      g.restore();
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.35)';
      g.strokeText(ch, W / 2, H * 0.5);
      // 아래 은색 받침(킥플레이트)
      const kg = g.createLinearGradient(0, H - 104, 0, H - 44);
      kg.addColorStop(0, kind === 'attend' ? '#d8a94a' : '#5b7bd6');
      kg.addColorStop(1, kind === 'attend' ? '#8a6218' : '#2c3d8f');
      g.fillStyle = kg; roundRect(g, 40, H - 110, W - 80, 26, 8); g.fill();
      // 손잡이
      g.beginPath();
      g.arc(side === 'L' ? W - 34 : 34, H * 0.56, 13, 0, Math.PI * 2);
      g.fillStyle = frame; g.fill();
      g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.stroke();
      T.leafTex[kind][side].needsUpdate = true;
    }
  }

  function drawPortal(kind) {
    const c = T.portal[kind], g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    if (kind === 'attend') {
      g.fillStyle = '#3a2a08'; g.fillRect(0, 0, W, H);
      const rg = g.createRadialGradient(W / 2, H * 0.58, 10, W / 2, H * 0.58, W * 0.62);
      rg.addColorStop(0, '#fffdf0'); rg.addColorStop(0.28, '#ffe98f'); rg.addColorStop(0.55, '#ffb640');
      rg.addColorStop(0.8, '#c46a10'); rg.addColorStop(1, '#3a2405');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
      // 광선
      g.save(); g.globalAlpha = 0.30; g.strokeStyle = '#fff3c0'; g.lineWidth = 14;
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 / 12) * i + 0.26;
        g.beginPath(); g.moveTo(W / 2 + Math.cos(a) * 70, H * 0.58 + Math.sin(a) * 70);
        g.lineTo(W / 2 + Math.cos(a) * 400, H * 0.58 + Math.sin(a) * 400); g.stroke();
      }
      g.restore();
    } else {
      const vg = g.createLinearGradient(0, 0, 0, H);
      vg.addColorStop(0, '#2a1a5e'); vg.addColorStop(0.42, '#8a3a86'); vg.addColorStop(0.72, '#ff8a4c'); vg.addColorStop(1, '#ffd27a');
      g.fillStyle = vg; g.fillRect(0, 0, W, H);
      const rg = g.createRadialGradient(W / 2, H * 0.72, 8, W / 2, H * 0.72, W * 0.5);
      rg.addColorStop(0, '#fff8d8'); rg.addColorStop(0.35, '#ffd07a'); rg.addColorStop(0.7, 'rgba(255,138,76,0.35)'); rg.addColorStop(1, 'rgba(255,138,76,0)');
      g.fillStyle = rg; g.fillRect(0, 0, W, H);
      // 노을 구름 띠
      g.fillStyle = 'rgba(60,24,90,0.35)';
      roundRect(g, 40, 150, 300, 22, 11); g.fill();
      roundRect(g, 190, 205, 280, 18, 9); g.fill();
      // 별
      for (let i = 0; i < 18; i++) {
        const sx = (i * 137.5) % W, sy = (i * 61.3) % (H * 0.5);
        g.fillStyle = 'rgba(255,255,255,0.8)';
        g.beginPath(); g.arc(sx, sy, 2 + (i % 3), 0, Math.PI * 2); g.fill();
      }
    }
    T.portalTex[kind].needsUpdate = true;
  }

  function drawWelcome() {
    const c = T.welcomeCanvas, g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(9,16,36,0.72)';
    roundRect(g, 4, 8, W - 8, H - 16, 24); g.fill();
    g.lineWidth = 4; g.strokeStyle = '#f1c869'; roundRect(g, 8, 12, W - 16, H - 24, 20); g.stroke();
    const text = '만천초등학교 전직원 모임';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    fitFont(g, text, W - 180, 62, 30, 800, FONT);
    g.fillStyle = '#f6eed8';
    g.fillText(text, W / 2, H / 2 + 4);
    drawStar(g, 72, H / 2, 16, '#f1c869', '#ffb84d');
    drawStar(g, W - 72, H / 2, 16, '#f1c869', '#ffb84d');
    T.welcome.needsUpdate = true;
  }

  function drawMedallion() {
    const c = T.medalCanvas, g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    g.beginPath(); g.arc(W / 2, H / 2, 244, 0, Math.PI * 2);
    g.fillStyle = '#fbf6e8'; g.fill();
    g.lineWidth = 16; g.strokeStyle = '#f1c869'; g.stroke();
    g.lineWidth = 4; g.strokeStyle = 'rgba(140,100,30,0.35)';
    g.beginPath(); g.arc(W / 2, H / 2, 214, 0, Math.PI * 2); g.stroke();
    if (logoReady) {
      const lw = 220, lh = lw * (logoImage.naturalHeight / logoImage.naturalWidth || 1.23);
      g.drawImage(logoImage, W / 2 - lw / 2, H / 2 - lh / 2, lw, Math.min(lh, 330));
    } else {
      drawStar(g, W / 2, H / 2, 90, '#1f7a5a', '#f1c869');
    }
    T.medal.needsUpdate = true;
  }

  function drawSign() {
    const c = T.signCanvas, g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#0d1b3a'); bg.addColorStop(1, '#251a4e');
    roundRect(g, 4, 4, W - 8, H - 8, 30); g.fillStyle = bg; g.fill();
    g.lineWidth = 8; g.strokeStyle = '#f1c869'; roundRect(g, 10, 10, W - 20, H - 20, 26); g.stroke();
    for (let x = 60; x < W - 40; x += 70) { drawBulb(g, x, 30, 5, '#ffd86b'); drawBulb(g, x, H - 30, 5, '#ff8f7a'); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `800 58px ${FONT}`; g.fillStyle = '#f6eed8';
    g.fillText('만천초등학교 전직원 모임', W / 2, 86);
    const title = String(bannerInfo.title || '2027년 송년회');
    fitFont(g, title, W - 160, 92, 40, 900, FONT);
    const tg = g.createLinearGradient(0, 130, 0, 250);
    tg.addColorStop(0, '#fff8d8'); tg.addColorStop(0.5, '#ffd869'); tg.addColorStop(1, '#f0a63e');
    g.save(); g.shadowColor = 'rgba(0,0,0,0.5)'; g.shadowBlur = 10; g.fillStyle = tg;
    g.fillText(title, W / 2, 190); g.restore();
    const sub = '문을 열고 들어가요  ·  왼쪽 ⭕ 참석문  /  오른쪽 ❌ 불참문';
    // 캔버스에서 이모지 대신 그린 기호를 쓰기 위해 문장은 텍스트만
    const plain = '문을 열고 들어가요  ·  왼쪽 참석문  /  오른쪽 불참문';
    fitFont(g, plain, W - 200, 38, 20, 600, FONT);
    g.fillStyle = 'rgba(255,240,200,0.9)';
    g.fillText(plain, W / 2, 268);
    T.sign.needsUpdate = true;
  }

  function drawEntranceLeaf(side) {
    const c = T.entLeafCanvas[side], g = c.getContext('2d');
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#3c2c1c'); bg.addColorStop(0.5, '#5a4228'); bg.addColorStop(1, '#33251a');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.lineWidth = 10; g.strokeStyle = '#d9b262'; g.strokeRect(16, 18, W - 32, H - 36);
    // 유리창 두 칸 — 안쪽의 따뜻한 불빛
    for (const [gy, gh] of [[70, 360], [470, 440]]) {
      const gg = g.createLinearGradient(0, gy, 0, gy + gh);
      gg.addColorStop(0, '#3b4c78'); gg.addColorStop(0.5, '#8a6b3e'); gg.addColorStop(1, '#ffd98a');
      roundRect(g, 48, gy, W - 96, gh, 14);
      g.fillStyle = gg; g.fill();
      g.lineWidth = 6; g.strokeStyle = '#d9b262'; g.stroke();
      g.save(); g.globalAlpha = 0.22; g.fillStyle = '#ffffff';
      g.beginPath(); g.moveTo(60, gy + 20); g.lineTo(150, gy + 20); g.lineTo(60, gy + 150); g.closePath(); g.fill(); g.restore();
    }
    // 손잡이
    g.fillStyle = '#f4d582';
    roundRect(g, side === 'L' ? W - 62 : 38, H * 0.52, 24, 130, 12); g.fill();
    T.entLeaf[side].needsUpdate = true;
  }

  function redrawLogoTextures() {
    drawBanner(); drawMedallion(); drawSign();
  }

  /* ───────────────────────── 조명 ───────────────────────── */
  const hemi = new THREE.HemisphereLight(0xa8bcff, 0x2a221c, 0.62);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xfff1d8, 1.25);
  key.position.set(2.5, 9, 6);
  scene.add(key);
  const hallLight = new THREE.PointLight(0xffe0b0, 60, 34, 1.6);
  hallLight.position.set(0, 7.6, -2.5);
  scene.add(hallLight);

  /* ───────────────────────── 로비 바닥 · 천장 · 옆벽 (고정) ───────────────────────── */
  const roomGroup = new THREE.Group();
  scene.add(roomGroup);

  // 바닥 (나무 마루)
  const floorCanvas = makeCanvas(512, 512);
  {
    const g = floorCanvas.getContext('2d');
    g.fillStyle = '#6f5034'; g.fillRect(0, 0, 512, 512);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let r = 0; r < 8; r++) {
      const y = r * 64;
      const tone = 0.86 + rnd() * 0.26;
      g.fillStyle = `rgb(${Math.round(112 * tone)},${Math.round(82 * tone)},${Math.round(52 * tone)})`;
      g.fillRect(0, y, 512, 62);
      g.fillStyle = 'rgba(30,18,8,0.55)'; g.fillRect(0, y + 62, 512, 2);
      const off = r % 2 ? 128 : 0;
      for (let x = off; x < 512; x += 256) { g.fillStyle = 'rgba(30,18,8,0.4)'; g.fillRect(x, y, 2, 62); }
      g.strokeStyle = 'rgba(255,230,190,0.06)'; g.lineWidth = 1;
      for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, y + 10 + i * 13); g.lineTo(512, y + 12 + i * 13); g.stroke(); }
    }
  }
  const floorTex = texFromCanvas(floorCanvas, { aniso });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(10, 10);
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 30),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.42, metalness: 0.08, envMapIntensity: 0.7 })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, 0, 0);
  roomGroup.add(floorMesh);

  // 붉은 카펫 런너 + 금색 테두리
  const carpet = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 13.6),
    new THREE.MeshStandardMaterial({ color: 0x8e1b2d, roughness: 0.92, metalness: 0.02 })
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.set(0, 0.012, -4.2);
  roomGroup.add(carpet);
  for (const sx of [-1.02, 1.02]) {
    const trim = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 13.6), new THREE.MeshStandardMaterial({ color: 0xe7bd62, roughness: 0.45, metalness: 0.5 }));
    trim.rotation.x = -Math.PI / 2; trim.position.set(sx, 0.014, -4.2);
    roomGroup.add(trim);
  }

  // 천장
  const ceilMat = new THREE.MeshStandardMaterial({ color: 0x0b1224, roughness: 0.95 });
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), ceilMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 8.8, 0);
  roomGroup.add(ceiling);
  // 천장 조명 패널 (은은한 빛)
  for (const [lx, lz] of [[-6, -7], [6, -7], [-6, -1.5], [6, -1.5]]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff1cf, toneMapped: false }));
    panel.rotation.x = Math.PI / 2; panel.position.set(lx, 8.74, lz);
    roomGroup.add(panel);
  }
  // 옆벽 (깊이감용)
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x121d38, roughness: 0.95 });
  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(26, 8.8), sideMat);
    sw.rotation.y = sx * -Math.PI / 2; // 안쪽을 바라봄
    sw.position.set(sx * 12.5, 4.4, 0);
    roomGroup.add(sw);
  }

  /* ───────────────────────── 문 밖 입구 (고정) ───────────────────────── */
  const entranceGroup = new THREE.Group();
  scene.add(entranceGroup);

  const ENTR = { w: 3.5, h: 4.15, wallW: 20, wallH: 9.6 };

  const outCanvas = makeCanvas(1024, 1024);
  {
    const g = outCanvas.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 1024);
    gr.addColorStop(0, '#070d1c'); gr.addColorStop(1, '#131c30');
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 1024);
    // 노스탤지어 창문 불빛 2개
    for (const wx of [150, 750]) {
      const wg = g.createLinearGradient(0, 300, 0, 620);
      wg.addColorStop(0, '#2a3a63'); wg.addColorStop(0.55, '#c18f47'); wg.addColorStop(1, '#ffe19a');
      g.fillStyle = wg; g.fillRect(wx, 300, 124, 320);
      g.strokeStyle = '#d9b262'; g.lineWidth = 8; g.strokeRect(wx, 300, 124, 320);
      g.beginPath(); g.moveTo(wx + 62, 300); g.lineTo(wx + 62, 620); g.moveTo(wx, 460); g.lineTo(wx + 124, 460); g.stroke();
    }
  }
  const outWallTex = texFromCanvas(outCanvas, { aniso });
  outWallTex.wrapS = outWallTex.wrapT = THREE.RepeatWrapping;
  outWallTex.repeat.set(1, 1);
  {
    // 입구 벽 (문 구멍 뚫린 Shape)
    const shape = new THREE.Shape();
    shape.moveTo(-ENTR.wallW / 2, 0); shape.lineTo(ENTR.wallW / 2, 0);
    shape.lineTo(ENTR.wallW / 2, ENTR.wallH); shape.lineTo(-ENTR.wallW / 2, ENTR.wallH);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-ENTR.w / 2, 0); hole.lineTo(-ENTR.w / 2, ENTR.h);
    hole.lineTo(ENTR.w / 2, ENTR.h); hole.lineTo(ENTR.w / 2, 0); hole.closePath();
    shape.holes.push(hole);
    const geo = new THREE.ShapeGeometry(shape);
    // ShapeGeometry UV = xy 좌표 → 텍스처가 타일되도록 uv 를 0..1 로 정규화
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + ENTR.wallW / 2) / ENTR.wallW, pos.getY(i) / ENTR.wallH);
    }
    uv.needsUpdate = true;
    const wall = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: outWallTex, roughness: 0.9 }));
    wall.position.set(0, 0, 5);
    entranceGroup.add(wall);
  }
  // 입구 문틀
  {
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe8c170, roughness: 0.35, metalness: 0.65, envMapIntensity: 1.0 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(ENTR.w + 0.6, 0.26, 0.3), goldMat);
    top.position.set(0, ENTR.h + 0.13, 5.05); entranceGroup.add(top);
    for (const sx of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.26, ENTR.h, 0.3), goldMat);
      jamb.position.set(sx * (ENTR.w / 2 + 0.13), ENTR.h / 2, 5.05); entranceGroup.add(jamb);
    }
  }
  // 입구 양문 (안쪽으로 열림)
  const entLeaves = { L: null, R: null };
  {
    const leafW = ENTR.w / 2, thick = 0.09;
    const sideMatD = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.7 });
    for (const side of ['L', 'R']) {
      const hingeX = side === 'L' ? -ENTR.w / 2 : ENTR.w / 2;
      const dir = side === 'L' ? 1 : -1; // 문짝이 뻗는 방향
      const pivot = new THREE.Group();
      pivot.position.set(hingeX, ENTR.h / 2, 5.0);
      const frontMat = new THREE.MeshStandardMaterial({ map: T.entLeaf[side], roughness: 0.55, metalness: 0.1, emissive: 0x3a2a12, emissiveMap: T.entLeaf[side], emissiveIntensity: 0.35 });
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, ENTR.h, thick), [sideMatD, sideMatD, sideMatD, sideMatD, frontMat, frontMat]);
      leaf.position.set(dir * leafW / 2, 0, 0);
      pivot.add(leaf);
      entranceGroup.add(pivot);
      entLeaves[side] = { pivot, dir };
    }
  }
  // 입구 위 간판
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 1.6), new THREE.MeshBasicMaterial({ map: T.sign, transparent: true, toneMapped: false }));
  signMesh.position.set(0, 5.5, 5.12);
  entranceGroup.add(signMesh);  // 입구 따뜻한 빛
  const entLight = new THREE.PointLight(0xffd58a, 12, 16, 1.6);
  entLight.position.set(0, 2.6, 6.2);
  entranceGroup.add(entLight);
  // 문 앞 매트
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), new THREE.MeshStandardMaterial({ color: 0x7a1f2c, roughness: 0.95 }));
  mat.rotation.x = -Math.PI / 2; mat.position.set(0, 0.013, 6.2);
  entranceGroup.add(mat);
  // 바깥 바닥
  const outGround = new THREE.Mesh(new THREE.PlaneGeometry(80, 40), new THREE.MeshStandardMaterial({ color: 0x0c1322, roughness: 0.95 }));
  outGround.rotation.x = -Math.PI / 2; outGround.position.set(0, 0.004, 25);
  entranceGroup.add(outGround);
  const walkway = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 12), new THREE.MeshStandardMaterial({ color: 0x1d2942, roughness: 0.85 }));
  walkway.rotation.x = -Math.PI / 2; walkway.position.set(0, 0.01, 11);
  entranceGroup.add(walkway);

  /* ───────────────────────── 3D 반짝 파티클 풀 ───────────────────────── */
  const P_MAX = 900;
  const pPos = new Float32Array(P_MAX * 3);
  const pCol = new Float32Array(P_MAX * 3);
  const pBase = new Float32Array(P_MAX * 3);
  const pData = []; // { life, maxLife, vx, vy, vz, drag, grav }
  for (let i = 0; i < P_MAX; i++) { pData.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, grav: 0, drag: 1 }); pPos[i * 3 + 1] = -999; }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  const pMat = new THREE.PointsMaterial({
    size: 0.26, map: T.glow, vertexColors: true, transparent: true, opacity: 1,
    depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
  });
  const pPoints = new THREE.Points(pGeo, pMat);
  pPoints.frustumCulled = false;
  scene.add(pPoints);
  let pCursor = 0;

  const PALETTE = {
    attend: ['#ffe27a', '#ffd24a', '#9dff7c', '#7dffd0', '#ff8fb0', '#ffffff', '#ffb347'],
    absent: ['#8be9ff', '#b18cff', '#ff8fd0', '#ffd27a', '#ff9a5c', '#ffffff', '#7fa8ff'],
  };
  const tmpColor = new THREE.Color();
  function spawnBurst(x, y, z, colors, n, { speed = 4.2, up = 1.6, spread = 1.0, grav = -3.4, life = 1.5, dirZ = 0.6 } = {}) {
    for (let k = 0; k < n; k++) {
      const i = pCursor; pCursor = (pCursor + 1) % P_MAX;
      const p = pData[i];
      const a = Math.random() * Math.PI * 2;
      const el = (Math.random() - 0.25) * Math.PI * 0.55;
      const sp = speed * (0.35 + Math.random() * 0.8);
      p.vx = Math.cos(a) * Math.cos(el) * sp * spread;
      p.vz = Math.abs(Math.sin(a) * Math.cos(el)) * sp * dirZ + 0.4;
      p.vy = up + Math.sin(el) * sp * 0.85;
      p.grav = grav * (0.7 + Math.random() * 0.6);
      p.drag = 1.5 + Math.random() * 1.5;
      p.maxLife = life * (0.6 + Math.random() * 0.7);
      p.life = p.maxLife;
      pPos[i * 3] = x + (Math.random() - 0.5) * 0.3;
      pPos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.3;
      pPos[i * 3 + 2] = z;
      tmpColor.set(colors[Math.floor(Math.random() * colors.length)]);
      pBase[i * 3] = pCol[i * 3] = tmpColor.r; pBase[i * 3 + 1] = pCol[i * 3 + 1] = tmpColor.g; pBase[i * 3 + 2] = pCol[i * 3 + 2] = tmpColor.b;
    }
  }
  let particlesAlive = 0;
  function updateParticles(dt) {
    if (particlesAlive <= 0) return;
    let any = false;
    for (let i = 0; i < P_MAX; i++) {
      const p = pData[i];
      if (p.life <= 0) continue;
      any = true;
      p.life -= dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k; p.vz *= k; p.vy = p.vy * k + p.grav * dt;
      pPos[i * 3] += p.vx * dt;
      pPos[i * 3 + 1] += p.vy * dt;
      pPos[i * 3 + 2] += p.vz * dt;
      // 가산 혼합이므로 색을 어둡게 만들어 서서히 사라지게 한다
      const f = clamp(p.life / p.maxLife, 0, 1);
      const ff = Math.min(1, f * 1.7);
      pCol[i * 3] = pBase[i * 3] * ff; pCol[i * 3 + 1] = pBase[i * 3 + 1] * ff; pCol[i * 3 + 2] = pBase[i * 3 + 2] * ff;
      if (p.life <= 0) { pPos[i * 3 + 1] = -999; particlesAlive--; }
    }
    if (any) {
      pGeo.attributes.position.needsUpdate = true;
      pGeo.attributes.color.needsUpdate = true;
    }
  }
  /* ───────────────────────── 무대(정면 벽 · 문 · 플랜카드) ───────────────────────── */
  let L = null;             // 현재 레이아웃
  let bucket = '';
  let stageGroup = null;
  const doors = {
    attend: { open: 0, target: 0, pivotL: null, pivotR: null, portal: null, glow: null, light: null, hit: null, x: 0, doorZ: 0 },
    absent: { open: 0, target: 0, pivotL: null, pivotR: null, portal: null, glow: null, light: null, hit: null, x: 0, doorZ: 0 },
  };
  const hitTargets = [];   // 레이캐스트 대상 (문 → 바닥)
  const doorHits = [];     // { mesh, kind }
  let floorHit = null;

  function disposeGroup(g) {
    g.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of ms) { if (m && m.dispose) m.dispose(); }
      }
    });
    scene.remove(g);
  }

  function buildStage() {
    if (stageGroup) { disposeGroup(stageGroup); stageGroup = null; }
    hitTargets.length = 0; doorHits.length = 0; ambientPoints.length = 0; floorHit = null;
    const g = new THREE.Group();
    stageGroup = g;
    scene.add(g);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1a2949, roughness: 0.92, metalness: 0.05 });
    // 정면 벽 (Shape + 문 구멍 2개)
    const shape = new THREE.Shape();
    shape.moveTo(-L.WW / 2, 0); shape.lineTo(L.WW / 2, 0);
    shape.lineTo(L.WW / 2, L.WH); shape.lineTo(-L.WW / 2, L.WH);
    shape.closePath();
    for (const sx of [-1, 1]) {
      const h = new THREE.Path();
      const cx = sx * L.DX;
      h.moveTo(cx - L.DW / 2, 0); h.lineTo(cx - L.DW / 2, L.DH);
      h.lineTo(cx + L.DW / 2, L.DH); h.lineTo(cx + L.DW / 2, 0); h.closePath();
      shape.holes.push(h);
    }
    const wall = new THREE.Mesh(new THREE.ShapeGeometry(shape), wallMat);
    wall.position.set(0, 0, WALL_Z);
    g.add(wall);
    // 걸레받이 · 상단 몰딩 · 금색 띠
    const wains = new THREE.Mesh(new THREE.BoxGeometry(L.WW, 0.95, 0.14), new THREE.MeshStandardMaterial({ color: 0x22345c, roughness: 0.8 }));
    wains.position.set(0, 0.475, WALL_Z + 0.08); g.add(wains);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(L.WW, 0.07, 0.18), new THREE.MeshStandardMaterial({ color: 0xe8c170, roughness: 0.35, metalness: 0.6, envMapIntensity: 1 }));
    trim.position.set(0, 0.97, WALL_Z + 0.1); g.add(trim);
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(L.WW, 0.22, 0.26), new THREE.MeshStandardMaterial({ color: 0x2a3c66, roughness: 0.7 }));
    cornice.position.set(0, L.WH - 0.11, WALL_Z + 0.14); g.add(cornice);

    // 플랜카드 (현수막) + 줄
    const bannerMat = new THREE.MeshBasicMaterial({ map: T.banner, toneMapped: false });
    const bannerEdge = new THREE.MeshBasicMaterial({ color: 0x1b2c58 });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(L.BW, L.BH, 0.12), [bannerEdge, bannerEdge, bannerEdge, bannerEdge, bannerMat, bannerMat]);
    banner.position.set(0, L.BWY, WALL_Z + 0.25);
    g.add(banner);
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xd9b262, roughness: 0.5, metalness: 0.3 });
    for (const sx of [-1, 1]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, L.WH - (L.BWY + L.BH / 2), 6), ropeMat);
      rope.position.set(sx * (L.BW / 2 - 0.5), (L.WH + L.BWY + L.BH / 2) / 2, WALL_Z + 0.25);
      g.add(rope);
    }
    // 플랜카드 위 스포트 (은은한 빛 구슬)
    for (const sx of [-0.41, 0.41]) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: 0xffe3a0, transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.scale.set(L.BW * 0.16, L.BH * 0.42, 1);
      sp.position.set(sx * L.BW, L.BWY + L.BH * 0.36, WALL_Z + 0.34);
      g.add(sp);
    }

    // 가운데 교표 메달 + 환영 간판
    const medal = new THREE.Mesh(new THREE.CircleGeometry(L.MED / 2, 48), new THREE.MeshBasicMaterial({ map: T.medal, transparent: true, toneMapped: false }));
    medal.position.set(0, L.MEDY, WALL_Z + 0.12);
    g.add(medal);
    const welcome = new THREE.Mesh(new THREE.PlaneGeometry(L.WELW, L.WELH), new THREE.MeshBasicMaterial({ map: T.welcome, transparent: true, toneMapped: false }));
    welcome.position.set(0, L.WELY, WALL_Z + 0.12);
    g.add(welcome);

    // 문 두 개
    for (const kind of ['attend', 'absent']) {
      const d = doors[kind];
      const sx = kind === 'attend' ? -1 : 1;
      const cx = sx * L.DX;
      const zF = WALL_Z + 0.06;
      d.x = cx; d.doorZ = zF;
      const isAttend = kind === 'attend';
      const frameMat = new THREE.MeshStandardMaterial({ color: isAttend ? 0xe9c46a : 0x9c8bff, roughness: 0.32, metalness: 0.65, envMapIntensity: 1.1 });
      // 문틀
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(L.DW + 0.34, 0.2, 0.34), frameMat);
      lintel.position.set(cx, L.DH + 0.1, zF + 0.06); g.add(lintel);
      for (const jx of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.2, L.DH + 0.2, 0.34), frameMat);
        jamb.position.set(cx + jx * (L.DW / 2 + 0.1), (L.DH + 0.2) / 2 - 0.1, zF + 0.06); g.add(jamb);
      }
      // 문짝 두 장 (경첩 축 기준 회전)
      const leafW = L.DW / 2;
      const mkPivot = (side) => {
        const hingeX = cx + (side === 'L' ? -L.DW / 2 : L.DW / 2);
        const pivot = new THREE.Group();
        pivot.position.set(hingeX, L.DH / 2, zF);
        const sideM = new THREE.MeshStandardMaterial({ color: isAttend ? 0x0a5a43 : 0x241a70, roughness: 0.45, metalness: 0.15 });
        const frontM = new THREE.MeshStandardMaterial({ map: T.leafTex[kind][side], roughness: 0.38, metalness: 0.2, envMapIntensity: 0.8, emissive: 0xffffff, emissiveMap: T.leafTex[kind][side], emissiveIntensity: 0.22 });
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, L.DH, 0.1), [sideM, sideM, sideM, sideM, frontM, frontM]);
        leaf.position.set(side === 'L' ? leafW / 2 : -leafW / 2, 0, 0);
        pivot.add(leaf);
        g.add(pivot);
        return pivot;
      };
      d.pivotL = mkPivot('L');
      d.pivotR = mkPivot('R');
      // 포털 (문 너머 빛)
      const portal = new THREE.Mesh(
        new THREE.PlaneGeometry(L.DW + 0.5, L.DH + 0.4),
        new THREE.MeshBasicMaterial({ map: T.portalTex[kind], transparent: true, opacity: 0, toneMapped: false, depthWrite: false })
      );
      portal.position.set(cx, L.DH / 2, WALL_Z - 0.16);
      portal.visible = false;
      g.add(portal);
      d.portal = portal;
      // 문 앞 글로우 스프라이트
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glow, color: isAttend ? 0xffd67a : 0x8fb6ff, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      glow.scale.set(L.DW * 2.6, L.DH * 2.2, 1);
      glow.position.set(cx, L.DH * 0.55, zF + 0.4);
      g.add(glow);
      d.glow = glow;
      // 문 앞 조명
      const light = new THREE.PointLight(isAttend ? 0xffd27a : 0x86b8ff, isAttend ? 16 : 13, 14, 1.7);
      light.position.set(cx, L.DH * 0.6, zF + 1.2);
      g.add(light);
      d.light = light;
      // 명판 · 네온
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(L.PW, L.PH), new THREE.MeshBasicMaterial({ map: T.plaqueTex[kind], transparent: true, toneMapped: false }));
      plaque.position.set(cx, L.PY, zF + 0.14); g.add(plaque);
      const neon = new THREE.Mesh(new THREE.PlaneGeometry(L.NW, L.NH), new THREE.MeshBasicMaterial({ map: T.neonTex[kind], transparent: true, toneMapped: false }));
      neon.position.set(cx, L.NY, zF + 0.12); g.add(neon);
      // 클릭 판정용 투명 박스 (문 + 명판)
      const hit = new THREE.Mesh(new THREE.BoxGeometry(L.DW + 0.5, L.DH + 0.4, 0.3), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(cx, (L.DH + 0.4) / 2, zF + 0.25);
      g.add(hit);
      doorHits.push({ mesh: hit, kind });
      d.hit = hit;
    }

    // 반짝이는 상시 파티클 (문 주변)
    for (const kind of ['attend', 'absent']) {
      const sx = kind === 'attend' ? -1 : 1;
      const n = 26;
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      const base = [];
      const cols = PALETTE[kind];
      for (let i = 0; i < n; i++) {
        const bx = sx * L.DX + (Math.random() - 0.5) * (L.DW + 0.6);
        const by = 0.3 + Math.random() * (L.DH + 1.2);
        const bz = WALL_Z + 0.5 + Math.random() * 0.8;
        base.push({ x: bx, y: by, z: bz, ph: Math.random() * Math.PI * 2, sp: 0.25 + Math.random() * 0.45 });
        pos[i * 3] = bx; pos[i * 3 + 1] = by; pos[i * 3 + 2] = bz;
        tmpColor.set(cols[i % cols.length]);
        col[i * 3] = tmpColor.r * 0.9; col[i * 3 + 1] = tmpColor.g * 0.9; col[i * 3 + 2] = tmpColor.b * 0.9;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({
        size: 0.17, map: T.glow, vertexColors: true, transparent: true, opacity: 0.85,
        depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
      }));
      pts.frustumCulled = false;
      g.add(pts);
      ambientPoints.push({ kind, pts, base, attr: geo.attributes.position });
    }

    // 바닥 클릭 판정용 (로비 바닥)
    floorHit = floorMesh;
    hitTargets.push(...doorHits.map((h) => h.mesh), floorHit);

    applyDoorRotation('attend');
    applyDoorRotation('absent');
    applyPortal('attend');
    applyPortal('absent');
  }
  const ambientPoints = [];

  function applyDoorRotation(kind) {
    const d = doors[kind];
    const e = easeOut(clamp(d.open, 0, 1));
    // 참석문은 로비 쪽으로 활짝, 불참문은 안쪽(문 너머)으로 열린다
    const outDir = kind === 'attend' ? 1 : -1; // 1: 바깥(로비)쪽
    const maxA = 1.42;
    if (d.pivotL) d.pivotL.rotation.y = -outDir * maxA * e;
    if (d.pivotR) d.pivotR.rotation.y = outDir * maxA * e;
  }
  function applyPortal(kind) {
    const d = doors[kind];
    const o = clamp(d.open, 0, 1);
    if (d.portal) { d.portal.visible = o > 0.01; d.portal.material.opacity = Math.min(1, o * 1.15); }
    if (d.glow) d.glow.material.opacity = o * 0.8;
    if (d.light) d.light.intensity = (kind === 'attend' ? 16 : 13) + o * 26;
  }

  /* ───────────────────────── 캐릭터 (빌보드 스프라이트) ───────────────────────── */
  const CHAR_H = 1.84;
  const CHAR_W = CHAR_H * (512 / 1260);
  const CHAR_FOOT_PAD = (33 / 1260) * CHAR_H;
  const CHAR_TEX_H = 1260;
  const VIEWS = ['front', 'back', 'left', 'right'];
  const charTex = { boy: {}, girl: {} };
  const charWalk = { boy: {}, girl: {} };
  {
    const loader = new THREE.TextureLoader();
    for (const gk of ['boy', 'girl']) {
      for (const v of VIEWS) {
        const t = loader.load(`./assets/char_${gk}_${v}.png?v=20261222a`);
        t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
        charTex[gk][v] = t;
      }
    }
  }
  function loadWalk(gk, view) {
    if (charWalk[gk][view]) return;
    const loader = new THREE.TextureLoader();
    charWalk[gk][view] = [1, 2].map((n) => {
      const t = loader.load(`./assets/char_${gk}_${view}_w${n}.png?v=20261222a`);
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
      return t;
    });
  }
  function walkTex(gk, view, step) {
    const pair = charWalk[gk] && charWalk[gk][view];
    if (!pair) return null;
    const t = pair[step - 1];
    return t && t.image ? t : null;
  }

  const blobCanvas = makeCanvas(128, 128);
  {
    const g = blobCanvas.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.65, 'rgba(0,0,0,0.28)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  const blobTex = texFromCanvas(blobCanvas);

  const badgeCanvas = makeCanvas(512, 150);
  const badgeTex = texFromCanvas(badgeCanvas, { aniso });
  const backCanvas = makeCanvas(512, 196);
  const backTex = texFromCanvas(backCanvas, { aniso });
  let profile = { name: '', gender: '여' };

  function drawBadge() {
    const g = badgeCanvas.getContext('2d');
    const W = badgeCanvas.width, H = badgeCanvas.height;
    g.clearRect(0, 0, W, H);
    const label = (String(profile.name || '').trim() || '교직원').slice(0, 10);
    g.font = `900 70px ${FONT}`;
    const tw = Math.min(W - 60, g.measureText(label).width + 64);
    const x0 = (W - tw) / 2;
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
    roundRect(g, x0, 14, tw, 104, 34);
    g.fillStyle = '#fff8e4'; g.fill();
    g.restore();
    g.lineWidth = 8; g.strokeStyle = '#e8b84f'; roundRect(g, x0, 14, tw, 104, 34); g.stroke();
    g.fillStyle = '#1d2b44'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 70;
    g.font = `900 ${size}px ${FONT}`;
    while (g.measureText(label).width > tw - 50 && size > 28) { size -= 4; g.font = `900 ${size}px ${FONT}`; }
    g.fillText(label, W / 2, 68);
    // 아래 꼬리
    g.beginPath(); g.moveTo(W / 2 - 22, 118); g.lineTo(W / 2 + 22, 118); g.lineTo(W / 2, 146); g.closePath();
    g.fillStyle = '#e8b84f'; g.fill();
    badgeTex.needsUpdate = true;
  }
  function drawBackTag() {
    const g = backCanvas.getContext('2d');
    const W = backCanvas.width, H = backCanvas.height;
    g.clearRect(0, 0, W, H);
    g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 14; g.shadowOffsetY = 8;
    roundRect(g, 12, 8, W - 24, H - 28, 24); g.fillStyle = '#161616'; g.fill(); g.restore();
    roundRect(g, 26, 22, W - 52, H - 52, 14); g.fillStyle = '#fbfbf8'; g.fill();
    const label = (String(profile.name || '').trim() || '교직원').slice(0, 10);
    let size = 92;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${size}px ${FONT}`;
    while (g.measureText(label).width > W - 96 && size > 30) { size -= 4; g.font = `900 ${size}px ${FONT}`; }
    g.fillStyle = '#111'; g.fillText(label, W / 2, H / 2 - 4);
    backTex.needsUpdate = true;
  }

  let av = null; // { root, billboard, bob, sway, mesh, mat, badge, backTag, tagMat, blob, gkey, view, step }
  function buildAvatar() {
    const gk = profile.gender === '남' ? 'boy' : 'girl';
    const root = new THREE.Group();
    const billboard = new THREE.Group();
    root.add(billboard);
    const bob = new THREE.Group();
    billboard.add(bob);
    const sway = new THREE.Group();
    sway.position.y = 0.92;
    bob.add(sway);
    const geo = new THREE.PlaneGeometry(CHAR_W, CHAR_H);
    const mat = new THREE.MeshBasicMaterial({ map: charTex[gk].front, transparent: true, alphaTest: 0.12, toneMapped: false, side: THREE.FrontSide, depthWrite: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, CHAR_H / 2 - CHAR_FOOT_PAD - sway.position.y, 0);
    mesh.renderOrder = 2;
    sway.add(mesh);
    const badgeMat = new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthWrite: false, toneMapped: false });
    const badge = new THREE.Sprite(badgeMat);
    badge.scale.set(0.98, 0.287, 1);
    badge.position.set(0, CHAR_H + 0.2 - sway.position.y, 0);
    badge.renderOrder = 3;
    sway.add(badge);
    const tagMat = new THREE.MeshBasicMaterial({ map: backTex, transparent: true, depthWrite: false, toneMapped: false });
    const backTag = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.16), tagMat);
    backTag.position.set(0, -0.12, 0.02);
    backTag.renderOrder = 4;
    backTag.visible = false;
    sway.add(backTag);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.62), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.9 }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.014; blob.renderOrder = 1;
    root.add(blob);
    root.visible = false;
    scene.add(root);
    av = { root, billboard, bob, sway, mesh, mat, badge, backTag, tagMat, blob, gkey: gk, view: 'front', step: 0, geo };
  }
  function disposeAvatar() {
    if (!av) return;
    scene.remove(av.root);
    av.geo.dispose(); av.mat.dispose(); av.badge.material.dispose(); av.tagMat.dispose(); av.blob.geometry.dispose(); av.blob.material.dispose();
    av = null;
  }
  function applyViewDecor() {
    if (!av) return;
    const back = av.view === 'back';
    av.badge.visible = !back;
    av.backTag.visible = back;
  }
  function setCharView(view) {
    if (!av || av.view === view) return;
    av.view = view;
    av.mat.map = charTex[av.gkey][view];
    av.mat.needsUpdate = true;
    av.step = 0;
    applyViewDecor();
    for (const v of VIEWS) loadWalk(av.gkey, v);
  }
  function setCharFrame(view, step) {
    setCharView(view);
    if (!av) return;
    const wt = step ? walkTex(av.gkey, view, step) : null;
    const eff = wt ? step : 0;
    if (av.step === eff) return;
    av.step = eff;
    const next = wt || charTex[av.gkey][view];
    if (av.mat.map !== next) { av.mat.map = next; av.mat.needsUpdate = true; }
  }
  function setAvatarFade(f) {
    if (!av) return;
    const o = clamp(f, 0, 1);
    av.mat.opacity = o; av.badge.material.opacity = o; av.tagMat.opacity = o; av.blob.material.opacity = o * 0.9;
    av.mat.transparent = o < 0.999;
    av.root.visible = o > 0.01;
  }
  function setProfile(p) {
    const gender = p.gender === '남' ? '남' : '여';
    const changed = gender !== profile.gender || !av;
    profile = { name: p.name || '', gender };
    drawBadge(); drawBackTag();
    if (changed) {
      disposeAvatar();
      buildAvatar();
      av.view = '';
      setCharView(avatar.view || 'front');
      applyViewDecor();
    }
    if (av) {
      for (const v of VIEWS) loadWalk(av.gkey, v);
      av.root.position.set(avatar.x, 0, avatar.z);
    }
  }

  /* ───────────────────────── 상태 ───────────────────────── */
  const WALK_SPEED = 4.5;
  const avatar = {
    x: 0, z: -1.7, vx: 0, vz: 0, mode: 'idle', target: null, cb: null,
    view: 'front', step: 0, phase: 0, walkAmt: 0, forcedView: null,
    fade: 1, hopT: -1, hidden: true,
  };
  const st = {
    stage: 'gate', controls: false, input: { x: 0, z: 0 },
    choosing: null, zoneArmed: true, zoneKind: null,
    enter: null, enterResolve: null, entOpen: 0, entTarget: 0,
    time: 0,
  };
  const burstQueue = [];

  /* ───────────────────────── 카메라 ───────────────────────── */
  function setCamOut() {
    camera.fov = L.fovOut;
    camera.aspect = L.aspect;
    camera.updateProjectionMatrix();
    camPos.set(0, L.camOutY, L.camOutZ);
    camLook.set(L.camOutLookX || 0, L.camOutLookY, 5.0);
  }
  function setCamIn() {
    camera.fov = L.fovIn;
    camera.aspect = L.aspect;
    camera.updateProjectionMatrix();
    camPos.set(0, L.camY, L.camZ);
    camLook.set(0, L.lookY, WALL_Z);
  }
  function applyCamera() {
    camera.position.copy(camPos);
    camera.lookAt(camLook);
  }

  /* ───────────────────────── 레이아웃 ───────────────────────── */
  function resize() {
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setSize(w, h, true);
    const nextL = computeLayout(w, h);
    const nextBucket = nextL.bucket;
    const prevL = L;
    L = nextL;
    if (nextBucket !== bucket || !stageGroup) {
      bucket = nextBucket;
      buildStage();
    }
    camera.aspect = w / h;
    // 세로 화면(문 앞 게이트)에서는 간판 윗부분이 잘리므로 간판 숨김 (문만 크게 보이게)
    signMesh.visible = nextL.aspect >= 0.9;
    if (st.stage === 'gate' || st.stage === 'entering') {
      if (st.stage === 'gate') setCamOut();
      else camera.updateProjectionMatrix();
    } else {
      setCamIn();
      // 아바타가 범위를 벗어나지 않게
      avatar.x = clamp(avatar.x, -L.boundX, L.boundX);
      avatar.z = clamp(avatar.z, -10.05, L.zMax);
      if (av && !avatar.hidden) av.root.position.set(avatar.x, 0, avatar.z);
    }
    void prevL;
  }

  /* ───────────────────────── 문 선택 연출 ───────────────────────── */
  function spawnChoiceBursts(kind) {
    const cx = doors[kind].x;
    const z = WALL_Z + 0.7;
    const cols = PALETTE[kind];
    const t0 = st.time;
    const sched = [
      { at: 0.05, x: cx, y: 1.6, z: z, n: 90, o: { speed: 4.6, up: 1.4, life: 1.5 } },
      { at: 0.30, x: cx - 0.7, y: 2.5, z: z, n: 60, o: { speed: 5.2, up: 2.2, life: 1.4 } },
      { at: 0.30, x: cx + 0.7, y: 2.5, z: z, n: 60, o: { speed: 5.2, up: 2.2, life: 1.4 } },
      { at: 0.62, x: cx, y: 3.2, z: z - 0.2, n: 110, o: { speed: 6.4, up: 2.6, life: 1.7 } },
      { at: 0.95, x: cx - 0.5, y: 1.2, z: z, n: 55, o: { speed: 5.0, up: 2.0, life: 1.4 } },
      { at: 0.95, x: cx + 0.5, y: 1.2, z: z, n: 55, o: { speed: 5.0, up: 2.0, life: 1.4 } },
    ];
    for (const s of sched) burstQueue.push(Object.assign({ at: t0 + s.at, kind, x: s.x, y: s.y, z: s.z, cols, n: s.n }, s.o));
    burstQueue.sort((a, b) => a.at - b.at);
  }

  function playChoice(kind) {
    st.choosing = kind;
    st.controls = false;
    st.zoneArmed = false;
    doors[kind].target = 1;
    const other = kind === 'attend' ? 'absent' : 'attend';
    doors[other].target = 0;
    spawnChoiceBursts(kind);
    if (kind === 'attend') {
      avatar.forcedView = 'front';
      avatar.hopT = 0;
      avatar.mode = 'idle'; avatar.target = null; avatar.cb = null;
      avatar.vx = 0; avatar.vz = 0;
      // 문 앞 중앙으로 살짝 이동
      avatar.x = doors.attend.x + clamp(avatar.x - doors.attend.x, -0.5, 0.5);
    } else {
      avatar.forcedView = null;
      avatar.hopT = -1;
      avatar.mode = 'runaway';
      avatar.target = { x: doors.absent.x, z: WALL_Z - 3.6 };
      avatar.cb = null;
      loadWalk(av ? av.gkey : 'girl', 'back');
    }
  }

  function closeChoice() {
    st.choosing = null;
    doors.attend.target = 0; doors.absent.target = 0;
    burstQueue.length = 0;
    st.controls = false;
    avatar.mode = 'idle'; avatar.target = null; avatar.cb = null;
    avatar.vx = 0; avatar.vz = 0; avatar.forcedView = 'front'; avatar.hopT = -1;
    avatar.fade = 1; avatar.hidden = false;
    avatar.x = 0; avatar.z = L.centerZ;
    setAvatarFade(1);
    if (av) { av.root.visible = true; av.root.position.set(avatar.x, 0, avatar.z); av.bob.position.y = 0; av.sway.rotation.z = 0; }
    st.zoneArmed = true; st.zoneKind = null;
    st.stage = 'lobby';
  }

  function walkToDoor(kind) {
    if (!st.controls || st.choosing) return;
    const d = doors[kind];
    avatar.mode = 'auto';
    avatar.target = { x: d.x, z: -10.0 };
    avatar.cb = () => { st.zoneArmed = false; st.zoneKind = kind; if (opts.onArriveDoor) opts.onArriveDoor(kind); };
  }

  /* ───────────────────────── 입구 → 로비 ───────────────────────── */
  function hideEntrance() {
    if (entranceGroup.visible) {
      entranceGroup.visible = false;
    }
  }
  function openEntranceAndEnter() {
    return new Promise((resolve) => {
      st.stage = 'entering';
      st.controls = false;
      st.entTarget = 1;
      st.enter = { t: 0, spawned: false, camFromP: camPos.clone(), camFromL: camLook.clone() };
      st.enterResolve = resolve;
    });
  }

  /** 로비에서 문 밖 입장 게이트 화면으로 되돌아간다 (다른 모임을 고르러 입장 화면으로 돌아가기 위해). */
  function returnToGate() {
    st.choosing = null;
    st.controls = false;
    st.input.x = 0; st.input.z = 0;
    st.zoneArmed = true; st.zoneKind = null;
    burstQueue.length = 0;
    for (const kind of ['attend', 'absent']) {
      doors[kind].target = 0; doors[kind].open = 0;
      applyDoorRotation(kind); applyPortal(kind);
    }
    avatar.mode = 'idle'; avatar.target = null; avatar.cb = null;
    avatar.vx = 0; avatar.vz = 0; avatar.forcedView = null; avatar.hopT = -1; avatar.fade = 1;
    avatar.hidden = true;
    if (av) av.root.visible = false;
    st.enter = null; st.enterResolve = null;
    st.entOpen = 0; st.entTarget = 0;
    if (entLeaves.L) entLeaves.L.pivot.rotation.y = 0;
    if (entLeaves.R) entLeaves.R.pivot.rotation.y = 0;
    entLight.intensity = 12;
    entranceGroup.visible = true;
    st.stage = 'gate';
    setCamOut();
    applyCamera();
  }

  /* ───────────────────────── 업데이트 ───────────────────────── */
  const clock = new THREE.Clock();
  let raf = 0;
  let time = 0;

  function updateEnter(dt) {
    const e = st.enter;
    if (!e) return;
    e.t += dt;
    // 문 열림 0 → 0.85초 (양문이 안쪽(-z)으로 활짝)
    st.entOpen = clamp(e.t / 0.85, 0, 1);
    const eo = easeOut(st.entOpen);
    entLeaves.L.pivot.rotation.y = 1.32 * eo;
    entLeaves.R.pivot.rotation.y = -1.32 * eo;
    entLight.intensity = 12 + 14 * eo;
    if (e.t > 0.42) {
      const k = clamp((e.t - 0.42) / 1.5, 0, 1);
      const ke = easeInOut(k);
      const toP = new THREE.Vector3(0, L.camY, L.camZ);
      const toL = new THREE.Vector3(0, L.lookY, WALL_Z);
      camPos.lerpVectors(e.camFromP, toP, ke);
      camLook.lerpVectors(e.camFromL, toL, ke);
      camera.fov = lerp(L.fovOut, L.fovIn, ke);
      camera.updateProjectionMatrix();
      if (camPos.z < 4.7) hideEntrance();
      if (k >= 1 && !e.spawned) {
        e.spawned = true;
        hideEntrance();
        // 문 안에서 걸어 들어오기
        avatar.x = 0; avatar.z = L.camZ - 0.6;
        avatar.vx = 0; avatar.vz = 0;
        avatar.fade = 1; avatar.hidden = false;
        setAvatarFade(1);
        if (av) { av.root.visible = true; av.root.position.set(avatar.x, 0, avatar.z); }
        avatar.forcedView = null;
        avatar.mode = 'enter';
        avatar.target = { x: 0, z: L.centerZ };
        avatar.cb = () => {
          avatar.forcedView = 'front';
          st.stage = 'lobby';
          st.enter = null;
          const res = st.enterResolve; st.enterResolve = null;
          if (res) res();
        };
      }
    }
  }

  function updateAvatar(dt) {
    if (!av || avatar.hidden) return;
    const a = avatar;
    const inp = st.input;
    const manual = st.controls && (Math.abs(inp.x) + Math.abs(inp.z) > 0.01) && (a.mode === 'idle' || a.mode === 'manual') && !st.choosing;
    if (manual) {
      a.mode = 'manual';
      a.forcedView = null; a.hopT = -1;
      let ix = inp.x, iz = inp.z;
      const m = Math.hypot(ix, iz); if (m > 1) { ix /= m; iz /= m; }
      a.vx = damp(a.vx, ix * WALK_SPEED, 14, dt);
      a.vz = damp(a.vz, iz * WALK_SPEED, 14, dt);
      a.target = null; a.cb = null;
    } else if (a.mode === 'manual' || a.mode === 'idle') {
      a.mode = 'idle';
      a.vx = damp(a.vx, 0, 16, dt); a.vz = damp(a.vz, 0, 16, dt);
    } else if (a.mode === 'auto' || a.mode === 'enter' || a.mode === 'runaway') {
      const tx = a.target ? a.target.x : a.x, tz = a.target ? a.target.z : a.z;
      const dx = tx - a.x, dz = tz - a.z;
      const dist = Math.hypot(dx, dz);
      const sp = a.mode === 'runaway' ? 9.0 : (a.mode === 'enter' ? 3.7 : 4.8);
      if (dist < (a.mode === 'runaway' ? 0.5 : 0.12)) {
        a.vx = 0; a.vz = 0;
        const cb = a.cb; a.cb = null;
        if (a.mode !== 'runaway') a.mode = 'idle';
        if (cb) cb();
      } else {
        a.vx = damp(a.vx, (dx / dist) * sp, 12, dt);
        a.vz = damp(a.vz, (dz / dist) * sp, 12, dt);
      }
    }
    // 이동
    let nx = a.x + a.vx * dt, nz = a.z + a.vz * dt;
    if (a.mode === 'runaway') {
      // 문 중앙으로 모이면서 문 너머로
      nx = clamp(nx, doors.absent.x - 0.15, doors.absent.x + 0.15);
      nz = Math.max(nz, WALL_Z - 4.2);
      if (nz < WALL_Z + 0.15) { a.fade = clamp(1 - (WALL_Z + 0.15 - nz) / 3.4, 0, 1); setAvatarFade(a.fade); }
      if (nz <= WALL_Z - 3.4) { a.hidden = true; av.root.visible = false; a.mode = 'idle'; a.vx = 0; a.vz = 0; }
    } else {
      nx = clamp(nx, -L.boundX, L.boundX);
      nz = clamp(nz, -10.05, L.zMax);
    }
    a.x = nx; a.z = nz;

    const spd = Math.hypot(a.vx, a.vz);
    // 방향(걷기 스프라이트 뷰)
    if (spd > 0.5) {
      let mv;
      if (Math.abs(a.vx) > Math.abs(a.vz) * 1.05) mv = a.vx < 0 ? 'left' : 'right';
      else mv = a.vz > 0 ? 'front' : 'back';
      a.moveView = mv;
      a.view = a.forcedView || mv;
    } else {
      a.view = a.forcedView || a.moveView || 'front';
    }
    // 걷기 프레임
    const walking = spd > 0.6;
    if (walking) {
      a.walkAmt = damp(a.walkAmt, 1, 12, dt);
      a.phase += dt * (a.mode === 'runaway' ? 17 : 10.5);
      const step = (Math.floor(a.phase / Math.PI) % 2) + 1;
      setCharFrame(a.view, step);
    } else {
      a.walkAmt = damp(a.walkAmt, 0, 12, dt);
      if (a.walkAmt < 0.08) { a.phase = 0; setCharFrame(a.view, 0); }
    }
    // 홉(참석 환영 점프)
    let hopY = 0;
    if (a.hopT >= 0) {
      a.hopT += dt;
      const dur = 1.5;
      if (a.hopT < dur) {
        const h = a.hopT;
        hopY = Math.abs(Math.sin(h * Math.PI / 0.375)) * 0.26 * (1 - h / dur * 0.6);
        if (h > 1.1) hopY = 0;
      } else { a.hopT = -1; }
    }

    if (av) {
      av.root.position.set(a.x, 0, a.z);
      setCharView(a.view);
      av.bob.position.y = Math.abs(Math.sin(a.phase)) * 0.045 * a.walkAmt + hopY;
      av.sway.rotation.z = Math.sin(a.phase) * 0.035 * a.walkAmt;
    }

    // 문 근처 도착 판정 (직접 걸어왔을 때)
    if (st.stage === 'lobby' && st.controls && !st.choosing && a.mode !== 'runaway') {
      let near = null;
      for (const kind of ['attend', 'absent']) {
        if (Math.abs(a.x - doors[kind].x) < 1.0 && a.z < -9.35) { near = kind; break; }
      }
      if (near && st.zoneArmed) {
        st.zoneArmed = false; st.zoneKind = near;
        if (opts.onArriveDoor) opts.onArriveDoor(near);
      } else if (!near) {
        const farEnough = Math.abs(a.x - doors.attend.x) > 1.6 && Math.abs(a.x - doors.absent.x) > 1.6;
        if (farEnough || a.z > -8.6) { if (!st.choosing) { st.zoneArmed = true; st.zoneKind = null; } }
      }
    }
  }

  function updateAmbient(t) {
    for (const ap of ambientPoints) {
      const arr = ap.attr.array;
      for (let i = 0; i < ap.base.length; i++) {
        const b = ap.base[i];
        arr[i * 3] = b.x + Math.sin(t * b.sp + b.ph) * 0.22;
        arr[i * 3 + 1] = b.y + Math.sin(t * b.sp * 0.8 + b.ph * 1.7) * 0.35;
      }
      ap.attr.needsUpdate = true;
    }
  }

  function updateBursts() {
    while (burstQueue.length && burstQueue[0].at <= time) {
      const q = burstQueue.shift();
      spawnBurst(q.x, q.y, q.z, q.cols, q.n, { speed: q.speed, up: q.up, life: q.life, dirZ: 0.5 });
      particlesAlive += q.n;
    }
  }

  const tmpV = new THREE.Vector3();
  let frame = 0;
  function animate() {
    raf = requestAnimationFrame(animate);
    const rawDt = Math.min(0.6, clock.getDelta());
    const dt = Math.min(0.05, rawDt);
    time += rawDt;
    st.time = time;

    // 문 열림 보간 (느린 기기에서도 시간에 맞춰 열리도록 벽시계 시간 사용)
    for (const kind of ['attend', 'absent']) {
      const d = doors[kind];
      if (d.open !== d.target) {
        const dir = Math.sign(d.target - d.open);
        d.open = clamp(d.open + dir * rawDt / (kind === 'attend' ? 0.85 : 0.75), 0, 1);
        applyDoorRotation(kind);
        applyPortal(kind);
      }
    }
    if (st.stage === 'entering') updateEnter(rawDt);
    updateAvatar(dt);
    updateAmbient(time);
    updateBursts();
    updateParticles(dt);
    applyCamera();
    renderer.render(scene, camera);
    frame++;
  }

  /* ───────────────────────── 포인터 입력 (문 클릭 · 바닥 클릭) ───────────────────────── */
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const dom = renderer.domElement;
  let downInfo = null;
  function toNdc(ev) {
    const r = dom.getBoundingClientRect();
    ndc.x = ((ev.clientX - r.left) / r.width) * 2 - 1;
    ndc.y = -((ev.clientY - r.top) / r.height) * 2 + 1;
    return r;
  }
  dom.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); });
  dom.addEventListener('webglcontextrestored', () => {
    const list = [T.banner, T.welcome, T.medal, T.sign, T.glow, T.plaqueTex.attend, T.plaqueTex.absent, T.neonTex.attend, T.neonTex.absent,
      T.portalTex.attend, T.portalTex.absent, T.entLeaf.L, T.entLeaf.R, T.leafTex.attend.L, T.leafTex.attend.R, T.leafTex.absent.L, T.leafTex.absent.R, floorTex, outWallTex, badgeTex, backTex, blobTex];
    for (const tx of list) { if (tx && tx.needsUpdate !== undefined) tx.needsUpdate = true; }
    for (const gk of ['boy', 'girl']) {
      for (const v of VIEWS) { if (charTex[gk][v]) charTex[gk][v].needsUpdate = true; }
    }
  });
  dom.addEventListener('pointerdown', (ev) => {
    downInfo = { x: ev.clientX, y: ev.clientY, t: performance.now(), id: ev.pointerId };
  });
  dom.addEventListener('pointerup', (ev) => {
    if (!downInfo || downInfo.id !== ev.pointerId) return;
    const dx = ev.clientX - downInfo.x, dy = ev.clientY - downInfo.y;
    const moved = Math.hypot(dx, dy);
    const held = performance.now() - downInfo.t;
    downInfo = null;
    if (moved > 10 || held > 900) return;
    if (st.stage !== 'lobby' || !st.controls || st.choosing) return;
    toNdc(ev);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (!hits.length) return;
    const first = hits[0];
    const dh = doorHits.find((d) => d.mesh === first.object);
    if (dh) {
      walkToDoor(dh.kind);
      return;
    }
    if (first.object === floorHit) {
      const p = first.point;
      const tx = clamp(p.x, -L.boundX, L.boundX);
      const tz = clamp(p.z, -10.05, L.zMax);
      if (tz < -9.35 && Math.abs(tx - doors.attend.x) < 1.0) { walkToDoor('attend'); return; }
      if (tz < -9.35 && Math.abs(tx - doors.absent.x) < 1.0) { walkToDoor('absent'); return; }
      avatar.mode = 'auto';
      avatar.target = { x: tx, z: tz };
      avatar.cb = null;
      avatar.forcedView = null;
    }
  });

  /* ───────────────────────── 초기화 & 공개 API ───────────────────────── */
  function setBanner(info) {
    Object.assign(bannerInfo, {
      title: info.title || '2027년 송년회',
      dateText: info.dateText || '',
      location: info.location || '',
      note: info.note || '',
      example: !!info.example,
    });
    drawBanner(); drawSign();
  }

  buildAvatar();
  drawBadge(); drawBackTag();
  resize();
  setCamOut();
  applyCamera();
  animate();

  const api = {
    setProfile,
    setBanner,
    resize,
    setControlsEnabled(v) { st.controls = !!v; if (!v) { st.input.x = 0; st.input.z = 0; } },
    setInput(x, z) { st.input.x = x; st.input.z = z; },
    walkToDoor,
    openEntranceAndEnter,
    returnToGate,
    playChoice,
    closeChoice,
    resetAvatarView() { avatar.forcedView = 'front'; avatar.view = 'front'; avatar.moveView = 'front'; setCharView('front'); },
    getStage() { return st.stage; },
    getAvatar() { return { x: avatar.x, z: avatar.z, view: avatar.view, mode: avatar.mode }; },
    // 디버그/테스트
    getDebug() {
      return {
        stage: st.stage, bucket, layout: L ? { WW: L.WW, DX: L.DX, DW: L.DW, DH: L.DH, BW: L.BW, BH: L.BH, camZ: L.camZ, camY: L.camY, lookY: L.lookY, fov: L.fovIn, boundX: L.boundX, zMax: L.zMax, centerZ: L.centerZ, camOutZ: L.camOutZ } : null,
        avatar: { x: +avatar.x.toFixed(2), z: +avatar.z.toFixed(2), view: avatar.view, step: avatar.step, mode: avatar.mode, hidden: avatar.hidden, fade: +avatar.fade.toFixed(2) },
        doors: { attend: { open: +doors.attend.open.toFixed(2), target: doors.attend.target, x: doors.attend.x }, absent: { open: +doors.absent.open.toFixed(2), target: doors.absent.target, x: doors.absent.x } },
        entOpen: +st.entOpen.toFixed(2),
        cam: { x: +camPos.x.toFixed(2), y: +camPos.y.toFixed(2), z: +camPos.z.toFixed(2), fov: +camera.fov.toFixed(1), aspect: +camera.aspect.toFixed(3) },
        profile: { name: profile.name, gender: profile.gender, gkey: av ? av.gkey : '' },
        controls: st.controls, choosing: st.choosing, zoneArmed: st.zoneArmed,
        drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
        frame,
        webgl: !!renderer.getContext(),
        banner: { title: bannerInfo.title, dateText: bannerInfo.dateText, location: bannerInfo.location, example: bannerInfo.example },
      };
    },
    getDoorScreen(kind) {
      const d = doors[kind];
      tmpV.set(d.x, L.DH * 0.5 + 0.6, WALL_Z + 0.3).project(camera);
      const r = dom.getBoundingClientRect();
      return { x: r.left + (tmpV.x * 0.5 + 0.5) * r.width, y: r.top + (-tmpV.y * 0.5 + 0.5) * r.height, onScreen: tmpV.z < 1 && Math.abs(tmpV.x) <= 1 && Math.abs(tmpV.y) <= 1 };
    },
    getFloorScreen(x, z) {
      tmpV.set(x, 0, z).project(camera);
      const r = dom.getBoundingClientRect();
      return { x: r.left + (tmpV.x * 0.5 + 0.5) * r.width, y: r.top + (-tmpV.y * 0.5 + 0.5) * r.height };
    },
    dispose() {
      cancelAnimationFrame(raf);
      try { renderer.dispose(); } catch (e) { /* ignore */ }
      if (dom.parentNode) dom.parentNode.removeChild(dom);
    },
  };
  return api;
}

/* ───────────────────────── 배경 하늘 (밤하늘 그라데이션 + 별) ───────────────────────── */
function makeSkyTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#050a18'); gr.addColorStop(0.55, '#0d1730'); gr.addColorStop(1, '#1a2748');
  g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
  let seed = 12345;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 512, y = rnd() * 300, r = rnd() * 1.6 + 0.4;
    g.fillStyle = `rgba(255,248,230,${0.25 + rnd() * 0.65})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
