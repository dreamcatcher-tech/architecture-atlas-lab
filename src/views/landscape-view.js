import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

import { PARTITIONS } from "../model/space.js";
import {
  POLICY_BUCKETS,
  buildLandscapeProjection,
} from "../model/projections.js";

const MAX_BUCKET_COUNT = 48;
const BAR_X = 0.36;
const BAR_Z = 0.5;
const X_STEP = 0.44;
const Z_STEP = 0.68;

function makeTextSprite(text, color = "#9db9c7") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.font = "600 30px ui-monospace, SFMono-Regular, Menlo, monospace";
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false, opacity: 0.92 });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(8, 1.5, 1);
  return sprite;
}

function mixColor(baseHex, count) {
  if (count === 0) return new THREE.Color("#132a34");
  const base = new THREE.Color(baseHex);
  const cyan = new THREE.Color("#63e6ff");
  base.lerp(cyan, 0.42 + 0.32 * (count / MAX_BUCKET_COUNT));
  const hsl = {};
  base.getHSL(hsl);
  base.setHSL(hsl.h, Math.max(0.58, hsl.s), Math.max(0.53, hsl.l));
  return base;
}

export class LandscapeView {
  constructor(host, { onHover, onLeave } = {}) {
    this.host = host;
    this.onHover = onHover;
    this.onLeave = onLeave;
    this.result = null;
    this.stageIndex = 0;
    this.projection = null;
    this.hoveredInstance = null;
    this.currentHeights = new Float32Array(PARTITIONS.length * POLICY_BUCKETS.length);
    this.targetHeights = new Float32Array(this.currentHeights.length);
    this.baseColors = new Array(this.currentHeights.length);
    this.pointer = new THREE.Vector2(2, 2);
    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();

    host.tabIndex = 0;
    host.setAttribute("role", "img");
    host.setAttribute(
      "aria-label",
      "Rotatable 3D survivor-count landscape. Horizontal axis is 52 topology partitions, depth is 12 policy buckets, and column height is the exact survivor count.",
    );

    try {
      this.initializeScene();
      this.readout = document.createElement("div");
      this.readout.className = "landscape-readout";
      this.readout.setAttribute("aria-hidden", "true");
      this.host.appendChild(this.readout);
    } catch (error) {
      this.failed = true;
      host.innerHTML = `<div class="webgl-fallback"><strong>3D unavailable</strong><span>${error.message}</span></div>`;
      return;
    }

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.bindEvents();
    this.resize();
    this.renderer.setAnimationLoop(() => this.animate());
  }

  initializeScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x081016, 0.011);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);
    this.resetCamera();

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x081016, 1);
    this.host.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 55;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 2.2, 0);

    this.scene.add(new THREE.HemisphereLight(0xc7f7ff, 0x0b1921, 2.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-8, 18, 12);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7567ff, 1.4);
    rim.position.set(18, 8, -16);
    this.scene.add(rim);

    const grid = new THREE.GridHelper(24, 24, 0x31505e, 0x152832);
    grid.position.y = -0.03;
    this.scene.add(grid);

    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      fog: false,
    });
    this.bars = new THREE.InstancedMesh(geometry, material, this.currentHeights.length);
    this.bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.bars);


    const topologyLabel = makeTextSprite("52 TOPOLOGY PARTITIONS →");
    topologyLabel.position.set(0, -0.15, -(POLICY_BUCKETS.length * Z_STEP) / 2 - 1.15);
    topologyLabel.scale.set(9.4, 1.2, 1);
    this.scene.add(topologyLabel);

    const policyLabel = makeTextSprite("12 POLICY BUCKETS →");
    policyLabel.position.set(-(PARTITIONS.length * X_STEP) / 2 - 2.3, -0.15, 0);
    policyLabel.material.rotation = Math.PI / 2;
    policyLabel.scale.set(6.6, 1.1, 1);
    this.scene.add(policyLabel);

    const heightLabel = makeTextSprite("HEIGHT = SURVIVORS", "#63e6ff");
    heightLabel.position.set((PARTITIONS.length * X_STEP) / 2 - 3.5, 8.2, -(POLICY_BUCKETS.length * Z_STEP) / 2 - 0.8);
    heightLabel.scale.set(5.4, 1.0, 1);
    this.scene.add(heightLabel);

    this.updateInstanceMatrices(true);
  }

  bindEvents() {
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointermove", (event) => {
      const bounds = canvas.getBoundingClientRect();
      this.pointer.x = ((event.clientX - bounds.left) / bounds.width) * 2 - 1;
      this.pointer.y = -((event.clientY - bounds.top) / bounds.height) * 2 + 1;
      this.pick(event);
    });
    canvas.addEventListener("pointerleave", () => {
      this.pointer.set(2, 2);
      this.setHovered(null);
      this.onLeave?.();
    });
    canvas.addEventListener("dblclick", () => {
      this.resetCamera();
      this.controls.target.set(0, 2.2, 0);
      this.controls.update();
    });
    this.host.addEventListener("keydown", (event) => {
      if (event.key !== "Home") return;
      event.preventDefault();
      this.resetCamera();
      this.controls.target.set(0, 2.2, 0);
      this.controls.update();
    });
  }

  resetCamera() {
    this.camera?.position.set(15, 11.5, 17);
    this.camera?.lookAt(0, 2.2, 0);
  }

  resize() {
    if (this.failed || !this.renderer) return;
    const bounds = this.host.getBoundingClientRect();
    const width = Math.max(320, Math.floor(bounds.width));
    const height = Math.max(300, Math.floor(bounds.height));
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  setData(result, stageIndex) {
    if (this.failed) return;
    this.result = result;
    this.stageIndex = Math.max(0, Math.min(stageIndex, result.stages.length - 1));
    this.projection = buildLandscapeProjection(result, this.stageIndex);
    const color = result.stages[this.stageIndex].color;

    for (let index = 0; index < this.projection.values.length; index += 1) {
      const count = this.projection.values[index];
      this.targetHeights[index] = count === 0 ? 0.018 : 0.42 + (count / MAX_BUCKET_COUNT) * 8.4;
      this.baseColors[index] = mixColor(color, count);
      this.bars.setColorAt(index, this.baseColors[index]);
    }
    this.bars.instanceColor.needsUpdate = true;
    this.updateSurvivorMarkers();
    const nonEmpty = this.projection.values.reduce((sum, value) => sum + (value > 0 ? 1 : 0), 0);
    this.readout.innerHTML = `<strong>${this.projection.total.toLocaleString()}</strong><span>survivors</span><i></i><strong>${nonEmpty}</strong><span>non-empty columns</span><i></i><strong>${this.projection.maximum}</strong><span>max height count</span>`;
    this.host.setAttribute(
      "aria-label",
      `3D density landscape at ${result.stages[this.stageIndex].label}: ${this.projection.total.toLocaleString()} survivors across 52 by 12 exact-count columns. Drag to rotate, wheel to zoom, Home to reset.`,
    );
  }

  updateSurvivorMarkers() {
    if (this.survivorMarkers) {
      this.scene.remove(this.survivorMarkers);
      this.survivorMarkers.traverse((child) => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
    }

    const group = new THREE.Group();
    const linePositions = [];
    const pointPositions = [];
    for (let partitionIndex = 0; partitionIndex < PARTITIONS.length; partitionIndex += 1) {
      for (let bucketIndex = 0; bucketIndex < POLICY_BUCKETS.length; bucketIndex += 1) {
        const instanceId = partitionIndex * POLICY_BUCKETS.length + bucketIndex;
        if (this.projection.values[instanceId] === 0) continue;
        const x = partitionIndex * X_STEP - ((PARTITIONS.length - 1) * X_STEP) / 2;
        const z = bucketIndex * Z_STEP - ((POLICY_BUCKETS.length - 1) * Z_STEP) / 2;
        const y = this.targetHeights[instanceId] + 0.05;
        linePositions.push(x, 0.03, z, x, y, z);
        pointPositions.push(x, y, z);
      }
    }

    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
    group.add(new THREE.LineSegments(
      lineGeometry,
      new THREE.LineBasicMaterial({ color: 0x63e6ff, transparent: true, opacity: 0.78, fog: false, depthTest: false, depthWrite: false }),
    ));

    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute("position", new THREE.Float32BufferAttribute(pointPositions, 3));
    group.add(new THREE.Points(
      pointGeometry,
      new THREE.PointsMaterial({ color: 0xffffff, size: 0.16, sizeAttenuation: true, fog: false, depthTest: false, depthWrite: false }),
    ));

    this.survivorMarkers = group;
    this.scene.add(group);
  }

  updateInstanceMatrices(force = false) {
    if (!this.bars) return;
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    let changed = force;

    for (let partitionIndex = 0; partitionIndex < PARTITIONS.length; partitionIndex += 1) {
      for (let bucketIndex = 0; bucketIndex < POLICY_BUCKETS.length; bucketIndex += 1) {
        const index = partitionIndex * POLICY_BUCKETS.length + bucketIndex;
        const target = this.targetHeights[index] || 0.018;
        const current = this.currentHeights[index] || 0.018;
        const next = force ? target : current + (target - current) * 0.115;
        if (Math.abs(next - current) > 0.0008) changed = true;
        this.currentHeights[index] = next;
        position.set(
          partitionIndex * X_STEP - ((PARTITIONS.length - 1) * X_STEP) / 2,
          next / 2,
          bucketIndex * Z_STEP - ((POLICY_BUCKETS.length - 1) * Z_STEP) / 2,
        );
        scale.set(BAR_X, Math.max(0.018, next), BAR_Z);
        matrix.compose(position, quaternion, scale);
        this.bars.setMatrixAt(index, matrix);
      }
    }
    if (changed) this.bars.instanceMatrix.needsUpdate = true;
  }

  pick(event) {
    if (!this.projection) return;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObject(this.bars, false)[0];
    if (!hit || !Number.isInteger(hit.instanceId)) {
      this.setHovered(null);
      this.onLeave?.();
      return;
    }
    this.setHovered(hit.instanceId);
    const partitionIndex = Math.floor(hit.instanceId / POLICY_BUCKETS.length);
    const bucketIndex = hit.instanceId % POLICY_BUCKETS.length;
    const partition = PARTITIONS[partitionIndex];
    const bucket = POLICY_BUCKETS[bucketIndex];
    this.onHover?.({
      type: "landscape",
      title: `Partition ${partitionIndex + 1} · ${partition.chamberCount} Chamber${partition.chamberCount === 1 ? "" : "s"}`,
      topology: partition.key,
      bucket: bucket.label,
      count: this.projection.valueAt(partitionIndex, bucketIndex),
      stageIndex: this.stageIndex,
    }, { x: event.clientX, y: event.clientY });
  }

  setHovered(instanceId) {
    if (this.hoveredInstance === instanceId || !this.bars) return;
    if (this.hoveredInstance !== null && this.baseColors[this.hoveredInstance]) {
      this.bars.setColorAt(this.hoveredInstance, this.baseColors[this.hoveredInstance]);
    }
    this.hoveredInstance = instanceId;
    if (instanceId !== null) this.bars.setColorAt(instanceId, new THREE.Color("#ffffff"));
    if (this.bars.instanceColor) this.bars.instanceColor.needsUpdate = true;
  }

  getDiagnostics() {
    const instanceId = this.projection?.values.findIndex((value) => value > 0) ?? -1;
    const offset = instanceId * 3;
    return {
      instanceId,
      count: instanceId >= 0 ? this.projection.values[instanceId] : 0,
      baseColor: instanceId >= 0 ? `#${this.baseColors[instanceId]?.getHexString()}` : null,
      instanceColor: instanceId >= 0 && this.bars.instanceColor
        ? Array.from(this.bars.instanceColor.array.slice(offset, offset + 3))
        : null,
      materialColor: `#${this.bars.material.color.getHexString()}`,
      currentHeight: instanceId >= 0 ? this.currentHeights[instanceId] : null,
      targetHeight: instanceId >= 0 ? this.targetHeights[instanceId] : null,
    };
  }

  animate() {
    if (this.failed || !this.renderer || this.host.offsetParent === null) return;
    this.updateInstanceMatrices(false);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    this.resizeObserver?.disconnect();
    this.renderer?.setAnimationLoop(null);
    this.controls?.dispose();
    this.renderer?.dispose();
  }
}
