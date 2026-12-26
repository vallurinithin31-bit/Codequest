export const ASSIGNMENT_LOCK_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface AssignmentTimestampSource {
  assigned_at?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
}

export interface AssignmentLockState {
  assignedAtIso: string | null;
  expiresAtIso: string | null;
  assignedAtMs: number | null;
  expiresAtMs: number | null;
  isLocked: boolean;
  remainingMs: number;
  remainingLabel: string;
}

function parseIsoMs(value: unknown): number | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function formatRemainingDuration(remainingMs: number): string {
  if (remainingMs <= 0) return 'Locked / Expired';
  const totalSec = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (hours > 0) return `${hours}h ${minutes}m left`;
  if (minutes > 0) return `${minutes}m ${seconds}s left`;
  return `${seconds}s left`;
}

/**
 * Authoritative 24-hour assignment expiration calculation.
 * Anti-bypass: always caps expiresAt at assignedAt + 24h so even if a document
 * carries a later expires_at or a client submits past the window, it locks at +24h.
 */
export function computeAssignmentLock(
  assignment: AssignmentTimestampSource,
  nowMs: number = Date.now()
): AssignmentLockState {
  const assignedMs =
    parseIsoMs(assignment.assigned_at) ?? parseIsoMs(assignment.created_at);

  if (assignedMs === null) {
    return {
      assignedAtIso: null,
      expiresAtIso: null,
      assignedAtMs: null,
      expiresAtMs: null,
      isLocked: true,
      remainingMs: 0,
      remainingLabel: 'Locked / Expired',
    };
  }

  // Strictly enforce assignedAt + 24h ceiling (ignore any extended expires_at).
  const hardExpiryMs = assignedMs + ASSIGNMENT_LOCK_WINDOW_MS;
  const explicitExpiryMs = parseIsoMs(assignment.expires_at);
  const expiresMs =
    explicitExpiryMs !== null ? Math.min(explicitExpiryMs, hardExpiryMs) : hardExpiryMs;

  const remainingMs = Math.max(0, expiresMs - nowMs);
  const isLocked = nowMs >= expiresMs;

  return {
    assignedAtIso: new Date(assignedMs).toISOString(),
    expiresAtIso: new Date(expiresMs).toISOString(),
    assignedAtMs: assignedMs,
    expiresAtMs: expiresMs,
    isLocked,
    remainingMs,
    remainingLabel: formatRemainingDuration(remainingMs),
  };
}
