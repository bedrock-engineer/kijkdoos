const START = 60;
const STEP = 2;

/**
 * Makes the separator between two panes draggable, and movable with the arrow keys. A double click
 * puts it back. It sets `--share` on the panes: the width of the first one in percent.
 */
export function splitter(separator: HTMLElement, panes: HTMLElement): void {
  let share: number;
  const set = (next: number) => {
    share = Math.min(80, Math.max(20, next));
    panes.style.setProperty("--share", `${share}%`);
    separator.setAttribute("aria-valuenow", `${Math.round(share)}`);
  };
  set(START);

  separator.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    // Or the viewer and the map take the moves over their own panes
    separator.setPointerCapture(event.pointerId);
  });
  separator.addEventListener("pointermove", (event) => {
    if (separator.hasPointerCapture(event.pointerId)) {
      const { left, width } = panes.getBoundingClientRect();
      set(((event.clientX - separator.offsetWidth / 2 - left) / width) * 100);
    }
  });
  separator.addEventListener("dblclick", () => set(START));
  separator.addEventListener("keydown", ({ key }) => {
    if (key === "ArrowLeft" || key === "ArrowRight") {
      set(share + (key === "ArrowLeft" ? -STEP : STEP));
    }
  });
}
