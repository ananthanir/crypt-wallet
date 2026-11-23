import { RpcErrors, type RpcErrorShape } from '../shared/provider-protocol';

/** Thrown inside provider handlers; turned into an EIP-1193 error response. */
export class RpcFailure extends Error {
  constructor(readonly shape: RpcErrorShape) {
    super(shape.message);
  }
}

export const fail = (shape: RpcErrorShape): never => {
  throw new RpcFailure(shape);
};

export function paramsArray(params: unknown): unknown[] {
  if (params === undefined) return [];
  if (!Array.isArray(params)) fail(RpcErrors.invalidParams('params must be an array'));
  return params as unknown[];
}
