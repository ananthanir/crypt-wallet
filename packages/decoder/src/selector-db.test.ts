import { afterEach, describe, expect, it } from 'vitest';
import { encodeFunctionData, parseAbi } from 'viem';
import { gzipSync } from 'node:zlib';
import {
  decodeTransaction,
  encodeSelectorDb,
  loadSelectorDb,
  parseSelectorDb,
  setSelectorDb,
} from './index';

const TARGET = '0x1111111111111111111111111111111111111111';

describe('selector database', () => {
  afterEach(() => setSelectorDb(null));

  const entries = new Map<number, string[]>([
    [0xa9059cbb, ['transfer(address,uint256)']],
    [0x12345678, ['first(uint256)', 'second(address)']],
    [0x00000001, ['low()']],
    [0xffffffff, ['high()']],
  ]);

  it('round-trips and binary-searches, including edge selectors', () => {
    const db = parseSelectorDb(encodeSelectorDb(entries).buffer as ArrayBuffer);
    expect(db.size).toBe(4);
    expect(db.lookup('0x12345678')).toEqual(['first(uint256)', 'second(address)']);
    expect(db.lookup('0x00000001')).toEqual(['low()']);
    expect(db.lookup('0xFFFFFFFF')).toEqual(['high()']);
    expect(db.lookup('0xdeadbeef')).toEqual([]);
    expect(db.lookup('nope')).toEqual([]);
  });

  it('loads gzip or raw bytes and rejects garbage', async () => {
    const raw = encodeSelectorDb(entries);
    const gz = gzipSync(raw);
    expect(
      (
        await loadSelectorDb(
          gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) as ArrayBuffer,
        )
      ).size,
    ).toBe(4);
    expect((await loadSelectorDb(raw.buffer as ArrayBuffer)).size).toBe(4);
    expect(() =>
      parseSelectorDb(new TextEncoder().encode('not a db at all!').buffer as ArrayBuffer),
    ).toThrow(/magic/);
    expect(() => parseSelectorDb(raw.slice(0, raw.length - 3).buffer as ArrayBuffer)).toThrow(
      /truncated/,
    );
  });

  it('is used by the decoder for functions outside the starter set, ranked', () => {
    const abi = parseAbi(['function harvestRewards(address pool, uint256 amount)']);
    const data = encodeFunctionData({ abi, args: [TARGET, 5n] });
    expect(decodeTransaction({ chainId: 1, to: TARGET, data }).kind).toBe('unknown');

    const selector = parseInt(data.slice(2, 10), 16);
    // A higher-ranked junk name that cannot decode this calldata is skipped by the round-trip check.
    setSelectorDb(
      parseSelectorDb(
        encodeSelectorDb(
          new Map([[selector, ['junk_9999999(bytes32[4])', 'harvestRewards(address,uint256)']]]),
        ).buffer as ArrayBuffer,
      ),
    );
    const r = decodeTransaction({ chainId: 1, to: TARGET, data });
    expect(r.kind === 'call' && r.call.signature).toBe('harvestRewards(address,uint256)');
    expect(r.kind === 'call' && r.call.confidence).toBe('guessed');
  });
});
