import { describe, expect, it } from 'vitest';
import { getSafeRedirectPath } from './safe-redirect';

const ORIGIN = 'https://app.example';

describe('getSafeRedirectPath', () => {
  it.each(['/', '/?chatId=abc&tab=1', '/a/b?q=two%20words#part'])('keeps %s', (next) => {
    expect(getSafeRedirectPath(next, ORIGIN)).toBe(next);
  });

  it.each([
    null,
    '',
    'account',
    'https://other.example',
    'javascript:alert(1)',
    '@other.example',
    '.other.example',
    '//other.example',
    '/.//other.example',
    '/\\other.example',
    '\\\\other.example',
    '/\t/other.example',
    '/a\r\nLocation: https://other.example',
    '/%2Fother.example',
    '/%5Cother.example',
    '/%09/other.example',
    '/%252Fother.example',
    '/%25255Cother.example',
    '/%',
  ])('replaces %j with the home page', (next) => {
    expect(getSafeRedirectPath(next, ORIGIN)).toBe('/');
  });
});
