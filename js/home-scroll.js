// Home page: the light behind the content (three.js) and the motion tied to the scroll.
// The page stays complete without this script, and without 3D it keeps a plain CSS gradient.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.min.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (value) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const damp = (a, b, rate, dt) => mix(a, b, 1 - Math.exp(-rate * dt));
const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);

// One light per chapter. side: 1 when it comes from the top, -1 from the bottom. edge: where it starts, from -1 to 1.
const light = (dark, bright, side, edge, width) => [...rgb(dark), ...rgb(bright), side, edge, width];
const lights = [
    light('#050506', '#221d2e', -1, 0.45, 1.15),
    light('#0a0a0c', '#1b1b1f', 1, 0.2, 1.3),
    light('#111113', '#222226', 1, 0.1, 1.5),
    light('#040405', '#121214', -1, 0.4, 1.2),
    light('#060607', '#251f33', -1, 0.35, 1.2)
];

const canvas = document.getElementById('home-light');
const chapters = [...document.querySelectorAll('[data-chapter]')];
const bodies = chapters.map((chapter) => chapter.firstElementChild);
const movers = chapters.map((chapter) => [...chapter.querySelectorAll('[data-move]')]
    .map((element) => ({ element, depth: Number(element.dataset.move) })));

// 0 for the first chapter, 1 for the second… A chapter holds still while it is pinned.
function readScroll() {
    let position = 0;
    chapters.forEach((chapter, index) => {
        const { top, height } = chapter.getBoundingClientRect();
        if (top > 0) return;
        position = index + (index < chapters.length - 1 ? clamp((innerHeight - top - height) / innerHeight) : 0);
    });
    return position;
}

function moveContent(position) {
    movers.forEach((group, index) => {
        const away = clamp(index - position, -1, 1);
        const opacity = clamp(1.5 - Math.abs(away) * 2.9);
        for (const { element, depth } of group) {
            element.style.opacity = opacity.toFixed(3);
            element.style.pointerEvents = opacity < 0.3 ? 'none' : '';
            element.style.transform = reduced || away === 0 ? '' : `translate3d(0, ${(away * depth * 130).toFixed(1)}px, 0)`;
        }
    });
}

// Content taller than the screen scrolls to its end before it is pinned.
function pinBodies() {
    for (const body of bodies) body.style.top = `${Math.min(0, innerHeight - body.offsetHeight)}px`;
}

async function createBackground() {
    const THREE = await import(THREE_URL);
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'low-power' });
    const uniforms = {
        uDark: { value: [0, 0, 0] },
        uBright: { value: [0, 0, 0] },
        uSide: { value: 1 },
        uEdge: { value: 0 },
        uWidth: { value: 1 }
    };
    const surface = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms,
        depthTest: false,
        depthWrite: false,
        vertexShader: 'varying float vHeight; void main() { vHeight = position.y; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `
            precision highp float;
            varying float vHeight;
            uniform vec3 uDark, uBright;
            uniform float uSide, uEdge, uWidth;

            float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

            void main() {
                vec3 color = mix(uDark, uBright, smoothstep(-1.0, 1.0, (vHeight * uSide - uEdge) / uWidth));
                // Breaks the visible steps between close greys.
                color += (noise(gl_FragCoord.xy) - 0.5) / 130.0;
                gl_FragColor = vec4(color, 1.0);
            }
        `
    }));
    surface.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(surface);
    const camera = new THREE.Camera();

    // A gradient has no detail: one pixel per point is enough.
    const resize = () => renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    new ResizeObserver(resize).observe(canvas);
    resize();

    return (position, drift) => {
        const index = clamp(Math.floor(position), 0, lights.length - 1);
        const next = lights[Math.min(lights.length - 1, index + 1)];
        const t = smooth(position - index);
        const now = lights[index].map((value, at) => mix(value, next[at], t));
        uniforms.uDark.value = now.slice(0, 3);
        uniforms.uBright.value = now.slice(3, 6);
        uniforms.uSide.value = now[6];
        uniforms.uEdge.value = now[7] + drift;
        uniforms.uWidth.value = now[8];
        renderer.render(scene, camera);
    };
}

let drawBackground = null;
let current = null;
let time = 0;
let previous = performance.now();

function frame(now) {
    const dt = clamp((now - previous) / 1000, 0, 0.5);
    previous = now;
    time += dt;
    const target = reduced ? Math.round(readScroll()) : readScroll();
    const last = current;
    current = current === null || reduced ? target : damp(current, target, 8, dt);
    if (Math.abs(current - target) < 0.0005) current = target;
    if (current !== last) moveContent(current);
    drawBackground?.(current, reduced ? 0 : Math.sin(time * 0.25) * 0.05);
    requestAnimationFrame(frame);
}

// Keyboard: a link reached with Tab may sit in a chapter that is still faded out, so bring that chapter in.
document.querySelector('.home').addEventListener('focusin', (event) => {
    if (!event.target.matches(':focus-visible')) return;
    const index = chapters.findIndex((chapter) => chapter.contains(event.target));
    if (index >= 0 && Math.abs(readScroll() - index) > 0.05) {
        window.scrollTo({ top: chapters[index].getBoundingClientRect().top + window.scrollY + 1, behavior: 'instant' });
    }
});

const observer = new ResizeObserver(pinBodies);
bodies.forEach((body) => observer.observe(body));
window.addEventListener('resize', pinBodies);
requestAnimationFrame(frame);

try {
    drawBackground = await createBackground();
} catch (error) {
    console.warn('The animated home background is unavailable:', error);
}
