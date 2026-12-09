/**
 * Exporting a recovery phrase: one line with the words separated by single spaces (what
 * wallets accept when you import), and the same line inside a small JSON file.
 */
export const PHRASE_FILE_NAME = 'anfinia-recovery-phrase.json';

/** "word1 word2 … word12": single spaces, no line breaks. */
export function phraseLine(mnemonic: string): string {
  return mnemonic.trim().split(/\s+/).join(' ');
}

/** The JSON file's text: { "recoveryPhrase": "word1 word2 …" } */
export function phraseJson(mnemonic: string): string {
  return JSON.stringify({ recoveryPhrase: phraseLine(mnemonic) }, null, 2) + '\n';
}

/** Save text as a file through the browser's normal download (no extension permission needed). */
export function downloadTextFile(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
