import { deletionConfirmed, deletionTransfers, formatDateArrow, sportLabel } from '@tournois/core';
import { getAccountDeletionSummary, getDataErrorMessage, type AccountDeletionSummary } from '@tournois/supabase';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocale, useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { Card, ErrorText, InfoBox, LoadState, Screen, ScreenHeader } from '@/components/tournament/ui';
import { deleteAccount, markAccountDeleted } from '@/lib/account';
import { useAuth } from '@/lib/auth';
import { useCoreI18n, useErrorText } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

/**
 * Supprimer mon compte (Profil) : ce qui sera supprimé et ce qui reste, tournois possédés (transfert à un
 * co-organisateur avec compte, ou suppression), mot de confirmation, bouton rouge. Ensuite : déconnexion et
 * retour à l'accueil avec un message.
 */
export default function DeleteAccountScreen() {
  const t = useTranslations('account.delete');
  const styles = useStyles();
  const locale = useLocale();
  const i18n = useCoreI18n();
  const errorText = useErrorText();
  const { session, signOut } = useAuth();
  const [summary, setSummary] = useState<AccountDeletionSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, string | null>>({});
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await getAccountDeletionSummary(supabase);
      setSummary(s);
      // Par défaut : transfert au premier co-organisateur (rien n'est perdu sans choix explicite).
      setChoices(Object.fromEntries(s.tournaments.map((x) => [x.id, x.candidates[0]?.userId ?? null])));
      setLoadError(null);
    } catch (e) {
      setLoadError(getDataErrorMessage(e));
    }
  }, []);

  useEffect(() => {
    // Chargement à l'ouverture (l'état change après la réponse).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const word = t('confirmWord');
  const confirmed = deletionConfirmed(typed, word, locale);

  const submit = async () => {
    if (!summary || !session || !confirmed) return;
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(session.access_token, session.user.id, deletionTransfers(summary.tournaments, choices));
    } catch (e) {
      setError(`${errorText(getDataErrorMessage(e))} ${t('failed')}`);
      setBusy(false);
      return;
    }
    // Compte supprimé : session fermée sur l'appareil, l'accueil affiche « Compte supprimé ».
    markAccountDeleted();
    await signOut({ accountDeleted: true });
  };

  if (!summary) {
    return (
      <Screen>
        <ScreenHeader fallback="/profil" kicker={t('kicker')} title={t('title')} />
        <LoadState loading={!loadError} error={loadError} onRetry={load} />
      </Screen>
    );
  }

  if (summary.anonymous) {
    return (
      <Screen>
        <ScreenHeader fallback="/profil" kicker={t('kicker')} title={t('title')} />
        <InfoBox>{t('anonymous')}</InfoBox>
      </Screen>
    );
  }

  const transfers = deletionTransfers(summary.tournaments, choices);
  // Lignes à zéro masquées (« Aucun pronostic » : rien à supprimer).
  const counted = [
    ['removedDevices', summary.pushTokens],
    ['removedPredictions', summary.predictions],
    ['removedFollows', summary.follows],
    ['removedPhotos', summary.photos],
    ['removedRoles', summary.staffRoles],
  ] as const;
  const removed = [
    t('removedAccount', { email: session?.user.email ?? '' }),
    ...counted.filter(([, count]) => count > 0).map(([key, count]) => t(key, { count })),
    t('removedMisc'),
  ];
  const kept = [
    t('keptTeams', { count: summary.teams }),
    t('keptFeedback', { count: summary.feedback }),
    t('keptScores'),
    ...(Object.keys(transfers).length ? [t('keptTransferred')] : []),
  ];

  return (
    <Screen>
      <ScreenHeader fallback="/profil" kicker={t('kicker')} title={t('title')} />
      <Text style={styles.intro}>{t('intro')}</Text>

      <Card style={styles.block}>
        <Text style={styles.blockTitle}>{t('removedTitle')}</Text>
        {removed.map((line) => (
          <View key={line} style={styles.line}>
            <Text style={styles.cross} aria-hidden>
              ✕
            </Text>
            <Text style={styles.lineText}>{line}</Text>
          </View>
        ))}
      </Card>
      <Card style={styles.block}>
        <Text style={styles.blockTitle}>{t('keptTitle')}</Text>
        {kept.map((line) => (
          <View key={line} style={styles.line}>
            <Text style={styles.check} aria-hidden>
              ✓
            </Text>
            <Text style={styles.lineText}>{line}</Text>
          </View>
        ))}
      </Card>
      <InfoBox>{t('filesDelay')}</InfoBox>

      <Text style={styles.h2} accessibilityRole="header">
        {t('tournamentsTitle')}
      </Text>
      {summary.tournaments.length === 0 ? (
        <Card style={styles.block}>
          <Text style={styles.muted}>{t('tournamentsNone')}</Text>
        </Card>
      ) : (
        <>
          <Text style={styles.muted}>{t('tournamentsIntro')}</Text>
          {summary.tournaments.map((x) => {
            const choice = choices[x.id] ?? null;
            const target = x.candidates.find((c) => c.userId === choice);
            return (
              <Card key={x.id} style={styles.block}>
                <Text style={styles.tournamentName}>{x.name}</Text>
                <Text style={styles.small}>
                  {sportLabel(i18n, x.sport)} · {formatDateArrow(locale, x.startsOn, x.endsOn)} · {t('tournamentStats', { teams: x.teams, photos: x.photos })}
                </Text>
                {x.candidates.length === 0 ? (
                  <Text style={styles.dangerBox}>{t('noCandidate')}</Text>
                ) : (
                  <View role="radiogroup" accessibilityLabel={t('choiceLabel', { name: x.name })} style={styles.options}>
                    {x.candidates.map((c) => (
                      <Option
                        key={c.userId}
                        label={t('choiceTransfer', { name: c.name })}
                        selected={choice === c.userId}
                        onPress={() => setChoices((s) => ({ ...s, [x.id]: c.userId }))}
                      />
                    ))}
                    <Option danger label={t('choiceDelete')} selected={choice === null} onPress={() => setChoices((s) => ({ ...s, [x.id]: null }))} />
                    <Text style={target ? styles.small : styles.dangerText}>{target ? t('willTransfer', { name: target.name }) : t('willDelete')}</Text>
                  </View>
                )}
              </Card>
            );
          })}
        </>
      )}

      <View style={styles.confirm}>
        <TextField
          label={t('confirmLabel', { word })}
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="characters"
          autoComplete="off"
          error={typed.trim() && !confirmed ? t('confirmMismatch', { word }) : undefined}
        />
        <ErrorText message={error} />
        <Button label={t('submit')} variant="danger" onPress={() => void submit()} loading={busy} disabled={!confirmed} />
      </View>
    </Screen>
  );
}

