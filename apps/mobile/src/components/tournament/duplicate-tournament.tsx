import { duplicateName, duplicateStartDate, duplicateTournamentSchema, formatDateRange, isIsoDate, shiftedEndDate, validateFields } from '@tournois/core';
import { duplicateTournament, getDataErrorMessage } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { FormMessage, TextField } from '@/components/form';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { createThemedStyles, fontFamily } from '@/theme';

import { DateField } from './date-fields';
import { Card, CheckRow, Muted, SuccessText } from './ui';

/**
 * « Dupliquer ce tournoi » (Paramètres ; organisateur et co-organisateurs) : nouveau nom (année suivante ou
 * « (copie) »), nouvelle date de début (jours, plages horaires, terrains et tableaux décalés d'autant),
 * « Reprendre les équipes » (désactivé par défaut). La copie est un brouillon, ouvert aussitôt.
 */
export function DuplicateTournament({ tournament }: { tournament: { id: string; name: string; startsOn: string; endsOn: string } }) {
  const styles = useStyles();
  const t = useTranslations('duplicate');
  const [open, setOpen] = useState(false);
  return (
    <>
      <Text style={styles.h2}>{t('title')}</Text>
      <Muted small>{t('text')}</Muted>
      <Button label={t('button')} variant="outline" onPress={() => setOpen(true)} />
      {open && <DuplicateSheet tournament={tournament} onClose={() => setOpen(false)} />}
    </>
  );
}

function DuplicateSheet({ tournament, onClose }: { tournament: { id: string; name: string; startsOn: string; endsOn: string }; onClose: () => void }) {
  const styles = useStyles();
  const t = useTranslations('duplicate');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(() => duplicateName(i18n, tournament.name));
  const [startsOn, setStartsOn] = useState(() => duplicateStartDate(tournament.name, tournament.startsOn));
  const [copyTeams, setCopyTeams] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const endsOn = isIsoDate(startsOn) ? shiftedEndDate(tournament.startsOn, tournament.endsOn, startsOn) : null;

  const submit = async () => {
    setMessage(null);
    const check = validateFields(duplicateTournamentSchema, { name, startsOn, copyTeams });
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const id = await duplicateTournament(supabase, tournament.id, check.data);
      setMessage({ tone: 'success', text: t('done') });
      onClose();
      router.replace({ pathname: '/tournoi/[id]', params: { id } });
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={common('close')}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 24 }]} onPress={() => {}}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetContent}>
            <Text style={styles.sheetTitle} accessibilityRole="header">
              {t('dialogTitle', { name: tournament.name })}
            </Text>
            <TextField label={t('name')} value={name} maxLength={80} onChangeText={setName} error={errors.name} />
            <DateField label={t('startsOn')} value={startsOn} onChange={setStartsOn} error={errors.startsOn} />
            {!!endsOn && <Muted small>{t('dates', { range: formatDateRange(i18n, startsOn, endsOn, true, true) })}</Muted>}
            <Card>
              <CheckRow label={t('copyTeams')} hint={t('copyTeamsHint')} checked={copyTeams} onChange={setCopyTeams} last />
            </Card>
            <Muted small>{t('notCopied')}</Muted>
            {message?.tone === 'error' ? <FormMessage message={message.text} /> : <SuccessText message={message?.text} />}
            <Button label={busy ? t('busy') : t('submit')} onPress={submit} loading={busy} />
            <Button label={common('cancel')} variant="outline" onPress={onClose} />
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = createThemedStyles((c) => ({
  h2: { fontFamily: fontFamily.display, fontSize: 20, color: c.text, marginTop: 4 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '92%', alignSelf: 'center', paddingTop: 20, paddingHorizontal: 20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: c.card },
  sheetContent: { gap: 12 },
  sheetTitle: { fontFamily: fontFamily.display, fontSize: 20, color: c.text },
}));
