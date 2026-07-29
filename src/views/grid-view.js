import {
  CANDIDATES,
  PARTITION_COUNT,
  POLICY_COUNT,
  candidateByCoordinate,
  coordinateForCandidate,
  formatCandidateId,
} from "../model/space.js";

const SURVIVOR = "#63e6ff";
const WINNER = "#ffe08a";
const NOT_SELECTED = "#725f8f";
const BACKGROUND = "#081016";

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));

function rgba(hex, alpha) {
  const value = hex.replace("#", "");
  const integer = Number.parseInt(value.length === 3
    ? value.split("").map((character) => character + character).join("")
    : value, 16);
  return `rgba(${(integer >> 16) & 255}, ${(integer >> 8) & 255}, ${integer & 255}, ${alpha})`;
}

export class GridView {
  constructor(canvas, { onHover, onLeave, onPin } = {}) {
    this.canvas = canvas;
    this.context = canvas.getContext("2d", { alpha: false });
    this.onHover = onHover;
    this.onLeave = onLeave;
    this.onPin = onPin;
    this.result = null;
    this.stageIndex = 0;
    this.previousStageIndex = 0;
    this.pinnedId = null;
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.transitionStarted = 0;
    this.transitionDuration = 720;
    this.transitioning = false;
    this.pointer = null;
    this.drag = null;
    this.frame = null;

    this.canvas.tabIndex = 0;
    this.canvas.style.touchAction = "none";
    this.canvas.setAttribute("role", "img");
    this.canvas.setAttribute(
      "aria-label",
      "Exact candidate map. 52 topology rows by 576 policy columns. Use the mouse wheel to zoom, drag to pan, and arrow keys to move a pinned candidate.",
    );

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.bindEvents();
    this.resize();
  }

