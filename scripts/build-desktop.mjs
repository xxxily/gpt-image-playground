import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, rename, rm, symlink } from 'node:fs/promises';
import path from 'node:path';

const projectRoot = process.cwd();
const stageDir = path.join(projectRoot, '.next-desktop-stage');
const outDir = path.join(projectRoot, 'out');
const outTempDir = path.join(projectRoot, '.next-desktop-out-tmp');

const EXCLUDED_APP_ROUTES = new Set(['api', 'admin', 's', 'user', 'oauth']);
const STAGE_ROOT_FILES = [
    'package.json',
    'next.config.ts',
    'tsconfig.json',
    'postcss.config.mjs',
    'components.json',
    'next-env.d.ts'
];
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;

function shouldCopySrcEntry(sourcePath) {
    const relative = path.relative(path.join(projectRoot, 'src'), sourcePath);
    if (!relative) return true;

    const segments = relative.split(path.sep);
    if (segments[0] === '__tests__') return false;
    if (segments[0] === 'app' && segments.length >= 2 && EXCLUDED_APP_ROUTES.has(segments[1])) {
        return false;
    }

    const basename = segments[segments.length - 1];
    if (TEST_FILE_PATTERN.test(basename)) return false;

    return true;
}

async function linkOrCopyDirectory(targetPath, linkPath) {
    if (!existsSync(targetPath)) return;
    try {
        await symlink(targetPath, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
        await cp(targetPath, linkPath, { recursive: true });
    }
}

async function prepareStageWorkspace() {
    await rm(stageDir, { recursive: true, force: true });
    await rm(outTempDir, { recursive: true, force: true });
    await mkdir(stageDir, { recursive: true });

    await linkOrCopyDirectory(path.join(projectRoot, 'node_modules'), path.join(stageDir, 'node_modules'));
    await linkOrCopyDirectory(path.join(projectRoot, 'public'), path.join(stageDir, 'public'));

    const sharedSourceDir = path.join(projectRoot, 'shared');
    if (existsSync(sharedSourceDir)) {
        await cp(sharedSourceDir, path.join(stageDir, 'shared'), { recursive: true });
    }

    for (const filename of STAGE_ROOT_FILES) {
        const source = path.join(projectRoot, filename);
        if (!existsSync(source)) continue;
        await cp(source, path.join(stageDir, filename));
    }

    await cp(path.join(projectRoot, 'src'), path.join(stageDir, 'src'), {
        recursive: true,
        filter: shouldCopySrcEntry
    });
}

function runDesktopBuildInStage() {
    return new Promise((resolve) => {
        const nextBin = path.join(
            projectRoot,
            'node_modules',
            '.bin',
            process.platform === 'win32' ? 'next.cmd' : 'next'
        );
        const child = spawn(nextBin, ['build'], {
            cwd: stageDir,
            env: {
                ...process.env,
                DESKTOP_BUILD: '1',
                DESKTOP_BUILD_PROJECT_ROOT: projectRoot
            },
            shell: process.platform === 'win32',
            stdio: 'inherit'
        });

        const forwardSignal = (signal) => {
            if (!child.killed) {
                child.kill(signal);
            }
        };

        process.once('SIGINT', forwardSignal);
        process.once('SIGTERM', forwardSignal);

        const cleanupListeners = () => {
            process.off('SIGINT', forwardSignal);
            process.off('SIGTERM', forwardSignal);
        };

        child.on('exit', (code, signal) => {
            cleanupListeners();
            if (signal) {
                resolve(1);
                return;
            }
            resolve(code ?? 1);
        });

        child.on('error', (error) => {
            cleanupListeners();
            console.error('[build:desktop] failed to launch next build:', error);
            resolve(1);
        });
    });
}

async function syncStagedOutputAtomically() {
    const stagedOutDir = path.join(stageDir, 'out');
    if (!existsSync(stagedOutDir)) {
        throw new Error(`[build:desktop] expected static export directory at ${stagedOutDir}, but it was not created.`);
    }

    await rm(outTempDir, { recursive: true, force: true });
    await rename(stagedOutDir, outTempDir);
    await rm(outDir, { recursive: true, force: true });
    await rename(outTempDir, outDir);
}

let exitCode = 1;

try {
    await prepareStageWorkspace();
    exitCode = await runDesktopBuildInStage();
    if (exitCode === 0) {
        await syncStagedOutputAtomically();
    }
} finally {
    await rm(stageDir, { recursive: true, force: true });
    await rm(outTempDir, { recursive: true, force: true });
}

process.exit(exitCode);
