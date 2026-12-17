import { vi, type Mock } from 'vitest';
import { isDeepStrictEqual } from 'node:util';

/** A stub never runs the original method, even before a result is configured.
 * Database queries and callbacks in these tests often use partial fixtures. */
export function stubMethod(target: object, key: PropertyKey): Mock {
  return vi
    .spyOn(target as Record<PropertyKey, Mock>, key)
    .mockImplementation(() => undefined);
}

const restores = new Set<() => void>();

/** Temporarily replace a configuration value, preserving its original descriptor. */
export function overrideProperty(
  target: object,
  key: PropertyKey,
  value: unknown,
) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? true,
    writable: true,
    value,
  });
  function mockRestore() {
    if (!restores.delete(mockRestore)) return;
    if (descriptor) Object.defineProperty(target, key, descriptor);
    else Reflect.deleteProperty(target, key);
  }
  restores.add(mockRestore);
  return { mockRestore };
}

export function restoreMocks() {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const restore of [...restores].reverse()) restore();
}

/** Route one argument prefix to its own mock, falling back to the prior implementation. */
export function whenCalledWith(fn: Mock, ...expected: unknown[]) {
  const previous = fn.getMockImplementation();
  const result = vi.fn();
  fn.mockImplementation(function (this: unknown, ...args: unknown[]) {
    const matches = matchesPrefix(args, expected);
    return (matches ? result : previous)?.apply(this, args);
  });
  return result;
}

export function matchesCalls(
  fn: Mock,
  mode: 'calledWith' | 'alwaysCalledWithMatch' | 'alwaysCalledWithExactly',
  expected: unknown[],
) {
  const calls = fn.mock.calls;
  const matches = (args: unknown[]) =>
    (mode !== 'alwaysCalledWithExactly' || args.length === expected.length) &&
    matchesPrefix(args, expected);
  return mode === 'calledWith'
    ? calls.some(matches)
    : calls.length > 0 && calls.every(matches);
}

function matchesPrefix(args: unknown[], expected: unknown[]) {
  return (
    args.length >= expected.length &&
    expected.every((value, i) =>
      value &&
      typeof value === 'object' &&
      'asymmetricMatch' in value &&
      typeof value.asymmetricMatch === 'function'
        ? value.asymmetricMatch(args[i])
        : isDeepStrictEqual(value, args[i]),
    )
  );
}
