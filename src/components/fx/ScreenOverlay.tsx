/** Scanlines e grão sobre a tela (3–4% de opacidade). Desligados no tema claro; ficam atrás dos diálogos (z-index 40 < 50). */
export function ScreenOverlay() {
  return (
    <div aria-hidden="true" className="t7-fx-layer t7-screen-fx">
      <div className="t7-scanlines" />
      <div className="t7-grain" />
    </div>
  );
}
