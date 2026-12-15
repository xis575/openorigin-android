// Generate a *separate* preview project from the tagged release. Use: node scripts/prepare-preview.mjs ../preview-32
import { build } from 'vite';
import { cp, mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve, relative, sep } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const kind = { version: '1.5.16', code: 34, id: 'link.openorigin.app.preview', name: 'openorigin 预览' };
const config = await readFile(resolve(root, 'android/app/build.gradle'), 'utf8');
if (!config.includes("versionName '" + kind.version + "'") ||
    !config.split(/\r?\n/).some(line => line.trim() === 'versionCode ' + kind.code)) {
  throw Error('Preview version does not match Gradle configuration');
}
const destination = resolve(process.argv[2] || '../preview-32');
const target = resolve(destination, 'android');
// Never merge with an existing build or rearrange production files.
await mkdir(destination);
for (const item of ['release.config.json', 'android/app/build.gradle', 'android/app/src', 'android/build.gradle',
                    'android/gradle.properties','android/settings.gradle','android/gradle','android/gradlew','android/gradlew.bat']) {
  const source = resolve(root, item);
  await cp(source, resolve(destination, item), {
    recursive: true, errorOnExist: true, force: false,
    filter: file => relative(root, file).split(sep).join('/') !== 'android/app/src/main/assets/app',
  });
}

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw Error('Preview source changed: ' + before);
  return source.replace(before, after);
}
async function adjust(path, pairs) {
  const file = resolve(target, path);
  let source = await readFile(file, 'utf8');
  for (const [before, after] of pairs) source = replaceOnce(source, before, after);
  await writeFile(file + '.new', source, { flag:'wx' });
  await rename(file + '.new', file);
}
await adjust('app/build.gradle', [
  ["applicationId 'link.openorigin.app'", "applicationId '" + kind.id + "'"],
]);
await adjust('app/src/main/res/values/strings.xml', [['>openorigin</string>', '>' + kind.name + '</string>']]);
let applied = false;
await build({
  root,
  build:{outDir:resolve(target, 'app/src/main/assets/app'),emptyOutDir:false},
  plugins:[{
    name:'local-preview', enforce:'pre',
    transform(source,id) {
      if (!id.endsWith('/src/lib/app-info.ts')) return;
      source = replaceOnce(source, "packageId: 'link.openorigin.app'", "packageId: '" + kind.id + "'");
      source = replaceOnce(source, "version: packageMetadata.version", "version: '" + kind.version + "'");
      source = replaceOnce(source, "name: 'openorigin'", "name: '" + kind.name + "'");
      applied = true;
      return source;
    },
  }],
});
if (!applied) throw Error('Preview metadata did not apply');
console.log('Prepared', kind.id, kind.version, kind.code);
