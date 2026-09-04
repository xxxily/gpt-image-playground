import { parse } from '@babel/parser';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PROJECT_ROOT = process.cwd();
const CJK_PATTERN = /[\u4e00-\u9fff]/u;
const IGNORED_TEXT_PATTERN = /^(?:[\s:：,，.。;；!！?？/|()（）[\]{}·•+\-*#]+|[0-9]+|[A-Z0-9_./:-]+)$/u;
const VISIBLE_ATTRIBUTE_NAMES = new Set(['aria-label', 'title', 'placeholder', 'alt', 'label', 'description']);

type BabelNode = {
    type: string;
    start?: number | null;
    end?: number | null;
    [key: string]: unknown;
};

function getJsxAttributeName(name: BabelNode | undefined): string | null {
    return name?.type === 'JSXIdentifier' ? (name.name as string) : null;
}

function listTrackedTsxFiles(): string[] {
    return execFileSync('git', ['ls-files', 'src/**/*.tsx'], {
        cwd: PROJECT_ROOT,
        encoding: 'utf8'
    })
        .split('\n')
        .filter(Boolean)
        .filter((file) => file.startsWith('src/app/') || file.startsWith('src/components/'))
        .filter((file) => !file.startsWith('src/app/api/') && !file.endsWith('.test.tsx'));
}

function hasI18nSkipAttribute(attributes: unknown): boolean {
    if (!Array.isArray(attributes)) return false;
    return attributes.some(
        (property) =>
            (property as BabelNode).type === 'JSXAttribute' &&
            getJsxAttributeName((property as BabelNode).name as BabelNode) === 'data-i18n-skip'
    );
}

function normalizeCandidate(text: string): string | null {
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized || IGNORED_TEXT_PATTERN.test(normalized)) return null;
    return CJK_PATTERN.test(normalized) ? normalized : null;
}

function computeLineOffsets(source: string): number[] {
    const offsets = [0];
    for (let i = 0; i < source.length; i += 1) {
        if (source.charCodeAt(i) === 10) offsets.push(i + 1);
    }
    return offsets;
}

function getLineNumber(position: number, lineOffsets: number[]): number {
    let low = 0;
    let high = lineOffsets.length - 1;
    while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (lineOffsets[mid] <= position) low = mid;
        else high = mid - 1;
    }
    return low + 1;
}

function walkNode(
    node: unknown,
    insideSkip: boolean,
    context: { source: string; lineOffsets: number[]; findings: string[]; file: string }
): void {
    if (Array.isArray(node)) {
        for (const item of node) walkNode(item, insideSkip, context);
        return;
    }
    if (!node || typeof node !== 'object') return;
    const babelNode = node as BabelNode;
    if (typeof babelNode.type !== 'string') return;

    let childSkip = insideSkip;
    let kind: string | null = null;
    let text: string | null = null;

    if (babelNode.type === 'JSXElement' && hasI18nSkipAttribute(babelNode.openingElement)) {
        childSkip = true;
    }

    if (!insideSkip) {
        const nodeStart = babelNode.start;
        const nodeEnd = babelNode.end;

        if (babelNode.type === 'JSXText' && typeof nodeStart === 'number' && typeof nodeEnd === 'number') {
            kind = 'text';
            text = normalizeCandidate(context.source.slice(nodeStart, nodeEnd));
        } else if (
            babelNode.type === 'JSXExpressionContainer' &&
            (babelNode.expression as BabelNode | undefined)?.type === 'StringLiteral'
        ) {
            kind = 'expression';
            text = normalizeCandidate((babelNode.expression as BabelNode).value as string);
        } else if (babelNode.type === 'JSXAttribute') {
            const attrName = getJsxAttributeName(babelNode.name as BabelNode) ?? '';
            if (VISIBLE_ATTRIBUTE_NAMES.has(attrName)) {
                kind = `attribute:${attrName}`;
                const initializer = babelNode.value as BabelNode | undefined;
                if (initializer?.type === 'StringLiteral') {
                    text = normalizeCandidate(initializer.value as string);
                } else if (
                    initializer?.type === 'JSXExpressionContainer' &&
                    (initializer.expression as BabelNode | undefined)?.type === 'StringLiteral'
                ) {
                    text = normalizeCandidate((initializer.expression as BabelNode).value as string);
                }
            }
        } else if (babelNode.type === 'StringLiteral') {
            kind = 'string';
            text = normalizeCandidate(babelNode.value as string);
        } else if (babelNode.type === 'TemplateLiteral') {
            const expressions = babelNode.expressions as unknown[];
            const quasis = babelNode.quasis as BabelNode[];
            kind = 'template';
            if (expressions.length === 0 && quasis.length === 1) {
                const cooked = (quasis[0].value as Record<string, unknown> | undefined)?.cooked;
                text = typeof cooked === 'string' ? normalizeCandidate(cooked) : null;
            } else if (typeof nodeStart === 'number' && typeof nodeEnd === 'number') {
                text = normalizeCandidate(context.source.slice(nodeStart, nodeEnd));
            }
        }
    }

    if (kind && text) {
        const line = getLineNumber(babelNode.start ?? 0, context.lineOffsets);
        context.findings.push(`${context.file}:${line}:${kind}: ${text}`);
    }

    for (const key of Object.keys(babelNode)) {
        if (['type', 'start', 'end', 'loc', 'range', 'leadingComments', 'trailingComments'].includes(key)) continue;
        const value = babelNode[key];
        if (value && typeof value === 'object') walkNode(value, childSkip, context);
    }
}

function collectHardCodedJsxCopy(file: string): string[] {
    const absolutePath = path.join(PROJECT_ROOT, file);
    if (!existsSync(absolutePath)) return [];

    const source = readFileSync(absolutePath, 'utf8');
    const ast = parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] });
    const lineOffsets = computeLineOffsets(source);
    const findings: string[] = [];
    const context = { source, lineOffsets, findings, file };

    walkNode(ast.program, false, context);
    return findings;
}

describe('i18n static audit', () => {
    it('does not ship the legacy DOM text bridge', () => {
        expect(existsSync(path.join(PROJECT_ROOT, 'src/components/i18n-text-bridge.tsx'))).toBe(false);
    });

    it('keeps audited UI files out of hard-coded Chinese text', () => {
        const findings = listTrackedTsxFiles().flatMap(collectHardCodedJsxCopy);
        expect(findings).toEqual([]);
    });
});