  bindEvents() {
    this.canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const bounds = this.canvas.getBoundingClientRect();
      const x = event.clientX - bounds.left;
      const y = event.clientY - bounds.top;
      const previousZoom = this.zoom;
      const factor = Math.exp(-event.deltaY * 0.0014);
      this.zoom = clamp(this.zoom * factor, 1, 24);
      const ratio = this.zoom / previousZoom;
      this.panX = x - (x - this.panX) * ratio;
      this.panY = y - (y - this.panY) * ratio;
      this.constrainPan();
      this.draw();
      this.reportHover(event);
    }, { passive: false });

    this.canvas.addEventListener("pointerdown", (event) => {
      this.canvas.setPointerCapture(event.pointerId);
      this.drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        panX: this.panX,
        panY: this.panY,
        moved: false,
      };
    });

    this.canvas.addEventListener("pointermove", (event) => {
      this.pointer = event;
      if (this.drag?.pointerId === event.pointerId) {
        const dx = event.clientX - this.drag.startX;
        const dy = event.clientY - this.drag.startY;
        if (Math.hypot(dx, dy) > 3) this.drag.moved = true;
        if (this.zoom > 1) {
          this.panX = this.drag.panX + dx;
          this.panY = this.drag.panY + dy;
          this.constrainPan();
          this.draw();
        }
        return;
      }
      this.reportHover(event);
    });

    const finishPointer = (event) => {
      if (!this.drag || this.drag.pointerId !== event.pointerId) return;
      if (!this.drag.moved) {
        const candidate = this.candidateAtEvent(event);
        if (candidate) this.onPin?.(candidate.id);
      }
      this.drag = null;
      this.reportHover(event);
    };
    this.canvas.addEventListener("pointerup", finishPointer);
    this.canvas.addEventListener("pointercancel", finishPointer);

    this.canvas.addEventListener("pointerleave", () => {
      this.pointer = null;
      if (!this.drag) this.onLeave?.();
    });

    this.canvas.addEventListener("dblclick", () => this.resetView());

    this.canvas.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Home") {
        this.resetView();
        return;
      }
      const current = CANDIDATES[this.pinnedId ?? 0];
      const coordinate = coordinateForCandidate(current);
      const next = {
        row: coordinate.row + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0),
        column: coordinate.column + (event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0),
      };
      const candidate = candidateByCoordinate(
        clamp(next.row, 0, PARTITION_COUNT - 1),
        clamp(next.column, 0, POLICY_COUNT - 1),
      );
      if (candidate) this.onPin?.(candidate.id);
    });
  }

  resize() {
    const bounds = this.canvas.parentElement.getBoundingClientRect();
    const width = Math.max(320, Math.floor(bounds.width));
    const height = Math.max(260, Math.floor(bounds.height));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.width = width;
    this.height = height;
    this.constrainPan();
    this.draw();
  }

  setData(result, stageIndex, pinnedId, { animate = true } = {}) {
    const resultChanged = this.result !== result;
    const nextStage = clamp(stageIndex, 0, result.stages.length - 1);
    this.previousStageIndex = resultChanged ? nextStage : this.stageIndex;
    this.result = result;
    this.stageIndex = nextStage;
    this.pinnedId = pinnedId;
    this.canvas.setAttribute(
      "aria-label",
      `Exact candidate map, 52 topology rows by 576 policy columns, at ${result.stages[nextStage].label}: ${result.stages[nextStage].survivorCount.toLocaleString()} survivors. Wheel zoom, drag pan, click pin, arrow keys move pin.`,
    );

    if (animate && !resultChanged && nextStage === this.previousStageIndex + 1) {
      this.transitionStarted = performance.now();
      this.transitioning = true;
      this.requestDraw();
    } else {
      this.transitioning = false;
      this.draw();
    }
  }

  setPinned(candidateId) {
    this.pinnedId = candidateId;
    this.draw();
  }

  resetView() {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.draw();
  }

  constrainPan() {
    const minimumX = (this.width ?? 0) * (1 - this.zoom);
    const minimumY = (this.height ?? 0) * (1 - this.zoom);
    this.panX = clamp(this.panX, minimumX, 0);
    this.panY = clamp(this.panY, minimumY, 0);
  }

  requestDraw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame((time) => {
      this.frame = null;
      this.draw(time);
      if (this.transitioning) this.requestDraw();
    });
  }

  transitionProgress(time = performance.now()) {
    if (!this.transitioning) return 1;
    const progress = clamp((time - this.transitionStarted) / this.transitionDuration, 0, 1);
    if (progress >= 1) this.transitioning = false;
    return 1 - (1 - progress) ** 3;
  }

  draw(time = performance.now()) {
    if (!this.context || !this.width || !this.height) return;
    const context = this.context;
    context.fillStyle = BACKGROUND;
    context.fillRect(0, 0, this.width, this.height);
    if (!this.result) return;

    const cellWidth = (this.width / POLICY_COUNT) * this.zoom;
    const cellHeight = (this.height / PARTITION_COUNT) * this.zoom;
    const gap = this.zoom >= 4 ? Math.min(1, cellWidth * 0.16, cellHeight * 0.16) : 0;
    const progress = this.transitionProgress(time);
    const currentStage = this.result.stages[this.stageIndex];
    const previousStage = this.result.stages[this.previousStageIndex];

    for (const candidate of CANDIDATES) {
      const row = candidate.partition.ordinal;
      const column = candidate.policy.ordinal;
      const x = column * cellWidth + this.panX;
      const y = row * cellHeight + this.panY;
      if (x + cellWidth < 0 || y + cellHeight < 0 || x > this.width || y > this.height) continue;

      const eliminationStage = this.result.eliminatedAt[candidate.id];
      const isWinner = this.result.winnerIds.includes(candidate.id);
      let color = SURVIVOR;
      let alpha = 0.88;

      if (eliminationStage !== -1 && eliminationStage <= this.stageIndex) {
        const eliminatedStage = this.result.stages[eliminationStage];
        const wave = this.transitioning && eliminationStage === this.stageIndex
          ? clamp(progress * 1.22 - (column / POLICY_COUNT) * 0.22, 0, 1)
          : 1;
        if (eliminatedStage.kind === "objective") {
          color = NOT_SELECTED;
          alpha = 0.16 + 0.28 * wave;
        } else {
          color = eliminatedStage.color;
          alpha = 0.12 + 0.32 * wave;
        }
        if (wave < 0.5 && previousStage.survivorMask[candidate.id]) {
          color = SURVIVOR;
          alpha = 0.88 - wave * 0.7;
        }
      } else if (currentStage.kind === "objective" && isWinner) {
        color = WINNER;
        alpha = 1;
      }

      context.fillStyle = rgba(color, alpha);
      context.fillRect(x + gap, y + gap, Math.max(0.45, cellWidth - gap), Math.max(0.45, cellHeight - gap));

      if (this.zoom >= 8 && eliminationStage !== -1 && eliminationStage <= this.stageIndex) {
        context.strokeStyle = rgba(color, 0.38);
        context.lineWidth = 0.55;
        context.beginPath();
        context.moveTo(x + gap, y + gap);
        context.lineTo(x + cellWidth - gap, y + cellHeight - gap);
        context.stroke();
      }
    }

    context.strokeStyle = "rgba(255,255,255,.055)";
    context.lineWidth = 1;
    for (let row = 1; row < PARTITION_COUNT; row += 1) {
      const y = row * cellHeight + this.panY;
      if (y < 0 || y > this.height) continue;
      context.beginPath();
      context.moveTo(0, Math.round(y) + 0.5);
      context.lineTo(this.width, Math.round(y) + 0.5);
      context.stroke();
    }

    if (this.pinnedId !== null && CANDIDATES[this.pinnedId]) {
      const pinned = CANDIDATES[this.pinnedId];
      const { row, column } = coordinateForCandidate(pinned);
      const x = column * cellWidth + this.panX;
      const y = row * cellHeight + this.panY;
      context.strokeStyle = "#ffffff";
      context.lineWidth = this.zoom >= 4 ? 2 : 1;
      context.strokeRect(x - 1, y - 1, Math.max(2, cellWidth + 2), Math.max(2, cellHeight + 2));
    }
  }

  candidateAtEvent(event) {
    if (!this.width || !this.height) return null;
    const bounds = this.canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const worldX = (x - this.panX) / this.zoom;
    const worldY = (y - this.panY) / this.zoom;
    const column = Math.floor(worldX / (this.width / POLICY_COUNT));
    const row = Math.floor(worldY / (this.height / PARTITION_COUNT));
    return candidateByCoordinate(row, column);
  }

  reportHover(event) {
    const candidate = this.candidateAtEvent(event);
    if (!candidate) {
      this.onLeave?.();
      return;
    }
    this.onHover?.(candidate.id, {
      x: event.clientX,
      y: event.clientY,
      title: formatCandidateId(candidate),
    });
  }

  destroy() {
    this.resizeObserver.disconnect();
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}
