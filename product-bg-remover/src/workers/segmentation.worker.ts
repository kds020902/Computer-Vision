/// <reference lib="webworker" />
// Dedicated segmentation worker. Loads the self-hosted OpenCV.js (UMD, WASM embedded) with importScripts,
// so this must be a classic worker (vite.config.ts: worker.format = 'iife').
import { runGrabCut, type CV } from '../opencv/grabcut';
import { prepareQuiz } from '../opencv/quiz';
import type { WorkerRequest, WorkerResponse } from '../core/types';

declare const self: DedicatedWorkerGlobalScope & { cv?: CV };

let cv: CV | null = null;
const post = (m: WorkerResponse, transfer: Transferable[] = []) => self.postMessage(m, transfer);

async function init(vendorUrl: string) {
  const t0 = performance.now();
  try {
    self.importScripts(vendorUrl); // download + compile happen here
    let mod: CV = self.cv;
    if (!mod) throw new Error('opencv.js를 불러왔지만 cv 객체가 없습니다.');
    // Emscripten modules are thenable and resolve to themselves; never `await` them directly (infinite loop).
    if (typeof mod.Mat !== 'function') {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('OpenCV 초기화 시간 초과 (60초)')), 60_000);
        const prev = mod.onRuntimeInitialized;
        mod.onRuntimeInitialized = () => { clearTimeout(timer); if (prev) prev(); resolve(); };
      });
    }
    for (const name of ['Mat', 'cvtColor', 'grabCut', 'matFromArray', 'morphologyEx', 'inpaint', 'kmeans', 'findContours', 'dilate']) {
      if (typeof mod[name] !== 'function') throw new Error(`이 OpenCV.js 빌드에 ${name} 함수가 없습니다.`);
    }
    for (const name of ['GC_BGD', 'GC_FGD', 'GC_PR_BGD', 'GC_PR_FGD', 'GC_INIT_WITH_RECT', 'GC_INIT_WITH_MASK']) {
      if (typeof mod[name] !== 'number') throw new Error(`이 OpenCV.js 빌드에 상수 ${name}이 없습니다.`);
    }
    cv = mod;
    const version = (String(mod.getBuildInformation()).match(/Version control:\s*(\S+)/) || [])[1] || 'unknown';
    post({ type: 'ready', version, initMs: performance.now() - t0, hasSetRNGSeed: typeof mod.setRNGSeed === 'function' });
  } catch (e) {
    post({ type: 'init-error', message: e instanceof Error ? e.message : String(e) });
  }
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  if (msg.type === 'init') {
    void init(msg.vendorUrl);
    return;
  }
  if (msg.type === 'segment' || msg.type === 'quiz-prepare') {
    if (!cv) {
      post({ type: 'error', jobId: msg.jobId, imageId: msg.imageId, message: 'OpenCV가 아직 준비되지 않았습니다.' });
      return;
    }
    try {
      if (msg.type === 'quiz-prepare') {
        const q = prepareQuiz(cv, msg);
        post(q, [q.background]);
      } else {
        const result = runGrabCut(cv, msg);
        post(result, [result.labels, result.binary]);
      }
    } catch (e) {
      // OpenCV.js throws numeric pointers for C++ exceptions; translate when possible.
      let message = e instanceof Error ? e.message : String(e);
      if (typeof e === 'number' && cv && typeof cv.exceptionFromPtr === 'function') {
        try { message = 'OpenCV 오류: ' + cv.exceptionFromPtr(e).msg; } catch { /* keep raw */ }
      }
      post({ type: 'error', jobId: msg.jobId, imageId: msg.imageId, message });
    }
  }
};
