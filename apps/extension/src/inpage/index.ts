// Injected into every page in the MAIN world at document_start (see manifest.json).
import { announce, createProvider, installWindowEthereum } from './provider';

const provider = createProvider(window);
announce(window, provider, crypto.randomUUID());
installWindowEthereum(window, provider);
