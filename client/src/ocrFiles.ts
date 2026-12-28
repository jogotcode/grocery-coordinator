/**
 * Where the build puts the text reader's files, under the app's base. Under `assets/`, a file that
 * is missing is a 404 and not the app's page. The folder names the version, so none is stale.
 */
export const OCR_DIR = 'assets/ocr-7.0.0/'

/** Served name -> the file in node_modules. */
export const OCR_FILES: Record<string, string> = {
  'worker.min.js': 'tesseract.js/dist/worker.min.js',
  'worker.min.js.LICENSE.txt': 'tesseract.js/dist/worker.min.js.LICENSE.txt',
  // The reader picks one of these three by what the processor can do.
  'tesseract-core-relaxedsimd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js': 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-lstm.wasm.js': 'tesseract.js-core/tesseract-core-lstm.wasm.js',
  'LICENSE.txt': 'tesseract.js-core/LICENSE',
  // The small English model: whole numbers, the current engine only.
  'eng.traineddata.gz': '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
}
