import { useMemo } from "react";
import { qrCode } from "@tournois/core";

/**
 * QR code dessiné en SVG (calculé localement, sans service externe). Modules foncés en `currentColor`
 * sur un fond clair : toujours lisible, quel que soit le thème. `margin` : marge claire en modules.
 */
export function QrCode({ value, label, className, margin = 2 }: { value: string; label: string; className?: string; margin?: number }) {
  const qr = useMemo(() => qrCode(value), [value]);
  const box = qr.size + margin * 2;
  return (
    <svg viewBox={`${-margin} ${-margin} ${box} ${box}`} role="img" aria-label={label} className={className} shapeRendering="crispEdges">
      <rect x={-margin} y={-margin} width={box} height={box} fill="#FFFFFF" />
      <path d={qr.path} fill="#0B2423" />
    </svg>
  );
}
