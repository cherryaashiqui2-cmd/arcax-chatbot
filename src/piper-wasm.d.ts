declare module '@diffusionstudio/piper-wasm/build/piper_phonemize.js' {
  const create: (opts: Record<string, unknown>) => Promise<{ callMain(args: string[]): void }>
  export default create
}
// onnxruntime-web's "exports" hide its types from bundler resolution
declare module 'onnxruntime-web' { export * from 'onnxruntime-common' }
