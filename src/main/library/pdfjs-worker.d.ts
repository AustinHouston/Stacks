// pdf.js ships no types for its worker module; we only hand it to pdf.js (see pdfmeta.ts).
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: unknown
}
