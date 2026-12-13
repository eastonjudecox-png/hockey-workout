import { clone, insideRink, presetLayout } from './logic.js';

const CAM = {
  angled: { pos: [168, 286, 36], target: [0, 0, 0] },
  top: { pos: [0, 372, 6], target: [0, 0, 0] }
};

export async function mountRink(container, hooks) {
  const layout = clone(hooks.layout || { preset: null, cones: [], pucks: [], targets: [], paths: [] });
  try {
    const THREE = await import('three');
    const controlsMod = await import('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js');
    return create3D(THREE, controlsMod.OrbitControls, container, layout, hooks);
  } catch (err) {
    container.replaceChildren();
    return create2D(container, layout, hooks);
  }
}

function create3D(THREE, OrbitControls, container, layout, hooks) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', '3D hockey rink');
  container.replaceChildren(canvas);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false
    });
  } catch (err) {
    throw new Error('webgl');
  }
  if (!renderer.getContext()) throw new Error('webgl');
  renderer.setClearColor(0x08131c, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x08131c);
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 2500);
  camera.position.set(...CAM.angled.pos);

  const hemi = new THREE.HemisphereLight(0xf7fbff, 0xc5d0da, 1.2);
  const key = new THREE.DirectionalLight(0xffffff, 1.15);
  key.position.set(60, 140, 40);
  const fill = new THREE.DirectionalLight(0xd5e8ff, 0.4);
  fill.position.set(-50, 60, -30);
  scene.add(hemi, key, fill);

  const iceSpace = new THREE.Group();
  iceSpace.rotation.y = -Math.PI / 2;
  scene.add(iceSpace);
  buildStaticIce(THREE, iceSpace);

  const markerRoot = new THREE.Group();
  iceSpace.add(markerRoot);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...CAM.angled.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;
  controls.minDistance = 50;
  controls.maxDistance = 760;
  controls.maxPolarAngle = Math.PI / 2 - 0.08;
  controls.rotateSpeed = 0.75;
  controls.zoomSpeed = 0.85;
  controls.panSpeed = 0.7;
  controls.update();

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const icePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.06);
  const hitPoint = new THREE.Vector3();

  const coneGeo = new THREE.ConeGeometry(2.7, 8.2, 12);
  const puckGeo = new THREE.CylinderGeometry(2.35, 2.35, 0.7, 18);
  const hitGeo = new THREE.CylinderGeometry(4.4, 4.4, 7, 8);
  const discGeo = new THREE.CircleGeometry(4.3, 22);
  discGeo.rotateX(-Math.PI / 2);
  const targetGeo = new THREE.RingGeometry(1.5, 3.1, 28);
  targetGeo.rotateX(-Math.PI / 2);
  const coneMat = new THREE.MeshStandardMaterial({
    color: 0xff7a12,
    roughness: 0.42,
    metalness: 0.04,
    emissive: 0x7a3200,
    emissiveIntensity: 0.28
  });
  const puckMat = new THREE.MeshStandardMaterial({
    color: 0x161616,
    roughness: 0.32,
    metalness: 0.45,
    emissive: 0x101010,
    emissiveIntensity: 0.4
  });
  const discMat = new THREE.MeshBasicMaterial({ color: 0xff7a12 });
  const puckDisc = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const targetMat = new THREE.MeshBasicMaterial({ color: 0xe10600, side: THREE.DoubleSide });
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });

  let tool = 'move';
  let selectedId = null;
  let cameraMode = 'angled';
  let anim = null;
  const pointers = new Set();
  let drag = null;
  let down = null;
  let seq = 1;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function uid() {
    seq += 1;
    return `m${Date.now().toString(36)}${seq}`;
  }

  function emit() {
    hooks.onChange?.(clone(layout));
  }

  function roundMarks() {
    for (const list of [layout.cones, layout.pucks, layout.targets]) {
      for (const mark of list) {
        mark.x = Math.round(mark.x * 100) / 100;
        mark.z = Math.round(mark.z * 100) / 100;
      }
    }
  }

  function rebuildMarkers() {
    while (markerRoot.children.length) {
      markerRoot.remove(markerRoot.children[0]);
    }
    for (const mark of layout.cones) addMarker(mark, 'cone');
    for (const mark of layout.pucks) addMarker(mark, 'puck');
    for (const mark of layout.targets) addMarker(mark, 'target');
    for (const path of layout.paths || []) addPath(path);
  }

  function addMarker(mark, kind) {
    const group = new THREE.Group();
    group.userData = { id: mark.id, kind };
    group.position.set(mark.x, 0.06, mark.z);
    if (kind === 'cone') {
      const mesh = new THREE.Mesh(coneGeo, coneMat);
      mesh.position.y = 4.1;
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.position.y = 0.08;
      group.add(mesh, disc);
    } else if (kind === 'puck') {
      const mesh = new THREE.Mesh(puckGeo, puckMat);
      mesh.position.y = 0.4;
      const disc = new THREE.Mesh(discGeo, puckDisc);
      disc.position.y = 0.08;
      disc.scale.setScalar(0.62);
      group.add(mesh, disc);
    } else {
      const mesh = new THREE.Mesh(targetGeo, targetMat);
      mesh.position.y = 0.1;
      group.add(mesh);
    }
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.y = 2.2;
    group.add(hit);
    if (mark.id === selectedId) {
      const ringGeo = new THREE.RingGeometry(4.6, 5.5, 28);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.16;
      group.add(ring);
    }
    markerRoot.add(group);
  }

  function addPath(path) {
    try {
      const pts = (path.points || []).map(([x, z]) => new THREE.Vector3(x, 0.4, z));
      if (pts.length < 2) return;
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.4);
      const geo = new THREE.TubeGeometry(curve, Math.max(24, pts.length * 3), 0.72, 5, false);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: path.color || 0xff7a12 }));
      mesh.raycast = () => {};
      mesh.userData.kind = 'path';
      markerRoot.add(mesh);
    } catch (err) {
      /* A bad path should not take down the rink. */
    }
  }

  function findMark(id) {
    return [...layout.cones, ...layout.pucks, ...layout.targets].find((mark) => mark.id === id);
  }

  function icePoint(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (!raycaster.ray.intersectPlane(icePlane, hitPoint)) return null;
    iceSpace.updateMatrixWorld(true);
    const local = iceSpace.worldToLocal(hitPoint.clone());
    return { x: local.x, z: local.z };
  }

  function pickMarker(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(markerRoot.children, true);
    for (const hit of hits) {
      let node = hit.object;
      while (node && node !== markerRoot) {
        if (node.userData && node.userData.id && node.userData.kind !== 'path') return node;
        node = node.parent;
      }
    }
    return null;
  }

  function onDown(event) {
    pointers.add(event.pointerId);
    if (pointers.size > 1) {
      drag = null;
      down = null;
      controls.enabled = true;
      return;
    }
    const marker = pickMarker(event);
    if (marker) {
      controls.enabled = false;
      drag = { id: marker.userData.id, pointerId: event.pointerId };
      selectedId = drag.id;
      canvas.setPointerCapture(event.pointerId);
      rebuildMarkers();
      hooks.onSelect?.(selectedId);
      down = null;
      return;
    }
    drag = null;
    down = {
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      tool,
      pos: camera.position.clone(),
      target: controls.target.clone()
    };
    controls.enabled = true;
  }

  function onMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const point = icePoint(event);
    if (!point || !insideRink(point.x, point.z)) return;
    const mark = findMark(drag.id);
    if (!mark) return;
    mark.x = point.x;
    mark.z = point.z;
    const obj = markerRoot.children.find((child) => child.userData.id === drag.id);
    if (obj) obj.position.set(mark.x, 0.06, mark.z);
    layout.preset = null;
  }

  function onUp(event) {
    pointers.delete(event.pointerId);
    if (drag && event.pointerId === drag.pointerId) {
      drag = null;
      controls.enabled = true;
      roundMarks();
      emit();
      return;
    }
    if (!down || event.pointerId !== down.pointerId) return;
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    const tap = moved < 9;
    if (tap && (down.tool === 'cone' || down.tool === 'puck')) {
      camera.position.copy(down.pos);
      controls.target.copy(down.target);
      controls.update();
      const point = icePoint(event);
      if (point && insideRink(point.x, point.z)) {
        const mark = { id: uid(), x: point.x, z: point.z };
        if (down.tool === 'cone') layout.cones.push(mark);
        else layout.pucks.push(mark);
        layout.preset = null;
        selectedId = mark.id;
        roundMarks();
        rebuildMarkers();
        emit();
      }
    } else if (tap) {
      selectedId = null;
      rebuildMarkers();
      hooks.onSelect?.(null);
    }
    down = null;
  }

  canvas.addEventListener('pointerdown', onDown, { capture: true });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  function resize() {
    const width = container.clientWidth || 360;
    const height = container.clientHeight || 320;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  }

  const observer = new ResizeObserver(() => resize());
  observer.observe(container);
  resize();
  rebuildMarkers();

  let running = false;
  function frame() {
    if (anim) {
      anim.t += reduced ? 1 : 0.075;
      const k = Math.min(1, anim.t);
      const eased = 1 - (1 - k) ** 3;
      camera.position.lerpVectors(anim.fromPos, anim.toPos, eased);
      controls.target.lerpVectors(anim.fromTarget, anim.toTarget, eased);
      if (k >= 1) {
        applyModeLimits(anim.mode);
        anim = null;
      }
    }
    controls.update();
    renderer.render(scene, camera);
  }

  function applyModeLimits(mode) {
    if (mode === 'top') {
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = 0.42;
      controls.touches.ONE = THREE.TOUCH.PAN;
    } else {
      controls.minPolarAngle = 0.12;
      controls.maxPolarAngle = Math.PI / 2 - 0.08;
      controls.touches.ONE = THREE.TOUCH.ROTATE;
    }
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
  }

  function setCamera(mode) {
    cameraMode = mode === 'top' ? 'top' : 'angled';
    const next = CAM[cameraMode];
    const toPos = new THREE.Vector3(...next.pos);
    const toTarget = new THREE.Vector3(...next.target);
    if (reduced) {
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
      applyModeLimits(cameraMode);
      controls.update();
    } else {
      controls.minPolarAngle = 0;
      controls.maxPolarAngle = Math.PI / 2 - 0.02;
      anim = {
        mode: cameraMode,
        fromPos: camera.position.clone(),
        toPos,
        fromTarget: controls.target.clone(),
        toTarget,
        t: 0
      };
    }
    hooks.onCamera?.(cameraMode);
  }

  function resume() {
    running = true;
    resize();
    renderer.setAnimationLoop(frame);
    requestAnimationFrame(() => resize());
  }

  function pause() {
    running = false;
    renderer.setAnimationLoop(null);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
    else if (running) resume();
  });

  applyModeLimits('angled');

  return {
    mode: '3d',
    resume,
    pause,
    resize,
    getLayout: () => clone(layout),
    setTool(next) { tool = next; },
    setCamera,
    getCamera: () => cameraMode,
    loadPreset(id) {
      const fresh = presetLayout(id);
      layout.cones = fresh.cones;
      layout.pucks = fresh.pucks;
      layout.targets = fresh.targets;
      layout.paths = fresh.paths;
      layout.preset = id;
      selectedId = null;
      rebuildMarkers();
      emit();
    },
    deleteSelected() {
      if (!selectedId) return;
      layout.cones = layout.cones.filter((mark) => mark.id !== selectedId);
      layout.pucks = layout.pucks.filter((mark) => mark.id !== selectedId);
      layout.targets = layout.targets.filter((mark) => mark.id !== selectedId);
      layout.preset = null;
      selectedId = null;
      rebuildMarkers();
      emit();
    },
    clear() {
      layout.cones = [];
      layout.pucks = [];
      layout.targets = [];
      layout.paths = [];
      layout.preset = null;
      selectedId = null;
      rebuildMarkers();
      emit();
    },
    destroy() {
      pause();
      observer.disconnect();
      renderer.dispose();
    }
  };
}

