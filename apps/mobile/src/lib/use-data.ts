import { getDataErrorMessage } from '@tournois/supabase';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

/**
 * Charge des données à l'affichage de l'écran, et les recharge à chaque retour sur l'écran
 * (après une création ou une modification dans un écran suivant). Erreurs traduites en français.
 */
export function useData<T>(key: string, load: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; loading: boolean }>({
    key,
    data: null,
    error: null,
    loading: true,
  });
  const loadRef = useRef(load);
  loadRef.current = load;
  const request = useRef(0);

  const reload = useCallback(async () => {
    const id = ++request.current;
    setState((s) => ({ ...s, key, loading: s.key !== key || s.data === null, error: null }));
    try {
      const data = await loadRef.current();
      if (id === request.current) setState({ key, data, error: null, loading: false });
    } catch (error) {
      if (id === request.current) setState((s) => ({ ...s, key, error: getDataErrorMessage(error), loading: false }));
    }
  }, [key]);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [reload]),
  );

  const current = state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: !current || state.loading,
    reload,
  };
}
