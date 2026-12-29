'use strict';

const { Utils } = require('../../lib/utils');

describe('Utils', () => {
    describe('formatDuration', () => {
        test('should format milliseconds to mm:ss format', () => {
            expect(Utils.formatDuration(125000)).toBe('2:05');
            expect(Utils.formatDuration(65000)).toBe('1:05');
            expect(Utils.formatDuration(5000)).toBe('0:05');
        });

        test('should handle edge cases', () => {
            expect(Utils.formatDuration(0)).toBe('N/A');
            expect(Utils.formatDuration(59999)).toBe('1:00');
            expect(Utils.formatDuration(3600000)).toBe('60:00');
        });
    });

    describe('convertKeyAndModeToString', () => {
        test.each([
            [0, 1, 'C'],
            [0, 0, 'Cm'],
            [4, 0, 'Em'],
            [10, 1, 'Bb'],
            [11, 0, 'Bm'],
            [7, undefined, 'G']
        ])('pitch class %s with mode %s -> %s', (pitchClass, mode, expected) => {
            expect(Utils.convertKeyAndModeToString(pitchClass, mode)).toBe(expected);
        });

        test.each([-1, 12, null, undefined, '3'])('returns an empty string for pitch class %s', pitchClass => {
            expect(Utils.convertKeyAndModeToString(pitchClass, 1)).toBe('');
        });
    });

    describe('convertKeyToString', () => {
        test('should format key and mode correctly', () => {
            expect(Utils.convertKeyToString(0)).toBe('C');
            expect(Utils.convertKeyToString(1)).toBe('Db');
            expect(Utils.convertKeyToString(23)).toBe('Bm');
        });

        test('should handle invalid inputs', () => {
            expect(Utils.convertKeyToString(null)).toBe('');
            expect(Utils.convertKeyToString(undefined)).toBe('');
            expect(Utils.convertKeyToString(24)).toBe('');
        });
    });

    afterAll(() => {
        console.log('🏁 Utils Test completed');
    });
});
