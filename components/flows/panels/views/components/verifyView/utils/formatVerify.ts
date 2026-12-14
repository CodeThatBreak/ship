/** Display formatting for the verify panel (clocks, durations, sizes). */

/** Wall-clock time for an iso timestamp; '' when unparseable. */
export const clockTimeOf = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString();
};

/** "3.2s" under a minute, then "1:04" — the timeline's right-aligned clock. */
export const formatDurationOf = (ms: number): string => {
  const totalSeconds = Math.max(ms, 0) / 1000;
  if (totalSeconds < 60) {
    const decimals = totalSeconds < 10 ? 1 : 0;
    return `${totalSeconds.toFixed(decimals)}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = Math.floor(totalSeconds % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

/** Allocated memory as GB when it divides evenly into GiB, else MB. */
export const memoryLabelOf = (memoryMb: number): string => {
  if (memoryMb >= 1024 && memoryMb % 1024 === 0) return `${memoryMb / 1024} GB`;
  return `${memoryMb} MB`;
};

/** Non-empty line count of a logs tail (0 for blank output). */
export const lineCountOf = (logs: string): number => {
  if (logs.trim().length === 0) return 0;
  return logs.trimEnd().split('\n').length;
};
