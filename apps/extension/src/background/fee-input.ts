import { feeError, toFees, type Fees } from '../shared/fees';
import type { FeeSettings } from '../shared/messages';

/** Fee settings sent by the wallet's UI, checked before they can reach a transaction. */
export function checkedFees(settings: FeeSettings, error: (message: string) => Error): Fees {
  const values = [settings?.gas, settings?.maxFeePerGas, settings?.maxPriorityFeePerGas];
  if (!values.every((v) => typeof v === 'string' && /^\d{1,30}$/.test(v))) {
    throw error('Fee settings must be whole numbers');
  }
  const fees = toFees(settings);
  const problem = feeError(fees);
  if (problem) throw error(problem);
  return fees;
}
