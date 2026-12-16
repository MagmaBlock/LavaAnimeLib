export type SwipeAxis = "horizontal" | "vertical";

export const SWIPE_AXIS_LOCK_DISTANCE = 10;
export const SWIPE_HORIZONTAL_DOMINANCE = 1.2;
export const SWIPE_DISTANCE_RATIO = 0.22;
export const SWIPE_VELOCITY_THRESHOLD = 0.35;
export const SWIPE_VELOCITY_MIN_DISTANCE = 24;
export const SWIPE_VELOCITY_WINDOW = 120;
export const BOUNDARY_DAMPING = 0.25;
export const BOUNDARY_MAX_RATIO = 0.28;
export const SWIPE_PANEL_GAP = 24;

export function resolveTrackOffset(
  index: number,
  containerWidth: number,
  gap: number = SWIPE_PANEL_GAP,
): number {
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 0;
  const safeGap = Number.isFinite(gap) && gap > 0 ? gap : 0;
  const safeIndex = Number.isFinite(index)
    ? Math.max(0, Math.trunc(index))
    : 0;
  if (safeIndex === 0) return 0;
  return -(safeIndex * (containerWidth + safeGap));
}

export interface SwipeAxisOptions {
  threshold?: number;
  dominance?: number;
}

export function resolveSwipeAxis(
  dx: number,
  dy: number,
  options: SwipeAxisOptions = {},
): SwipeAxis | null {
  const threshold = options.threshold ?? SWIPE_AXIS_LOCK_DISTANCE;
  const dominance = options.dominance ?? SWIPE_HORIZONTAL_DOMINANCE;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) <= threshold) return null;
  return absX > absY * dominance ? "horizontal" : "vertical";
}

export interface BoundaryDampingOptions {
  damping?: number;
  maxRatio?: number;
}

export function dampenBoundaryDrag(
  delta: number,
  containerWidth: number,
  options: BoundaryDampingOptions = {},
): number {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 0;
  const damping = options.damping ?? BOUNDARY_DAMPING;
  const maxRatio = options.maxRatio ?? BOUNDARY_MAX_RATIO;
  const maxOffset = containerWidth * maxRatio;
  if (maxOffset <= 0 || damping <= 0) return 0;
  const damped =
    maxOffset * (1 - Math.exp((-Math.abs(delta) * damping) / maxOffset));
  return Math.sign(delta) * damped;
}

export type DragOffsetOptions = BoundaryDampingOptions;

export function resolveDragOffset(
  rawDelta: number,
  index: number,
  tabCount: number,
  containerWidth: number,
  options: DragOffsetOptions = {},
): number {
  if (!Number.isFinite(rawDelta) || rawDelta === 0) return 0;
  if (!Number.isFinite(containerWidth) || containerWidth <= 0) return 0;
  if (tabCount <= 1) return dampenBoundaryDrag(rawDelta, containerWidth, options);
  const current = Math.max(0, Math.min(tabCount - 1, Math.trunc(index)));
  const atStart = current === 0;
  const atEnd = current === tabCount - 1;
  if ((atStart && rawDelta > 0) || (atEnd && rawDelta < 0)) {
    return dampenBoundaryDrag(rawDelta, containerWidth, options);
  }
  return Math.max(-containerWidth, Math.min(containerWidth, rawDelta));
}

export interface SwipeSample {
  x: number;
  t: number;
}

export function resolveSwipeVelocity(
  samples: readonly SwipeSample[],
  now: number,
  windowMs: number = SWIPE_VELOCITY_WINDOW,
): number {
  if (samples.length < 2 || !Number.isFinite(now) || windowMs <= 0) return 0;
  const latest = samples[samples.length - 1];
  if (now - latest.t > windowMs) return 0;
  const startTime = latest.t - windowMs;
  let firstIndex = samples.length - 1;
  while (firstIndex > 0 && samples[firstIndex - 1].t >= startTime) {
    firstIndex--;
  }
  const first = samples[firstIndex];
  const dt = latest.t - first.t;
  if (dt <= 0) return 0;
  return (latest.x - first.x) / dt;
}

export interface SwipeTargetOptions {
  index: number;
  tabCount: number;
  offset: number;
  velocity?: number;
  containerWidth: number;
  distanceRatio?: number;
  velocityThreshold?: number;
  minVelocityDistance?: number;
}

export function resolveSwipeTargetIndex({
  index,
  tabCount,
  offset,
  velocity = 0,
  containerWidth,
  distanceRatio = SWIPE_DISTANCE_RATIO,
  velocityThreshold = SWIPE_VELOCITY_THRESHOLD,
  minVelocityDistance = SWIPE_VELOCITY_MIN_DISTANCE,
}: SwipeTargetOptions): number {
  if (tabCount <= 1) return 0;
  const current = Math.max(0, Math.min(tabCount - 1, Math.trunc(index)));
  if (!Number.isFinite(offset) || offset === 0) return current;
  const direction = offset < 0 ? 1 : -1;
  const offsetDirection = Math.sign(offset);
  const distanceCommit =
    Number.isFinite(containerWidth) &&
    containerWidth > 0 &&
    Math.abs(offset) >= containerWidth * distanceRatio;
  const safeVelocity = Number.isFinite(velocity) ? velocity : 0;
  const velocityCommit =
    Math.abs(safeVelocity) >= velocityThreshold &&
    Math.abs(offset) >= minVelocityDistance &&
    Math.sign(safeVelocity) === offsetDirection;
  if (!distanceCommit && !velocityCommit) return current;
  return Math.max(0, Math.min(tabCount - 1, current + direction));
}
