import { expect, it } from 'vitest';
import {
  escapeHtml,
  formatDatetime,
  formatDuration,
} from '../../../../../scripts/coverage/report-helpers.mts';

it('escapes report text while retaining string representations of missing values', () => {
  expect(escapeHtml(`<&>"'`)).toBe('&lt;&amp;&gt;&quot;&#39;');
  expect(escapeHtml(null)).toBe('null');
  expect(escapeHtml(undefined)).toBe('undefined');
});

it('labels only valid timestamps and always uses UTC', () => {
  const timestamp = '2026-03-01T00:02:03+01:00';
  expect(formatDatetime(timestamp)).toBe('2026-02-28 23:02');
  expect(formatDatetime(timestamp, ' UTC')).toBe('2026-02-28 23:02 UTC');
  expect(formatDatetime('unknown', ' UTC')).toBe('unknown');
  expect(formatDatetime(null, ' UTC')).toBe('n/a');
});

it('rounds before splitting minutes and pads seconds after the first minute', () => {
  expect(formatDuration(0)).toBe('0s');
  expect(formatDuration(59_499)).toBe('59s');
  expect(formatDuration(59_500)).toBe('1m 00s');
  expect(formatDuration(62_000)).toBe('1m 02s');
});
