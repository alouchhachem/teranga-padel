import {
  capitalize,
  drawKindLabel,
  emptyTeamForm,
  formatMoney,
  formatNumber,
  participantNoun,
  teamFormFrom,
  teamFormLabels,
  teamFormReady,
  teamFormWeight,
  teamSchema,
  validateFields,
  type Currency,
  type DrawKind,
  type PaymentStatus,
  type TeamContact,
  type TeamFormValues,
} from '@tournois/core';
import { addWaitlistTeam, getDataErrorMessage, getPaymentsData, saveTeam, setDrawTeamsPublic, type RankedTeam } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslations } from 'use-intl';

import { useScreenTopPadding } from '@/components/auth-screen';
import { Button } from '@/components/button';
import { StatusPill } from '@/components/payments/status-pill';
import { RegistrationCard, RegistrationRequests } from '@/components/tournament/registration';
import { OriginContact } from '@/components/tournament/team-origin';
import { WaitlistSection, deleteTeamAndNotify } from '@/components/tournament/waitlist';
import { ErrorText, H2, LoadState, Muted, PillButton, ScreenHeader, SmallInput, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useDrawWithTeams, useRouteParam, useTournament } from '@/lib/tournament-data';
import { useData } from '@/lib/use-data';
import { createThemedStyles, fontFamily } from '@/theme';

/** Équipes d'un tableau (maquette Equipes-Saisie) : simple, double ou équipe nommée. */
export default function DrawTeamsScreen() {
  const router = useRouter();
  const id = useRouteParam('id');
  const drawId = useRouteParam('drawId');
  const styles = useStyles();
  const page = useTranslations('teams.page');
  const i18n = useCoreI18n();
  const paddingTop = useScreenTopPadding();
  const insets = useSafeAreaInsets();
  const tournament = useTournament(id);
  const { data, loading, error, reload } = useDrawWithTeams(drawId);
  // Statut de paiement (indicateur discret) : organisateur et co-organisateurs seulement.
  const canManagePayments = canEditTournament(tournament.data?.myRole);
  const payments = useData(`paiements-equipes:${id}:${canManagePayments}`, () => (canManagePayments ? getPaymentsData(supabase, id) : Promise.resolve(null)));

  if (!data) {
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={[styles.content, { paddingTop }]}>
          <ScreenHeader title={i18n.t('core.fields.teams')} />
          <LoadState loading={loading} error={error} onRetry={reload} />
        </ScrollView>
      </View>
    );
  }
  const { draw, teams, requests, generation, waitlist } = data;
  const full = draw.registeredTeams + draw.reservedTeams >= draw.teamCount;
  // Liste d'attente : affichée dès qu'elle a des équipes, ou quand le tableau est complet.
  const showWaitlist = full || waitlist.length > 0;
  const generated = generation.pools.length > 0;
  const canEdit = canEditTournament(tournament.data?.myRole);
  const noun = participantNoun(i18n, draw.kind);
  const kindLabel = drawKindLabel(i18n, draw.kind, 'short');
  return (
    <View style={styles.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingTop, paddingBottom: insets.bottom + 32 }]}>
        <ScreenHeader
          fallback={{ pathname: '/tournoi/[id]/tableaux', params: { id } }}
          kicker={`${draw.name} · ${kindLabel}`}
          title={capitalize(noun, i18n.locale)}
          titleAccent={`${teams.length}/${draw.teamCount}`}
        />
        <View style={styles.buttons}>
          <PillButton
            label={generated ? page('viewPools') : canEdit ? page('generatePools') : page('pools')}
            onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/poules', params: { id, drawId } })}
          />
          {generated && (
            <PillButton
              label={page('drawMatches')}
              variant="outline"
              onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/matchs', params: { id, drawId } })}
            />
          )}
        </View>
        {draw.registrationLink && tournament.data && (
          <RegistrationCard
            key={`${draw.id}:${draw.registrationOpen}`}
            draw={draw}
            publicSlug={tournament.data.publicSlug}
            published={tournament.data.status === 'published'}
            canEdit={canEdit}
            onChanged={reload}
          />
        )}
        {draw.registrationLink && (
          <RegistrationRequests drawId={draw.id} kind={draw.kind} requests={requests} canEdit={canEdit} full={full} onChanged={reload} />
        )}
        {showWaitlist && (
          <WaitlistSection
            draw={{
              id: draw.id,
              kind: draw.kind,
              teamCount: draw.teamCount,
              confirmed: draw.registeredTeams,
              reserved: draw.reservedTeams,
              autoAccept: draw.waitlistAutoAccept,
              generated,
            }}
            teams={waitlist}
            canEdit={canEdit}
            onChanged={reload}
          />
        )}
        <TeamsEditor
          key={draw.id}
          draw={{ id: draw.id, kind: draw.kind, teamCount: draw.teamCount, teamsPublic: draw.teamsPublic, reservedTeams: draw.reservedTeams }}
          teams={teams}
          contacts={data?.contacts}
          canEdit={canEdit}
          published={tournament.data?.status === 'published'}
          onChanged={async () => {
            await reload();
            await payments.reload();
          }}
          payments={(() => {
            const rows = payments.data?.board.rows.filter((r) => r.drawId === draw.id) ?? [];
            return rows.length && payments.data
              ? { currency: payments.data.currency, byTeam: Object.fromEntries(rows.map((r) => [r.teamId, { status: r.status, paid: r.paid }])) }
              : undefined;
          })()}
        />
      </ScrollView>
    </View>
  );
}

