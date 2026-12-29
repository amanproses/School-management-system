"use client";
import { useEffect, useRef } from "react";
import * as THREE from "three";

/**
 * Interactive Three.js academic network scene for auth screens.
 * Falls back silently to the CSS gradient backdrop if WebGL is unavailable.
 */
export function AuthScene() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 720;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    camera.position.z = 11.5;

    const rootGroup = new THREE.Group();
    rootGroup.position.x = 3.4;
    scene.add(rootGroup);

    // Central crystalline polyhedron (symbolizes connected campus core)
    const coreGeo = new THREE.IcosahedronGeometry(2.15, 1);
    const coreWireGeo = new THREE.WireframeGeometry(coreGeo);
    const coreWireMat = new THREE.LineBasicMaterial({ color: 0xa5b4fc, transparent: true, opacity: 0.28 });
    const coreWire = new THREE.LineSegments(coreWireGeo, coreWireMat);
    rootGroup.add(coreWire);

    const innerGeo = new THREE.OctahedronGeometry(1.15, 0);
    const innerMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, wireframe: true, transparent: true, opacity: 0.35 });
    const innerMesh = new THREE.Mesh(innerGeo, innerMat);
    rootGroup.add(innerMesh);

    // Subtle orbital rings
    const ring1Geo = new THREE.TorusGeometry(3.35, 0.018, 12, 96);
    const ring1Mat = new THREE.MeshBasicMaterial({ color: 0xc7d2fe, transparent: true, opacity: 0.32 });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.x = Math.PI / 2.6;
    ring1.rotation.y = 0.25;
    rootGroup.add(ring1);

    const ring2Geo = new THREE.TorusGeometry(4.2, 0.012, 12, 112);
    const ring2Mat = new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0.24 });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.x = -Math.PI / 3.1;
    ring2.rotation.z = 0.45;
    rootGroup.add(ring2);

    // Orbiting glowing nodes on the rings
    const nodeGeo = new THREE.SphereGeometry(0.085, 12, 12);
    const nodeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
    const orbiterCount = 6;
    const orbiters: { mesh: THREE.Mesh; radius: number; speed: number; angle: number; tilt: number }[] = [];
    for (let i = 0; i < orbiterCount; i++) {
      const m = new THREE.Mesh(nodeGeo, nodeMat);
      const radius = i % 2 === 0 ? 3.35 : 4.2;
      const angle = (i / orbiterCount) * Math.PI * 2;
      const speed = (i % 2 === 0 ? 0.32 : -0.22) * (0.9 + (i % 3) * 0.12);
      const tilt = i % 2 === 0 ? Math.PI / 2.6 : -Math.PI / 3.1;
      rootGroup.add(m);
      orbiters.push({ mesh: m, radius, speed, angle, tilt });
    }

    // Floating constellation particle field
    const count = 88;
    const positions = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 16;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 13;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 8 - 1.5;
      seeds[i] = Math.random() * Math.PI * 2;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const pMat = new THREE.PointsMaterial({ color: 0xe0e7ff, size: 0.085, transparent: true, opacity: 0.7 });
    const points = new THREE.Points(pGeo, pMat);
    scene.add(points);

    // Connecting lines between nearby nodes
    const lineCoords: number[] = [];
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const dx = positions[i * 3]! - positions[j * 3]!;
        const dy = positions[i * 3 + 1]! - positions[j * 3 + 1]!;
        const dz = positions[i * 3 + 2]! - positions[j * 3 + 2]!;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < 2.8) {
          lineCoords.push(
            positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!,
            positions[j * 3]!, positions[j * 3 + 1]!, positions[j * 3 + 2]!,
          );
        }
      }
    }
    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute("position", new THREE.Float32BufferAttribute(lineCoords, 3));
    const netMat = new THREE.LineBasicMaterial({ color: 0xc7d2fe, transparent: true, opacity: 0.14 });
    const networkLines = new THREE.LineSegments(netGeo, netMat);
    scene.add(networkLines);

    // Mouse parallax target
    let targetX = 0;
    let targetY = 0;
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      targetX = ((e.clientX - rect.left) / Math.max(rect.width, 1) - 0.5) * 0.9;
      targetY = ((e.clientY - rect.top) / Math.max(rect.height, 1) - 0.5) * 0.7;
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    const onResize = () => {
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;

    let last = -1;
    // 30 frames a second look the same here and leave slow computers room for the form.
    const renderFrame = () => {
      if (!reduced) frameId = window.requestAnimationFrame(renderFrame);
      if (clock.getElapsedTime() - last < 0.032) return;
      last = clock.getElapsedTime();
      const t = clock.getElapsedTime();
      coreWire.rotation.y = t * 0.12;
      coreWire.rotation.x = t * 0.06;
      innerMesh.rotation.y = -t * 0.25;
      innerMesh.rotation.z = t * 0.14;
      ring1.rotation.z = t * 0.09;
      ring2.rotation.y = -t * 0.07;

      for (const o of orbiters) {
        const a = o.angle + t * o.speed;
        const x = Math.cos(a) * o.radius;
        const y = Math.sin(a) * o.radius * Math.cos(o.tilt);
        const z = Math.sin(a) * o.radius * Math.sin(o.tilt);
        o.mesh.position.set(x, y, z);
      }

      rootGroup.rotation.y += (targetX * 0.45 - rootGroup.rotation.y) * 0.04;
      rootGroup.rotation.x += (targetY * 0.35 - rootGroup.rotation.x) * 0.04;
      points.rotation.y = t * 0.025 + targetX * 0.08;
      networkLines.rotation.y = t * 0.025 + targetX * 0.08;
      points.position.y = Math.sin(t * 0.4) * 0.18;
      networkLines.position.y = Math.sin(t * 0.4) * 0.18;

      renderer.render(scene, camera);
    };

    renderFrame();

    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("pointermove", onPointerMove);
      ro.disconnect();
      coreGeo.dispose();
      coreWireGeo.dispose();
      coreWireMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      pGeo.dispose();
      pMat.dispose();
      netGeo.dispose();
      netMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden opacity-45 [mask-image:linear-gradient(to_right,transparent_25%,black_85%)]"
    />
  );
}
