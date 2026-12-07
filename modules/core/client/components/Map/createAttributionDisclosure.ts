export default function createAttributionDisclosure(
  attribution: HTMLElement,
  label: string,
) {
  const disclosure = document.createElement('details');
  disclosure.className = 'map-attribution';
  const summary = document.createElement('summary');
  summary.setAttribute('aria-label', label);
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'i';
  summary.append(icon);
  disclosure.append(summary, attribution);
  return disclosure;
}
