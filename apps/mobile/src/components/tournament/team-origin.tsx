import { teamOriginLabel, type TeamContact, type TeamOrigin } from '@tournois/core';
import { Linking, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { useCoreI18n } from '@/lib/i18n';
import { createThemedStyles, fontFamily } from '@/theme';

/*
 * Origine d'une équipe et contact (maquette Inscription-Orga), comme sur le site : seulement pour l'organisateur et
 * les co-organisateurs (la base ne renvoie rien aux autres, `get_team_contacts`).
 */

/** « Sans compte » / « Compte » / « Sans compte → compte créé » (rien pour une saisie manuelle). */
export function OriginBadge({ origin }: { origin: TeamOrigin | null | undefined }) {
  const styles = useStyles();
  const i18n = useCoreI18n();
  if (!origin || origin === 'manual') return null;
  return (
    <View style={[styles.badge, origin === 'guest' ? styles.badgeGuest : styles.badgeAccount]}>
      <Text style={[styles.badgeText, origin === 'guest' ? styles.badgeGuestText : styles.badgeAccountText]}>{teamOriginLabel(i18n, origin)}</Text>
    </View>
  );
}

/** Étiquette puis « ✉ e-mail · ☎ téléphone » (toucher : écrire ou appeler). */
export function OriginContact({ contact }: { contact: Partial<TeamContact> & { origin: TeamOrigin | null | undefined } }) {
  const styles = useStyles();
  const t = useTranslations('registration.contacts');
  if (!contact.origin) return null;
  const open = (url: string) => Linking.openURL(url).catch(() => {});
  if (contact.origin === 'manual') {
    return contact.phone ? (
      <Text style={styles.meta} accessibilityLabel={`${t('phoneLabel')} ${contact.phone}`}>
        ☎ {contact.phone}
      </Text>
    ) : null;
  }
  const email =
    contact.origin === 'account' ? t('viaAccount') : contact.origin === 'linked' && contact.email ? t('linkedEmail', { email: contact.email }) : (contact.email ?? '—');
  return (
    <View style={styles.wrap}>
      <OriginBadge origin={contact.origin} />
      <Text style={styles.meta}>
        <Text
          accessibilityLabel={`${t('emailLabel')} ${email}`}
          onPress={contact.origin === 'guest' && contact.email ? () => open(`mailto:${contact.email}`) : undefined}>
          ✉ {email}
        </Text>
        {contact.origin !== 'linked' && (
          <Text
            accessibilityLabel={`${t('phoneLabel')} ${contact.phone ?? '—'}`}
            onPress={contact.phone ? () => open(`tel:${contact.phone!.replace(/[^+\d]/g, '')}`) : undefined}>
            {' · ☎ '}
            {contact.phone ?? '—'}
          </Text>
        )}
      </Text>
    </View>
  );
}

/** Rappel sous une liste qui contient une équipe sans compte, et mention de confidentialité des contacts. */
export function GuestTeamsNote({ hasGuest, hasContacts }: { hasGuest: boolean; hasContacts: boolean }) {
  const styles = useStyles();
  const t = useTranslations('registration.contacts');
  if (!hasGuest && !hasContacts) return null;
  return (
    <View style={styles.note}>
      {hasGuest && (
        <Text style={styles.reminder}>{t.rich('guestReminder', { b: (chunks) => <Text style={styles.bold}>{chunks}</Text> })}</Text>
      )}
      {hasContacts && <Text style={styles.meta}>{t('privateNote')}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  badge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  badgeGuest: { backgroundColor: c.warningSurface },
  badgeAccount: { backgroundColor: c.glow },
  badgeText: { fontFamily: fontFamily.bodySemiBold, fontSize: 12 },
  badgeGuestText: { color: c.warning },
  badgeAccountText: { color: c.accent },
  meta: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted, flexShrink: 1 },
  note: { gap: 8 },
  reminder: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 19, color: c.text, backgroundColor: c.warningSurface, borderRadius: 14, padding: 12 },
  bold: { fontFamily: fontFamily.bodySemiBold },
}));