function buildStaticIce(THREE, iceSpace) {
  const iceGeo = new THREE.ShapeGeometry(roundedShape(THREE, 100, 42.5, 28), 20);
  iceGeo.rotateX(-Math.PI / 2);
  iceGeo.scale(1, 1, -1);
  iceGeo.computeVertexNormals();
  const ice = new THREE.Mesh(iceGeo, new THREE.MeshBasicMaterial({ color: 0xe7f6fd, side: THREE.DoubleSide }));
  ice.position.y = 0.04;
  iceSpace.add(ice);

  addRails(THREE, iceSpace);

  const line = (x, z, lenX, lenZ, color, y = 0.12) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(lenX, 0.045, lenZ),
      new THREE.MeshBasicMaterial({ color })
    );
    mesh.position.set(x, y, z);
    iceSpace.add(mesh);
  };
  line(0, 0, 2.15, 82, 0xe10600);
  line(25, 0, 2.15, 82, 0x1d4ed8);
  line(-25, 0, 2.15, 82, 0x1d4ed8);
  line(89, 0, 0.7, 68, 0xe10600);
  line(-89, 0, 0.7, 68, 0xe10600);

  const ring = (x, z, radius, color, tube = 0.5) => {
    const geo = new THREE.RingGeometry(radius - tube, radius + tube, 72);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    mesh.position.set(x, 0.13, z);
    iceSpace.add(mesh);
  };
  const dot = (x, z, radius, color) => {
    const geo = new THREE.CircleGeometry(radius, 20);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(x, 0.15, z);
    iceSpace.add(mesh);
  };
  ring(0, 0, 15, 0xe10600, 0.42);
  dot(0, 0, 1.15, 0xe10600);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      ring(69 * sx, 20.5 * sz, 15, 0xe10600, 0.42);
      dot(69 * sx, 20.5 * sz, 1.15, 0xe10600);
      dot(20 * sx, 20.5 * sz, 1.05, 0xe10600);
    }
  }
  for (const x of [-69, 69]) {
    for (const z of [-20.5, 20.5]) {
      line(x - 15.9, z - 2.3, 0.42, 2.15, 0xe10600, 0.14);
      line(x - 15.9, z + 2.3, 0.42, 2.15, 0xe10600, 0.14);
      line(x + 15.9, z - 2.3, 0.42, 2.15, 0xe10600, 0.14);
      line(x + 15.9, z + 2.3, 0.42, 2.15, 0xe10600, 0.14);
    }
  }

  addCrease(THREE, iceSpace, 1);
  addCrease(THREE, iceSpace, -1);
  addGoal(THREE, iceSpace, 1);
  addGoal(THREE, iceSpace, -1);
}

