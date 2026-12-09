import { notFound } from "next/navigation";

/** Adresse inconnue : page 404 traduite (`[locale]/not-found.tsx`). */
export default function UnknownPage() {
  notFound();
}
