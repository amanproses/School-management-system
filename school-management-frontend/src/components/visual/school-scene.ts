import * as THREE from "three";

/** What differs between the places that show the scene. */
export interface SceneOptions { /** Moves the group sideways, in scene units */ x?: number; scale?: number; /** Adds the globe and the ruler */ full?: boolean }

const INK = 0x3f63f0, MARIGOLD = 0xf2a900, PAPER = 0xf7f3e8, TEAL = 0x18a38b, ROSE = 0xd94f74, NIGHT = 0x1a2350;

/** A desk still life: books, a graduation cap, a pencil, and with `full` a globe and ruler. Returns its clean-up, or nothing without WebGL. */
export function mountSchoolScene(host: HTMLElement, { x = 0, scale = 1, full = false }: SceneOptions = {}) {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" }); } catch { return undefined; }
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 60);
  camera.position.set(0, 1.3, 12);
  camera.lookAt(0, 0.1, 0);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x5a6bb5, 2.1));
  const sun = new THREE.DirectionalLight(0xfff2d6, 2.6);
  sun.position.set(-4, 7, 6);
  scene.add(sun);

  const mat = (color: number, roughness = 0.62) => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.03 });
  const put = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: [number, number, number] = [0, 0, 0], turn: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...turn);
    parent.add(mesh);
    return mesh;
  };
  const all = new THREE.Group();
  all.position.x = x;
  all.scale.setScalar(scale);
  scene.add(all);

  // Books: two covers, a rounded spine and the block of pages between them.
  const book = (color: number, w: number, h: number, d: number, y: number, turn: number) => {
    const g = new THREE.Group();
    const cover = mat(color);
    put(g, new THREE.BoxGeometry(w, 0.06, d), cover, [0, h / 2, 0]);
    put(g, new THREE.BoxGeometry(w, 0.06, d), cover, [0, -h / 2, 0]);
    put(g, new THREE.CylinderGeometry(h / 2 + 0.03, h / 2 + 0.03, d, 20, 1, false, Math.PI, Math.PI), cover, [-w / 2, 0, 0], [Math.PI / 2, 0, 0]);
    put(g, new THREE.BoxGeometry(w - 0.12, h - 0.05, d - 0.14), mat(PAPER, 0.9), [-0.03, 0, 0]);
    put(g, new THREE.BoxGeometry(0.16, 0.012, d + 0.004), mat(MARIGOLD, 0.45), [-w / 2 + 0.42, h / 2 + 0.032, 0]);
    g.position.y = y;
    g.rotation.y = turn;
    all.add(g);
  };
  book(TEAL, 3.1, 0.42, 2.2, -1.62, 0.32);
  book(ROSE, 2.8, 0.34, 2.0, -1.18, 0.06);
  book(INK, 2.55, 0.46, 1.85, -0.71, 0.46);

  const cap = new THREE.Group();
  const cloth = mat(NIGHT, 0.75);
  put(cap, new THREE.CylinderGeometry(0.78, 0.86, 0.52, 36, 1, true), new THREE.MeshStandardMaterial({ color: NIGHT, roughness: 0.75, side: THREE.DoubleSide }), [0, -0.27, 0]);
  put(cap, new THREE.BoxGeometry(2.25, 0.09, 2.25), cloth, [0, 0.03, 0], [0, Math.PI / 4, 0]);
  const gold = mat(MARIGOLD, 0.4);
  put(cap, new THREE.CylinderGeometry(0.1, 0.1, 0.07, 18), gold, [0, 0.11, 0]);
  const cord = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(0.55, 0.13, 0.55), new THREE.Vector3(0.98, 0.08, 0.72), new THREE.Vector3(1.06, -0.32, 0.76), new THREE.Vector3(1.06, -0.62, 0.76)]);
  put(cap, new THREE.TubeGeometry(cord, 32, 0.026, 8), gold);
  put(cap, new THREE.ConeGeometry(0.11, 0.42, 14), gold, [1.06, -0.82, 0.76]);
  cap.position.y = 0.5;
  all.add(cap);

  const pencil = new THREE.Group();
  put(pencil, new THREE.CylinderGeometry(0.13, 0.13, 2.1, 6), mat(MARIGOLD, 0.5));
  put(pencil, new THREE.CylinderGeometry(0.13, 0.035, 0.34, 18), mat(0xe9c99b, 0.85), [0, -1.22, 0]);
  put(pencil, new THREE.ConeGeometry(0.037, 0.1, 12), mat(0x222838), [0, -1.43, 0], [Math.PI, 0, 0]);
  put(pencil, new THREE.CylinderGeometry(0.137, 0.137, 0.17, 20), new THREE.MeshStandardMaterial({ color: 0xc9d0e2, roughness: 0.3, metalness: 0.7 }), [0, 1.12, 0]);
  put(pencil, new THREE.CylinderGeometry(0.128, 0.128, 0.2, 20), mat(0xf08aa3, 0.8), [0, 1.3, 0]);
  pencil.position.set(2.35, 0.35, 0.3);
  pencil.rotation.z = -0.5;
  all.add(pencil);

  const globe = new THREE.Group();
  if (full) {
    put(globe, new THREE.SphereGeometry(0.72, 36, 24), mat(0x4d8df5, 0.45));
    const land = mat(0x3fbf8f, 0.8);
    // A few raised patches read as land from this distance.
    for (const [lat, lon, r] of [[0.7, 0.2, 0.34], [0.1, 0.7, 0.3], [-0.4, 0.35, 0.26], [0.5, 2.1, 0.42], [-0.35, 2.7, 0.27], [0.25, 3.9, 0.36], [-0.6, 4.8, 0.3], [0.75, 5.2, 0.28]] as const) {
      const patch = put(globe, new THREE.SphereGeometry(r, 18, 12), land, [Math.cos(lat) * Math.cos(lon) * 0.7, Math.sin(lat) * 0.7, Math.cos(lat) * Math.sin(lon) * 0.7]);
      patch.scale.set(1, 1, 0.14);
      patch.lookAt(0, 0, 0);
    }
    const stand = new THREE.Group();
    put(stand, new THREE.TorusGeometry(0.86, 0.035, 10, 60, Math.PI * 1.15), gold, [0, 0, 0], [0, 0, -Math.PI * 0.62]);
    stand.add(globe);
    stand.position.set(-2.55, 0.85, -0.3);
    stand.name = "stand";
    all.add(stand);
    const ruler = new THREE.Group();
    put(ruler, new THREE.BoxGeometry(0.34, 2.3, 0.05), mat(0xf3d58a, 0.6));
    const tick = mat(0x5a4a22);
    for (let i = 0; i < 21; i++) put(ruler, new THREE.BoxGeometry(i % 5 ? 0.08 : 0.15, 0.014, 0.056), tick, [-0.17 + (i % 5 ? 0.04 : 0.075), -1.05 + i * 0.105, 0]);
    ruler.position.set(-2.1, -1.2, 1);
    ruler.rotation.z = 0.7;
    ruler.name = "ruler";
    all.add(ruler);
  }
  const [stand, ruler] = [all.getObjectByName("stand"), all.getObjectByName("ruler")];

  let [aimX, aimY] = [0, 0];
  const onPointer = (e: PointerEvent) => { aimX = e.clientX / window.innerWidth - 0.5; aimY = e.clientY / window.innerHeight - 0.5; };
  let [frame, last, t] = [0, 0, 0];
  const draw = () => {
    cap.position.y = 0.52 + Math.sin(t * 1.1) * 0.09;
    cap.rotation.set(0.1 + Math.sin(t * 0.8) * 0.03, 0.2 + Math.sin(t * 0.45) * 0.22, 0.07);
    pencil.position.y = 0.35 + Math.sin(t * 0.9 + 1.4) * 0.16;
    pencil.rotation.y = t * 0.5;
    globe.rotation.y = t * 0.35;
    if (stand) stand.position.y = 0.85 + Math.sin(t * 0.7 + 2.2) * 0.12;
    if (ruler) ruler.rotation.z = 0.7 + Math.sin(t * 0.6) * 0.07;
    all.rotation.y += (-0.28 + aimX * 0.5 - all.rotation.y) * 0.05;
    all.rotation.x += (0.1 + aimY * 0.16 - all.rotation.x) * 0.05;
    renderer.render(scene, camera);
  };
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // 30 frames a second look the same for slow movement and leave the page responsive.
    if (now - last < 32) return;
    t += Math.min(now - last, 100) / 1000;
    last = now;
    draw();
  };
  const start = () => { if (!still && !frame) { last = performance.now(); frame = requestAnimationFrame(loop); } };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const size = new ResizeObserver(() => {
    const [w, h] = [host.clientWidth || 1, host.clientHeight || 1];
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    draw();
  });
  // Nothing is drawn while the scene is scrolled away or the browser tab is hidden.
  let inView = true;
  const sync = () => (inView && !document.hidden ? start() : stop());
  const seen = new IntersectionObserver(([entry]) => { inView = Boolean(entry?.isIntersecting); sync(); });
  all.rotation.set(0.1, -0.28, 0);
  size.observe(host);
  seen.observe(host);
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pointermove", onPointer, { passive: true });

  return () => {
    stop();
    size.disconnect();
    seen.disconnect();
    document.removeEventListener("visibilitychange", sync);
    window.removeEventListener("pointermove", onPointer);
    scene.traverse((o) => { if (o instanceof THREE.Mesh) { (o.geometry as THREE.BufferGeometry).dispose(); (o.material as THREE.Material).dispose(); } });
    renderer.dispose();
    renderer.domElement.remove();
  };
}
