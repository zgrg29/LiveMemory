import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';

const WHISPER_BUILD_INPUTS = {
  llvm: {
    file: 'llvm.zip',
    url: 'https://github.com/mstorsjo/llvm-mingw/releases/download/20261202/llvm-mingw-20261202-ucrt-x86_64.zip',
    sha256: '89853ceeae5863c9e69b13576d0da910b586aff5b250a3a4c2951cd71b497158'
  },
  cmake: {
    file: 'cmake.zip',
    url: 'https://github.com/Kitware/CMake/releases/download/v4.5.1/cmake-4.5.1-windows-x86_64.zip',
    sha256: 'bfe6eadb245dc8213e0d3feea316b520cb2aae92f5667ffd76059ba6b05c430c'
  },
  ninja: {
    file: 'ninja.zip',
    url: 'https://github.com/ninja-build/ninja/releases/download/v1.13.2/ninja-win.zip',
    sha256: '07fc8261b42b20e71d1720b39068c2e14ffcee6396b76fb7a795fb460b78dc65'
  },
  source: {
    file: 'whisper-source.tar.gz',
    url: 'https://codeload.github.com/ggml-org/whisper.cpp/tar.gz/refs/tags/v1.8.3',
    sha256: '870ba21409cdf66697dc4db15ebdb13bc67037d76c7cc63756c81471d8f1731a'
  }
};

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const input = process.argv[2];
const output = process.argv[3];
if (process.platform !== 'win32' || process.arch !== 'x64' || !input || !output) {
  throw new Error('Usage on Windows x64: node scripts/build-whisper-windows.mjs PINNED_INPUT_DIR NEW_OUTPUT_DIR');
}
const dist = resolve(output);
mkdirSync(dist);
const work = mkdtempSync(join(resolve(input), 'whisper-build-'));
const tar = join(process.env.SystemRoot, 'System32', 'tar.exe');
const run = (exe, flags) => execFileSync(exe, flags, {stdio: 'inherit'});
for (const [name, {file, sha256: expected, url}] of Object.entries(WHISPER_BUILD_INPUTS)) {
  const snapshot = join(work, file);
  const bytes = readFileSync(join(input, file));
  if (sha256(bytes) !== expected) throw new Error(`SHA-256 mismatch: ${url}`);
  writeFileSync(snapshot, bytes, {flag: 'wx'});
  const extract = join(work, name);
  mkdirSync(extract);
  run(tar, ['-xf', snapshot, '-C', extract]);
}

const source = join(work, 'source', 'whisper.cpp-1.8.3');
const llvm = join(work, 'llvm', 'llvm-mingw-20261202-ucrt-x86_64');
const compiler = join(llvm, 'bin', 'x86_64-w64-mingw32');
const cmake = join(work, 'cmake', 'cmake-4.5.1-windows-x86_64', 'bin', 'cmake.exe');
const build = join(work, 'out');
const sourcePath = source.replaceAll('\\', '/');
run(cmake, ['-S', source, '-B', build, '-G', 'Ninja',
  `-DCMAKE_MAKE_PROGRAM=${join(work, 'ninja', 'ninja.exe')}`,
  `-DCMAKE_C_COMPILER=${compiler}-clang.exe`, `-DCMAKE_CXX_COMPILER=${compiler}-clang++.exe`,
  '-DCMAKE_BUILD_TYPE=Release', '-DGIT_EXE=OFF', '-DGIT_EXECUTABLE=OFF',
  '-DCMAKE_EXE_LINKER_FLAGS=-static -Wl,--no-insert-timestamp',
  `-DCMAKE_C_FLAGS=-ffile-prefix-map="${sourcePath}"=whisper.cpp`,
  // v1.8.3 assumes transitive declarations for std::partial_sort and cache line size.
  `-DCMAKE_CXX_FLAGS=-include algorithm -include new -ffile-prefix-map="${sourcePath}"=whisper.cpp`,
  '-DBUILD_SHARED_LIBS=OFF', '-DGGML_NATIVE=OFF', '-DGGML_OPENMP=OFF', '-DGGML_CCACHE=OFF',
  '-DGGML_SSE42=OFF', '-DGGML_AVX=OFF', '-DGGML_AVX2=OFF', '-DGGML_BMI2=OFF',
  '-DGGML_FMA=OFF', '-DGGML_F16C=OFF', '-DWHISPER_BUILD_TESTS=OFF', '-DWHISPER_BUILD_SERVER=OFF']);
run(cmake, ['--build', build, '--target', 'whisper-cli', '--parallel', '6']);
const cli = join(dist, 'whisper-cli.exe');
copyFileSync(join(build, 'bin', 'whisper-cli.exe'), cli);
const licenses = join(llvm, 'x86_64-w64-mingw32', 'share', 'mingw32');
const texts = [join(source, 'LICENSE'), join(llvm, 'LICENSE.TXT'),
  ...['COPYING.MinGW-w64.txt', 'COPYING.MinGW-w64-runtime.txt', 'COPYING.winpthreads.txt'].map(file => join(licenses, file))];
const notice = join(dist, 'whisper-runtime-licenses.txt');
writeFileSync(notice, texts.map(file => readFileSync(file, 'utf8').trimEnd().replaceAll('\r\n', '\n')).join('\n\n---\n\n') + '\n');
console.log(JSON.stringify({cli: sha256(readFileSync(cli)), licenses: sha256(readFileSync(notice))}));
