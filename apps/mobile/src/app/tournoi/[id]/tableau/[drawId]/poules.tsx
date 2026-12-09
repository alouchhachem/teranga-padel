import {
  POOL_METHODS,
  buildDrawGeneration,
  drawKindLabel,
  formatNumber,
  participantCount,
  poolLabel,
  poolMatchCount,
  poolMethodLabel,
  poolName,
  poolWeight,
  randomSeed,
  shortTeamName,
  type PoolMethod,
} from '@tournois/core';
import { clearDrawGeneration, getDataErrorMessage, saveDrawGeneration, swapPoolTeams, type RankedTeam } from '@tournois/supabase';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useTranslations } from 'use-intl';

import { Button } from '@/components/button';
import { ErrorText, H2, InfoBox, LoadState, Muted, PillButton, Screen, ScreenHeader, SuccessText, SwitchRow } from '@/components/tournament/ui';
import { useCoreI18n } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { canEditTournament, useDrawWithTeams, useRouteParam, useTournament } from '@/lib/tournament-data';
import { createThemedStyles, fontFamily } from '@/theme';

type PoolView = { key: string; name: string; teams: RankedTeam[] };

/** Génération des poules (maquette Poules-Generation), puis poules enregistrées avec échange d'équipes. */
export default function DrawPoolsScreen() {
  const router = useRouter();
  const styles = useStyles();
  const t = useTranslations('pools.generator');
  const page = useTranslations('pools.page');
  const common = useTranslations('common');
  const i18n = useCoreI18n();
  const id = useRouteParam('id');
  const drawId = useRouteParam('drawId');
  const tournament = useTournament(id);
  const { data, loading, error, reload } = useDrawWithTeams(drawId);
  const [editing, setEditing] = useState<boolean | null>(null);
  const [method, setMethod] = useState<PoolMethod>('serpentin');
  const [protect, setProtect] = useState(true);
  const [seed, setSeed] = useState(7);
  const [confirm, setConfirm] = useState<'regen' | 'clear' | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const draw = data?.draw;
  const teams = useMemo(() => data?.teams ?? [], [data]);
  const enough = !!draw && teams.length >= draw.poolCount * 2;
  const preview = useMemo(
    () => (draw && enough ? buildDrawGeneration(teams, { pools: draw.poolCount, qualified: draw.qualifiedCount, consolation: draw.consolation }, { method, protectSeeds: protect, seed }) : null),
    [draw, teams, enough, method, protect, seed],
  );

  if (!data || !draw) {
    return (
      <Screen>
        <ScreenHeader fallback={{ pathname: '/tournoi/[id]/tableaux', params: { id } }} title={page('titleGenerated')} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }

  const generation = data.generation;
  const generated = generation.pools.length > 0;
  const isEditing = editing ?? !generated;
  const canEdit = canEditTournament(tournament.data?.myRole);
  const locked = generation.hasResults;
  const kindId = draw.kind;
  const byId = new Map(teams.map((t) => [t.id, t]));
  const saved: PoolView[] = generation.pools.map((p) => ({
    key: p.id,
    name: poolLabel(i18n, p.position),
    teams: p.teamIds.map((t) => byId.get(t)).filter((t): t is RankedTeam => !!t),
  }));
  const placed = new Set(generation.pools.flatMap((p) => p.teamIds));
  const missing = teams.filter((t) => !placed.has(t.id));
  const heads = method === 'serpentin' || protect;
  const poolMatches = preview ? poolMatchCount(preview.pools.map((p) => p.length)) : 0;
  const pools: PoolView[] = isEditing && preview ? preview.pools.map((p, i) => ({ key: String(i), name: poolName(i18n, i), teams: p })) : saved;
  const kind = draw.kind === 'team' ? '' : ` · ${drawKindLabel(i18n, draw.kind, 'short')}`;

  const act = async (fn: () => Promise<void>, success: string, after?: () => void) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
      after?.();
      await reload();
      setMessage({ tone: 'success', text: success });
    } catch (e) {
      setMessage({ tone: 'error', text: getDataErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const generate = () =>
    preview &&
    act(
      () => saveDrawGeneration(supabase, draw.id, preview.pools.map((p) => p.map((t) => t.id)), preview.matches),
      generated ? t('regenerated') : t('generated'),
      () => {
        setEditing(false);
        setConfirm(null);
      },
    );

  const pick = (team: RankedTeam, poolKey: string) => {
    if (!canEdit || locked || isEditing || busy) return;
    if (!selected || selected === team.id) return setSelected(selected ? null : team.id);
    const from = saved.find((p) => p.teams.some((t) => t.id === selected));
    if (from?.key === poolKey) return setSelected(team.id);
    const a = selected;
    setSelected(null);
    act(() => swapPoolTeams(supabase, a, team.id), t('swapped', { a: byId.get(a)?.displayName ?? i18n.t('core.team.unnamed'), b: team.displayName }));
  };

  return (
    <Screen>
      <ScreenHeader
        fallback={{ pathname: '/tournoi/[id]/tableau/[drawId]/equipes', params: { id, drawId } }}
        kicker={`${draw.name}${kind} · ${participantCount(i18n, draw.kind, draw.registeredTeams)} · ${page('poolCount', { count: draw.poolCount })}`}
        title={generated ? page('titleGenerated') : page('titleGenerate')}
      />

      {generated && !isEditing && (
        <>
          {locked ? (
            <InfoBox>{t('locked')}</InfoBox>
          ) : canEdit ? (
            <InfoBox>
              {selected ? t('selectedHint', { team: byId.get(selected)?.displayName ?? '' }) : t('swapHint')}
            </InfoBox>
          ) : null}
          {missing.length > 0 && (
            <InfoBox>
              {`${t('missingTitle', { kind: kindId, count: missing.length })} ${t('missingText', { list: missing.map((team) => team.displayName).join(', ') })}`}
            </InfoBox>
          )}
        </>
      )}

      {isEditing && canEdit && (
        <>
          <View role="radiogroup" aria-label={t('methodLabel')} style={styles.methods}>
            {POOL_METHODS.map((m) => {
              const on = method === m;
              return (
                <Pressable key={m} role="radio" aria-checked={on} onPress={() => setMethod(m)} style={[styles.method, on && styles.methodOn]}>
                  <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.dot} />}</View>
                  <View style={styles.flex}>
                    <Text style={styles.methodName}>{poolMethodLabel(i18n, m).name}</Text>
                    <Text style={styles.methodHint}>{poolMethodLabel(i18n, m).hint}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {method === 'random' && (
            <>
              <SwitchRow
                label={t('protectSeeds')}
                hint={t('protectSeedsHint', { count: draw.poolCount })}
                value={protect}
                onChange={setProtect}
              />
              <PillButton label={`↻ ${t('redraw')}`} variant="outline" onPress={() => setSeed(randomSeed())} />
            </>
          )}
        </>
      )}

      {isEditing && !enough ? (
        <View style={styles.card}>
          <Muted>{t('notEnough', { kind: kindId, needed: draw.poolCount * 2, pools: draw.poolCount, current: teams.length })}</Muted>
        </View>
      ) : (
        <>
          <H2 aside={isEditing ? (method === 'serpentin' ? t('serpentinHint') : t('randomHint')) : t('matchesGenerated', { count: generation.matches.length })}>
            {isEditing ? t('preview') : t('pools')}
          </H2>
          <View style={styles.grid}>
            {pools.map((pool) => {
              const w = poolWeight(pool.teams);
              return (
                <View key={pool.key} style={styles.pool}>
                  <View style={styles.poolHead}>
                    <Text style={styles.poolName}>{pool.name}</Text>
                    <Text style={styles.poolWeight}>{t('weight', { weight: `${formatNumber(i18n.locale, w.total)}${w.complete ? '' : '+'}` })}</Text>
                  </View>
                  {pool.teams.map((team) => {
                    const head = (isEditing ? heads : true) && team.ts <= draw.poolCount;
                    const on = selected === team.id;
                    return (
                      <Pressable
                        key={team.id}
                        role="button"
                        aria-pressed={on}
                        accessibilityLabel={t(on ? 'teamInPoolSelected' : 'teamInPool', { team: team.displayName, pool: pool.name })}
                        disabled={isEditing || !canEdit || locked}
                        onPress={() => pick(team, pool.key)}
                        style={[styles.team, on && styles.teamOn]}>
                        <View style={[styles.ts, head && styles.tsHead]}>
                          <Text style={[styles.tsText, head && styles.tsTextHead]}>{i18n.t('core.seedBadge', { rank: team.ts })}</Text>
                        </View>
                        <Text style={styles.teamName} numberOfLines={1}>
                          {shortTeamName(i18n, team)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              );
            })}
          </View>
        </>
      )}

      {message?.tone === 'error' ? <ErrorText message={message.text} /> : <SuccessText message={message?.text} />}

      {isEditing && canEdit && enough && (
        <>
          {generated && confirm !== 'regen' ? (
            <Button label={t('regenerate')} onPress={() => setConfirm('regen')} />
          ) : generated ? (
            <View style={styles.confirm}>
              <Text style={styles.body}>{t('regenerateConfirm', { count: generation.matches.length })}</Text>
              <View style={styles.row}>
                <PillButton label={busy ? common('busy') : t('regenerateYes')} onPress={generate} disabled={busy} />
                <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirm(null)} />
              </View>
            </View>
          ) : (
            <Button label={t('generate')} onPress={generate} loading={busy} />
          )}
          <Text style={styles.help}>{t('willCreate', { pool: poolMatches, knockout: preview ? preview.matches.length - poolMatches : 0 })}</Text>
          {generated && (
            <Text accessibilityRole="button" onPress={() => setEditing(false)} style={styles.cancel}>
              {t('keep')}
            </Text>
          )}
        </>
      )}

      {generated && !isEditing && (
        <>
          <Button
            label={t('viewMatches', { count: generation.matches.length })}
            onPress={() => router.push({ pathname: '/tournoi/[id]/tableau/[drawId]/matchs', params: { id, drawId } })}
          />
          {canEdit && !locked && (
            <Button
              label={t('regenerateEllipsis')}
              variant="outline"
              onPress={() => {
                setEditing(true);
                setSelected(null);
                setMessage(null);
              }}
            />
          )}
          {canEdit &&
            !locked &&
            (confirm === 'clear' ? (
              <View style={styles.confirm}>
                <Text style={styles.body}>{t('clearConfirm', { count: generation.matches.length })}</Text>
                <View style={styles.row}>
                  <PillButton
                    label={common('delete')}
                    onPress={() => act(() => clearDrawGeneration(supabase, draw.id), t('cleared'), () => { setConfirm(null); setEditing(true); })}
                    disabled={busy}
                  />
                  <PillButton label={common('cancel')} variant="outline" onPress={() => setConfirm(null)} />
                </View>
              </View>
            ) : (
              <Text accessibilityRole="button" onPress={() => setConfirm('clear')} style={styles.danger}>
                {t('clear')}
              </Text>
            ))}
        </>
      )}
    </Screen>
  );
}

const useStyles = createThemedStyles((c) => ({
  flex: { flex: 1 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  methods: { gap: 8 },
  method: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 18, borderWidth: 2, borderColor: 'transparent', backgroundColor: c.card },
  methodOn: { borderColor: c.accent },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: c.fieldBorder, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: c.accent },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: c.accent },
  methodName: { fontFamily: fontFamily.bodySemiBold, fontSize: 16, color: c.text },
  methodHint: { fontFamily: fontFamily.body, fontSize: 13, lineHeight: 18, color: c.textMuted },
  card: { padding: 16, borderRadius: 18, backgroundColor: c.card },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pool: { flexBasis: '47%', flexGrow: 1, minWidth: 0, padding: 12, borderRadius: 16, backgroundColor: c.card, gap: 6 },
  poolHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 },
  poolName: { fontFamily: fontFamily.display, fontSize: 17, color: c.text },
  poolWeight: { fontFamily: fontFamily.body, fontSize: 11, color: c.textMuted },
  team: { flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: -4, paddingHorizontal: 4, paddingVertical: 2, borderRadius: 8 },
  teamOn: { backgroundColor: c.glow, borderWidth: 2, borderColor: c.accent },
  ts: { minWidth: 34, paddingVertical: 2, borderRadius: 8, backgroundColor: c.background, alignItems: 'center' },
  tsHead: { backgroundColor: c.accent },
  tsText: { fontFamily: fontFamily.display, fontSize: 11, color: c.text },
  tsTextHead: { color: c.onAccent },
  teamName: { flex: 1, fontFamily: fontFamily.body, fontSize: 13, color: c.text },
  confirm: { gap: 10, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: c.danger, backgroundColor: c.card },
  body: { fontFamily: fontFamily.body, fontSize: 14, lineHeight: 20, color: c.text },
  help: { textAlign: 'center', fontFamily: fontFamily.body, fontSize: 12, lineHeight: 17, color: c.textMuted },
  cancel: { textAlign: 'center', fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.textMuted },
  danger: { fontFamily: fontFamily.bodySemiBold, fontSize: 14, color: c.danger },
}));
