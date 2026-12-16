import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ROOT_DIR = process.cwd();
const DOMAIN_DIR = path.resolve(ROOT_DIR, 'src', 'domain');

const FORBIDDEN_PACKAGES = ['react', 'react-dom', 'three', '@react-three/'];

const SOURCE_EXTENSIONS = new Set(['.ts', '.js', '.mts', '.mjs', '.cts', '.cjs']);
const FORBIDDEN_JSX_EXTENSIONS = new Set(['.tsx', '.jsx']);

/**
 * Recursively collect all file paths under a directory.
 */
function walkDir(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkDir(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Strip single-line (//) and block (/* ... *\/) comments while preserving newlines
 * so line numbers remain accurate. String literals are preserved so comment-like
 * tokens inside strings are not stripped.
 */
function stripCommentsPreserveLines(source) {
  let out = '';
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    // String literals: ', ", `
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      out += ch;
      i += 1;
      while (i < len) {
        const c = source[i];
        out += c;
        if (c === '\\' && i + 1 < len) {
          out += source[i + 1];
          i += 2;
          continue;
        }
        i += 1;
        if (c === quote) {
          break;
        }
      }
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < len && source[i] !== '\n') {
        i += 1;
      }
      continue;
    }

    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') {
          out += '\n';
        }
        i += 1;
      }
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

/**
 * Convert a character offset in text to a 1-based line number.
 */
function getLineNumber(text, offset) {
  let line = 1;
  for (let i = 0; i < offset; i += 1) {
    if (text[i] === '\n') {
      line += 1;
    }
  }
  return line;
}

/**
 * Extract all module specifiers from static imports/exports, dynamic import(), and require().
 */
function extractModuleSpecifiers(code) {
  const matches = [];
  const patterns = [
    // import ... from 'specifier' / export ... from 'specifier' (including import type / export type / multiline)
    /\b(?:import|export)\s+(?:type\s+)?[\s\S]*?\bfrom\s*(['"])([^'"\n]+)\1/g,
    // Side-effect import: import 'specifier'
    /\bimport\s*(['"])([^'"\n]+)\1/g,
    // Dynamic import: import('specifier')
    /\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
    // CommonJS require: require('specifier')
    /\brequire\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  ];

  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(code)) !== null) {
      matches.push({
        specifier: match[2],
        line: getLineNumber(code, match.index),
      });
    }
  }

  return matches;
}

/**
 * Validate a module specifier for a file inside src/domain/.
 */
function validateSpecifier(filePath, specifier) {
  const isTestFile = filePath.endsWith('.test.ts');

  for (const pkg of FORBIDDEN_PACKAGES) {
    if (pkg.endsWith('/')) {
      if (specifier.startsWith(pkg)) {
        return `forbidden package "${specifier}"`;
      }
    } else if (specifier === pkg || specifier.startsWith(`${pkg}/`)) {
      return `forbidden package "${specifier}"`;
    }
  }

  if (specifier.startsWith('@/')) {
    return `path alias "${specifier}" escapes src/domain/`;
  }

  if (specifier.startsWith('.')) {
    const resolved = path.resolve(path.dirname(filePath), specifier);
    const relToDomain = path.relative(DOMAIN_DIR, resolved);
    if (relToDomain.startsWith('..') || path.isAbsolute(relToDomain)) {
      return `relative import "${specifier}" escapes src/domain/`;
    }
    return null;
  }

  // Allow vitest in *.test.ts files only
  if (isTestFile && (specifier === 'vitest' || specifier.startsWith('vitest/'))) {
    return null;
  }

  return `disallowed external import "${specifier}" in pure domain module`;
}

function main() {
  if (!fs.existsSync(DOMAIN_DIR)) {
    console.error(`Domain directory not found: ${DOMAIN_DIR}`);
    process.exit(1);
  }

  const files = walkDir(DOMAIN_DIR);
  const violations = [];

  for (const filePath of files) {
    const relPath = path.relative(ROOT_DIR, filePath);
    const ext = path.extname(filePath);

    if (FORBIDDEN_JSX_EXTENSIONS.has(ext)) {
      violations.push(`${relPath}:1: JSX/TSX files are forbidden in src/domain/`);
      continue;
    }

    if (!SOURCE_EXTENSIONS.has(ext)) {
      continue;
    }

    const raw = fs.readFileSync(filePath, 'utf8');
    const stripped = stripCommentsPreserveLines(raw);
    const specifiers = extractModuleSpecifiers(stripped);

    for (const { specifier, line } of specifiers) {
      const error = validateSpecifier(filePath, specifier);
      if (error) {
        violations.push(`${relPath}:${line}: ${error}`);
      }
    }
  }

  if (violations.length > 0) {
    console.error('Domain boundary check failed:');
    for (const v of violations) {
      console.error(`  - ${v}`);
    }
    process.exit(1);
  }

  console.log(`Domain boundary check passed (${files.length} files verified in src/domain/).`);
}

main();
