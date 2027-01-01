// Moov TV — módulos puros de navegação e dados locais.
// Expõe somente funções puras (sem rede, sem segredos) para a casca
// clássica do TV; se este módulo falhar, o TV segue com os fallbacks.
import * as navigation from "./navigation.js";
import * as data from "./sanitizers.js";

if (typeof window !== "undefined") {
  window.MOOV_TV_NAV = Object.freeze({ ...navigation });
  window.MOOV_TV_DATA = Object.freeze({ ...data });
  window.dispatchEvent(new CustomEvent("moov-tv-modules-ready"));
}
