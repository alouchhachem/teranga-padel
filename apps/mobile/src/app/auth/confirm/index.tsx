import { EmailLinkScreen } from '@/components/email-link-screen';

/** Lien de confirmation d'inscription reçu par e-mail. */
export default function ConfirmScreen() {
  return <EmailLinkScreen recovery={false} />;
}
