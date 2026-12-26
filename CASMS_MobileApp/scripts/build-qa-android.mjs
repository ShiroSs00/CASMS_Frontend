/**
 * MOB09-F10 / MOB09.1-F06 / MOB09.2-R04 & R05:
 * Reproducible local standalone QA Android APK build script.
 *
 * Handles:
 * - Windows Expo SDK 58 glob compatibility (`scripts/windows-expo-glob.cjs`).
 * - Short Gradle cache & CMake staging paths to prevent Windows 260-char MAX_PATH failures.
 * - Safe junction lifecycle (handles spaces in paths, never deletes real directories or unrelated worktrees).
 * - Automatic autolinking CMake path shortening on Windows without manual file edits.
 * - External QA keystore injection via environment variables (no hardcoded secrets, no secret logging, no auto-key replacement).
 * - Strict HTTPS `EXPO_PUBLIC_API_URL` enforcement (no localhost/LAN defaults).
 * - Fail-closed signing patch assertion (never silently falls back to debug signing).
 * - R04: Output path containment guard + parent dir creation + size/SHA-256 copy verification before stage cleanup.
 * - R05: Mandatory post-build `apksigner verify --verbose --print-certs` & authorized QA certificate SHA-256 verification.
 *
 * Usage:
 *   node scripts/build-qa-android.mjs [--check]
 */
import {
  cpSync,
  createReadStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { appRoot, checkedToolchain, expoCli, requiredAndroidPackages } from './mobile-tooling.mjs';

export const AUTHORIZED_QA_CERT_SHA256 = '938ff75a9b852459ee3b8e0c301de178bf6f0508f00a465ef3f76ea66175a22f';

function escapeGroovySingleQuoted(value) {
  return value.replaceAll('\\', '/').replaceAll("'", "\\'");
}

function escapeGroovyDoubleQuoted(value) {
  return value.replaceAll('\\', '/').replaceAll('"', '\\"');
}

function recreateWindowsJunction(targetPath, junctionPath) {
  if (existsSync(junctionPath)) {
    const st = lstatSync(junctionPath);
    if (!st.isSymbolicLink()) {
      throw new Error(`Refusing to overwrite non-junction path at ${junctionPath}. Clean CASMS_NATIVE_STAGE_ROOT manually.`);
    }
    unlinkSync(junctionPath);
  }
  symlinkSync(targetPath, junctionPath, 'junction');
}

export function isPathInsideOrEqual(parentPath, candidatePath) {
  const normParent = resolve(parentPath);
  const normCandidate = resolve(candidatePath);
  const rel = relative(
    process.platform === 'win32' ? normParent.toLowerCase() : normParent,
    process.platform === 'win32' ? normCandidate.toLowerCase() : normCandidate,
  );
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex').toUpperCase();
}

/**
 * MOB09.2-R04: Rejects unsafe stage cleanup configurations where CASMS_QA_APK_OUT
 * is missing or points inside the temporary stage directory.
 */
export function assertSafeStageCleanup({ stageDir, outputPath, cleanStage }) {
  if (!cleanStage) return;
  if (!outputPath || !outputPath.trim()) {
    throw new Error('CASMS_QA_CLEAN_STAGE=1 requires an explicit persistent CASMS_QA_APK_OUT path outside the build stage.');
  }
  if (isPathInsideOrEqual(stageDir, outputPath)) {
    throw new Error('CASMS_QA_APK_OUT must point outside the temporary build stage when CASMS_QA_CLEAN_STAGE=1.');
  }
}

/**
 * MOB09.2-R04: Copies APK to persistent external output path, creates parent directory,
 * verifies exact size and SHA-256 match, and ONLY then cleans stage if requested.
 */
export async function finalizeQaApkArtifact({ sourceApkPath, stageDir, outputPath, cleanStage }) {
  if (!existsSync(sourceApkPath)) {
    throw new Error(`Expected built APK not found: ${sourceApkPath}`);
  }
  const effectiveOut = outputPath && outputPath.trim() ? resolve(outputPath.trim()) : resolve(sourceApkPath);
  assertSafeStageCleanup({ stageDir, outputPath: outputPath?.trim() ?? '', cleanStage });

  const sourceSize = statSync(sourceApkPath).size;
  const sourceSha256 = await sha256File(sourceApkPath);

  if (effectiveOut !== resolve(sourceApkPath)) {
    mkdirSync(dirname(effectiveOut), { recursive: true });
    cpSync(sourceApkPath, effectiveOut);
    const copiedSize = statSync(effectiveOut).size;
    const copiedSha256 = await sha256File(effectiveOut);
    if (copiedSize !== sourceSize || copiedSha256 !== sourceSha256) {
      throw new Error(`Copied APK verification failed (size or SHA-256 mismatch) at ${effectiveOut}. Stage retained: ${stageDir}`);
    }
  }

  if (cleanStage) {
    const nmJunction = join(stageDir, 'node_modules');
    if (existsSync(nmJunction)) {
      const st = lstatSync(nmJunction);
      if (st.isSymbolicLink()) unlinkSync(nmJunction);
    }
    rmSync(stageDir, { recursive: true, force: true });
  }

  return { apkPath: effectiveOut, bytes: sourceSize, sha256: sourceSha256, stageCleaned: Boolean(cleanStage) };
}

/**
 * MOB09.2-R05: Mandatory post-build signature verification via apksigner.
 * Fails closed on verification failure or signer SHA-256 mismatch (blocks debug/replacement keys).
 */
export function verifyApkSignature({
  apksignerPath,
  apkPath,
  expectedCertSha256 = AUTHORIZED_QA_CERT_SHA256,
  runner = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true }),
}) {
  const expected = expectedCertSha256.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error('Expected QA certificate SHA-256 must be a 64-character hex digest.');
  }
  const cmd = process.platform === 'win32' && apksignerPath.toLowerCase().endsWith('.bat')
    ? 'cmd.exe'
    : apksignerPath;
  const args = cmd === 'cmd.exe'
    ? ['/d', '/c', apksignerPath, 'verify', '--verbose', '--print-certs', apkPath]
    : ['verify', '--verbose', '--print-certs', apkPath];
  const res = runner(cmd, args);
  const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
  if (res.error || res.status !== 0 || !/\bVerifies\b/.test(output)) {
    throw new Error(`APK signature verification failed (exit ${res.status ?? 'null'}).`);
  }
  const digestMatch = output.match(/certificate SHA-256 digest:\s*([0-9a-fA-F]{64})/i);
  if (!digestMatch) {
    throw new Error('APK signature verification succeeded without reporting signer certificate SHA-256 digest.');
  }
  const actual = digestMatch[1].toLowerCase();
  if (actual !== expected) {
    throw new Error(`Unexpected APK signing certificate SHA-256 (${actual}); expected authorized QA certificate (${expected}).`);
  }
  return { verified: true, certSha256: actual };
}

