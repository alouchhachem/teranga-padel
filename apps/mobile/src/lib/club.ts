import AsyncStorage from '@react-native-async-storage/async-storage';
import { getMyClubs, type MyClub } from '@tournois/supabase';
import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';

/**
 * Espace club : un compte membre d'un club arrive sur « Mes tournois » du club. Il peut repasser à l'espace
 * joueur (préférence gardée sur l'appareil, par compte) et revenir à l'espace club depuis son profil.
 */
export type Space = 'club' | 'player';

const spaceKey = (userId: string) => `teranga-padel-space:${userId}`;
const clubKey = (userId: string) => `teranga-padel-club:${userId}`;

// Valeurs déjà lues : pas d'attente au retour sur l'écran.
const memory = new Map<string, string | null>();

async function read(key: string) {
  if (memory.has(key)) return memory.get(key) ?? null;
  const value = await AsyncStorage.getItem(key).catch(() => null);
  memory.set(key, value);
  return value;
}

async function write(key: string, value: string) {
  memory.set(key, value);
  await AsyncStorage.setItem(key, value).catch(() => undefined);
}

/** Espace choisi sur cet appareil (null tant qu'il n'est pas lu). Par défaut : l'espace club. */
export function useSpacePreference() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const [space, setSpace] = useState<Space | null>(() => {
    if (!userId || !memory.has(spaceKey(userId))) return null;
    return memory.get(spaceKey(userId)) === 'player' ? 'player' : 'club';
  });
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    read(spaceKey(userId)).then((v) => alive && setSpace(v === 'player' ? 'player' : 'club'));
    return () => {
      alive = false;
    };
  }, [userId]);
  const choose = useCallback(
    async (next: Space) => {
      setSpace(next);
      if (userId) await write(spaceKey(userId), next);
    },
    [userId],
  );
  return { space, choose };
}

/** Clubs du compte connecté et club actif (le dernier choisi, sinon le premier). */
export function useMyClubs() {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const { data, error, loading, reload } = useData(`mes-clubs:${userId ?? ''}`, () =>
    userId ? getMyClubs(supabase) : Promise.resolve([] as MyClub[]),
  );
  const [activeId, setActiveId] = useState<string | null>(() => (userId ? (memory.get(clubKey(userId)) ?? null) : null));
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    read(clubKey(userId)).then((v) => alive && setActiveId(v));
    return () => {
      alive = false;
    };
  }, [userId]);
  const clubs = data ?? [];
  const club = clubs.find((c) => c.id === activeId) ?? clubs[0] ?? null;
  const selectClub = useCallback(
    async (id: string) => {
      setActiveId(id);
      if (userId) await write(clubKey(userId), id);
    },
    [userId],
  );
  return { clubs, club, loading, error, reload, selectClub };
}
