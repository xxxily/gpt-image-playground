import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_APP_LANGUAGES } from './language';
import { APP_MESSAGES } from './messages';

const PROJECT_ROOT = process.cwd();
const CJK_PATTERN = /[\u4e00-\u9fff]/u;
const IGNORED_TEXT_PATTERN = /^(?:[\s:：,，.。;；!！?？/|()（）[\]{}·•+\-*#]+|[0-9]+|[A-Z0-9_./:-]+)$/u;
const VISIBLE_ATTRIBUTE_NAMES = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label', 'description']);
const PHASE4B_REFERENCE_PATTERN = /\bphase4b\./u;

function getJsxAttributeName(name: ts.JsxAttributeName): string | null {
    return ts.isIdentifier(name) ? name.text : null;
}

function walkUiFiles(relativeRoot: string, extensions: readonly string[], out: string[] = []): string[] {
    const absRoot = path.join(PROJECT_ROOT, relativeRoot);
    if (!existsSync(absRoot)) return out;

    for (const entry of readdirSync(absRoot, { withFileTypes: true })) {
        const relPath = path.posix.join(relativeRoot, entry.name);
        if (entry.isDirectory()) {
            if (relPath === 'src/app/api') continue;
            walkUiFiles(relPath, extensions, out);
        } else if (
            extensions.some((ext) => entry.name.endsWith(ext)) &&
            !entry.name.endsWith('.test.ts') &&
            !entry.name.endsWith('.test.tsx') &&
            !entry.name.endsWith('.spec.ts') &&
            !entry.name.endsWith('.spec.tsx')
        ) {
            out.push(relPath);
        }
    }

    return out;
}

function listAuditedUiFiles(): string[] {
    return [
        ...walkUiFiles('src/app', ['.tsx']),
        ...walkUiFiles('src/components', ['.tsx']),
        ...walkUiFiles('src/features', ['.tsx', '.ts'])
    ].sort();
}

function listPhase4bCheckedFiles(): string[] {
    return [
        ...walkUiFiles('src/app', ['.ts', '.tsx']),
        ...walkUiFiles('src/components', ['.ts', '.tsx']),
        ...walkUiFiles('src/features', ['.ts', '.tsx'])
    ].sort();
}

function hasI18nSkipAttribute(attributes: ts.JsxAttributes | undefined): boolean {
    return Boolean(
        attributes?.properties.some(
            (property) => ts.isJsxAttribute(property) && getJsxAttributeName(property.name) === 'data-i18n-skip'
        )
    );
}

function isInsideI18nSkippedElement(node: ts.Node): boolean {
    let current: ts.Node | undefined = node.parent;
    while (current) {
        if (ts.isJsxElement(current) && hasI18nSkipAttribute(current.openingElement.attributes)) return true;
        if (ts.isJsxSelfClosingElement(current) && hasI18nSkipAttribute(current.attributes)) return true;
        current = current.parent;
    }
    return false;
}

function normalizeCandidate(text: string): string | null {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized || IGNORED_TEXT_PATTERN.test(normalized)) return null;
    return CJK_PATTERN.test(normalized) ? normalized : null;
}

function collectHardCodedJsxCopy(file: string): string[] {
    const absolutePath = path.join(PROJECT_ROOT, file);
    if (!existsSync(absolutePath)) return [];

    const source = readFileSync(absolutePath, 'utf8');
    const scriptKind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, scriptKind);
    const findings: string[] = [];

    const visit = (node: ts.Node) => {
        let kind: string | null = null;
        let text: string | null = null;

        if (ts.isJsxText(node) && !isInsideI18nSkippedElement(node)) {
            kind = 'text';
            text = normalizeCandidate(node.getText(sourceFile));
        } else if (
            ts.isJsxExpression(node) &&
            node.expression &&
            ts.isStringLiteral(node.expression) &&
            !isInsideI18nSkippedElement(node)
        ) {
            kind = 'expression';
            text = normalizeCandidate(node.expression.text);
        } else if (
            ts.isJsxAttribute(node) &&
            VISIBLE_ATTRIBUTE_NAMES.has(getJsxAttributeName(node.name) ?? '') &&
            node.initializer &&
            !isInsideI18nSkippedElement(node)
        ) {
            kind = `attribute:${getJsxAttributeName(node.name) ?? 'unknown'}`;
            if (ts.isStringLiteral(node.initializer)) {
                text = normalizeCandidate(node.initializer.text);
            } else if (
                ts.isJsxExpression(node.initializer) &&
                node.initializer.expression &&
                ts.isStringLiteral(node.initializer.expression)
            ) {
                text = normalizeCandidate(node.initializer.expression.text);
            }
        } else if (ts.isStringLiteral(node) && !isInsideI18nSkippedElement(node)) {
            kind = 'string';
            text = normalizeCandidate(node.text);
        } else if (ts.isNoSubstitutionTemplateLiteral(node) && !isInsideI18nSkippedElement(node)) {
            kind = 'template';
            text = normalizeCandidate(node.text);
        } else if (ts.isTemplateExpression(node) && !isInsideI18nSkippedElement(node)) {
            kind = 'template';
            text = normalizeCandidate(node.getText(sourceFile));
        }

        if (kind && text) {
            const position = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
            findings.push(`${file}:${position.line + 1}:${kind}: ${text}`);
        }

        ts.forEachChild(node, visit);
    };

    visit(sourceFile);
    return findings;
}

describe('i18n static audit', () => {
    it('does not ship the legacy DOM text bridge', () => {
        expect(existsSync(path.join(PROJECT_ROOT, 'src/components/i18n-text-bridge.tsx'))).toBe(false);
    });

    it('keeps audited UI files across app, components, and features out of hard-coded Chinese text', () => {
        const files = listAuditedUiFiles();
        expect(files.some((file) => file.startsWith('src/features/'))).toBe(true);
        const findings = files.flatMap(collectHardCodedJsxCopy);
        expect(findings).toEqual([]);
    });

    it('forbids legacy phase4b.* prefix keys in message dictionaries', () => {
        for (const language of SUPPORTED_APP_LANGUAGES) {
            const phase4bKeys = Object.keys(APP_MESSAGES[language]).filter((key) => key.startsWith('phase4b.'));
            expect(phase4bKeys).toEqual([]);
        }
    });

    it('forbids legacy phase4b.* references in UI source files', () => {
        const offendingFiles = listPhase4bCheckedFiles().filter((file) =>
            PHASE4B_REFERENCE_PATTERN.test(readFileSync(path.join(PROJECT_ROOT, file), 'utf8'))
        );
        expect(offendingFiles).toEqual([]);
    });
});