export function validateQaBuildEnv(env = process.env) {
  const apiUrl = (env.EXPO_PUBLIC_API_URL ?? '').trim();
  if (!apiUrl || !/^https:\/\/[^/\s]+/i.test(apiUrl)) {
    throw new Error('EXPO_PUBLIC_API_URL must be an explicit HTTPS origin (e.g. https://fcraft.io.vn/api).');
  }
  const keystorePath = (env.CASMS_QA_KEYSTORE_PATH ?? '').trim();
  const keystorePass = env.CASMS_QA_KEYSTORE_PASS ?? '';
  const keyAlias = (env.CASMS_QA_KEY_ALIAS ?? '').trim();
  const keyPass = env.CASMS_QA_KEY_PASS ?? '';
  if (!keystorePath || !existsSync(keystorePath)) {
    throw new Error(
      'CASMS_QA_KEYSTORE_PATH must point to the existing authorized QA signing keystore. '
      + 'This script never generates a replacement signing key automatically.',
    );
  }
  if (!keystorePass || !keyAlias || !keyPass) {
    throw new Error('Set CASMS_QA_KEYSTORE_PASS, CASMS_QA_KEY_ALIAS, and CASMS_QA_KEY_PASS in shell environment.');
  }
  if (/[\r\n'"]/.test(keyAlias)) {
    throw new Error('CASMS_QA_KEY_ALIAS contains unsupported quote or newline characters.');
  }
  const architectures = (env.CASMS_ANDROID_ARCHS ?? 'arm64-v8a,x86_64').trim();
  if (!/^[a-z0-9_-]+(?:,[a-z0-9_-]+)*$/i.test(architectures)) {
    throw new Error('CASMS_ANDROID_ARCHS must be a comma-separated ABI list (e.g. arm64-v8a,x86_64).');
  }
  const expectedCertSha256 = (env.CASMS_QA_EXPECTED_CERT_SHA256 ?? AUTHORIZED_QA_CERT_SHA256).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expectedCertSha256)) {
    throw new Error('CASMS_QA_EXPECTED_CERT_SHA256 must be a 64-character hex digest.');
  }
  return { apiUrl, keystorePath: resolve(keystorePath), keystorePass, keyAlias, keyPass, architectures, expectedCertSha256 };
}

