/** Resolves a CSS colour the way the browser paints it, as `rgb(…)`. */
export function paint(colour: string) {
  const probe = document.createElement('span');
  probe.style.color = colour;
  document.body.append(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value;
}
