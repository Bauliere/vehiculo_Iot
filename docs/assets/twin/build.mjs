import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const license = await readFile('node_modules/three/LICENSE', 'utf8');
const outfile = 'assets/vendor/twin-stage.min.js';
const { outputFiles } = await build({
  entryPoints: ['assets/twin/twin-stage.js'],
  outfile,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  banner: { js: '/* Three.js\n' + license.trim() + '\n*/' },
  write: false,
});

// esbuild conserva el espacio de las plantillas GLSL de Three.js.
const output = outputFiles[0].text.replace(/[ \t]+$/gm, '')
  .replace(/^[ \t]+/gm, indent => indent.replaceAll('\t', '  '));
await writeFile(outfile, output);
