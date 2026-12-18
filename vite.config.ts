import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { copyFileSync, createReadStream, existsSync, mkdirSync } from 'node:fs';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The constraints:
// - the page must open from disk (file://), where a module script never loads, so the bundle is
//   one classic IIFE script, build/app.js, referenced with `defer`;
// - assets/ (the firmware's decoded fonts, images and text, as plain scripts) is not run through
//   Vite; index.html loads it by path, beside the build;
// - Vite writes to the disposable dist/; only index.html and build/app.js are copied into place.

const repoRoot = dirname(fileURLToPath(import.meta.url));

/** Vite tags the entry as a module script; over file:// that never runs. BUILD ONLY: the dev
 *  server needs the module tag. */
function classicScript(): Plugin {
  return {
    name: 'classic-script',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml(html) {
      return html.replace(/<script type="module"( crossorigin)? src=/g, '<script defer src=');
    },
  };
}

/** Dev only: serve assets/ from the repo root, where index.html expects it. */
function serveRootStatics(root: string): Plugin {
  return {
    name: 'serve-root-statics',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.startsWith('/assets/')) return next();
        let pathname: string;
        try {
          pathname = decodeURIComponent(url);
        } catch {
          return next();
        }
        const file = resolve(root, '.' + pathname);
        if (!(file === root || file.startsWith(root + sep)) || !existsSync(file)) return next();
        const ext = extname(file);
        res.setHeader('Content-Type', ext === '.js' ? 'text/javascript' : ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp'
          : ext === '.json' ? 'application/json' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  };
}

/** Publish the two shipped files after a successful build. */
function publishStandaloneBuild(root: string): Plugin {
  return {
    name: 'publish-standalone-build',
    apply: 'build',
    closeBundle() {
      const dist = resolve(root, 'dist');
      copyFileSync(resolve(dist, 'index.html'), resolve(root, 'index.html'));
      mkdirSync(resolve(root, 'build'), { recursive: true });
      copyFileSync(resolve(dist, 'build', 'app.js'), resolve(root, 'build', 'app.js'));
    },
  };
}

export default defineConfig({
  root: 'app',
  base: './',
  plugins: [react(), classicScript(), serveRootStatics(repoRoot), publishStandaloneBuild(repoRoot)],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsDir: 'build',
    modulePreload: false,
    cssCodeSplit: false,
    target: 'es2020',
    rollupOptions: {
      output: { format: 'iife', inlineDynamicImports: true, entryFileNames: 'build/app.js' },
    },
  },
});
