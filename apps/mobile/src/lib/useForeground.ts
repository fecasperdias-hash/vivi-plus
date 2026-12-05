import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

/** Chama `cb` toda vez que o app volta para o primeiro plano (ex.: depois de pagar no navegador). */
export function useOnForeground(cb: () => void) {
  const ref = useRef(cb);
  ref.current = cb;
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') ref.current(); });
    return () => sub.remove();
  }, []);
}
