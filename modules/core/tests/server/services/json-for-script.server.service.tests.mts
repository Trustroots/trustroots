import { expect } from 'vitest';
import jsonForScript from './../../../server/services/json-for-script.server.service.mts';

describe('Bootstrap JSON formatting', () => {
  it('round-trips text with HTML delimiters and Unicode separators', () => {
    const value = { name: '</script><p>Sample & text</p>\u2028\u2029' };
    const encoded = jsonForScript(value);
    expect(encoded).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(encoded)).toEqual(value);
  });

  it('writes a missing template value as null', () => {
    expect(jsonForScript(undefined)).toBe('null');
  });
});
