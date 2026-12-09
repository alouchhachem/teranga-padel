import Link from "next/link";

type Props = {
  href: string;
  children: React.ReactNode;
  variant?: "primary" | "outline";
};

export function ButtonLink({ href, children, variant = "primary" }: Props) {
  const styles =
    variant === "primary"
      ? "bg-accent text-on-accent hover:brightness-110"
      : "border border-line text-foreground hover:bg-foreground/5";
  return (
    <Link
      href={href}
      className={`flex h-14 items-center justify-center rounded-full px-6 font-display text-[15px] uppercase tracking-wider transition active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${styles}`}
    >
      {children}
    </Link>
  );
}
