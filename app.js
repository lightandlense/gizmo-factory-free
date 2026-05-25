// app.js - Gizmo Factory Free

const sliders = {
    spawnInterval:  document.getElementById('spawn-interval'),
    spawnX:         document.getElementById('spawn-x'),
    ballRadius:     document.getElementById('ball-radius'),
    restitution:    document.getElementById('restitution'),
    ballsPerSpawn:  document.getElementById('balls-per-spawn'),
};

const labels = {
    spawnInterval:  document.getElementById('interval-val'),
    spawnX:         document.getElementById('spawn-x-val'),
    ballRadius:     document.getElementById('ball-radius-val'),
    restitution:    document.getElementById('restitution-val'),
    ballsPerSpawn:  document.getElementById('balls-per-spawn-val'),
};

Object.keys(sliders).forEach(key => {
    sliders[key].addEventListener('input', e => {
        labels[key].textContent = e.target.value;
    });
});

const cameraSelect       = document.getElementById('camera-select');
const startBtn           = document.getElementById('start-btn');
const toggleBgBtn        = document.getElementById('toggle-bg-btn');
const clearBtn           = document.getElementById('clear-balls');
const statusMsg          = document.getElementById('status-msg');
const uiPanel            = document.getElementById('ui-panel');
const videoBgContainer   = document.getElementById('video-bg-container');

window.addEventListener('keydown', e => {
    if (e.key.toLowerCase() === 'h') {
        uiPanel.style.display = uiPanel.style.display === 'none' ? 'block' : 'none';
    }
    if (e.key.toLowerCase() === 'f') {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
        else document.exitFullscreen();
    }
});

toggleBgBtn.addEventListener('click', () => {
    videoBgContainer.style.display = videoBgContainer.style.display === 'none' ? 'block' : 'none';
});

// Matter.js
const { Engine, Render, Runner, Bodies, Composite, Events, Body } = Matter;
const engine = Engine.create();
const world = engine.world;

const render = Render.create({
    element: document.getElementById('canvas-container'),
    engine,
    options: { width: window.innerWidth, height: window.innerHeight, wireframes: false, background: 'transparent' }
});

Events.on(render, 'beforeRender', () => {
    render.context.clearRect(0, 0, render.canvas.width, render.canvas.height);
});

// Spring flash effects — [{x, y, color, startedAt}]
const springFlashes = [];

