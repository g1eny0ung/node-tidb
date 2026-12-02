import { describe, expect, it, vi } from 'vitest'
import {
  createVectorTypeCast,
  formatVector,
  parseVector,
  parseVectorFloat32,
  vectorDistanceFunction,
} from '../src/index.js'

describe('formatVector', () => {
  it('formats number arrays and Float32Array into TiDB VECTOR syntax', () => {
    expect(formatVector([1, 2.5, -3])).toBe('[1,2.5,-3]')
    expect(formatVector(new Float32Array([0.5, 1.5]))).toBe('[0.5,1.5]')
    expect(formatVector([])).toBe('[]')
  })

  it('rejects non-finite values', () => {
    expect(() => formatVector([1, Number.NaN])).toThrow(RangeError)
    expect(() => formatVector([Number.POSITIVE_INFINITY])).toThrow(RangeError)
  })
})

describe('parseVector & parseVectorFloat32', () => {
  it('parses TiDB vector strings and buffers', () => {
    expect(parseVector('[0.1, 0.2, 0.3]')).toEqual([0.1, 0.2, 0.3])
    expect(parseVector(Buffer.from('[1,2,3]'))).toEqual([1, 2, 3])
    expect(parseVector('[]')).toEqual([])
    expect(parseVector(null)).toBeNull()

    const f32 = parseVectorFloat32('[0.5, 1.5]')
    expect(f32).toBeInstanceOf(Float32Array)
    expect(Array.from(f32!)).toEqual([0.5, 1.5])
    expect(parseVectorFloat32(null)).toBeNull()
  })

  it('throws SyntaxError on invalid vector strings', () => {
    expect(() => parseVector('not-a-vector')).toThrow(SyntaxError)
    expect(() => parseVector('[1, nope]')).toThrow(SyntaxError)
    expect(() => parseVector('[1, ]')).toThrow(SyntaxError)
    expect(() => parseVector('[, 2]')).toThrow(SyntaxError)
  })
})

describe('vectorDistanceFunction', () => {
  it('maps metrics to TiDB SQL function names', () => {
    expect(vectorDistanceFunction('cosine')).toBe('VEC_COSINE_DISTANCE')
    expect(vectorDistanceFunction('l2')).toBe('VEC_L2_DISTANCE')
    expect(vectorDistanceFunction('l1')).toBe('VEC_L1_DISTANCE')
    expect(vectorDistanceFunction('negative_inner_product')).toBe(
      'VEC_NEGATIVE_INNER_PRODUCT',
    )
    expect(() => vectorDistanceFunction('unknown' as never)).toThrow(RangeError)
  })
})

describe('createVectorTypeCast', () => {
  it('decodes VECTOR fields and listed columns, delegating others to next()', () => {
    const next = vi.fn().mockReturnValue('delegated')
    const cast = createVectorTypeCast({
      format: 'array',
      columns: ['embedding'],
    }) as unknown as (
      field: { type: string; name: string; string: () => string | null },
      next: () => unknown,
    ) => unknown

    expect(
      cast({ type: 'VECTOR', name: 'vec', string: () => '[1,2]' }, next),
    ).toEqual([1, 2])
    expect(
      cast(
        { type: 'VAR_STRING', name: 'embedding', string: () => '[3,4]' },
        next,
      ),
    ).toEqual([3, 4])
    expect(
      cast({ type: 'VECTOR', name: 'vec', string: () => null }, next),
    ).toBeNull()
    expect(
      cast({ type: 'VAR_STRING', name: 'title', string: () => 'hello' }, next),
    ).toBe('delegated')
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('auto-detects TiDB 8.5+ VECTOR columns sent as LONG_BLOB text and falls back safely', () => {
    const cast = createVectorTypeCast() as unknown as (
      field: { type: string; name: string; string: () => string | null },
      next: () => unknown,
    ) => unknown

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'embedding', string: () => '[0.1, 0.2, 0.3]' },
        () => '[0.1, 0.2, 0.3]',
      ),
    ).toEqual([0.1, 0.2, 0.3])

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'empty_vec', string: () => '[]' },
        () => '[]',
      ),
    ).toEqual([])

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'notes', string: () => 'plain text' },
        () => 'plain text',
      ),
    ).toBe('plain text')

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'bad_vec', string: () => '[1, nope]' },
        () => '[1, nope]',
      ),
    ).toBe('[1, nope]')

    const bin = Buffer.from([1, 2, 3])
    expect(
      cast(
        { type: 'LONG_BLOB', name: 'raw_blob', string: () => '' },
        () => bin,
      ),
    ).toBe(bin)

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'nullable_vec', string: () => null },
        () => null,
      ),
    ).toBeNull()
  })

  it('allows disabling TiDB LONG_BLOB auto-detection via autoDetect: false', () => {
    const cast = createVectorTypeCast({
      autoDetect: false,
      columns: ['explicit_vec'],
    }) as unknown as (
      field: { type: string; name: string; string: () => string | null },
      next: () => unknown,
    ) => unknown

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'embedding', string: () => '[1,2,3]' },
        () => '[1,2,3]',
      ),
    ).toBe('[1,2,3]')

    expect(
      cast(
        { type: 'LONG_BLOB', name: 'explicit_vec', string: () => '[1,2,3]' },
        () => '[1,2,3]',
      ),
    ).toEqual([1, 2, 3])
  })

  it('supports Float32Array output format for VECTOR and auto-detected LONG_BLOB', () => {
    const cast = createVectorTypeCast({ format: 'float32' }) as unknown as (
      field: { type: string; name: string; string: () => string | null },
      next: () => unknown,
    ) => unknown

    const value = cast(
      { type: 'VECTOR', name: 'vec', string: () => '[0.5, 2]' },
      () => null,
    )
    expect(value).toBeInstanceOf(Float32Array)
    expect(Array.from(value as Float32Array)).toEqual([0.5, 2])

    const autoValue = cast(
      { type: 'LONG_BLOB', name: 'embedding', string: () => '[0.25, 1.5]' },
      () => '[0.25, 1.5]',
    )
    expect(autoValue).toBeInstanceOf(Float32Array)
    expect(Array.from(autoValue as Float32Array)).toEqual([0.25, 1.5])
  })
})
