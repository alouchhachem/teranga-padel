import { BRAND_NAME } from "@tournois/core";

export function BrandTitle({ className = "" }: { className?: string }) {
  return (
    <h1 className={`font-display leading-none text-foreground ${className}`}>
      {BRAND_NAME.start}
      <span className="text-accent">{BRAND_NAME.end}</span>
    </h1>
  );
}
