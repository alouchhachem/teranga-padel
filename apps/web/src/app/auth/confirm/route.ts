import type { NextRequest } from "next/server";
import { handleEmailLink } from "@/lib/auth-confirm";

/** Lien de confirmation d'inscription (voir lib/auth-confirm.ts). */
export function GET(request: NextRequest) {
  return handleEmailLink(request, false);
}
