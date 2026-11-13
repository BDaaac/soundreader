import { describe, expect, it } from 'vitest';
import { pageKey, volumeKeyDirection } from './keyboard';

describe('pageKey', () => {
  it('maps navigation keys and ignores interactive targets', () => {
    expect(pageKey('ArrowRight')).toBe('next');
    expect(pageKey('PageDown')).toBe('next');
    expect(pageKey(' ')).toBe('next');
    expect(pageKey('ArrowLeft')).toBe('prev');
    expect(pageKey('PageUp')).toBe('prev');
    expect(pageKey('a')).toBeNull();
    expect(
      pageKey({
        key: ' ',
        target: { closest: () => ({}) as Element } as unknown as EventTarget,
      }),
    ).toBeNull();
  });

  it('maps hardware volume keys to next/prev by default', () => {
    expect(pageKey('AudioVolumeDown')).toBe('next');
    expect(pageKey('VolumeDown')).toBe('next');
    expect(pageKey('AudioVolumeUp')).toBe('prev');
    expect(pageKey('VolumeUp')).toBe('prev');
  });

  it('inverts hardware volume keys when invertVolumeKeys is enabled', () => {
    expect(pageKey('AudioVolumeDown', { invertVolumeKeys: true })).toBe('prev');
    expect(pageKey('VolumeDown', { invertVolumeKeys: true })).toBe('prev');
    expect(pageKey('AudioVolumeUp', { invertVolumeKeys: true })).toBe('next');
    expect(pageKey('VolumeUp', { invertVolumeKeys: true })).toBe('next');
  });

  it('does not intercept volume keys when volumeKeys is false or speech is active', () => {
    expect(pageKey('AudioVolumeDown', { volumeKeys: false })).toBeNull();
    expect(pageKey('AudioVolumeUp', { volumeKeys: false })).toBeNull();
    expect(pageKey('ArrowRight', { volumeKeys: false })).toBe('next');

    expect(pageKey('AudioVolumeDown', { speechActive: true })).toBeNull();
    expect(pageKey('VolumeUp', { speechActive: true })).toBeNull();
  });

  it('blocks paging when modalOpen is true', () => {
    expect(pageKey('AudioVolumeDown', { modalOpen: true })).toBeNull();
    expect(pageKey('ArrowRight', { modalOpen: true })).toBeNull();
  });

  it('parses soundreader:volumekey custom event details via volumeKeyDirection', () => {
    expect(volumeKeyDirection('down')).toBe('next');
    expect(volumeKeyDirection('up')).toBe('prev');
    expect(volumeKeyDirection({ direction: 'down' })).toBe('next');
    expect(volumeKeyDirection({ direction: 'up' })).toBe('prev');
    expect(volumeKeyDirection({ key: 'AudioVolumeDown' })).toBe('next');
    expect(
      volumeKeyDirection({ direction: 'down' }, { invertVolumeKeys: true }),
    ).toBe('prev');
    expect(
      volumeKeyDirection({ direction: 'up' }, { invertVolumeKeys: true }),
    ).toBe('next');
    expect(
      volumeKeyDirection({ direction: 'down' }, { volumeKeys: false }),
    ).toBeNull();
    expect(
      volumeKeyDirection({ direction: 'down' }, { speechActive: true }),
    ).toBeNull();
    expect(volumeKeyDirection({ direction: 'unknown' })).toBeNull();
    expect(volumeKeyDirection(null)).toBeNull();
  });
});