function TeamsEditor({
  draw,
  teams,
  canEdit,
  published,
  onChanged,
  payments,
  contacts,
}: {
  draw: { id: string; kind: DrawKind; teamCount: number; teamsPublic: boolean; reservedTeams: number };
  teams: RankedTeam[];
  /** Origine et contact par équipe (organisateur et co-organisateurs seulement) */
  contacts?: Record<string, TeamContact>;
  canEdit: boolean;
  published: boolean;
  onChanged: () => Promise<void> | void;
  /** Statut de paiement par équipe (organisation seulement, tableau payant) */
  payments?: { currency: Currency; byTeam: Record<string, { status: PaymentStatus; paid: number }> };
}) {
  const styles = useStyles();
  const t = useTranslations('teams.manager');
  const pt = useTranslations('payments');
  const wt = useTranslations('waitlist.manager');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const kind = draw.kind;
  const labels = teamFormLabels(i18n, kind);
  const [form, setForm] = useState<TeamFormValues>(() => emptyTeamForm(kind));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showRoster, setShowRoster] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [teamsPublic, setTeamsPublic] = useState(draw.teamsPublic);
  const [busy, setBusy] = useState(false);

  // Tableau complet : la saisie ajoute l'équipe à la fin de la liste d'attente.
  const full = teams.length + draw.reservedTeams >= draw.teamCount && !editingId;
  const weight = teamFormWeight(i18n, kind, form);
  const ready = teamFormReady(kind, form);

  const reset = () => {
    setForm(emptyTeamForm(kind));
    setEditingId(null);
    setShowRoster(false);
    setErrors({});
  };

  const submit = async () => {
    setMessage(null);
    const check = validateFields(teamSchema(kind), form);
    if (!check.success) {
      setErrors(check.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      if (full) await addWaitlistTeam(supabase, draw.id, check.data);
      else await saveTeam(supabase, draw.id, editingId, check.data);
      setMessage({ tone: 'success', text: full ? wt('added', { kind }) : editingId ? t('updated', { kind }) : t('added', { kind }) });
      reset();
      await onChanged();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (teamId: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteTeamAndNotify(teamId, draw.id);
      setConfirmDelete(null);
      if (editingId === teamId) reset();
      setMessage({ tone: 'success', text: t('deleted', { kind }) });
      await onChanged();
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const togglePublic = async (value: boolean) => {
    setTeamsPublic(value);
    try {
      await setDrawTeamsPublic(supabase, draw.id, value);
    } catch (e) {
      setTeamsPublic(!value);
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    }
  };

  const setPlayer = (index: number, patch: Partial<{ name: string; seed: string }>) =>
    setForm((f) => ({ ...f, players: f.players.map((p, i) => (i === index ? { ...p, ...patch } : p)) }));

  return (
    <>
      <SwitchRow
        label={t('publicLabel')}
        hint={teamsPublic ? t('publicHint', { kind, published: published ? 'yes' : 'no' }) : t('hiddenHint')}
        value={teamsPublic}
        onChange={togglePublic}
        disabled={!canEdit}
      />

      {canEdit && (
        <View style={styles.formCard}>
          <Text style={styles.formTitle}>{editingId ? t('editTitle', { kind }) : labels.title}</Text>
          {full && <Text style={styles.fullNote}>{wt('fullHint')}</Text>}
          <>
              <View style={styles.headRow}>
                <Text style={[styles.headLabel, styles.flex]}>{kind === 'team' ? t('teamName') : labels.playerLabel(0)}</Text>
                <Text style={[styles.headLabel, styles.seedCol]}>
                  {t('seed')} <Text style={styles.light}>{t('optionalShort')}</Text>
                </Text>
              </View>
              {kind === 'team' ? (
                <>
                  <View style={styles.inputRow}>
                    <SmallInput
                      value={form.name}
                      onChangeText={(name) => setForm({ ...form, name })}
                      accessibilityLabel={t('teamName')}
                      placeholder={t('teamNamePlaceholder')}
                      invalid={!!errors.name}
                      style={styles.flex}
                    />
                    <SmallInput
                      value={form.seed}
                      onChangeText={(seed) => setForm({ ...form, seed })}
                      accessibilityLabel={t('teamSeed')}
                      placeholder="—"
                      keyboardType="number-pad"
                      center
                      invalid={!!errors.seed}
                      style={styles.seedCol}
                    />
                  </View>
                  <ErrorText message={errors.name ?? errors.seed} />
                  {showRoster ? (
                    <View style={styles.roster}>
                      <Text style={styles.headLabel}>{t('roster')}</Text>
                      {form.players.map((p, i) => (
                        <View key={i} style={styles.inputRow}>
                          <SmallInput
                            value={p.name}
                            onChangeText={(name) => setPlayer(i, { name })}
                            accessibilityLabel={labels.playerLabel(i)}
                            placeholder={t('playerPlaceholder')}
                            style={styles.flex}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('removePlayer', { number: i + 1 })}
                            onPress={() => setForm((f) => ({ ...f, players: f.players.filter((_, j) => j !== i) }))}
                            style={styles.removeButton}>
                            <Text style={styles.removeText}>×</Text>
                          </Pressable>
                        </View>
                      ))}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setForm((f) => ({ ...f, players: [...f.players, { name: '', seed: '' }] }))}
                        style={styles.addPlayer}>
                        <Text style={styles.link}>+ {t('addPlayer')}</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <Text
                      accessibilityRole="button"
                      onPress={() => {
                        setShowRoster(true);
                        if (!form.players.length) setForm((f) => ({ ...f, players: [{ name: '', seed: '' }] }));
                      }}
                      style={styles.link}>
                      + {t('addPlayers')}
                    </Text>
                  )}
                </>
              ) : (
                form.players.map((p, i) => (
                  <View key={i} style={styles.playerBlock}>
                    <View style={styles.inputRow}>
                      <SmallInput
                        value={p.name}
                        onChangeText={(name) => setPlayer(i, { name })}
                        accessibilityLabel={labels.playerLabel(i)}
                        placeholder={t('playerPlaceholder')}
                        invalid={!!errors[`players.${i}.name`]}
                        style={styles.flex}
                      />
                      <SmallInput
                        value={p.seed}
                        onChangeText={(seed) => setPlayer(i, { seed })}
                        accessibilityLabel={t('playerSeed', { number: i + 1 })}
                        placeholder="—"
                        keyboardType="number-pad"
                        center
                        invalid={!!errors[`players.${i}.seed`]}
                        style={styles.seedCol}
                      />
                    </View>
                    <ErrorText message={errors[`players.${i}.name`] ?? errors[`players.${i}.seed`]} />
                  </View>
                ))
              )}
              <View style={styles.weight}>
                <Text style={styles.weightTitle}>{weight.title}</Text>
                <Text style={styles.weightValue}>{weight.label}</Text>
              </View>
              <Button label={full ? wt('add') : editingId ? labels.save : labels.add} onPress={submit} loading={busy} disabled={!ready} />
              {!!editingId && (
                <Text accessibilityRole="button" onPress={reset} style={styles.cancel}>
                  {t('cancelEdit')}
                </Text>
              )}
              <Text style={styles.help}>
                {kind === 'team' ? t('seedHelpTeam') : t('seedHelpPlayers', { example: formatNumber(i18n.locale, 1250) })}
              </Text>
          </>
        </View>
      )}

      {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}

      <H2 aside={t('seedLegend')}>{t('rankedTitle', { kind })}</H2>
      {teams.length === 0 ? (
        <View style={styles.list}>
          <View style={styles.empty}>
            <Muted>{t('empty', { kind })}</Muted>
          </View>
        </View>
      ) : (
        <View style={styles.list}>
          {teams.map((team, i) => (
            <View key={team.id} style={[styles.team, i < teams.length - 1 && styles.divider, editingId === team.id && styles.editing]}>
              <View style={styles.teamRow}>
                <View style={styles.ts}>
                  <Text style={styles.tsText}>{i18n.t('core.seedBadge', { rank: team.ts })}</Text>
                </View>
                <View style={styles.flex}>
                  {kind === 'team' ? (
                    <>
                      <Text style={styles.teamLine}>
                        <Text style={styles.strong}>{team.name}</Text>
                        <Text style={styles.mutedText}> · {team.seed === null ? t('noSeed') : t('seedValue', { seed: formatNumber(i18n.locale, team.seed) })}</Text>
                      </Text>
                      {team.players.length > 0 && (
                        <Text style={styles.roster2} numberOfLines={1}>
                          {team.players.map((p) => p.fullName).join(', ')}
                        </Text>
                      )}
                    </>
                  ) : (
                    <>
                      {!!team.name && (
                        <Text style={[styles.teamLine, styles.strong]} numberOfLines={1}>
                          {team.name}
                        </Text>
                      )}
                      {team.players.map((p) => (
                        <Text key={p.id} style={styles.teamLine} numberOfLines={1}>
                          <Text style={team.name ? undefined : styles.strong}>{p.fullName}</Text>
                          <Text style={styles.mutedText}> · {p.seed === null ? t('noSeed') : formatNumber(i18n.locale, p.seed)}</Text>
                        </Text>
                      ))}
                    </>
                  )}
                  {!!contacts?.[team.id] && contacts[team.id].origin !== 'manual' && <OriginContact contact={contacts[team.id]} />}
                </View>
                {payments?.byTeam[team.id] && (
                  <StatusPill
                    status={payments.byTeam[team.id].status}
                    label={pt('teamBadge', { status: i18n.t(`core.payments.status.${payments.byTeam[team.id].status}`) })}
                  />
                )}
                <View style={styles.weightCol}>
                  <Text style={styles.weightLabel}>{t('weight')}</Text>
                  <Text style={[styles.weightNumber, team.weight === null && styles.mutedText]}>{formatNumber(i18n.locale, team.weight)}</Text>
                </View>
              </View>
              {canEdit &&
                (confirmDelete === team.id ? (
                  <View style={styles.actions}>
                    <Text style={[styles.teamLine, styles.flex]}>
                      {t('deleteConfirm', { team: team.displayName })}
                      {payments && (payments.byTeam[team.id]?.paid ?? 0) !== 0
                        ? ` ${pt('deleteKeepsPayments', { amount: formatMoney(i18n.locale, payments.byTeam[team.id].paid, payments.currency) })}`
                        : ''}
                    </Text>
                    <PillButton label={common('delete')} onPress={() => remove(team.id)} disabled={busy} />
                    <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirmDelete(null)} />
                  </View>
                ) : (
                  <View style={styles.links}>
                    <Text
                      accessibilityRole="button"
                      accessibilityLabel={t('editTeam', { team: team.displayName })}
                      onPress={() => {
                        setEditingId(team.id);
                        setForm(teamFormFrom(kind, team));
                        setShowRoster(kind === 'team' && team.players.length > 0);
                        setErrors({});
                        setMessage(null);
                      }}
                      style={styles.link}>
                      {common('edit')}
                    </Text>
                    <Text
                      accessibilityRole="button"
                      accessibilityLabel={t('deleteTeam', { team: team.displayName })}
                      onPress={() => setConfirmDelete(team.id)}
                      style={styles.danger}>
                      {common('delete')}
                    </Text>
                  </View>
                ))}
            </View>
          ))}
        </View>
      )}
    </>
  );
}

