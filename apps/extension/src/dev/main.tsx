// DEV ONLY: run background + popup in one tab. Order matters: shim first, then background.
import './chrome-shim';
import '../background/index';
import '../popup/main';
