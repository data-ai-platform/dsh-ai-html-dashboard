const PLUGIN_ID = 'dsh-ai-html-dashboard';
const BASE_URL = (process.env.DOMERY_BASE_URL || 'https://domery.ai').replace(/\/+$/, '');
const DEFINE = {
  'process.env.DOMERY_BASE_URL': JSON.stringify(BASE_URL),
};

export default [
  {
    entry: { index: 'src/index.ts' },
    outDir: 'lib',
    format: 'esm',
    platform: 'node',
    target: 'es2024',
    dts: false,
    outputOptions: { entryFileNames: 'index.js' },
    define: DEFINE,
    // 宿主包必须由运行中的 dsh 提供同一份实例，绝不打进产物。
    external: [/^@deepseek-ai\//, /^node:/],
  },
  {
    entry: { client: 'src/client/index.tsx' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    dts: false,
    external: ['react', 'react/jsx-runtime', /^@deepseek-ai\//],
    define: DEFINE,
    outputOptions: {
      entryFileNames: 'client.js',
      inlineDynamicImports: true,
      banner: `window.__ModuleLoader__.load({ id: "${PLUGIN_ID}", factory: (require) => {`,
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      footer: 'return module.exports; } });',
    },
  },
];
