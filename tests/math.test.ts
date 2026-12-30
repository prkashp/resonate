import { describe, expect, it } from 'vitest';
import {
  clampCents,
  clampSemitones,
  clampSpeed,
  isNeutralPitch,
  pitchRatio,
} from '@/core/audio/math';

describe('pitchRatio', () => {
  it('is 1 at zero', () => expect(pitchRatio(0)).toBe(1));
  it('doubles at +12 semitones', () => expect(pitchRatio(12)).toBeCloseTo(2));
  it('halves at -12 semitones', () => expect(pitchRatio(-12)).toBeCloseTo(0.5));
  it('adds cents', () => expect(pitchRatio(0, 100)).toBeCloseTo(pitchRatio(1)));
});

describe('clamps', () => {
  it('limits speed to 25-400%', () => {
    expect(clampSpeed(0.1)).toBe(0.25);
    expect(clampSpeed(9)).toBe(4);
  });
  it('rounds and limits semitones', () => {
    expect(clampSemitones(3.6)).toBe(4);
    expect(clampSemitones(-40)).toBe(-12);
  });
  it('limits cents', () => expect(clampCents(250)).toBe(100));
});

describe('isNeutralPitch', () => {
  it('detects no change', () => expect(isNeutralPitch(0, 0)).toBe(true));
  it('detects a change', () => expect(isNeutralPitch(0, 5)).toBe(false));
});
