// Ponte para a biblioteca única de ícones (app/shared/icons.js,
// carregada antes da casca no index). Não defina desenhos aqui.
export const icon = (name, size = 24, className = "") =>
  window.MoovIcons.icon(name, size, className);
export const iconNames = window.MoovIcons.names;
