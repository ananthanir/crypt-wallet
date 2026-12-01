/** Block explorer links. Kept apart from the network list so UI pages can import it alone. */
export function explorerLink(
  explorerUrl: string | null | undefined,
  kind: 'tx' | 'address',
  value: string,
): string | null {
  return explorerUrl ? `${explorerUrl.replace(/\/+$/, '')}/${kind}/${value}` : null;
}
