import { buildCompilerPipelineResult } from './pipeline-builder';
import type {
  AstNodeArtifact,
  CompilerDiagnostic,
  CompilerPipelineResult,
  IrInstructionArtifact,
  OptimizationDiffArtifact,
  SourceSpan,
  SymbolArtifact,
  TargetInstructionArtifact,
  TokenArtifact,
} from './types';

const PY_KEYWORDS = new Set([
  'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
  'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally',
  'for', 'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal',
  'not', 'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
]);

function scanPythonFallback(
  source: string
): { tokens: TokenArtifact[]; error: CompilerDiagnostic | null } {
  const tokens: TokenArtifact[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const indentStack: number[] = [0];
  let bracketBalance = 0;

  for (let lnIdx = 0; lnIdx < lines.length; lnIdx++) {
    const lineNum = lnIdx + 1;
    const rawLine = lines[lnIdx];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Track INDENT / DEDENT only at top bracket depth
    if (bracketBalance === 0 && !trimmed.startsWith('#')) {
      const indent = rawLine.length - rawLine.trimStart().length;
      const top = indentStack[indentStack.length - 1];
      if (indent > top) {
        indentStack.push(indent);
        tokens.push({
          index: tokens.length,
          type: 'INDENT',
          value: 'INDENT',
          raw: ' '.repeat(indent - top),
          span: { startLine: lineNum, startCol: 1, endLine: lineNum, endCol: indent + 1 },
        });
      } else if (indent < top) {
        while (indentStack.length > 1 && indentStack[indentStack.length - 1] > indent) {
          indentStack.pop();
          tokens.push({
            index: tokens.length,
            type: 'DEDENT',
            value: 'DEDENT',
            raw: '',
            span: { startLine: lineNum, startCol: 1, endLine: lineNum, endCol: indent + 1 },
          });
        }
      }
    }

    let i = 0;
    while (i < rawLine.length) {
      const ch = rawLine[i];
      if (ch === ' ' || ch === '\t') {
        i++;
        continue;
      }
      const sCol = i + 1;

      if (ch === '#') {
        const comment = rawLine.slice(i);
        tokens.push({
          index: tokens.length,
          type: 'COMMENT',
          value: comment,
          raw: comment,
          span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: rawLine.length + 1 },
        });
        break;
      }

      if (ch === '"' || ch === "'") {
        const quote = ch;
        let j = i + 1;
        let closed = false;
        while (j < rawLine.length) {
          if (rawLine[j] === '\\') {
            j += 2;
            continue;
          }
          if (rawLine[j] === quote) {
            j++;
            closed = true;
            break;
          }
          j++;
        }
        if (!closed) {
          return {
            tokens,
            error: {
              category: 'lexical_error',
              stage: 'lexical_analysis',
              message: 'unterminated string literal',
              beginnerExplanation: `You opened a ${quote} quote on line ${lineNum} without closing it.`,
              span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: rawLine.length + 1 },
              rawDiagnostic: `TokenError: unterminated string literal at line ${lineNum}, col ${sCol}`,
            },
          };
        }
        const strVal = rawLine.slice(i, j);
        tokens.push({
          index: tokens.length,
          type: 'STRING',
          value: strVal,
          raw: strVal,
          span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: j + 1 },
        });
        i = j;
        continue;
      }

      if (/[0-9]/.test(ch)) {
        let j = i;
        while (j < rawLine.length && /[0-9._]/.test(rawLine[j])) j++;
        const num = rawLine.slice(i, j);
        tokens.push({
          index: tokens.length,
          type: 'NUMBER',
          value: num,
          raw: num,
          span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: j + 1 },
        });
        i = j;
        continue;
      }

      if (/[a-zA-Z_]/.test(ch)) {
        let j = i;
        while (j < rawLine.length && /[a-zA-Z0-9_]/.test(rawLine[j])) j++;
        const word = rawLine.slice(i, j);
        const isKw = PY_KEYWORDS.has(word);
        tokens.push({
          index: tokens.length,
          type: isKw ? 'KEYWORD' : 'NAME',
          value: word,
          raw: word,
          isKeyword: isKw,
          span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: j + 1 },
        });
        i = j;
        continue;
      }

      const two = rawLine.slice(i, i + 2);
      if (['==', '!=', '<=', '>=', '//', '**', '+=', '-=', '*=', '/=', '->'].includes(two)) {
        tokens.push({
          index: tokens.length,
          type: 'OP',
          value: two,
          raw: two,
          span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: sCol + 2 },
        });
        i += 2;
        continue;
      }

      if ('([{'.includes(ch)) bracketBalance++;
      else if (')]}'.includes(ch)) bracketBalance = Math.max(0, bracketBalance - 1);

      tokens.push({
        index: tokens.length,
        type: 'OP',
        value: ch,
        raw: ch,
        span: { startLine: lineNum, startCol: sCol, endLine: lineNum, endCol: sCol + 1 },
      });
      i++;
    }
  }

  return { tokens, error: null };
}