const useStyles = createThemedStyles((c) => ({
  root: { flex: 1, backgroundColor: c.background },
  content: { width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 20, gap: 14 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flex: { flex: 1 },
  formCard: { padding: 16, borderRadius: 20, backgroundColor: c.card, gap: 10 },
  formTitle: { fontFamily: fontFamily.display, fontSize: 18, color: c.text },
  headRow: { flexDirection: 'row', gap: 8 },
  headLabel: { fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.textMuted },
  light: { fontFamily: fontFamily.body },
  seedCol: { width: 88 },
  inputRow: { flexDirection: 'row', gap: 8 },
  playerBlock: { gap: 4 },
  roster: { gap: 8 },
  removeButton: { width: 44, alignItems: 'center', justifyContent: 'center' },
  removeText: { fontSize: 18, color: c.textMuted },
  addPlayer: { height: 44, borderRadius: 12, borderWidth: 2, borderStyle: 'dashed', borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  weight: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: c.glow },
  weightTitle: { flex: 1, fontFamily: fontFamily.bodySemiBold, fontSize: 13, color: c.text },
  weightValue: { fontFamily: fontFamily.display, fontSize: 18, color: c.accent },
  cancel: { textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.textMuted },
  help: { fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  fullNote: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.warningBorder,
    backgroundColor: c.warningSurface,
    fontFamily: fontFamily.body,
    fontSize: 14,
    lineHeight: 20,
    color: c.warning,
  },
  list: { borderRadius: 18, backgroundColor: c.card },
  empty: { padding: 16 },
  team: { paddingVertical: 12, paddingHorizontal: 14, gap: 6 },
  editing: { backgroundColor: c.glow },
  divider: { borderBottomWidth: 1, borderBottomColor: c.borderSubtle },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ts: { minWidth: 44, paddingVertical: 4, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center' },
  tsText: { fontFamily: fontFamily.display, fontSize: 14, color: c.onAccent },
  teamLine: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  strong: { fontFamily: fontFamily.bodySemiBold, color: c.text },
  mutedText: { color: c.textMuted },
  roster2: { fontFamily: fontFamily.body, fontSize: 12, color: c.textMuted },
  weightCol: { alignItems: 'flex-end' },
  weightLabel: { fontFamily: fontFamily.body, fontSize: 11, color: c.textMuted },
  weightNumber: { fontFamily: fontFamily.display, fontSize: 17, color: c.accent },
  links: { flexDirection: 'row', gap: 18, paddingLeft: 56 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  link: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.accent },
  danger: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
}));
