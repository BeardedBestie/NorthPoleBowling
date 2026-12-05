import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const USED_MODELS = new Set([
  'elf.glb',
  'cottage.glb',
  'outhouse.glb',
  'outhouse_elf.glb',
  'SantasHouse.glb',
  'tree1.glb',
  'tree2.glb',
  'tree3.glb'
]);

function copyAssetsPlugin() {
  return {
    name: 'copy-static-assets',
    closeBundle() {
      const src = path.resolve('models');
      const dest = path.resolve('dist/models');
      if (fs.existsSync(src)) {
        fs.mkdirSync(dest, { recursive: true });
        for (const file of fs.readdirSync(src)) {
          if (USED_MODELS.has(file)) {
            fs.copyFileSync(path.join(src, file), path.join(dest, file));
          }
        }
      }
      const texSrc = path.resolve('textures');
      const texDest = path.resolve('dist/textures');
      if (fs.existsSync(texSrc)) {
        fs.mkdirSync(texDest, { recursive: true });
        for (const file of fs.readdirSync(texSrc)) {
          fs.copyFileSync(path.join(texSrc, file), path.join(texDest, file));
        }
      }
    }
  };
}

// Link previews (iMessage, Slack, Discord, X) only fetch absolute image URLs.
// Netlify sets URL to the site's address during builds; elsewhere the path stays relative.
function absoluteSocialImagePlugin() {
  const siteUrl = (process.env.URL || '').replace(/\/$/, '');
  return {
    name: 'absolute-social-image',
    transformIndexHtml(html) {
      return siteUrl ? html.replaceAll('content="/og-image.jpg"', `content="${siteUrl}/og-image.jpg"`) : html;
    }
  };
}

export default defineConfig({
  plugins: [copyAssetsPlugin(), absoluteSocialImagePlugin()],
  server: {
    port: 5173,
    open: false
  }
});
