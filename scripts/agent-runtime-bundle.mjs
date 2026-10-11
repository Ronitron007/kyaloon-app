/** @type {import('esbuild').BuildOptions} */
export const runtimeBundleOptions = {
  bundle: true,
  format: 'iife',
  target: 'safari17',
  tsconfigRaw: { compilerOptions: { useDefineForClassFields: false, alwaysStrict: true } },
}
