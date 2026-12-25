const DOUBLE_TAP_TIME = 500;

export function preventZoom() {
  const isZoomed = () => (window.visualViewport?.scale ?? 1) > 1.01;
  const markZoomed = () => document.documentElement.classList.toggle('zoomed', isZoomed());
  window.visualViewport?.addEventListener('resize', markZoomed);
  markZoomed();

  // iOS Safari ignores user-scalable=no. While zoomed in, its gestures stay on so the player can zoom back out.
  document.addEventListener('gesturestart', (event) => !isZoomed() && event.preventDefault());
  let lastTap = -Infinity;
  document.addEventListener('touchend', (event) => {
    const quick = event.timeStamp - lastTap < DOUBLE_TAP_TIME;
    lastTap = event.timeStamp;
    if (!quick || isZoomed() || !event.cancelable || event.target.closest?.('input, label')) return;
    event.preventDefault();
    const button = event.target.closest?.('button');
    const { clientX, clientY } = event.changedTouches[0];
    if (button?.contains(document.elementFromPoint(clientX, clientY))) button.click();
  }, { passive: false });
}
