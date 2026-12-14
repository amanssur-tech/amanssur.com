/* global document */
// Browser helper for exporting the CV from Safari: removes page chrome and the
// layout spacer so the printed sheet keeps A4 proportions.
(function () {
  if (document.getElementById("cv-clean-btn")) return;

  const btn = document.createElement("button");
  btn.id = "cv-clean-btn";
  btn.textContent = "🧹 Clean for Export";
  Object.assign(btn.style, {
    position: "fixed",
    bottom: "20px",
    right: "20px",
    zIndex: 9999,
    padding: "10px 15px",
    background: "#000",
    color: "#fff",
    border: "none",
    borderRadius: "6px",
    cursor: "pointer",
    fontSize: "14px",
  });

  btn.onclick = () => {
    document
      .querySelectorAll("footer, nav.sticky, .cv-actions, .cv-controls")
      .forEach((el) => el.remove());

    document.body.style.margin = "0";
    document.body.style.padding = "0";

    const wrapper = document.querySelector(".cv-scale-wrapper");
    if (wrapper) {
      Object.assign(wrapper.style, {
        display: "block",
        margin: "0",
        padding: "0",
        width: "100vw",
        maxWidth: "100vw",
      });
    }

    const cv = document.querySelector(".cv-container");
    if (cv) {
      Object.assign(cv.style, {
        display: "block",
        width: "100vw",
        height: "auto",
        margin: "0",
        maxWidth: "100vw",
        minWidth: "0",
        boxShadow: "none",
        border: "none",
        containerType: "inline-size",
      });
    }

    // The layout reserves space below the last child with a pseudo-element.
    // It cannot be removed from the DOM, so hide it for the export only; the
    // spacer still applies to every other page and in normal browsing.
    const exportStyles = document.createElement("style");
    exportStyles.textContent =
      "main > :last-child::after { display: none !important; }";
    document.head.appendChild(exportStyles);

    btn.remove();
  };

  document.body.appendChild(btn);
})();
