import fs from 'fs';
import * as esbuild from 'esbuild';

const SITE_URL = (process.env.SITE_URL || 'https://littlechicknest.com/').replace(/\/*$/, '/'); // where the public website lives (for the "load pages list" button)
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist', { recursive: true });
await esbuild.build({
  entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', outfile: 'dist/app.js', target: 'es2019', logLevel: 'warning',
  define: {
    __SB_URL__: JSON.stringify('https://groyltayfbxzsalzvsai.supabase.co'),
    __SB_KEY__: JSON.stringify('sb_publishable_l8GrNkF84zSRtN0OfKpSUQ_vMoGzkUt'), // publishable key, safe in the browser
    __SITE_URL__: JSON.stringify(SITE_URL),
  },
});
fs.copyFileSync('src/style.css', 'dist/style.css');
fs.copyFileSync('src/index.html', 'dist/index.html');
console.log('admin built');