Events.on(render, 'afterRender', () => {
    const ctx = render.context;
    const now = Date.now();
    const DURATION = 400;
    for (let i = springFlashes.length - 1; i >= 0; i--) {
        const f = springFlashes[i];
        const t = (now - f.startedAt) / DURATION;
        if (t >= 1) { springFlashes.splice(i, 1); continue; }
        const ease = 1 - t;
        const radius = 20 + t * 80;
        ctx.save();
        ctx.globalAlpha = ease * 0.85;
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 3 * ease;
        ctx.beginPath();
        ctx.arc(f.x, f.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        // Second smaller ring
        ctx.globalAlpha = ease * 0.4;
        ctx.lineWidth = 8 * ease;
        ctx.beginPath();
        ctx.arc(f.x, f.y, radius * 0.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }
});

Render.run(render);
const runner = Runner.create();
Runner.run(runner, engine);

let walls = [];
function createBoundaries() {
    if (walls.length > 0) Composite.remove(world, walls);
    const w = window.innerWidth, h = window.innerHeight, t = 100;
    walls = [
        Bodies.rectangle(-t / 2, h / 2, t, h * 2, { isStatic: true }),
        Bodies.rectangle(w + t / 2, h / 2, t, h * 2, { isStatic: true }),
    ];
    Composite.add(world, walls);
}
createBoundaries();

window.addEventListener('resize', () => {
    render.options.width = window.innerWidth;
    render.options.height = window.innerHeight;
    render.canvas.width = window.innerWidth;
    render.canvas.height = window.innerHeight;
    createBoundaries();
});

// Webcam
const video         = document.getElementById('webcam');
const videoBgCanvas = document.getElementById('video-bg');
const bgCtx         = videoBgCanvas.getContext('2d');

let webcamActive = false;

// ArUco: detect on raw 640x480 frame, no flip
const arDetector = new AR.Detector({ dictionaryName: 'ARUCO_4X4_50', maxHammingDistance: 0 });
const arCanvas   = document.createElement('canvas');
arCanvas.width   = 640;
arCanvas.height  = 480;
const arCtx = arCanvas.getContext('2d', { willReadFrequently: true });

// ID 0 = block, ID 1 = spring
const BLOCK_IDS  = new Set([0]);
const SPRING_IDS = new Set([3]);
const MIN_MARKER_AREA = 200;

function markerArea(corners) {
    const [a, b, c, d] = corners;
    return 0.5 * Math.abs(
        a.x * (b.y - d.y) + b.x * (c.y - a.y) +
        c.x * (d.y - b.y) + d.x * (a.y - c.y)
    );
}

startBtn.addEventListener('click', async () => {
    if (webcamActive) return;
    try {
        statusMsg.textContent = "Requesting webcam...";
        let constraints = { video: { width: { ideal: 1280 }, height: { ideal: 720 } } };
        if (cameraSelect.value) constraints.video.deviceId = { exact: cameraSelect.value };

        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch {
            stream = await navigator.mediaDevices.getUserMedia({
                video: cameraSelect.value ? { deviceId: { exact: cameraSelect.value } } : true
            });
        }

        video.srcObject = stream;
        video.play();

        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(d => d.kind === 'videoinput');
        if (cameraSelect.options.length <= 1) {
            cameraSelect.innerHTML = '';
            videoDevices.forEach((d, i) => {
                const opt = document.createElement('option');
                opt.value = d.deviceId;
                opt.text  = d.label || `Camera ${i + 1}`;
                if (stream.getVideoTracks()[0].label === d.label) opt.selected = true;
                cameraSelect.appendChild(opt);
            });
        }

        video.onloadedmetadata = () => {
            videoBgCanvas.width  = window.innerWidth;
            videoBgCanvas.height = window.innerHeight;
            if (!webcamActive) {
                webcamActive = true;
                statusMsg.textContent = "Hold marker 0 (block) or 1 (spring) up to the camera.";
                startProcessingLoop();
                startSpawner();
                startBtn.textContent  = "Running";
                startBtn.style.opacity = 0.5;
            }
        };
    } catch (err) {
        statusMsg.textContent = "Error: " + err.message;
    }
});

cameraSelect.addEventListener('change', () => {
    if (webcamActive) {
        const stream = video.srcObject;
        if (stream) stream.getTracks().forEach(t => t.stop());
        webcamActive = false;
        startBtn.textContent = 'Restarting...';
        startBtn.style.opacity = 1;
        startBtn.click();
    }
});

window.addEventListener('DOMContentLoaded', async () => {
    try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(d => d.kind === 'videoinput');
        if (videoDevices.length > 0) {
            cameraSelect.innerHTML = '';
            videoDevices.forEach((d, i) => {
                const opt = document.createElement('option');
                opt.value = d.deviceId;
                opt.text  = d.label || `Camera ${i + 1}`;
                cameraSelect.appendChild(opt);
            });
        }
    } catch {}
});

let markerBodies = [];
let _arFrame = 0;
const AR_DETECT_INTERVAL = 3; // run detection every 3rd frame (~20fps), physics at 60fps

function startProcessingLoop() {
    function processFrame() {
        if (!webcamActive) return;

        const destW = window.innerWidth;
        const destH = window.innerHeight;
        const vW    = video.videoWidth;
        const vH    = video.videoHeight;

        // Draw mirrored video to background canvas
        const isFlipped = document.getElementById('cam-flip')?.checked ?? true;
        videoBgCanvas.width  = destW;
        videoBgCanvas.height = destH;
        bgCtx.save();
        bgCtx.translate(destW / 2, destH / 2);
        if (isFlipped) bgCtx.scale(-1, 1);
        let sW = vW, sH = vH;
        const asp = destW / destH, srcAsp = vW / vH;
        if (vH > 0 && vW > 0) {
            if (srcAsp > asp) sW = vH * asp;
            else sH = vW / asp;
        }
        bgCtx.drawImage(video, (vW - sW) / 2, (vH - sH) / 2, sW, sH, -destW / 2, -destH / 2, destW, destH);
        bgCtx.restore();

        // Throttled ArUco detection on raw (unflipped) frame
        _arFrame++;
        if (_arFrame % AR_DETECT_INTERVAL === 0) {
            arCtx.drawImage(video, 0, 0, 640, 480);
            const imageData = arCtx.getImageData(0, 0, 640, 480);
            const markers   = arDetector.detect(imageData);

            // Remove bodies from last detection
            markerBodies.forEach(b => Composite.remove(world, b));
            markerBodies = [];

            const scaleX = destW / 640;
            const scaleY = destH / 480;

            markers.forEach(m => {
                if (markerArea(m.corners) < MIN_MARKER_AREA) return;
                if (!BLOCK_IDS.has(m.id) && !SPRING_IDS.has(m.id)) return;

                // Map raw camera corners to screen space, flipping X if mirrored
                const sc = m.corners.map(c => ({
                    x: isFlipped ? (640 - c.x) * scaleX : c.x * scaleX,
                    y: c.y * scaleY,
                }));

                const cx = (sc[0].x + sc[1].x + sc[2].x + sc[3].x) / 4;
                const cy = (sc[0].y + sc[1].y + sc[2].y + sc[3].y) / 4;

                const sideW = (
                    Math.hypot(sc[1].x - sc[0].x, sc[1].y - sc[0].y) +
                    Math.hypot(sc[3].x - sc[2].x, sc[3].y - sc[2].y)
                ) / 2;
                const sideH = (
                    Math.hypot(sc[2].x - sc[1].x, sc[2].y - sc[1].y) +
                    Math.hypot(sc[0].x - sc[3].x, sc[0].y - sc[3].y)
                ) / 2;

                // Rotation from the topmost edge
                let topEdgeIdx = 0, minMidY = Infinity;
                for (let i = 0; i < 4; i++) {
                    const midY = (sc[i].y + sc[(i + 1) % 4].y) / 2;
                    if (midY < minMidY) { minMidY = midY; topEdgeIdx = i; }
                }
                const ta  = sc[topEdgeIdx], tb = sc[(topEdgeIdx + 1) % 4];
                const ddx = tb.x - ta.x, ddy = tb.y - ta.y;
                const angle = ddx >= 0 ? Math.atan2(ddy, ddx) : Math.atan2(-ddy, -ddx);

                const isSpring = SPRING_IDS.has(m.id);
                const bw = Math.max(sideW, 60);
                const bh = Math.max(sideH, 20);

                const body = Bodies.rectangle(cx, cy, bw, bh, {
                    isStatic: true,
                    angle,
                    label: isSpring ? 'bouncer' : 'block',
                    _localW: bw,
                    _localH: bh,
                    render: {
                        fillStyle:   isSpring ? 'rgba(255, 180, 0, 0.25)' : 'rgba(255, 255, 255, 0.15)',
                        strokeStyle: isSpring ? 'rgba(255, 180, 0, 0.9)'  : 'rgba(255, 255, 255, 0.8)',
                        lineWidth: 3,
                    }
                });

                markerBodies.push(body);
                Composite.add(world, body);
            });
        }

        setTimeout(() => requestAnimationFrame(processFrame), 1000 / 60);
    }
    processFrame();
}

// Spring bouncer: per-frame proximity kick (matches ball-fall mechanic)
Events.on(engine, 'afterUpdate', () => {
    const BOUNCE_SPEED = 25;
    markerBodies.forEach(spring => {
        if (spring.label !== 'bouncer') return;
        const balls = Composite.allBodies(world).filter(b => b.label === 'ball');
        const cosA = Math.cos(spring.angle), sinA = Math.sin(spring.angle);
        const hw = (spring._localW ?? 60) / 2;
        const hh = (spring._localH ?? 60) / 2;
        const cx = spring.position.x, cy = spring.position.y;

        balls.forEach(ball => {
            if (ball._trampCooldown > 0) { ball._trampCooldown--; return; }
            const r   = ball.circleRadius || 20;
            const dx  = ball.position.x - cx, dy = ball.position.y - cy;
            const lx  = cosA * dx + sinA * dy;
            const ly  = -sinA * dx + cosA * dy;
            const cpx = Math.max(-hw, Math.min(hw, lx));
            const cpy = Math.max(-hh, Math.min(hh, ly));
            const odx = lx - cpx, ody = ly - cpy;
            const d2  = odx * odx + ody * ody;
            if (d2 > (r + 6) * (r + 6)) return;
            let nlx, nly;
            if (d2 > 0.01) { const od = Math.sqrt(d2); nlx = odx / od; nly = ody / od; }
            else            { nlx = 0; nly = -1; }
            const nx = cosA * nlx - sinA * nly;
            const ny = sinA * nlx + cosA * nly;
            if (ball.velocity.x * nx + ball.velocity.y * ny > 2) return;
            Body.setVelocity(ball, { x: nx * BOUNCE_SPEED, y: ny * BOUNCE_SPEED });
            ball._trampCooldown = 8;
            springFlashes.push({ x: ball.position.x, y: ball.position.y, color: ball.render.fillStyle || '#ffb400', startedAt: Date.now() });
        });
    });
});

// Kiosk auto-hide — UI disappears after 10s of inactivity, any interaction brings it back
let lastInteraction = Date.now();
const KIOSK_HIDE_MS = 10000;
['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach(evt => {
    document.addEventListener(evt, () => {
        lastInteraction = Date.now();
        uiPanel.style.display = 'block';
    }, { passive: true });
});
setInterval(() => {
    if (webcamActive && Date.now() - lastInteraction > KIOSK_HIDE_MS) {
        uiPanel.style.display = 'none';
    }
}, 2000);

