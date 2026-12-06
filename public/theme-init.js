// Aplica o tema (claro, escuro ou do sistema) antes da pintura, para não piscar.
// Guarda só duas preferências no navegador: tema ("t7ds-theme") e "reduzir animações" ("t7ds-motion").
(function () {
  try {
    var pref = localStorage.getItem("t7ds-theme");
    if (pref !== "light" && pref !== "dark" && pref !== "system") pref = "system";
    var dark = pref === "dark" || (pref === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var el = document.documentElement;
    el.setAttribute("data-theme", dark ? "dark" : "light");
    el.classList.toggle("dark", dark);
    el.setAttribute("data-motion", localStorage.getItem("t7ds-motion") === "reduced" ? "reduced" : "full");
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#060606" : "#f4f4f6");
  } catch {
    /* sem armazenamento: fica no tema escuro */
  }
})();
