import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildTruck, poseTruck } from './truck-model.js';

export function createTwinStage(viewport, onChange, onLoss) {
  const scene = new T.Scene();
  scene.background = new T.Color(0x171b1e);
  scene.fog = new T.Fog(0x171b1e, 23, 45);
  const camera = new T.PerspectiveCamera(34, 1, .15, 55);
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.21;
  renderer.domElement.className = 'twin-canvas';
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const floor = new T.Mesh(new T.PlaneGeometry(100, 100),
    new T.MeshStandardMaterial({ color: 0x242a2e, roughness: .93 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.012;
  floor.receiveShadow = true;
  scene.add(floor);
  const grid = new T.GridHelper(40, 40, 0x566164, 0x363f42);
  grid.position.y = -.007;
  scene.add(grid);
  const bay = new T.GridHelper(8, 4, 0x556060, 0x495356);
  bay.position.y = -.004;
  scene.add(bay);

  const sun = new T.DirectionalLight(0xffedd4, 2.65);
  sun.position.set(5, 10, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: .5, far: 30 });
  sun.shadow.bias = -.00045;
  sun.shadow.normalBias = .038;
  const rim = new T.DirectionalLight(0xb6daff, 1.25);
  rim.position.set(-3, 4, -5);
  const fill = new T.DirectionalLight(0xffefdc, 1.03);
  fill.position.set(3, 3, 8);
  scene.add(sun, rim, fill, new T.HemisphereLight(0xdde9f2, 0x67615a, 1.42));

  const truck = buildTruck();
  scene.add(truck.root);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enablePan = false;
  orbit.minDistance = 5.5;
  orbit.maxDistance = 19;
  orbit.maxPolarAngle = Math.PI * .485;
  orbit.rotateSpeed = .63;
  orbit.zoomSpeed = .81;
  orbit.addEventListener('change', onChange);

  const from = new T.Vector3(6.6, 3.55, 8.9);
  const translation = new T.Vector3();
  let previousX = 0;
  let previousZ = 0;
  let previousYaw = 0;
  let aspect = 1;
  let zoom = 1;

  function updateLens() {
    camera.zoom = Math.min(1.21, aspect / 1.46) * zoom;
    camera.updateProjectionMatrix();
  }

  function reset() {
    truck.bedPivot.visible = true;
    orbit.minDistance = 5.5;
    orbit.target.set(previousX, 1.26, previousZ);
    camera.position.copy(from).add(translation.set(previousX, 0, previousZ));
    zoom = 1;
    updateLens();
    orbit.update();
    onChange();
  }

  const resize = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    aspect = width / height;
    camera.aspect = aspect;
    renderer.setSize(width, height, false);
    updateLens();
    onChange();
  });
  resize.observe(viewport);

  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    onLoss();
  });
  renderer.domElement.addEventListener('webglcontextrestored', onChange);
  viewport.prepend(renderer.domElement);
  reset();

  return {
    reset,
    driver() {
      truck.bedPivot.visible = false;
      orbit.minDistance = 3;
      const detail = truck.root.localToWorld(new T.Vector3(1.25, 2.17, .83));
      orbit.target.copy(detail);
      camera.position.copy(detail).add(translation.set(1.25, .65, 3.9).applyAxisAngle(T.Object3D.DEFAULT_UP, previousYaw));
      zoom = Math.max(1.18, Math.min(1.7, 1.63 / aspect));
      updateLens();
      orbit.update();
      onChange();
    },
    rotate(horizontal, vertical) {
      orbit.rotateLeft(horizontal);
      orbit.rotateUp(vertical);
      onChange();
    },
    zoom(step) {
      zoom = Math.max(.65, Math.min(1.8, zoom * step));
      updateLens();
      onChange();
    },
    render(pose) {
      translation.set(pose.x - previousX, 0, pose.z - previousZ);
      orbit.target.add(translation);
      camera.position.add(translation);
      previousX = pose.x;
      previousZ = pose.z;
      previousYaw = pose.yaw;
      poseTruck(truck, pose);
      renderer.render(scene, camera);
      return renderer.info.render.triangles;
    },
  };
}
