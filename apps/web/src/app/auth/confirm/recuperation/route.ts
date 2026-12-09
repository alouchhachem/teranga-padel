import type { NextRequest } from "next/server";
import { handleEmailLink } from "@/lib/auth-confirm";

/** Lien « mot de passe oublié » : ouvre la session puis mène à « Nouveau mot de passe ». */
export function GET(request: NextRequest) {
  return handleEmailLink(request, true);
}
