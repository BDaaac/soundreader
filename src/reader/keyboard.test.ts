import { expect, test } from 'vitest';
import { pageKey } from './keyboard';
test('M8: keyboard paging works and does not consume input shortcuts', () => {
  const event = {
    key: 'ArrowRight',
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    target: null,
  };
  for (const key of ['ArrowRight', 'PageDown', ' '])
    expect(pageKey({ ...event, key })).toBe('next');
  for (const key of ['ArrowLeft', 'PageUp'])
    expect(pageKey({ ...event, key })).toBe('prev');
  expect(pageKey({ ...event, key: ' ', shiftKey: true })).toBe('prev');
  expect(pageKey({ ...event, ctrlKey: true })).toBeUndefined();
  expect(
    pageKey({
      ...event,
      target: { closest: () => ({}) } as unknown as EventTarget,
    }),
  ).toBeUndefined();
});