function roundedShape(THREE, hw, hh, radius) {
  const r = Math.min(radius, hw, hh);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.absarc(hw - r, -hh + r, r, -Math.PI / 2, 0, false);
  shape.lineTo(hw, hh - r);
  shape.absarc(hw - r, hh - r, r, 0, Math.PI / 2, false);
  shape.lineTo(-hw + r, hh);
  shape.absarc(-hw + r, hh - r, r, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw, -hh + r);
  shape.absarc(-hw + r, -hh + r, r, Math.PI, Math.PI * 1.5, false);
  return shape;
}

function addRails(THREE, iceSpace) {
  const layers = [
    { y: 0.28, h: 0.56, color: 0xf0c014, radius: 29.05, thick: 2.15 },
    { y: 2.05, h: 2.95, color: 0xf6f8fb, radius: 29.15, thick: 2.25 },
    { y: 3.7, h: 0.36, color: 0x173556, radius: 29.2, thick: 2.3 }
  ];
  for (const layer of layers) addRail(THREE, iceSpace, layer);
}

function addRail(THREE, iceSpace, layer) {
  const mat = new THREE.MeshStandardMaterial({ color: layer.color, roughness: 0.55, metalness: 0.02 });
  const thick = layer.thick;
  const endLen = 29;
  const sideLen = 144;
  const box = (w, h, d, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    iceSpace.add(mesh);
  };
  box(thick, layer.h, endLen, 100 + thick / 2 - 0.15, layer.y, 0);
  box(thick, layer.h, endLen, -(100 + thick / 2 - 0.15), layer.y, 0);
  box(sideLen, layer.h, thick, 0, layer.y, 42.5 + thick / 2 - 0.15);
  box(sideLen, layer.h, thick, 0, layer.y, -(42.5 + thick / 2 - 0.15));

  const corners = [
    { c: [72, 14.5], a0: 0, a1: Math.PI / 2 },
    { c: [-72, 14.5], a0: Math.PI / 2, a1: Math.PI },
    { c: [-72, -14.5], a0: Math.PI, a1: Math.PI * 1.5 },
    { c: [72, -14.5], a0: Math.PI * 1.5, a1: Math.PI * 2 }
  ];
  const steps = 7;
  for (const corner of corners) {
    for (let i = 0; i < steps; i += 1) {
      const t0 = corner.a0 + ((corner.a1 - corner.a0) * i) / steps;
      const t1 = corner.a0 + ((corner.a1 - corner.a0) * (i + 1)) / steps;
      const tm = (t0 + t1) / 2;
      const arc = Math.abs(t1 - t0) * layer.radius + 0.45;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(arc, layer.h, thick), mat);
      mesh.position.set(
        corner.c[0] + Math.cos(tm) * layer.radius,
        layer.y,
        corner.c[1] + Math.sin(tm) * layer.radius
      );
      mesh.rotation.y = Math.PI / 2 - tm;
      iceSpace.add(mesh);
    }
  }
}