export function buildWindowsCmakeShorteningGradleSnippet(cmakeStageRoot) {
  const safeStage = escapeGroovyDoubleQuoted(cmakeStageRoot);
  return [
    '',
    '// MOB09-F10: Automated Windows MAX_PATH mitigation (isolated build stage only)',
    'subprojects { subproject ->',
    '  subproject.plugins.withId("com.android.library") {',
    '    subproject.android {',
    '      externalNativeBuild {',
    '        cmake {',
    `          buildStagingDirectory = file("${safeStage}/\${subproject.name}")`,
    '        }',
    '      }',
    '    }',
    '  }',
    '}',
    '',
  ].join('\n');
}

export function buildAppGradleReleasePatch({
  keystorePath,
  keyAlias,
  cmakeAppStageDir,
  shortNodeModulesPath,
  realNodeModulesPath,
}) {
  const safeKs = escapeGroovySingleQuoted(keystorePath);
  const safeAlias = escapeGroovySingleQuoted(keyAlias);
  const safeAppStage = escapeGroovyDoubleQuoted(cmakeAppStageDir);
  const safeShortNm = escapeGroovyDoubleQuoted(shortNodeModulesPath);
  const safeRealNm = escapeGroovyDoubleQuoted(realNodeModulesPath);

  return {
    signingBlock: `        release {
            storeFile file('${safeKs}')
            storePassword System.getenv('CASMS_QA_KEYSTORE_PASS') ?: ''
            keyAlias System.getenv('CASMS_QA_KEY_ALIAS') ?: '${safeAlias}'
            keyPassword System.getenv('CASMS_QA_KEY_PASS') ?: ''
        }`,
    cmakeBlock: `    externalNativeBuild {
        cmake {
            buildStagingDirectory = file("${safeAppStage}")
        }
    }`,
    autolinkTaskBlock: `
tasks.matching { it.name == "generateAutolinkingNewArchitectureFiles" }.configureEach {
    doLast {
        def f = file("$buildDir/generated/autolinking/src/main/jni/Android-autolinking.cmake")
        if (f.exists()) {
            def txt = f.getText("UTF-8")
            txt = txt.replace("${safeRealNm}/", "${safeShortNm}/")
            txt = txt.replace("rngesturehandler_codegen_autolinked_build", "g")
            txt = txt.replace("rnreanimated_autolinked_build", "r")
            txt = txt.replace("safeareacontext_autolinked_build", "s")
            txt = txt.replace("rnscreens_autolinked_build", "c")
            txt = txt.replace("rnsvg_autolinked_build", "v")
            f.setText(txt, "UTF-8")
        }
    }
}
`,
  };
}

/**
 * MOB-11.1 F02: Brace-balanced Groovy block locator that skips comments and string literals
 * so signingConfigs.release and buildTypes.release are patched unambiguously without
 * ever mutating buildTypes.debug.
 */
