import { SPORTS, formatDateLong, formatScore, knockoutMatchLabel, minutesToTime, poolLabel } from '@tournois/core';
import { getDataErrorMessage, reportMatchScore, respondMatchScore, type PlayerMatch } from '@tournois/supabase';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { ScoreForm } from '@/components/scores/score-form';
import { ErrorText, H2, LoadState, Muted, PillButton, Screen, ScreenHeader, SuccessText } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { usePlayerMatches } from '@/lib/tournament-data';
import { ShareButton } from '@/components/share/share-button';
import { createThemedStyles, fontFamily } from '@/theme';

/** « Mes matchs à valider » (minimal, avant la page joueur du lot 6). */
export default function MyMatchesScreen() {
  const t = useTranslations('playerMatches');
  const { data, loading, error, reload } = usePlayerMatches();
  const toValidate = (data ?? []).filter((m) => m.report && m.report.teamId !== m.myTeam && m.report.status === 'pending');
  const rest = (data ?? []).filter((m) => !toValidate.includes(m));
  return (
    <Screen>
      <ScreenHeader fallback="/profil" title={t('title')} />
      <Muted small>{t('intro')}</Muted>
      {!data ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : data.length === 0 ? (
        <Muted>{t('empty')}</Muted>
      ) : (
        <>
          {toValidate.length > 0 && <H2>{t('toValidate', { count: toValidate.length })}</H2>}
          {toValidate.map((m) => (
            <Card key={m.matchId} match={m} onChanged={reload} />
          ))}
          <H2>{t('all')}</H2>
          {rest.map((m) => (
            <Card key={m.matchId} match={m} onChanged={reload} />
          ))}
        </>
      )}
    </Screen>
  );
}

function Card({ match: m, onChanged }: { match: PlayerMatch; onChanged: () => void }) {
  const styles = useStyles();
  const t = useTranslations('playerMatches');
  const tShare = useTranslations('share');
  const i18n = useCoreI18n();
  const [entering, setEntering] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const stage = m.poolPosition ? poolLabel(i18n, m.poolPosition) : knockoutMatchLabel(i18n, m.phase, m.slot, m.bracket);
  const opponentReport = !!m.report && m.report.teamId !== m.myTeam;
  const canReport = m.tournament.playerScoreEntry && m.status !== 'finished' && !(opponentReport && m.report?.status === 'pending');
  const when = m.day && m.start !== null ? `${formatDateLong(i18n.locale, m.day)} · ${minutesToTime(m.start)}${m.court ? ` · ${m.court}` : ''}` : t('notScheduled');
  const respond = async (accept: boolean) => {
    try {
      await respondMatchScore(supabase, m.matchId, accept);
      setMessage({ ok: true, text: accept ? t('confirmed') : t('disputed') });
      onChanged();
    } catch (e) {
      setMessage({ ok: false, text: getDataErrorMessage(e) });
    }
  };
  return (
    <View style={styles.card}>
      <Text style={styles.kicker}>{`${m.tournament.name} · ${m.draw.name} · ${stage}`.toLocaleUpperCase(i18n.locale)}</Text>
      <Text style={styles.small}>{when}</Text>
      <Text style={[styles.team, m.myTeam === m.teamA && styles.accent]}>{m.teamAName}</Text>
      <Text style={[styles.team, m.myTeam === m.teamB && styles.accent]}>{m.teamBName}</Text>
      {m.status === 'finished' && <Text style={styles.score}>{m.finish === 'walkover' ? t('walkover') : formatScore(i18n, m.score, m.tournament.sport)}</Text>}
      {m.status === 'finished' && <ShareButton tournamentId={m.tournament.id} matchId={m.matchId} label={tShare('openResult')} />}
      {m.report && m.status !== 'finished' && (
        <View style={styles.report}>
          <Text style={styles.reportTitle}>
            {opponentReport ? t(m.report.status === 'disputed' ? 'opponentDisputed' : 'opponentProposed') : t(m.report.status === 'disputed' ? 'mineDisputed' : 'minePending')}
          </Text>
          <Text style={styles.score}>
            {m.report.finish === 'walkover'
              ? t('walkoverOf', { team: m.report.winner === m.teamA ? m.teamBName : m.teamAName })
              : formatScore(i18n, m.report.score, m.tournament.sport)}
          </Text>
          {opponentReport && m.report.status === 'pending' && (
            <View style={styles.row}>
              <PillButton label={t('confirm')} onPress={() => respond(true)} grow />
              <PillButton label={t('dispute')} variant="outline" onPress={() => respond(false)} grow />
            </View>
          )}
        </View>
      )}
      {!m.tournament.playerScoreEntry && m.status !== 'finished' && <Text style={styles.small}>{t('optionOff')}</Text>}
      {canReport && !!m.format && !entering && <PillButton label={m.report && !opponentReport ? t('edit') : t('enter')} variant="outline" onPress={() => setEntering(true)} />}
      {entering && !!m.format && (
        <ScoreForm
          format={m.format}
          sport={m.tournament.sport}
          knockout={m.phase !== 'poules'}
          allowsDraw={SPORTS[m.tournament.sport].allowsDraw}
          teamA={{ id: m.teamA, name: m.teamAName }}
          teamB={{ id: m.teamB, name: m.teamBName }}
          submitLabel={t('send')}
          note={t('sendNote')}
          onSubmit={async (input) => {
            try {
              await reportMatchScore(supabase, m.matchId, input);
              setEntering(false);
              setMessage({ ok: true, text: t('sent') });
              onChanged();
              return { ok: true };
            } catch (e) {
              return { ok: false, error: getDataErrorMessage(e) };
            }
          }}
        />
      )}
      {message && (message.ok ? <SuccessText message={message.text} /> : <ErrorText message={message.text} />)}
    </View>
  );
}

const useStyles = createThemedStyles((c) => ({
  card: { padding: 16, borderRadius: 18, backgroundColor: c.card, gap: 6 },
  kicker: { fontFamily: fontFamily.bodySemiBold, fontSize: 11, letterSpacing: 1, color: c.textMuted },
  small: { fontFamily: fontFamily.body, fontSize: 13, color: c.textMuted },
  team: { fontFamily: fontFamily.bodySemiBold, fontSize: 15, color: c.text },
  accent: { color: c.accent },
  score: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  report: { gap: 8, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: c.warningBorder, backgroundColor: c.warningSurface },
  reportTitle: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.warning },
  row: { flexDirection: 'row', gap: 8 },
}));