function addCrease(THREE, iceSpace, sign) {
  const fillGeo = new THREE.CircleGeometry(6, 28, 0, Math.PI);
  fillGeo.rotateX(-Math.PI / 2);
  const fill = new THREE.Mesh(fillGeo, new THREE.MeshBasicMaterial({ color: 0xc5e4f6, side: THREE.DoubleSide }));
  fill.position.set(sign * 89, 0.09, 0);
  fill.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
  iceSpace.add(fill);
  const lineGeo = new THREE.RingGeometry(5.45, 6.2, 28, 1, 0, Math.PI);
  lineGeo.rotateX(-Math.PI / 2);
  const line = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ color: 0xe10600, side: THREE.DoubleSide }));
  line.position.set(sign * 89, 0.16, 0);
  line.rotation.y = fill.rotation.y;
  iceSpace.add(line);
}

function addGoal(THREE, iceSpace, sign) {
  const group = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xd10f0f, roughness: 0.4, metalness: 0.25 });
  const postGeo = new THREE.BoxGeometry(0.32, 4, 0.32);
  const left = new THREE.Mesh(postGeo, red);
  left.position.set(0, 2, -3);
  const right = new THREE.Mesh(postGeo, red);
  right.position.set(0, 2, 3);
  const cross = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 6.3), red);
  cross.position.set(0, 4, 0);
  const net = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 3.5, 6),
    new THREE.MeshStandardMaterial({ color: 0xf2f5f7, transparent: true, opacity: 0.28, roughness: 0.85 })
  );
  net.position.set(sign * 1.35, 1.75, 0);
  group.add(left, right, cross, net);
  group.position.set(sign * 89.15, 0, 0);
  iceSpace.add(group);
}

