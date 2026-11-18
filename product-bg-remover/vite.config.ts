import { defineConfig } from 'vite';

// Static site for Firebase Hosting. OpenCV.js is self-hosted from public/vendor/opencv.
// The segmentation worker is a classic (IIFE) worker so it can importScripts() the UMD opencv.js build.
export default defineConfig({
  base: '/',
  worker: { format: 'iife' },
  build: { target: 'es2022', sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
