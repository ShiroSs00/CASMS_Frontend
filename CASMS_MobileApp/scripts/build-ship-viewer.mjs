import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const mobileRoot = path.resolve(__dirname, '..');
const webBookingRoot = path.resolve(mobileRoot, '..', 'CASMS_WebBooking');
const entryFile = path.join(mobileRoot, 'scripts/ship-viewer-entry.mjs');
const outFile = path.join(mobileRoot, 'src/features/ship-explorer/viewer/ship-viewer-html.ts');

const requireFromWebBooking = createRequire(path.join(webBookingRoot, 'package.json'));
const vite = requireFromWebBooking('vite');

const tempOutDir = path.join(mobileRoot, '.tmp-ship-viewer-build');

await vite.build({
  root: webBookingRoot,
  configFile: false,
  logLevel: 'silent',
  resolve: {
    alias: [
      { find: 'three/addons', replacement: path.join(webBookingRoot, 'node_modules/three/examples/jsm') },
      { find: 'three', replacement: path.join(webBookingRoot, 'node_modules/three') },
    ],
  },
  build: {
    outDir: tempOutDir,
    emptyOutDir: true,
    minify: true,
    sourcemap: false,
    lib: {
      entry: entryFile,
      name: 'OceVieShipViewer',
      formats: ['iife'],
      fileName: () => 'viewer.js',
    },
  },
});

const bundleJs = fs.readFileSync(path.join(tempOutDir, 'viewer.js'), 'utf8');
fs.rmSync(tempOutDir, { recursive: true, force: true });

const safeScript = bundleJs.replace(/<\/script/gi, '<\\/script');

const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'none';">
<style>
html,body,#stage{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#0B2035;touch-action:none;-webkit-user-select:none;user-select:none;}
canvas{display:block;width:100%!important;height:100%!important;outline:none;}
</style>
</head>
<body>
<div id="stage"></div>
<script>${safeScript}</script>
</body>
</html>`;

const tsSource = `// Auto-generated from src/features/ship-explorer/viewer/entry.ts via scripts/build-ship-viewer.mjs
// Self-contained Three.js 0.186.1 WebView renderer bundle (zero runtime CDN).
export const SHIP_VIEWER_HTML = ${JSON.stringify(html)};
`;

fs.writeFileSync(outFile, tsSource, 'utf8');
console.log(`Built ship-viewer-html.ts (${(tsSource.length / 1024).toFixed(1)} KB)`);