function maskGroovyCommentsAndStrings(source) {
  const chars = [...source];
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      else chars[i] = ' ';
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        chars[i] = ' ';
        chars[i + 1] = ' ';
        inBlockComment = false;
        i += 1;
      } else if (ch !== '\n') {
        chars[i] = ' ';
      }
      continue;
    }
    if (inSingle) {
      if (ch === '\\' && i + 1 < chars.length) { chars[i] = ' '; chars[i + 1] = ' '; i += 1; continue; }
      if (ch === "'") inSingle = false;
      chars[i] = ' ';
      continue;
    }
    if (inDouble) {
      if (ch === '\\' && i + 1 < chars.length) { chars[i] = ' '; chars[i + 1] = ' '; i += 1; continue; }
      if (ch === '"') inDouble = false;
      chars[i] = ' ';
      continue;
    }
    if (ch === '/' && next === '/') { chars[i] = ' '; chars[i + 1] = ' '; inLineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { chars[i] = ' '; chars[i + 1] = ' '; inBlockComment = true; i += 1; continue; }
    if (ch === "'") { chars[i] = ' '; inSingle = true; continue; }
    if (ch === '"') { chars[i] = ' '; inDouble = true; continue; }
  }
  return chars.join('');
}

function findNamedGradleBlock(source, blockName, fromIndex = 0) {
  const masked = maskGroovyCommentsAndStrings(source);
  const re = new RegExp(`\\b${blockName}\\s*\\{`, 'g');
  re.lastIndex = fromIndex;
  const match = re.exec(masked);
  if (!match) return null;
  const openBrace = masked.indexOf('{', match.index);
  let depth = 0;
  for (let i = openBrace; i < masked.length; i += 1) {
    if (masked[i] === '{') depth += 1;
    else if (masked[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return { start: match.index, openBrace, closeBrace: i };
      }
    }
  }
  throw new Error(`Unclosed Groovy block '${blockName}' in android/app/build.gradle.`);
}

