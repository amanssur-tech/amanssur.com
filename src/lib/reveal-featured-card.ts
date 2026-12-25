// Cards are hidden only after JavaScript mounts, so a no-JS visitor always
// gets the full row. Opacity and an upward shift are animated with WAAPI
// rather than a class so the anchor's Tailwind transition stays available
// for the hover lift.
export function revealFeaturedCard(node: HTMLElement, index: number) {
  const distance = 24;
  const duration = 900;
  const stagger = 200;
  const threshold = 0.4;
  const visibilitySafetyFactor = 0.85;

  if (
    typeof window === "undefined" ||
    !("IntersectionObserver" in window) ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  let revealed = false;
  let animation: Animation | null = null;
  let observer: IntersectionObserver | undefined;
  let effectiveThreshold = threshold;
  let resizeHandler: (() => void) | undefined;

  // Tailwind's `transition` includes opacity and transform, so assigning
  // either inline would animate the card into its hidden state on mount.
  // Suppress that one style change, then restore the class-driven transition.
  const withoutTransition = (apply: () => void) => {
    const previousTransition = node.style.transition;
    node.style.transition = "none";
    apply();
    void node.offsetWidth;
    node.style.transition = previousTransition;
  };

  const setVisible = () =>
    withoutTransition(() => {
      node.style.opacity = "1";
      node.style.transform = "";
    });

  withoutTransition(() => {
    node.style.opacity = "0";
    node.style.transform = `translateY(${distance}px)`;
  });

  const show = (animate: boolean) => {
    if (revealed) return;
    revealed = true;
    observer?.disconnect();
    if (resizeHandler) {
      window.removeEventListener("resize", resizeHandler);
      resizeHandler = undefined;
    }

    if (!animate || typeof node.animate !== "function") {
      setVisible();
      return;
    }

    // The grid reflows, so stagger by column: cards sharing a row keep one
    // beat, while a one-column layout starts every card together.
    const columns = window.matchMedia("(min-width: 64rem)").matches
      ? 3
      : window.matchMedia("(min-width: 40rem)").matches
        ? 2
        : 1;

    animation = node.animate(
      [
        { opacity: 0, transform: `translateY(${distance}px)` },
        { opacity: 1, transform: "translateY(0)" },
      ],
      {
        duration,
        delay: (index % columns) * stagger,
        easing: "ease-in-out",
        fill: "both",
      },
    );
    animation.onfinish = () => {
      setVisible();
      animation?.cancel();
      animation = null;
    };
  };

  const onFocus = () => {
    if (!revealed) show(false);
    animation?.cancel();
    animation = null;
    setVisible();
  };
  node.addEventListener("focusin", onFocus);

  // Very tall cards may never reach the fixed visibility threshold.
  // Dynamically clamp the threshold to ensure the reveal remains
  // reachable, including after viewport resizing.
  const observe = () => {
    observer?.disconnect();
    const maxVisibleRatio = Math.min(1, window.innerHeight / node.offsetHeight);
    effectiveThreshold = Math.min(
      threshold,
      maxVisibleRatio * visibilitySafetyFactor,
    );

    observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some(
            (entry) =>
              entry.isIntersecting &&
              entry.intersectionRatio >= effectiveThreshold,
          )
        ) {
          show(true);
        }
      },
      { threshold: effectiveThreshold },
    );
    observer.observe(node);
  };

  resizeHandler = () => {
    if (!revealed) observe();
  };
  window.addEventListener("resize", resizeHandler);
  observe();

  return {
    destroy() {
      observer?.disconnect();
      if (resizeHandler) window.removeEventListener("resize", resizeHandler);
      node.removeEventListener("focusin", onFocus);
      animation?.cancel();
      node.style.opacity = "";
      node.style.transform = "";
    },
  };
}
