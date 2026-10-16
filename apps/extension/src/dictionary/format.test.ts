import { describe, expect, it } from 'vitest';
import sharedJson from '../../../../packages/contracts/fixtures/dict-pack.json?raw';
import {
  BODY_BUCKETS,
  FLAG_RANGE,
  FLAGS,
  INDEX_BUCKETS,
  bodyBucket,
  decodeIndexValue,
  indexBucket,
  normalizeKey,
  packMetaProblem,
  shardKey,
} from './format';

// 워커 생성기(services/worker/src/yomuko_worker/dictionary/pack.py)도 같은 파일을 읽는다
const SHARED = JSON.parse(sharedJson) as {
  indexBuckets: number;
  bodyBuckets: number;
  flagRange: number;
  flags: Record<string, number>;
  normalize: { in: string; out: string }[];
  shards: { key: string; shardKey: string; index: number }[];
  bodies: { id: number; index: number }[];
  packed: { value: number; id: number; flags: number }[];
};

describe('dictionary pack format', () => {
  it('uses the same constants as the pack generator', () => {
    expect([INDEX_BUCKETS, BODY_BUCKETS, FLAG_RANGE]).toEqual([
      SHARED.indexBuckets,
      SHARED.bodyBuckets,
      SHARED.flagRange,
    ]);
    expect(FLAGS).toEqual(SHARED.flags);
  });

  it('accepts only a pack made with the same rules', () => {
    const meta = { format: 1, flagRange: FLAG_RANGE, indexBuckets: 512, bodyBuckets: 509 };

    expect(packMetaProblem(meta)).toBeNull();
    expect(packMetaProblem({ ...meta, flagRange: 65536 })).toContain('pnpm dict:pack');
    expect(packMetaProblem(null)).toContain('pnpm dict:pack');
  });

  it.each(SHARED.normalize)('normalizes $in', ({ in: input, out }) => {
    expect(normalizeKey(input)).toBe(out);
  });

  it.each(SHARED.shards)('puts $key in index bucket $index', ({ key, shardKey: shard, index }) => {
    expect(shardKey(key)).toBe(shard);
    expect(indexBucket(key)).toBe(index);
  });

  it.each(SHARED.bodies)('puts entry $id in body bucket $index', ({ id, index }) => {
    expect(bodyBucket(id)).toBe(index);
  });

  it.each(SHARED.packed)('decodes $value', ({ value, id, flags }) => {
    expect(decodeIndexValue(value)).toEqual({ id, flags });
  });
});
