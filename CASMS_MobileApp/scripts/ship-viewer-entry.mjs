import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

function send(payload) {
  const raw = JSON.stringify(payload);
  if (window.ReactNativeWebView) {
    window.ReactNativeWebView.postMessage(raw);
  } else if (window.parent && window.parent !== window) {
    window.parent.postMessage(raw, '*');
  }
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function boot() {
  const host = document.getElementById('stage');
  if (!host) {
    send({ type: 'WEBGL_UNAVAILABLE', reason: 'stage-missing' });
    return;
  }

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'default' });
  } catch {
    send({ type: 'WEBGL_UNAVAILABLE', reason: 'webgl-init-failed' });
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0b2035, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.01, 100000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.screenSpacePanning = true;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.enableRotate = true;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x526477, 2.8));
  const keyLight = new THREE.DirectionalLight(0xffffff, 3);
  keyLight.position.set(80, 180, 110);
  scene.add(keyLight);
  const fillLight = new THREE.DirectionalLight(0xe6f3ff, 2);
  fillLight.position.set(-80, 40, -100);
  scene.add(fillLight);

  let root = null;
  let highlight = null;
  let disposed = false;
  let activeGeneration = 0;

  const render = () => {
    if (!disposed) renderer.render(scene, camera);
  };
  controls.addEventListener('change', render);

  const syncSize = () => {
    if (disposed) return;
    const rect = host.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      renderer.setSize(rect.width, rect.height, false);
      camera.aspect = rect.width / Math.max(rect.height, 1);
      camera.updateProjectionMatrix();
    }
    render();
  };

  const resizeObserver = new ResizeObserver(syncSize);
  resizeObserver.observe(host);
  window.addEventListener('resize', syncSize);

  const getBounds = () =>
    root
      ? new THREE.Box3().setFromObject(root)
      : new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));

  function frame(box, view = 'perspective') {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const radius = Math.max(size.x, size.y, size.z, 1);
    const directions = {
      perspective: new THREE.Vector3(1, 0.65, 1),
      top: new THREE.Vector3(0, 1, 0.0001),
      side: new THREE.Vector3(0, 0.08, 1),
      front: new THREE.Vector3(1, 0.08, 0),
    };
    const direction = (directions[view] || directions.perspective).normalize();
    const right = new THREE.Vector3().crossVectors(camera.up, direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right).normalize();
    const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    let distance = 1;
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          const offset = new THREE.Vector3(x, y, z).sub(center);
          distance = Math.max(
            distance,
            Math.abs(offset.dot(right)) / (tangent * Math.max(camera.aspect, 0.25)) + offset.dot(direction),
            Math.abs(offset.dot(up)) / tangent + offset.dot(direction),
          );
        }
      }
    }
    camera.position.copy(center).add(direction.multiplyScalar(distance * 1.2));
    camera.near = Math.max(radius / 10000, 0.001);
    camera.far = Math.max(radius * 100, 1000);
    camera.updateProjectionMatrix();
    controls.target.copy(center);
    controls.minDistance = radius / 1000;
    controls.maxDistance = radius * 20;
    controls.update();
    render();
  }

  function clearHighlight() {
    if (highlight) {
      scene.remove(highlight);
      highlight.geometry.dispose();
      highlight.material.dispose();
      highlight = null;
    }
  }

  function disposeObject(group) {
    const materials = new Set();
    const textures = new Set();
    group.traverse(node => {
      if (node instanceof THREE.Mesh) {
        node.geometry.dispose();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) materials.add(mat);
      }
    });
    for (const mat of materials) {
      for (const value of Object.values(mat)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
      if (typeof ImageBitmap !== 'undefined' && tex.image instanceof ImageBitmap) {
        tex.image.close();
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downX = 0;
  let downY = 0;

  const onPointerDown = event => {
    downX = event.clientX;
    downY = event.clientY;
  };

  const onPointerUp = event => {
    if (!root || Math.hypot(event.clientX - downX, event.clientY - downY) > 7) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObject(root, true)[0];
    if (!hit) return;
    const candidates = [];
    let current = hit.object;
    while (current) {
      if (current.name) candidates.push(current.name);
      current = current.parent;
    }
    if (candidates.length) {
      send({ type: 'NODE_PICKED', generation: activeGeneration, candidates });
    }
  };

  const onContextLost = event => {
    event.preventDefault();
    send({ type: 'WEBGL_CONTEXT_LOST', generation: activeGeneration });
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);

  function disposeAll() {
    if (disposed) return;
    disposed = true;
    resizeObserver.disconnect();
    window.removeEventListener('resize', syncSize);
    controls.dispose();
    clearHighlight();
    if (root) {
      scene.remove(root);
      disposeObject(root);
      root = null;
    }
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }

  async function handleCommand(cmd) {
    if (disposed) return;

    if (cmd.type === 'DISPOSE') {
      disposeAll();
      return;
    }

    if (cmd.type === 'CAMERA_VIEW') {
      frame(getBounds(), cmd.view);
      return;
    }

    if (cmd.type === 'RESET_CAMERA') {
      frame(getBounds(), 'perspective');
      return;
    }

    if (cmd.type === 'ZOOM') {
      const factor = Number.isFinite(cmd.factor) ? Math.min(2, Math.max(0.5, cmd.factor)) : 1;
      camera.position.sub(controls.target).multiplyScalar(factor).add(controls.target);
      controls.update();
      render();
      return;
    }

    if (cmd.type === 'CLEAR_SELECTION') {
      clearHighlight();
      render();
      return;
    }

    if (cmd.type === 'SELECT_NODE') {
      if (cmd.generation !== activeGeneration) return;
      clearHighlight();
      const target = root?.getObjectByName(cmd.nodeName);
      if (!target) {
        render();
        send({ type: 'SELECTION_RESULT', requestId: cmd.requestId, generation: cmd.generation, nodeName: cmd.nodeName, found: false });
        return;
      }
      const hex = cmd.color === 'teal' ? 0x0e6b7a : 0xd4af37;
      highlight = new THREE.BoxHelper(target, hex);
      highlight.material.depthTest = false;
      highlight.material.transparent = true;
      highlight.renderOrder = 20;
      scene.add(highlight);
      if (cmd.focus) {
        frame(new THREE.Box3().setFromObject(target), 'perspective');
      } else {
        render();
      }
      send({ type: 'SELECTION_RESULT', requestId: cmd.requestId, generation: cmd.generation, nodeName: cmd.nodeName, found: true });
      return;
    }

    if (cmd.type === 'LOAD_GLB') {
      activeGeneration = cmd.generation;
      try {
        const bytes = base64ToArrayBuffer(cmd.base64);
        const manager = new THREE.LoadingManager();
        manager.setURLModifier(url => {
          if (!url.startsWith('blob:') && !url.startsWith('data:')) {
            throw new Error('EXTERNAL_RESOURCE_BLOCKED');
          }
          return url;
        });
        const gltf = await new GLTFLoader(manager).parseAsync(bytes, '');
        if (disposed || cmd.generation !== activeGeneration) {
          disposeObject(gltf.scene);
          return;
        }
        if (root) {
          scene.remove(root);
          disposeObject(root);
        }
        clearHighlight();
        root = gltf.scene;
        scene.add(root);
        syncSize();
        frame(getBounds(), 'perspective');
        requestAnimationFrame(() => {
          if (!disposed && root && cmd.generation === activeGeneration) {
            syncSize();
            frame(getBounds(), 'perspective');
          }
        });
        send({ type: 'MODEL_LOADED', requestId: cmd.requestId, generation: cmd.generation });
      } catch {
        send({ type: 'MODEL_ERROR', requestId: cmd.requestId, generation: cmd.generation });
      }
    }
  }

  function onMessage(raw) {
    if (typeof raw !== 'string') return;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed.type !== 'string') return;
      void handleCommand(parsed);
    } catch {
      // Ignore malformed messages.
    }
  }

  window.addEventListener('message', event => onMessage(event.data));
  document.addEventListener('message', event => onMessage(event.data));

  syncSize();
  send({ type: 'READY' });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