export function patchAppGradleForQaRelease(appGradleContent, patch, isWindows) {
  // 1. Inject release signingConfig inside `signingConfigs { ... }` without touching `debug { ... }`.
  const signingConfigsBlock = findNamedGradleBlock(appGradleContent, 'signingConfigs');
  if (!signingConfigsBlock) {
    throw new Error('Failed to locate signingConfigs block in android/app/build.gradle.');
  }
  const signingConfigsInner = appGradleContent.slice(signingConfigsBlock.openBrace + 1, signingConfigsBlock.closeBrace);
  if (!findNamedGradleBlock(signingConfigsInner, 'debug')) {
    throw new Error('Failed to locate signingConfigs.debug block in android/app/build.gradle.');
  }
  const withSigningConfig =
    appGradleContent.slice(0, signingConfigsBlock.closeBrace)
    + `${patch.signingBlock}\n    `
    + appGradleContent.slice(signingConfigsBlock.closeBrace);

  // 2. Locate `buildTypes { ... }` and patch ONLY `buildTypes.release.signingConfig`.
  const buildTypesBlock = findNamedGradleBlock(withSigningConfig, 'buildTypes');
  if (!buildTypesBlock) {
    throw new Error('Failed to locate buildTypes block in android/app/build.gradle.');
  }
  const buildTypesSlice = withSigningConfig.slice(buildTypesBlock.openBrace + 1, buildTypesBlock.closeBrace);
  const debugBuildType = findNamedGradleBlock(buildTypesSlice, 'debug');
  const releaseBuildType = findNamedGradleBlock(buildTypesSlice, 'release');
  if (!debugBuildType || !releaseBuildType) {
    throw new Error('Failed to locate buildTypes.debug or buildTypes.release block in android/app/build.gradle.');
  }

  const releaseAbsStart = buildTypesBlock.openBrace + 1 + releaseBuildType.start;
  const releaseAbsEnd = buildTypesBlock.openBrace + 1 + releaseBuildType.closeBrace + 1;
  const releaseContent = withSigningConfig.slice(releaseAbsStart, releaseAbsEnd);
  const updatedReleaseContent = releaseContent.replace(
    /signingConfig\s+signingConfigs\.debug\b/,
    'signingConfig signingConfigs.release',
  );
  if (updatedReleaseContent === releaseContent) {
    throw new Error('Failed to switch buildTypes.release signingConfig from signingConfigs.debug to signingConfigs.release.');
  }
  const withReleaseSigning =
    withSigningConfig.slice(0, releaseAbsStart)
    + updatedReleaseContent
    + withSigningConfig.slice(releaseAbsEnd);

  // 3. Fail-closed post-conditions: debug untouched, release uses signingConfigs.release.
  const verifyBuildTypes = findNamedGradleBlock(withReleaseSigning, 'buildTypes');
  const verifyBtSlice = withReleaseSigning.slice(verifyBuildTypes.openBrace + 1, verifyBuildTypes.closeBrace);
  const verifyDebug = findNamedGradleBlock(verifyBtSlice, 'debug');
  const verifyRelease = findNamedGradleBlock(verifyBtSlice, 'release');
  const debugAfter = verifyBtSlice.slice(verifyDebug.start, verifyDebug.closeBrace + 1);
  const releaseAfter = verifyBtSlice.slice(verifyRelease.start, verifyRelease.closeBrace + 1);
  if (!/signingConfig\s+signingConfigs\.debug\b/.test(debugAfter)) {
    throw new Error('Post-condition failed: buildTypes.debug signingConfig was unexpectedly altered.');
  }
  if (!/signingConfig\s+signingConfigs\.release\b/.test(releaseAfter) || /signingConfig\s+signingConfigs\.debug\b/.test(releaseAfter)) {
    throw new Error('Post-condition failed: buildTypes.release does not exclusively use signingConfigs.release.');
  }

  if (!isWindows) return withReleaseSigning;
  const withCmake = withReleaseSigning.replace(
    /namespace 'com\.casms\.mobile'/,
    `namespace 'com.casms.mobile'\n${patch.cmakeBlock}`,
  );
  if (withCmake === withReleaseSigning) {
    throw new Error('Failed to inject Windows CMake buildStagingDirectory into android/app/build.gradle.');
  }
  return withCmake + patch.autolinkTaskBlock;
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  const tools = checkedToolchain();
  const required = requiredAndroidPackages();
  const apksignerPath = join(tools.sdk, 'build-tools', required.buildTools, process.platform === 'win32' ? 'apksigner.bat' : 'apksigner');
  for (const [label, p] of [
    ['Build Tools', join(tools.sdk, 'build-tools', required.buildTools)],
    ['apksigner', apksignerPath],
    ['NDK', join(tools.sdk, 'ndk', required.ndk)],
    ['CMake 3.22.1', join(tools.sdk, 'cmake', '3.22.1', 'bin', process.platform === 'win32' ? 'cmake.exe' : 'cmake')],
  ]) {
    if (!existsSync(p)) throw new Error(`${label} missing: ${p}`);
  }
  const qa = validateQaBuildEnv(process.env);
  const stageBase = resolve(process.env.CASMS_NATIVE_STAGE_ROOT || join(tmpdir(), 'casms-qa'));
  const cleanStage = process.env.CASMS_QA_CLEAN_STAGE === '1';
  assertSafeStageCleanup({ stageDir: stageBase, outputPath: process.env.CASMS_QA_APK_OUT ?? '', cleanStage });

  if (checkOnly) {
    console.log(JSON.stringify({
      status: 'QA_BUILD_PREFLIGHT_OK',
      apiUrl: qa.apiUrl,
      architectures: qa.architectures,
      keystoreConfigured: true,
      expectedCertSha256: qa.expectedCertSha256,
      required,
    }, null, 2));
    return;
  }

  if (process.platform === 'win32' && /[^\x00-\x7f]/.test(stageBase)) {
    throw new Error('Set CASMS_NATIVE_STAGE_ROOT to an ASCII directory on Windows.');
  }
  const runTag = `qa-${Date.now()}`;
  const stage = join(stageBase, runTag);
  const cmakeStageRoot = join(stageBase, 'c');
  const gradleCacheReal = resolve(process.env.CASMS_GRADLE_USER_HOME || join(appRoot, '.native-build', 'gradle-cache'));
  mkdirSync(stage, { recursive: true });
  mkdirSync(cmakeStageRoot, { recursive: true });
  mkdirSync(gradleCacheReal, { recursive: true });

  const shortGradle = process.platform === 'win32' ? join(stageBase, 'g') : gradleCacheReal;
  const shortNm = process.platform === 'win32' ? join(stageBase, 'n') : join(appRoot, 'node_modules');
  if (process.platform === 'win32') {
    recreateWindowsJunction(gradleCacheReal, shortGradle);
    recreateWindowsJunction(join(appRoot, 'node_modules'), shortNm);
  }

  for (const name of ['package.json', 'package-lock.json', 'app.json', 'src', 'assets', 'plugins', 'tsconfig.json', 'babel.config.js', 'metro.config.js']) {
    if (existsSync(join(appRoot, name))) cpSync(join(appRoot, name), join(stage, name), { recursive: true });
  }
  symlinkSync(join(appRoot, 'node_modules'), join(stage, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');

  const env = {
    ...tools.env,
    EXPO_PUBLIC_API_URL: qa.apiUrl,
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
    CI: '1',
    CASMS_EXPO_WINDOWS_GLOB_COMPAT: '1',
    GRADLE_USER_HOME: shortGradle,
    CASMS_QA_KEYSTORE_PASS: qa.keystorePass,
    CASMS_QA_KEY_ALIAS: qa.keyAlias,
    CASMS_QA_KEY_PASS: qa.keyPass,
  };

  function run(cmd, args, opts = {}) {
    const res = spawnSync(cmd, args, { cwd: stage, env, stdio: 'inherit', windowsHide: true, ...opts });
    if (res.error || res.status !== 0) {
      throw new Error(`QA build step failed (exit ${res.status ?? 'null'}): ${res.error?.message ?? cmd}. Stage retained: ${stage}`);
    }
  }

  run(process.execPath, ['--require', join(appRoot, 'scripts', 'windows-expo-glob.cjs'), expoCli(), 'prebuild', '--platform', 'android', '--no-install']);

  const rootGradlePath = join(stage, 'android', 'build.gradle');
  if (process.platform === 'win32') {
    const rootGradle = readFileSync(rootGradlePath, 'utf8');
    writeFileSync(rootGradlePath, rootGradle + buildWindowsCmakeShorteningGradleSnippet(cmakeStageRoot));
  }

  const appGradlePath = join(stage, 'android', 'app', 'build.gradle');
  const appGradle = readFileSync(appGradlePath, 'utf8');
  const patch = buildAppGradleReleasePatch({
    keystorePath: qa.keystorePath,
    keyAlias: qa.keyAlias,
    cmakeAppStageDir: join(cmakeStageRoot, 'a'),
    shortNodeModulesPath: shortNm,
    realNodeModulesPath: join(appRoot, 'node_modules'),
  });
  writeFileSync(appGradlePath, patchAppGradleForQaRelease(appGradle, patch, process.platform === 'win32'));

  const gradleArgs = [
    'assembleRelease',
    `-PreactNativeArchitectures=${qa.architectures}`,
    '-Pandroid.builder.sdkDownload=false',
    '-Porg.gradle.java.installations.auto-download=false',
    ...(process.platform === 'win32' ? ['-Pkotlin.compiler.execution.strategy=in-process'] : []),
    '--max-workers=2',
    '--no-daemon',
  ];
  run(
    process.platform === 'win32' ? 'cmd.exe' : 'sh',
    process.platform === 'win32' ? ['/d', '/c', 'gradlew.bat', ...gradleArgs] : ['gradlew', ...gradleArgs],
    { cwd: join(stage, 'android') },
  );

  const apk = join(stage, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  // MOB09.2-R05: Mandatory post-build signature & certificate fingerprint verification BEFORE reporting success or cleaning stage.
  const sig = verifyApkSignature({
    apksignerPath,
    apkPath: apk,
    expectedCertSha256: qa.expectedCertSha256,
  });

  // MOB09.2-R04: Copy + size/SHA-256 verification BEFORE any stage cleanup.
  const finalized = await finalizeQaApkArtifact({
    sourceApkPath: apk,
    stageDir: stage,
    outputPath: process.env.CASMS_QA_APK_OUT ?? '',
    cleanStage,
  });

  console.log(JSON.stringify({
    status: 'QA_APK_BUILD_PASSED',
    apk: finalized.apkPath,
    bytes: finalized.bytes,
    sha256: finalized.sha256,
    certSha256: sig.certSha256,
    stageCleaned: finalized.stageCleaned,
    architectures: qa.architectures,
    apiUrl: qa.apiUrl,
  }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
