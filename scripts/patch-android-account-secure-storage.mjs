import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const javaRoot = path.join(projectRoot, 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'java');
const expectedPackage = 'site.anzz.gptimageplayground';
const marker = 'initAccountSecureStorage';

function findMainActivities(directory) {
    if (!fs.existsSync(directory)) return [];
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) return findMainActivities(target);
        return entry.isFile() && entry.name === 'MainActivity.kt' ? [target] : [];
    });
}

const activityFiles = findMainActivities(javaRoot);
if (activityFiles.length === 0) {
    console.warn(`Android project has not been initialized; skipped account secure-storage patch: ${javaRoot}`);
    process.exit(0);
}
if (activityFiles.length !== 1) {
    throw new Error(`Expected one Android MainActivity.kt, found ${activityFiles.length}.`);
}

const activityPath = activityFiles[0];
let source = fs.readFileSync(activityPath, 'utf8');
const packageName = source.match(/^package\s+([\w.]+)\s*$/mu)?.[1];
if (packageName !== expectedPackage) {
    throw new Error(
        `Android package ${packageName || '(missing)'} does not match the secure-storage JNI binding ${expectedPackage}.`
    );
}
if (source.includes(marker)) {
    console.log(`Android account secure-storage patch is already present in ${path.relative(projectRoot, activityPath)}.`);
    process.exit(0);
}

const imports = ['import android.content.Context', 'import android.os.Bundle'];
const missingImports = imports.filter((statement) => !source.includes(statement));
if (missingImports.length > 0) {
    source = source.replace(/^(package\s+[\w.]+\s*)$/mu, `$1\n\n${missingImports.join('\n')}`);
}

const bodylessClass = /class\s+MainActivity\s*:\s*TauriActivity\(\)\s*$/mu;
if (bodylessClass.test(source)) {
    source = source.replace(
        bodylessClass,
        `class MainActivity : TauriActivity() {\n  private external fun ${marker}(context: Context)\n\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(savedInstanceState)\n    ${marker}(applicationContext)\n  }\n}`
    );
} else {
    const classOpening = /class\s+MainActivity\s*:\s*TauriActivity\(\)\s*\{/u;
    if (!classOpening.test(source)) {
        throw new Error('Unsupported Android MainActivity.kt shape; secure storage was not patched.');
    }
    source = source.replace(classOpening, (value) => `${value}\n  private external fun ${marker}(context: Context)`);

    const onCreate = /override\s+fun\s+onCreate\([^)]*\)\s*\{[\s\S]*?super\.onCreate\([^)]*\)/u;
    if (onCreate.test(source)) {
        source = source.replace(onCreate, (value) => `${value}\n    ${marker}(applicationContext)`);
    } else {
        source = source.replace(
            /\n\}\s*$/u,
            `\n\n  override fun onCreate(savedInstanceState: Bundle?) {\n    super.onCreate(savedInstanceState)\n    ${marker}(applicationContext)\n  }\n}\n`
        );
    }
}

fs.writeFileSync(activityPath, source);
console.log(`Patched Android account secure storage in ${path.relative(projectRoot, activityPath)}.`);