// Ball colors
const NEON_COLORS = ['#ff4d6d', '#ff9a3c', '#ffe066', '#69ff47', '#00cfff', '#bf7fff', '#ff6ef7'];
let ballColorIndex = 0;
function nextBallColor() {
    const mode = document.getElementById('ball-color-mode')?.value || 'neon';
    if (mode === 'white')   return 'rgba(255,255,255,0.8)';
    if (mode === 'rainbow') { const hue = (ballColorIndex++ * 30) % 360; return `hsl(${hue},100%,65%)`; }
    return NEON_COLORS[Math.floor(Math.random() * NEON_COLORS.length)];
}

// Ball spawner
let balls = [];
let lastSpawnTime = 0;

function startSpawner() {
    Events.on(engine, 'beforeUpdate', () => {
        const now = Date.now();
        if (now - lastSpawnTime > parseInt(sliders.spawnInterval.value)) {
            const count = parseInt(sliders.ballsPerSpawn?.value || 1);
            for (let i = 0; i < count; i++) spawnBall();
            lastSpawnTime = now;
        }
        balls = balls.filter(b => {
            if (b.position.y > window.innerHeight + 100) {
                Composite.remove(world, b);
                return false;
            }
            return true;
        });
    });
}

function spawnBall() {
    const xPos   = window.innerWidth * (parseInt(sliders.spawnX.value) / 100);
    const radius = parseInt(sliders.ballRadius.value);
    const rest   = parseFloat(sliders.restitution.value);
    const count  = parseInt(sliders.ballsPerSpawn?.value || 1);

    // Spread width scales with count so more balls = wider waterfall
    const spread = Math.max(60, count * 18);
    const jitterX = (Math.random() - 0.5) * spread;
    const jitterY = Math.random() * 30; // slight vertical stagger

    const ball = Bodies.circle(xPos + jitterX, -30 - jitterY, radius, {
        label: 'ball',
        restitution: rest,
        friction: 0.05,
        render: { fillStyle: nextBallColor(), lineWidth: 0 }
    });

    // Small random horizontal drift so balls fan out as they fall
    Matter.Body.setVelocity(ball, {
        x: (Math.random() - 0.5) * 3,
        y: Math.random() * 1.5
    });

    balls.push(ball);
    Composite.add(world, ball);
}

clearBtn.addEventListener('click', () => {
    balls.forEach(b => Composite.remove(world, b));
    balls = [];
});
