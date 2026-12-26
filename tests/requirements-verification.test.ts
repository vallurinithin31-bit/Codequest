import { describe, expect, it } from 'vitest';
import {
  ASSIGNMENT_LOCK_WINDOW_MS,
  computeAssignmentLock,
} from '@/lib/assignments/assignment-lock';
import { analyzePythonServerFallback } from '@/lib/compiler-viz/python-fallback-analyzer';
import { analyzeDiagnosticWithCodeSense } from '@/lib/execution/codesense';

describe('Requirements Verification', () => {
  describe('1. Assignments 24-hour expiration & anti-bypass lock', () => {
    const baseMs = Date.parse('2026-12-26T09:00:00.000Z');
    const assignedIso = new Date(baseMs).toISOString();

    it('allows submission within the 24-hour window', () => {
      const lock = computeAssignmentLock(
        { assigned_at: assignedIso },
        baseMs + 23 * 60 * 60 * 1000 + 59 * 60 * 1000
      );
      expect(lock.isLocked).toBe(false);
      expect(lock.remainingMs).toBe(60 * 1000);
      expect(lock.remainingLabel).toContain('left');
    });

    it('locks submission strictly at and after 24 hours', () => {
      const atExpiry = computeAssignmentLock(
        { assigned_at: assignedIso },
        baseMs + ASSIGNMENT_LOCK_WINDOW_MS
      );
      expect(atExpiry.isLocked).toBe(true);
      expect(atExpiry.remainingLabel).toBe('Locked / Expired');

      const dayAfter = computeAssignmentLock(
        { assigned_at: assignedIso },
        baseMs + 48 * 60 * 60 * 1000
      );
      expect(dayAfter.isLocked).toBe(true);
      expect(dayAfter.remainingMs).toBe(0);
    });

    it('prevents bypass via extended expires_at beyond assigned_at + 24h', () => {
      const extended = new Date(baseMs + 7 * 24 * 60 * 60 * 1000).toISOString();
      const lock = computeAssignmentLock(
        { assigned_at: assignedIso, expires_at: extended },
        baseMs + 25 * 60 * 60 * 1000
      );
      expect(lock.isLocked).toBe(true);
      expect(lock.expiresAtMs).toBe(baseMs + ASSIGNMENT_LOCK_WINDOW_MS);
    });

    it('falls back to created_at when assigned_at is absent', () => {
      const lock = computeAssignmentLock(
        { created_at: assignedIso },
        baseMs + 24 * 60 * 60 * 1000 + 1000
      );
      expect(lock.isLocked).toBe(true);
    });
  });

  describe('2. Compiler lexical/syntax analysis Fail case highlighting', () => {
    it('keeps valid Python loop passing all stages with accurate tokens', () => {
      const res = analyzePythonServerFallback('for i in range(1, 10):\n    print(i)', 'ok-1');
      expect(res.stages.lexical_analysis.status).toBe('completed');
      expect(res.stages.syntax_analysis.status).toBe('completed');
      expect(res.stages.lexical_analysis.artifacts.tokens?.some((t) => t.value === 'for')).toBe(true);
      expect(res.stages.lexical_analysis.artifacts.tokens?.some((t) => t.value === ':')).toBe(true);
    });

    it('flags missing trailing colon as a Fail case with exact line diagnostic', () => {
      const res = analyzePythonServerFallback('for i in range(1, 10)\n    print(i)', 'fail-1');
      expect(res.stages.lexical_analysis.status).toBe('completed');
      expect(res.stages.syntax_analysis.status).toBe('error');
      const diag = res.stages.syntax_analysis.diagnostics[0];
      expect(diag).toBeDefined();
      expect(diag.message.toLowerCase()).toContain('fail');
      expect(diag.message).toContain(':');
      expect(diag.span?.startLine).toBe(1);
      expect(diag.beginnerExplanation).toContain(':');
      expect(res.stages.semantic_analysis.status).toBe('blocked');
    });
  });

  describe('3. CodeSense error explanation standards', () => {
    it('produces structured beginner-friendly explanation with raw diagnostic preserved', () => {
      const report = analyzeDiagnosticWithCodeSense({
        language: 'python',
        sourceCode: 'x = int("abc")\n',
        rawStderr:
          'Traceback (most recent call last):\n  File "main.py", line 1, in <module>\n    x = int("abc")\nValueError: invalid literal for int() with base 10: \'abc\'',
      });
      expect(report).not.toBeNull();
      const primary = report!.errors[0];
      expect(primary).toBeDefined();
      expect(primary.category).toBeTruthy();
      expect(primary.title).toBeTruthy();
      expect(primary.technicalDetails).toContain('ValueError');
      expect(primary.levels.beginner.whatHappened).toBeTruthy();
      expect(primary.levels.beginner.howToFix).toBeTruthy();
    });
  });
});
