// Shared types between the UI thread and the segmentation worker.
import type { RawSpecs } from './quiz-specs';

/** Integer rectangle in work-image pixel coordinates. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** A user correction stroke, stored in work-image pixel coordinates. */
export interface Stroke {
  /** 'fg' = 살리기 (GC_FGD), 'bg' = 지우기 (GC_BGD) */
  kind: 'fg' | 'bg';
  /** brush radius in work-image pixels */
  radius: number;
  points: Point[];
}

/** GrabCut label values (identical to OpenCV's GC_* constants). */
export const GC_BGD = 0;
export const GC_FGD = 1;
export const GC_PR_BGD = 2;
export const GC_PR_FGD = 3;

export interface SegmentRequest {
  type: 'segment';
  jobId: number;
  imageId: number;
  width: number;
  height: number;
  /** RGBA pixels of the work image (a copy; transferred to the worker). */
  rgba: ArrayBuffer;
  roi: Rect;
  iterations: number;
  /** 'rect' = GC_INIT_WITH_RECT from the ROI; 'mask' = rebuild labels from baseLabels + strokes, GC_INIT_WITH_MASK */
  mode: 'rect' | 'mask';
  /** 4-label mask produced by the ROI-only run (required for mode 'mask'). */
  baseLabels?: ArrayBuffer;
  strokes: Stroke[];
  /** optional 3x3 morphological opening + closing on the binary mask */
  postprocess: boolean;
  /** RNG seed set with cv.setRNGSeed before grabCut, for reproducible runs */
  rngSeed: number;
}

export interface InitRequest {
  type: 'init';
  vendorUrl: string;
}

/** Extension "배경 퀴즈": inpaint the product away and compute hint data. */
export interface QuizPrepareRequest {
  type: 'quiz-prepare';
  jobId: number;
  imageId: number;
  width: number;
  height: number;
  rgba: ArrayBuffer;
  /** 0/255 product mask (the applied segmentation result) */
  binary: ArrayBuffer;
  dilatePx: number;
  inpaintRadius: number;
  rngSeed: number;
}

export interface QuizPrepareResult {
  type: 'quiz-ready';
  jobId: number;
  imageId: number;
  width: number;
  height: number;
  /** RGBA, product area filled by cv.inpaint */
  background: ArrayBuffer;
  colors: { rgb: [number, number, number]; share: number }[];
  /** external contours as flat [x0, y0, x1, y1, ...] arrays */
  outlines: number[][];
  specs: RawSpecs;
  timings: { inpaintMs: number; totalMs: number };
}

export type WorkerRequest = InitRequest | SegmentRequest | QuizPrepareRequest;

export interface SegmentResult {
  type: 'result';
  jobId: number;
  imageId: number;
  width: number;
  height: number;
  /** final 4-label mask after this run (CV_8UC1 values 0..3) */
  labels: ArrayBuffer;
  /** binary foreground mask 0/255 (after optional postprocess) */
  binary: ArrayBuffer;
  labelCounts: [number, number, number, number];
  timings: { buildMs: number; grabCutMs: number; postMs: number; totalMs: number };
  initMode: 'GC_INIT_WITH_RECT' | 'GC_INIT_WITH_MASK';
  /** WebAssembly heap size after the job, for leak checks */
  heapBytes: number;
}

export type WorkerResponse =
  | { type: 'ready'; version: string; initMs: number; hasSetRNGSeed: boolean }
  | { type: 'init-error'; message: string }
  | SegmentResult
  | QuizPrepareResult
  | { type: 'error'; jobId: number; imageId: number; message: string };
