'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import { traceStudentCode } from '@/lib/execution/tracer';
import { analyzeDiagnosticWithCodeSense } from '@/lib/execution/codesense';
import {
  buildFlowchartGraph,
  buildTraceWalkSteps,
  type FlowEdge,
  type FlowNode,
  type FlowWalkStep,
} from '@/lib/visualizer/flowchartGraph';
import type { ExtendedExecutionResult } from '@/lib/execution/runner';
import type { SupportedLanguage } from '@/types/database';

interface FlowchartVisualizerPaneProps {
  language: SupportedLanguage;
  code: string;
  stdinLines?: string[];
  execResult?: ExtendedExecutionResult | null;
  onSelectLine: (lineNumber: number | null) => void;
}

function buildOrthogonalPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  // Slight corner rounding (4px radius) for clean orthogonal bends
  const r = 4;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    const rad = Math.min(r, len1 / 2, len2 / 2);
    if (rad < 1) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const p1x = curr.x - (dx1 / len1) * rad;
    const p1y = curr.y - (dy1 / len1) * rad;
    const p2x = curr.x + (dx2 / len2) * rad;
    const p2y = curr.y + (dy2 / len2) * rad;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function FlowchartNodeShape({
  node,
  isActive,
  onClick,
}: {
  node: FlowNode;
  isActive: boolean;
  onClick: () => void;
}) {
  const { x, y, width: w, height: h, kind, label, lineNumber } = node;
  const left = x - w / 2;
  const top = y - h / 2;

  let fill = '#1D2433';
  let stroke = '#475569';
  if (kind === 'start' || kind === 'end') {
    fill = '#22304C';
    stroke = '#4F74B8';
  } else if (kind === 'decision') {
    fill = '#271F3F';
    stroke = '#8B5CF6';
  } else if (kind === 'output') {
    fill = '#322612';
    stroke = '#B8862D';
  }

  if (isActive) {
    fill = '#38191C';
    stroke = '#EF4444';
  }

  const strokeWidth = isActive ? 2.2 : 1.5;
  const title = lineNumber ? `Line ${lineNumber}: ${label}` : label;

  return (
    <g
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className="cursor-pointer outline-none"
      filter={isActive ? 'url(#flowchart-active-glow)' : undefined}
    >
      <title>{title}</title>
      {kind === 'start' || kind === 'end' ? (
        <rect
          x={left}
          y={top}
          width={w}
          height={h}
          rx={h / 2}
          ry={h / 2}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          className="transition-colors duration-200"
        />
      ) : kind === 'decision' ? (
        <polygon
          points={`${x},${top} ${x + w / 2},${y} ${x},${top + h} ${x - w / 2},${y}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          className="transition-colors duration-200"
        />
      ) : kind === 'output' ? (
        <polygon
          points={`${left + 12},${top} ${left + w + 12},${top} ${left + w - 12},${top + h} ${left - 12},${top + h}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          className="transition-colors duration-200"
        />
      ) : (
        <rect
          x={left}
          y={top}
          width={w}
          height={h}
          rx={8}
          ry={8}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          className="transition-colors duration-200"
        />
      )}

      <text
        x={x}
        y={y + 4}
        textAnchor="middle"
        fill="#F1F5F9"
        fontSize={kind === 'start' || kind === 'end' ? 12.5 : 12}
        fontWeight={kind === 'start' || kind === 'end' ? 600 : 500}
        fontFamily={
          kind === 'start' || kind === 'end'
            ? 'ui-sans-serif, system-ui, sans-serif'
            : 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace'
        }
      >
        {label}
      </text>
    </g>
  );
}

function FlowchartEdgePath({
  edge,
  isActive,
}: {
  edge: FlowEdge;
  isActive: boolean;
}) {
  const path = buildOrthogonalPath(edge.points);

  return (
    <g>
      <path
        d={path}
        fill="none"
        stroke={isActive ? '#EF4444' : '#64748B'}
        strokeWidth={isActive ? 2.2 : 1.5}
        strokeDasharray={isActive ? '6 4' : undefined}
        markerEnd={isActive ? 'url(#flowchart-arrow-active)' : 'url(#flowchart-arrow-muted)'}
        className="transition-colors duration-200"
      />
      {edge.label && edge.labelPos && (
        <text
          x={edge.labelPos.x}
          y={edge.labelPos.y}
          textAnchor="middle"
          fill={isActive ? '#FCA5A5' : '#CBD5E1'}
          fontSize={11}
          fontWeight={500}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
          style={{
            paintOrder: 'stroke',
            stroke: '#11151E',
            strokeWidth: 4,
            strokeLinejoin: 'round',
          }}
        >
          {edge.label}
        </text>
      )}
    </g>
  );
}

export function FlowchartVisualizerPane({
  language,
  code,
  stdinLines = [],
  execResult,
  onSelectLine,
}: FlowchartVisualizerPaneProps) {
  const graph = useMemo(() => buildFlowchartGraph(language, code), [language, code]);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [zoom, setZoom] = useState<number>(100);
  const [tracedWalkSteps, setTracedWalkSteps] = useState<FlowWalkStep[] | null>(null);
  const [traceFailure, setTraceFailure] = useState<string | null>(null);
  const [needsTraceInputPrompt, setNeedsTraceInputPrompt] = useState<string | null>(null);
  const [traceInputDraft, setTraceInputDraft] = useState<string>('');
  const localStdinRef = useRef<string[]>(stdinLines);

  const parentStdinKey = stdinLines.join('\n');

  const runFlowTrace = useCallback(
    async (linesToUse: string[]) => {
      localStdinRef.current = linesToUse;
      setTraceFailure(null);
      if (
        !code.trim() ||
        (language !== 'python' && language !== 'c' && language !== 'javascript')
      ) {
        setTracedWalkSteps(null);
        setNeedsTraceInputPrompt(null);
        return;
      }

      const res = await traceStudentCode({
        language,
        code,
        stdin: linesToUse.join('\n'),
        stdinLines: linesToUse,
      });

      if (res.needsInput) {
        setNeedsTraceInputPrompt(res.inputPrompt || 'Enter input:');
        setTracedWalkSteps(null);
        return;
      }

      setNeedsTraceInputPrompt(null);
      if (!res.ok && res.stderr) {
        setTraceFailure(res.stderr);
      }
      if (res.steps.length > 0) {
        setTracedWalkSteps(
          buildTraceWalkSteps(
            graph,
            res.steps.map((s) => s.line)
          )
        );
        setStepIndex(0);
      } else {
        setTracedWalkSteps(null);
      }
    },
    [code, language, graph]
  );

  const activeErrorText =
    (execResult && !execResult.success && execResult.stderr ? execResult.stderr : null) ||
    traceFailure;
  const isFailState = Boolean(activeErrorText);
  const failCodeSense = useMemo(() => {
    if (!activeErrorText) return null;
    try {
      return analyzeDiagnosticWithCodeSense({
        language,
        sourceCode: code,
        rawStderr: activeErrorText,
      });
    } catch {
      return null;
    }
  }, [activeErrorText, language, code]);
  const primaryFail = failCodeSense?.errors[0] ?? null;

  // Automatically compute the real runtime execution path whenever code, language, or terminal inputs change
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (cancelled) return;
      await runFlowTrace(stdinLines);
    };
    void init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, language, parentStdinKey, execResult]);

  const steps = tracedWalkSteps ?? graph.walkSteps;
  const safeIndex = steps.length > 0 ? Math.min(stepIndex, steps.length - 1) : 0;
  const activeStep = steps[safeIndex] ?? null;

  // Reset step index if code changes past the end
  useEffect(() => {
    if (steps.length === 0) {
      setStepIndex(0);
      setPlaying(false);
      onSelectLine(null);
      return;
    }
    if (stepIndex >= steps.length) {
      setStepIndex(0);
    }
  }, [steps.length, stepIndex, onSelectLine]);

  // Highlight matching editor line when stepping
  useEffect(() => {
    onSelectLine(activeStep?.lineNumber ?? null);
  }, [activeStep, onSelectLine]);

  // Clear editor highlight on unmount
  useEffect(() => {
    return () => {
      onSelectLine(null);
    };
  }, [onSelectLine]);

  // Step playback animation timer
  useEffect(() => {
    if (!playing || steps.length <= 1) return;
    if (safeIndex >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIndex((prev) => Math.min(steps.length - 1, prev + 1));
    }, 950);
    return () => window.clearTimeout(timer);
  }, [playing, safeIndex, steps.length]);

  const handleNodeClick = (node: FlowNode) => {
    setPlaying(false);
    const matchingStepIdx = steps.findIndex((s) => s.nodeId === node.id);
    if (matchingStepIdx !== -1) {
      setStepIndex(matchingStepIdx);
    }
    onSelectLine(node.lineNumber);
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-[#252B3B] bg-[#161B26] text-[#E5E7EB]">
      {/* Header matching from0.dev FLOWCHART bar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#252B3B] bg-[#181D29] px-3.5 py-2">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-[#94A3B8]">
            Flowchart
          </span>
          {steps.length > 0 && (
            <span className="font-mono text-[11px] text-[#64748B]">
              {safeIndex + 1}/{steps.length}
            </span>
          )}
          {isFailState && (
            <span
              role="status"
              data-testid="flowchart-fail-badge"
              className="rounded border border-rose-500/50 bg-rose-500/25 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-rose-200"
            >
              Fail
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Step / Animate Controls */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIndex((i) => Math.max(0, i - 1));
              }}
              disabled={safeIndex <= 0 || steps.length === 0}
              aria-label="Previous step"
              title="Previous step"
              className="rounded-md border border-[#323B4F] bg-[#1F2636] p-1 text-[#CBD5E1] transition hover:bg-[#2A3348] hover:text-white disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (safeIndex >= steps.length - 1) setStepIndex(0);
                setPlaying((p) => !p);
              }}
              disabled={steps.length <= 1}
              aria-label={playing ? 'Pause animation' : 'Animate flow'}
              className="inline-flex items-center gap-1 rounded-md border border-[#323B4F] bg-[#1F2636] px-2 py-1 text-[11px] font-semibold text-[#E2E8F0] transition hover:bg-[#2A3348] disabled:opacity-35"
            >
              {playing ? (
                <Pause className="h-3 w-3 text-[#EF4444]" />
              ) : (
                <Play className="h-3 w-3 fill-current text-[#4ADE80]" />
              )}
              <span>{playing ? 'Pause' : 'Animate'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIndex((i) => Math.min(steps.length - 1, i + 1));
              }}
              disabled={safeIndex >= steps.length - 1 || steps.length === 0}
              aria-label="Next step"
              title="Next step"
              className="rounded-md border border-[#323B4F] bg-[#1F2636] p-1 text-[#CBD5E1] transition hover:bg-[#2A3348] hover:text-white disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setStepIndex(0);
              }}
              disabled={steps.length === 0 || safeIndex === 0}
              aria-label="Restart flowchart"
              title="Restart"
              className="rounded-md border border-[#323B4F] bg-[#1F2636] p-1 text-[#CBD5E1] transition hover:bg-[#2A3348] hover:text-white disabled:opacity-35"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Zoom Controls (- | % | +) matching from0.dev */}
          <div className="inline-flex items-center overflow-hidden rounded-md border border-[#323B4F] bg-[#11151E] font-mono text-xs text-[#E2E8F0]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(50, z - 10))}
              aria-label="Zoom out flowchart"
              className="px-2 py-1 text-[#CBD5E1] transition hover:bg-[#252B3B] hover:text-white"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="border-x border-[#323B4F] px-2.5 py-1 tabular-nums">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(150, z + 10))}
              aria-label="Zoom in flowchart"
              className="px-2 py-1 text-[#CBD5E1] transition hover:bg-[#252B3B] hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Explicit Fail State Banner (CodeSense-guided, never silent pass) */}
      {isFailState && activeErrorText && (
        <div
          role="alert"
          data-testid="flowchart-fail-banner"
          className="shrink-0 border-b border-rose-500/40 bg-rose-950/60 px-3.5 py-2 text-xs text-rose-100"
        >
          <div className="flex items-center justify-between gap-2 font-semibold text-rose-200">
            <span>
              Fail State:{' '}
              {primaryFail?.title || 'Invalid input or execution error'}
            </span>
            {primaryFail?.location?.line && (
              <span className="rounded bg-rose-500/30 px-1.5 py-0.5 font-mono text-[10px]">
                Line {primaryFail.location.line}
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] leading-snug text-rose-100/90">
            {primaryFail?.levels?.beginner?.whatHappened ||
              activeErrorText.split(/\r?\n/)[0]}
          </p>
          {primaryFail?.levels?.beginner?.howToFix && (
            <p className="mt-0.5 text-[10px] text-rose-200/80">
              Fix: {primaryFail.levels.beginner.howToFix}
            </p>
          )}
        </div>
      )}

      {/* Prompt for input inside Flowchart if the program needs stdin and hasn't been run with it yet */}
      {needsTraceInputPrompt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const next = [...localStdinRef.current, traceInputDraft];
            setTraceInputDraft('');
            void runFlowTrace(next);
          }}
          className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#252B3B] bg-[#172133] px-3.5 py-2 text-xs text-[#E2E8F0]"
        >
          <span className="font-mono text-[#93C5FD]">{needsTraceInputPrompt}</span>
          <input
            type="text"
            value={traceInputDraft}
            onChange={(e) => setTraceInputDraft(e.target.value)}
            placeholder="Enter value to trace exact branch..."
            className="min-w-[150px] flex-1 rounded border border-[#323B4F] bg-[#0F131A] px-2.5 py-1 font-mono text-xs text-white placeholder-[#64748B] focus:border-[#60A5FA] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded bg-[#3B82F6] px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-[#2563EB]"
          >
            Trace Path
          </button>
        </form>
      )}

      {/* Flowchart SVG Canvas */}
      <div className="min-h-0 flex-1 overflow-auto bg-[#0F131A] p-3">
        {!code.trim() ? (
          <div className="flex h-full min-h-[220px] items-center justify-center rounded-lg border border-[#202636] bg-[#11151E] p-6 text-center text-xs text-[#64748B]">
            Write code in the editor to render its control-flow diagram.
          </div>
        ) : (
          <div className="min-h-full w-max min-w-full rounded-lg border border-[#202636] bg-[#11151E] p-4">
            <svg
              width={Math.round((graph.width * zoom) / 100)}
              height={Math.round((graph.height * zoom) / 100)}
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              className="mx-auto block shrink-0 overflow-visible select-none"
            >
              <defs>
                <marker
                  id="flowchart-arrow-muted"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#64748B" />
                </marker>
                <marker
                  id="flowchart-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#EF4444" />
                </marker>
                <filter
                  id="flowchart-active-glow"
                  x="-30%"
                  y="-30%"
                  width="160%"
                  height="160%"
                >
                  <feDropShadow
                    dx="0"
                    dy="0"
                    stdDeviation="5"
                    floodColor="#EF4444"
                    floodOpacity="0.85"
                  />
                </filter>
              </defs>

              {/* Edges first so arrowheads terminate cleanly on node borders */}
              {graph.edges.map((edge) => (
                <FlowchartEdgePath
                  key={edge.id}
                  edge={edge}
                  isActive={activeStep?.edgeId === edge.id}
                />
              ))}

              {/* Flowchart Nodes */}
              {graph.nodes.map((node) => (
                <FlowchartNodeShape
                  key={node.id}
                  node={node}
                  isActive={activeStep?.nodeId === node.id}
                  onClick={() => handleNodeClick(node)}
                />
              ))}
            </svg>
          </div>
        )}
      </div>
    </div>
  );
}