export function analyzePythonServerFallback(
  sourceCode: string,
  executionId: string
): CompilerPipelineResult {
  const t0 = performance.now();
  const lex = scanPythonFallback(sourceCode);
  const tLex = Math.round((performance.now() - t0) * 100) / 100;

  if (lex.error) {
    return buildCompilerPipelineResult({
      executionId,
      language: 'python',
      sourceCode,
      compilerVersion: 'Python Static Parser (Serverless Fallback)',
      tokens: lex.tokens,
      ast: null,
      symbols: [],
      ir: [],
      optimizations: [],
      targetCode: [],
      failedStage: 'lexical_analysis',
      diagnostics: [lex.error],
      durationsMs: { lexical_analysis: tLex },
      stageProvenance: { lexical_analysis: 'parser-analyzer' },
    });
  }

  const lines = sourceCode.replace(/\r\n/g, '\n').split('\n');
  const rootChildren: AstNodeArtifact[] = [];
  const symbols: SymbolArtifact[] = [];
  const ir: IrInstructionArtifact[] = [];
  const target: TargetInstructionArtifact[] = [];
  const optimizations: OptimizationDiffArtifact[] = [];

  let astId = 0;
  let symId = 0;
  let scope = '<module>';

  for (let idx = 0; idx < lines.length; idx++) {
    const ln = idx + 1;
    const raw = lines[idx];
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const span: SourceSpan = {
      startLine: ln,
      startCol: raw.length - raw.trimStart().length + 1,
      endLine: ln,
      endCol: raw.length + 1,
    };

    const indent = raw.length - raw.trimStart().length;
    if (indent === 0) scope = '<module>';

    const headerNeedsColon = /^(if|elif|else|for|while|def|class|try|except|finally|with)\b/.test(trimmed);
    if (headerNeedsColon && !trimmed.endsWith(':')) {
      const codeWithoutComment = trimmed.split('#')[0].trim();
      if (!codeWithoutComment.endsWith(':')) {
        const failCol = raw.length + 1;
        return buildCompilerPipelineResult({
          executionId,
          language: 'python',
          sourceCode,
          compilerVersion: 'Python Static Parser (Serverless Fallback)',
          tokens: lex.tokens,
          ast: null,
          symbols,
          ir: [],
          optimizations: [],
          targetCode: [],
          failedStage: 'syntax_analysis',
          diagnostics: [
            {
              category: 'syntax_error',
              stage: 'syntax_analysis',
              message: "Fail: expected ':' at end of statement",
              beginnerExplanation:
                `Line ${ln} ("${codeWithoutComment}") starts a Python block header, so it must end with a colon ':'. Add ':' at the end: ${codeWithoutComment}:`,
              span: {
                startLine: ln,
                startCol: span.startCol,
                endLine: ln,
                endCol: failCol,
              },
              rawDiagnostic: `SyntaxError: expected ':' (line ${ln}, col ${failCol})`,
            },
          ],
          durationsMs: { lexical_analysis: tLex },
          stageProvenance: {
            lexical_analysis: 'parser-analyzer',
            syntax_analysis: 'parser-analyzer',
          },
        });
      }
    }

    const defM = trimmed.match(/^def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)\s*:/);
    const clsM = trimmed.match(/^class\s+([a-zA-Z_][a-zA-Z0-9_]*)/);
    const forM = trimmed.match(/^for\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+in\s+(.+):/);
    const whileM = trimmed.match(/^while\s+(.+):/);
    const ifM = trimmed.match(/^(?:if|elif)\s+(.+):/);
    const assignM = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(.+)$/);

    if (defM) {
      scope = defM[1];
      symbols.push({
        id: `py-sym-${++symId}`,
        name: defM[1],
        kind: 'function',
        scope: '<module>',
        scopeType: 'module',
        dataType: 'function',
        flags: ['assigned'],
        line: ln,
        referencedLines: [ln],
      });
      for (const p of defM[2].split(',').map((s) => s.trim()).filter(Boolean)) {
        const pname = p.split(/[=:]/)[0].trim();
        if (pname) {
          symbols.push({
            id: `py-sym-${++symId}`,
            name: pname,
            kind: 'parameter',
            scope,
            scopeType: 'function',
            flags: ['parameter', 'local'],
            line: ln,
            referencedLines: [ln],
          });
        }
      }
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'FunctionDef',
        label: `FunctionDef(${defM[1]})`,
        detail: `args=${defM[2] || 'none'}`,
        span,
        attributes: { name: defM[1] },
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: '<module>',
        opcode: 'MAKE_FUNCTION',
        operands: defM[1],
        text: `MAKE_FUNCTION ${defM[1]}`,
        span,
        provenance: 'educational-abstraction',
      });
    } else if (clsM) {
      scope = clsM[1];
      symbols.push({
        id: `py-sym-${++symId}`,
        name: clsM[1],
        kind: 'class',
        scope: '<module>',
        scopeType: 'module',
        dataType: 'class',
        flags: ['assigned'],
        line: ln,
        referencedLines: [ln],
      });
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'ClassDef',
        label: `ClassDef(${clsM[1]})`,
        span,
        attributes: { name: clsM[1] },
        children: [],
      });
    } else if (forM) {
      symbols.push({
        id: `py-sym-${++symId}`,
        name: forM[1],
        kind: 'variable',
        scope,
        scopeType: scope === '<module>' ? 'module' : 'function',
        flags: ['assigned'],
        line: ln,
        referencedLines: [ln],
      });
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'For',
        label: `For(${forM[1]} in ${forM[2].trim()})`,
        span,
        attributes: { target: forM[1] },
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: scope,
        opcode: 'FOR_ITER',
        operands: `${forM[1]} <- ${forM[2].trim()}`,
        text: `FOR_ITER ${forM[1]} in ${forM[2].trim()}`,
        span,
        provenance: 'educational-abstraction',
      });
    } else if (whileM) {
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'While',
        label: `While(${whileM[1].trim()})`,
        span,
        attributes: {},
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: scope,
        opcode: 'JUMP_IF_FALSE',
        operands: whileM[1].trim(),
        text: `LOOP_WHILE ${whileM[1].trim()}`,
        span,
        provenance: 'educational-abstraction',
      });
    } else if (ifM) {
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'If',
        label: `If(${ifM[1].trim()})`,
        span,
        attributes: {},
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: scope,
        opcode: 'POP_JUMP_IF_FALSE',
        operands: ifM[1].trim(),
        text: `BRANCH_IF ${ifM[1].trim()}`,
        span,
        provenance: 'educational-abstraction',
      });
    } else if (assignM && !trimmed.startsWith('return ')) {
      symbols.push({
        id: `py-sym-${++symId}`,
        name: assignM[1],
        kind: 'variable',
        scope,
        scopeType: scope === '<module>' ? 'module' : 'function',
        flags: ['assigned'],
        line: ln,
        referencedLines: [ln],
      });
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: 'Assign',
        label: `Assign(${assignM[1]})`,
        detail: `value=${assignM[2]}`,
        span,
        attributes: { target: assignM[1] },
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: scope,
        opcode: 'STORE_NAME',
        operands: `${assignM[1]} = ${assignM[2]}`,
        text: `STORE ${assignM[1]} = ${assignM[2]}`,
        span,
        provenance: 'educational-abstraction',
      });
    } else {
      rootChildren.push({
        id: `py-ast-${++astId}`,
        type: trimmed.startsWith('return') ? 'Return' : 'Expr',
        label: trimmed,
        span,
        attributes: {},
        children: [],
      });
      ir.push({
        id: `py-ir-${ir.length + 1}`,
        index: ir.length + 1,
        block: scope,
        opcode: trimmed.startsWith('return') ? 'RETURN_VALUE' : 'CALL',
        operands: trimmed,
        text: trimmed,
        span,
        provenance: 'educational-abstraction',
      });
    }
  }

  for (const item of ir) {
    target.push({
      id: `py-tgt-${target.length + 1}`,
      offset: String(target.length * 2).padStart(4, ' '),
      section: item.block,
      opcode: item.opcode,
      operand: item.operands,
      text: item.text,
      span: item.span,
      provenance: 'educational-abstraction',
    });
  }

  optimizations.push({
    id: 'py-opt-none',
    passName: 'Serverless Fallback Optimization Pass',
    kind: 'none',
    originalText: 'CPython bytecode optimizer skipped on serverless (Pyodide runs full CPython passes)',
    optimizedText: 'Unchanged',
    status: 'unchanged',
    explanation: 'No compile-time optimization applied in serverless fallback parser.',
    span: null,
  });

  const ast: AstNodeArtifact = {
    id: 'py-ast-0',
    type: 'Module',
    label: 'Module',
    span: rootChildren[0]?.span ?? null,
    attributes: {},
    children: rootChildren,
  };

  return buildCompilerPipelineResult({
    executionId,
    language: 'python',
    sourceCode,
    compilerVersion: 'Python Static Parser (Serverless Fallback)',
    tokens: lex.tokens,
    ast,
    symbols,
    ir,
    optimizations,
    targetCode: target,
    failedStage: null,
    diagnostics: [],
    durationsMs: { lexical_analysis: tLex },
    stageProvenance: {
      lexical_analysis: 'parser-analyzer',
      syntax_analysis: 'parser-analyzer',
      semantic_analysis: 'parser-analyzer',
      intermediate_representation: 'educational-abstraction',
      code_optimization: 'educational-abstraction',
      target_code_generation: 'educational-abstraction',
    },
  });
}
