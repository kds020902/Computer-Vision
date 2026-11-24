// UI-side controller for the segmentation worker: start, run jobs, cancel (terminate + restart), timeout.
import SegWorker from '../workers/segmentation.worker.ts?worker';
import type { QuizPrepareRequest, QuizPrepareResult, SegmentRequest, SegmentResult, WorkerResponse } from '../core/types';

export const VENDOR_URL = new URL('/vendor/opencv/opencv.js', location.href).href;
export const JOB_TIMEOUT_MS = 60_000;

export type RuntimeState =
  | { kind: 'loading' }
  | { kind: 'ready'; version: string; initMs: number; hasSetRNGSeed: boolean }
  | { kind: 'failed'; message: string };

interface Pending {
  jobId: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve: (r: any) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class CancelledError extends Error {
  constructor(msg = '작업을 취소했습니다.') { super(msg); this.name = 'CancelledError'; }
}

export class SegmentationEngine {
  private worker: Worker | null = null;
  private pending: Pending | null = null;
  state: RuntimeState = { kind: 'loading' };
  onState: (s: RuntimeState) => void = () => {};

  start(): void {
    this.setState({ kind: 'loading' });
    const w = new SegWorker();
    this.worker = w;
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => this.handle(w, ev.data);
    w.onerror = (ev) => {
      ev.preventDefault();
      if (this.worker !== w) return;
      const message = ev.message || 'Worker 실행 오류';
      if (this.state.kind === 'loading') this.setState({ kind: 'failed', message });
      this.failPending(new Error(message));
    };
    w.postMessage({ type: 'init', vendorUrl: VENDOR_URL });
  }

  get busy(): boolean { return this.pending !== null; }

  segment(req: SegmentRequest): Promise<SegmentResult> { return this.request(req, [req.rgba, ...(req.baseLabels ? [req.baseLabels] : [])]); }

  /** Extension: inpaint the product away and compute quiz hints in the same worker (same busy/cancel/timeout rules). */
  prepareQuiz(req: QuizPrepareRequest): Promise<QuizPrepareResult> { return this.request(req, [req.rgba, req.binary]); }

  private request<T>(req: SegmentRequest | QuizPrepareRequest, transfer: Transferable[]): Promise<T> {
    if (this.state.kind !== 'ready' || !this.worker) return Promise.reject(new Error('OpenCV가 아직 준비되지 않았습니다.'));
    if (this.pending) return Promise.reject(new Error('이미 처리 중입니다.'));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.cancel(`처리 시간이 ${JOB_TIMEOUT_MS / 1000}초를 넘어 중단했습니다. 반복 횟수를 줄이거나 더 작은 사진을 사용해 주세요.`);
      }, JOB_TIMEOUT_MS);
      this.pending = { jobId: req.jobId, resolve, reject, timer };
      this.worker!.postMessage(req, transfer);
    });
  }

  /**
   * A synchronous WASM computation cannot be interrupted, so cancelling terminates the worker
   * and starts a fresh one (the runtime is re-initialised; the browser cache makes this faster).
   */
  cancel(reason?: string): void {
    if (this.worker) this.worker.terminate();
    this.worker = null;
    this.failPending(new CancelledError(reason));
    this.start();
  }

  private failPending(e: Error) {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    p.reject(e);
  }

  private setState(s: RuntimeState) { this.state = s; this.onState(s); }

  private handle(w: Worker, m: WorkerResponse) {
    if (w !== this.worker) return; // message from a terminated worker
    if (m.type === 'ready') { this.setState({ kind: 'ready', version: m.version, initMs: m.initMs, hasSetRNGSeed: m.hasSetRNGSeed }); return; }
    if (m.type === 'init-error') { this.setState({ kind: 'failed', message: m.message }); return; }
    const p = this.pending;
    if (!p || p.jobId !== m.jobId) return; // stale response
    clearTimeout(p.timer);
    this.pending = null;
    if (m.type === 'result' || m.type === 'quiz-ready') p.resolve(m);
    else p.reject(new Error(m.message));
  }
}