function create2D(container, layout, hooks) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-label', '2D hockey rink');
  container.replaceChildren(canvas);
  const ctx = canvas.getContext('2d');
  const view = { x: 0, z: 0, scale: 2 };
  let tool = 'move';
  let selectedId = null;
  let cameraMode = 'top';
  const pointers = new Map();
  let dragId = null;
  let moved = false;
  let seq = 1;

  function uid() {
    seq += 1;
    return `m${Date.now().toString(36)}${seq}`;
  }
  function emit() {
    hooks.onChange?.(clone(layout));
  }
  function resize() {
    const width = container.clientWidth || 360;
    const height = container.clientHeight || 320;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    fit();
    draw();
  }
  function fit() {
    const pad = 18 * (window.devicePixelRatio || 1);
    view.scale = Math.min((canvas.height - pad * 2) / 210, (canvas.width - pad * 2) / 100);
    view.x = 0;
    view.z = 0;
  }
  function toScreen(x, z) {
    return {
      sx: canvas.width / 2 + (z - view.z) * view.scale,
      sy: canvas.height / 2 - (x - view.x) * view.scale
    };
  }
  function toRink(sx, sy) {
    return {
      x: view.x - (sy - canvas.height / 2) / view.scale,
      z: view.z + (sx - canvas.width / 2) / view.scale
    };
  }
  function eventPoint(event) {
    const rect = canvas.getBoundingClientRect();
    const sx = (event.clientX - rect.left) * (canvas.width / rect.width);
    const sy = (event.clientY - rect.top) * (canvas.height / rect.height);
    return { sx, sy, ...toRink(sx, sy) };
  }
  function hitMarker(x, z) {
    const all = [
      ...layout.cones.map((mark) => ({ ...mark, kind: 'cone' })),
      ...layout.pucks.map((mark) => ({ ...mark, kind: 'puck' })),
      ...layout.targets.map((mark) => ({ ...mark, kind: 'target' }))
    ];
    let best = null;
    let bestD = 6.5;
    for (const mark of all) {
      const d = Math.hypot(mark.x - x, mark.z - z);
      if (d < bestD) {
        best = mark;
        bestD = d;
      }
    }
    return best;
  }
  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#08131c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    traceRink();
    ctx.fillStyle = '#e7f6fd';
    ctx.fill();
    ctx.lineWidth = Math.max(2, view.scale * 0.35);
    ctx.strokeStyle = '#d5e2ea';
    ctx.stroke();
    strokeLine(0, -41, 0, 41, '#e10600', 2.1);
    strokeLine(25, -41, 25, 41, '#1d4ed8', 2.1);
    strokeLine(-25, -41, -25, 41, '#1d4ed8', 2.1);
    strokeLine(89, -34, 89, 34, '#e10600', 0.8);
    strokeLine(-89, -34, -89, 34, '#e10600', 0.8);
    drawCircle(0, 0, 15, '#e10600');
    fillDot(0, 0, 1.15, '#e10600');
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        drawCircle(69 * sx, 20.5 * sz, 15, '#e10600');
        fillDot(69 * sx, 20.5 * sz, 1.15, '#e10600');
        fillDot(20 * sx, 20.5 * sz, 1.05, '#e10600');
      }
    }
    for (const path of layout.paths || []) {
      if (!path.points || path.points.length < 2) continue;
      ctx.beginPath();
      path.points.forEach(([x, z], index) => {
        const p = toScreen(x, z);
        if (index === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.strokeStyle = path.color || '#ff7a12';
      ctx.lineWidth = Math.max(2, view.scale * 1.3);
      ctx.stroke();
    }
    for (const mark of layout.targets) drawTarget(mark);
    for (const mark of layout.pucks) drawPuck(mark);
    for (const mark of layout.cones) drawCone(mark);
  }
  function traceRink() {
    const hw = 100;
    const hh = 42.5;
    const r = 28;
    const pts = [
      [hw - r, -hh],
      [hw, -hh + r],
      [hw, hh - r],
      [hw - r, hh],
      [-hw + r, hh],
      [-hw, hh - r],
      [-hw, -hh + r],
      [-hw + r, -hh]
    ];
    ctx.beginPath();
    let first = true;
    const corners = [
      { c: [hw - r, -hh + r], a0: -Math.PI / 2, a1: 0 },
      { c: [hw - r, hh - r], a0: 0, a1: Math.PI / 2 },
      { c: [-hw + r, hh - r], a0: Math.PI / 2, a1: Math.PI },
      { c: [-hw + r, -hh + r], a0: Math.PI, a1: Math.PI * 1.5 }
    ];
    corners.forEach((corner, index) => {
      for (let i = 0; i <= 8; i += 1) {
        const t = corner.a0 + ((corner.a1 - corner.a0) * i) / 8;
        const p = toScreen(corner.c[0] + Math.cos(t) * r, corner.c[1] + Math.sin(t) * r);
        if (first) {
          ctx.moveTo(p.sx, p.sy);
          first = false;
        } else ctx.lineTo(p.sx, p.sy);
      }
      if (index === 0) pts.length;
    });
    ctx.closePath();
  }
  function strokeLine(x1, z1, x2, z2, color, widthFt) {
    const a = toScreen(x1, z1);
    const b = toScreen(x2, z2);
    ctx.beginPath();
    ctx.moveTo(a.sx, a.sy);
    ctx.lineTo(b.sx, b.sy);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, widthFt * view.scale);
    ctx.stroke();
  }
  function drawCircle(x, z, radius, color) {
    const c = toScreen(x, z);
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, radius * view.scale, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, 0.7 * view.scale);
    ctx.stroke();
  }
  function fillDot(x, z, radius, color) {
    const c = toScreen(x, z);
    ctx.beginPath();
    ctx.arc(c.sx, c.sy, radius * view.scale, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function drawCone(mark) {
    const p = toScreen(mark.x, mark.z);
    const s = 4.2 * view.scale;
    ctx.beginPath();
    ctx.moveTo(p.sx, p.sy - s);
    ctx.lineTo(p.sx - s * 0.62, p.sy + s * 0.45);
    ctx.lineTo(p.sx + s * 0.62, p.sy + s * 0.45);
    ctx.closePath();
    ctx.fillStyle = mark.id === selectedId ? '#ffd7a8' : '#ff7a12';
    ctx.fill();
  }
  function drawPuck(mark) {
    const p = toScreen(mark.x, mark.z);
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, 2.5 * view.scale, 0, Math.PI * 2);
    ctx.fillStyle = '#151515';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = mark.id === selectedId ? '#ffffff' : '#4a4a4a';
    ctx.stroke();
  }
  function drawTarget(mark) {
    const p = toScreen(mark.x, mark.z);
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, 3 * view.scale, 0, Math.PI * 2);
    ctx.strokeStyle = '#e10600';
    ctx.lineWidth = Math.max(2, view.scale);
    ctx.stroke();
  }

  function onDown(event) {
    const point = eventPoint(event);
    pointers.set(event.pointerId, { ...point, id: event.pointerId });
    moved = false;
    if (pointers.size === 1) {
      const mark = hitMarker(point.x, point.z);
      dragId = mark ? mark.id : null;
      if (mark) {
        selectedId = mark.id;
        hooks.onSelect?.(selectedId);
      }
    } else {
      dragId = null;
    }
  }
  function onMove(event) {
    const point = eventPoint(event);
    const prev = pointers.get(event.pointerId);
    if (!prev) return;
    pointers.set(event.pointerId, { ...point, id: event.pointerId });
    if (pointers.size >= 2) {
      const pts = [...pointers.values()];
      const dist = Math.hypot(prev.sx - pts[pts.length - 1].sx, prev.sy - pts[pts.length - 1].sy) || 1;
      const nd = Math.hypot(point.sx - pts[0].sx, point.sy - pts[0].sy) || 1;
      if (pts[0].id !== event.pointerId) {
        view.scale = Math.min(8, Math.max(0.6, view.scale * (nd / Math.max(dist, 1))));
      }
      moved = true;
      draw();
      return;
    }
    if (dragId) {
      if (insideRink(point.x, point.z)) {
        const mark = [...layout.cones, ...layout.pucks, ...layout.targets].find((item) => item.id === dragId);
        if (mark) {
          mark.x = point.x;
          mark.z = point.z;
          layout.preset = null;
          moved = true;
          draw();
        }
      }
      return;
    }
    view.x += (point.sy - prev.sy) / view.scale;
    view.z -= (point.sx - prev.sx) / view.scale;
    moved = true;
    draw();
  }
  function onUp(event) {
    const start = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    if (start && !moved && pointers.size === 0) {
      const point = eventPoint(event);
      if (dragId) {
        selectedId = dragId;
      } else if ((tool === 'cone' || tool === 'puck') && insideRink(point.x, point.z)) {
        const mark = {
          id: uid(),
          x: Math.round(point.x * 100) / 100,
          z: Math.round(point.z * 100) / 100
        };
        if (tool === 'cone') layout.cones.push(mark);
        else layout.pucks.push(mark);
        layout.preset = null;
        selectedId = mark.id;
        emit();
      } else {
        selectedId = null;
        hooks.onSelect?.(null);
      }
      draw();
    } else if (moved && dragId) {
      emit();
    }
    dragId = null;
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  const observer = new ResizeObserver(() => resize());
  observer.observe(container);
  resize();
  hooks.onCamera?.('top');

  return {
    mode: '2d',
    resume() { resize(); },
    pause() {},
    resize,
    getLayout: () => clone(layout),
    setTool(next) { tool = next; },
    setCamera(mode) {
      cameraMode = mode;
      if (mode === 'top') fit();
      draw();
      hooks.onCamera?.(cameraMode);
    },
    getCamera: () => cameraMode,
    loadPreset(id) {
      const fresh = presetLayout(id);
      layout.cones = fresh.cones;
      layout.pucks = fresh.pucks;
      layout.targets = fresh.targets;
      layout.paths = fresh.paths;
      layout.preset = id;
      selectedId = null;
      draw();
      emit();
    },
    deleteSelected() {
      if (!selectedId) return;
      layout.cones = layout.cones.filter((mark) => mark.id !== selectedId);
      layout.pucks = layout.pucks.filter((mark) => mark.id !== selectedId);
      layout.targets = layout.targets.filter((mark) => mark.id !== selectedId);
      layout.preset = null;
      selectedId = null;
      draw();
      emit();
    },
    clear() {
      layout.cones = [];
      layout.pucks = [];
      layout.targets = [];
      layout.paths = [];
      layout.preset = null;
      selectedId = null;
      draw();
      emit();
    },
    destroy() { observer.disconnect(); }
  };
}