function Option({ label, selected, onPress, danger }: { label: string; selected: boolean; onPress: () => void; danger?: boolean }) {
  const styles = useStyles();
  return (
    <Pressable
      role="radio"
      aria-checked={selected}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && (danger ? styles.optionDanger : styles.optionSelected), pressed && styles.pressed]}>
      <View style={[styles.radio, selected && (danger ? styles.radioDanger : styles.radioSelected)]}>{selected && <View style={styles.radioDot} />}</View>
      <Text style={styles.optionText}>{label}</Text>
    </Pressable>
  );
}

const useStyles = createThemedStyles((c) => ({
  intro: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, lineHeight: 21, color: c.danger },
  block: { padding: 18, gap: 8 },
  blockTitle: { fontFamily: fontFamily.display, fontSize: 18, lineHeight: 23, color: c.text },
  line: { flexDirection: 'row', gap: 8 },
  cross: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, lineHeight: 20, color: c.danger },
  check: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, lineHeight: 20, color: c.accent },
  lineText: { flex: 1, fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  h2: { marginTop: 4, fontFamily: fontFamily.display, fontSize: 20, lineHeight: 25, color: c.text },
  muted: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  tournamentName: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  dangerText: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.danger },
  dangerBox: {
    fontFamily: fontFamily.body,
    fontSize: 13,
    lineHeight: 18,
    color: c.danger,
    backgroundColor: c.background,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  options: { gap: 6 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.fieldBorder,
  },
  optionSelected: { borderColor: c.accent, backgroundColor: c.glow },
  optionDanger: { borderColor: c.danger },
  pressed: { opacity: 0.8 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: c.accent, backgroundColor: c.accent },
  radioDanger: { borderColor: c.danger, backgroundColor: c.danger },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.card },
  optionText: { flex: 1, fontFamily: fontFamily.body, fontSize: 15, color: c.text },
  confirm: { gap: 12, padding: 18, borderRadius: 18, borderWidth: 1, borderColor: c.danger },
}));
