# Anfinia privacy policy

Last updated: 9 December 2026

Anfinia is a browser extension wallet for Ethereum-compatible (EVM) networks. It has no
accounts, no servers of its own, no analytics, no advertising and no tracking. The developer
does not receive your data.

## What the wallet stores on your device

| Data                                               | How it is kept                                                                                      |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Recovery phrase                                    | Encrypted with a key derived from your password (AES-256-GCM, scrypt).                              |
| Password                                           | Never stored.                                                                                       |
| Unlock key                                         | In memory-only browser storage while unlocked; removed when the wallet locks or the browser closes. |
| Settings, account names, added networks and tokens | In the extension's local storage, not encrypted.                                                    |
| History of transactions sent with the wallet       | In the extension's local storage, not encrypted.                                                    |
| Sites you connected, and the accounts each may see | In the extension's local storage, not encrypted.                                                    |

If you choose to copy or download your recovery phrase, that copy is not encrypted. Looking
after it, and deleting it, is up to you.

## What leaves your device

**Blockchain RPC nodes.** To show balances and to send transactions, the wallet talks to a
node for the network you use. The node receives your wallet addresses, the tokens and
transactions being looked up, your signed transactions, and, as with any web request, your IP
address. Connected and unconnected sites can also ask the wallet to read public blockchain
data, which goes to the same node. The built-in networks use public nodes run by PublicNode
(publicnode.com), 1RPC (1rpc.io), Base, Arbitrum and Optimism. If you add a network or
change its RPC URL, the wallet uses the one you chose. Each operator has its own privacy
policy.

**Websites you connect to.** A site sees the account addresses you allow, and receives the
signatures and transaction results you approve. Sites do not receive your password, recovery
phrase or private keys.

**Function lookup (optional, off by default).** If you turn on "Look up unknown functions
online", the wallet sends the 4-byte function selector of a transaction it cannot decode to
Sourcify (sourcify.dev). Your address and the rest of the transaction are not sent.

**Block explorers.** Opening an explorer link takes you to that website.

Transactions sent to a blockchain are public and permanent. Nobody can delete them.

## What the wallet reads on websites

The extension adds a wallet connector to web pages so that sites can ask to connect. It only
handles the messages a page sends to the wallet. It does not read page content, record
keystrokes or clicks, or collect your browsing history.

## Use of data

Data is used only to provide the wallet. It is not sold, not shared for advertising, and not
used to assess creditworthiness or for lending. Anfinia's use of information complies with
the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Keeping and deleting data

Data stays on your device until you remove it. You can disconnect sites and remove added
networks and tokens in the wallet. Removing the extension deletes everything it stored. Make
sure you have your recovery phrase first, or you will lose access to your funds.

## Changes and contact

Changes to this policy are published on this page with a new date. Questions can be raised at
<https://github.com/ananthanir/crypt-wallet/issues>.
