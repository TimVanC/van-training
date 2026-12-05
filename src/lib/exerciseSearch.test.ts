import { describe, expect, it } from 'vitest';
import { matchExercises } from './exerciseSearch';

const catalog = ['Lat Pulldown', 'Wide Grip Lat Pulldown', 'Leg Press', 'Leg Extension', 'Barbell Bench Press', 'Incline Dumbbell Press'];

describe('matchExercises', () => {
  it('matches every typed word anywhere in the name, prefix matches first', () => {
    expect(matchExercises(catalog, 'lat pull')).toEqual(['Lat Pulldown', 'Wide Grip Lat Pulldown']);
    expect(matchExercises(catalog, 'press')).toEqual(['Barbell Bench Press', 'Incline Dumbbell Press', 'Leg Press']);
  });

  it('puts an exact match first and returns nothing for an empty query', () => {
    expect(matchExercises(catalog, 'leg press')[0]).toBe('Leg Press');
    expect(matchExercises(catalog, '   ')).toEqual([]);
  });

  it('respects the limit', () => {
    expect(matchExercises(catalog, 'e', 2)).toHaveLength(2);
  });
});
