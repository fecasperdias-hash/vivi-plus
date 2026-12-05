import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform } from 'react-native';
import {
  endConnection, fetchProducts, finishTransaction, getAvailablePurchases, initConnection, isUserCancelledError,
  purchaseErrorListener, purchaseUpdatedListener, requestPurchase, type Purchase,
} from 'expo-iap';
import { ApiError, errorMessage, get, post } from '@/api/client';
import { useAuth } from '@/store/auth';

/**
 * Compras de moedas e VIP pelo Google Play Billing (obrigatório para bens digitais na Play Store).
 * Ligado só no build da loja (`EXPO_PUBLIC_PAYMENTS=play`, perfil "production"); o APK de teste usa o Stripe.
 */
export const PLAY_BILLING = Platform.OS === 'android' && process.env.EXPO_PUBLIC_PAYMENTS === 'play';

/** Os ids dos produtos no Play Console são os mesmos ids de pacote do servidor. */
export const PRODUCT_IDS = ['coins_400', 'coins_750', 'coins_1500', 'coins_3000', 'vip_week', 'vip_month', 'vip_quarter'];

export interface PlayBilling {
  /** Preço já formatado pelo Google na moeda do usuário, por produto. */
  prices: Record<string, string>;
  ready: boolean;
  busy: boolean;
  buy(productId: string): Promise<void>;
}

const inert: PlayBilling = { prices: {}, ready: false, busy: false, buy: async () => {} };

export function usePlayBilling(): PlayBilling {
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const handled = useRef(new Set<string>());

  /** Confirma no servidor e só então consome. Se algo falhar, o item fica pendente e é retomado na próxima abertura. */
  const settle = useCallback(async (purchase: Purchase) => {
    const token = purchase.purchaseToken;
    if (!token || !PRODUCT_IDS.includes(purchase.productId) || handled.current.has(token)) return;
    handled.current.add(token);
    try {
      const r = await post<{ ok?: boolean; status?: string }>('/v1/shop/google/verify', { productId: purchase.productId, purchaseToken: token });
      if (r.status === 'pending') {
        handled.current.delete(token); // tenta de novo quando o pagamento confirmar
        Alert.alert('Pagamento pendente', 'Assim que o Google confirmar o pagamento, suas moedas chegam automaticamente.');
        return;
      }
      await finishTransaction({ purchase, isConsumable: true });
      await useAuth.getState().refreshMe();
      Alert.alert('Compra concluída', 'Seu saldo foi atualizado.');
    } catch (e) {
      handled.current.delete(token);
      // Falha de rede/consumo: não finalizamos, então a compra é retomada na próxima abertura (Google reembolsa após 3 dias se nunca for confirmada).
      if (!(e instanceof ApiError) || e.status >= 500) Alert.alert('Compra em análise', 'Não conseguimos confirmar agora. Vamos tentar de novo automaticamente.');
      else Alert.alert('Compra', errorMessage(e));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!PLAY_BILLING) return;
    let alive = true;
    const subs: { remove: () => void }[] = [];
    (async () => {
      await initConnection();
      subs.push(purchaseUpdatedListener((p) => { void settle(p); }));
      subs.push(purchaseErrorListener((err) => {
        setBusy(false);
        if (!isUserCancelledError(err)) Alert.alert('Compra', err.message);
      }));
      const products = await fetchProducts({ skus: PRODUCT_IDS, type: 'in-app' });
      if (alive) {
        setPrices(Object.fromEntries((products ?? []).map((p) => [p.id, p.displayPrice])));
        setReady(true);
      }
      // Retoma compras que ficaram sem confirmar (app fechado no meio, sem rede, etc.).
      for (const p of await getAvailablePurchases()) await settle(p);
    })().catch((e) => { console.warn('play billing', e); });
    return () => { alive = false; subs.forEach((s) => s.remove()); void endConnection(); };
  }, [settle]);

  const buy = useCallback(async (productId: string) => {
    setBusy(true);
    try {
      const { accountId, enabled } = await get<{ accountId: string; enabled: boolean }>('/v1/shop/google/account');
      if (!enabled) throw new ApiError(503, 'play_billing_not_configured', 'Compras indisponíveis no momento.');
      await requestPurchase({ type: 'in-app', request: { google: { skus: [productId], obfuscatedAccountId: accountId } } });
      // O resultado chega por `purchaseUpdatedListener`; `busy` termina em `settle` ou no listener de erro.
    } catch (e) {
      setBusy(false);
      if (!isUserCancelledError(e as never)) Alert.alert('Compra', errorMessage(e));
    }
  }, []);

  return PLAY_BILLING ? { prices, ready, busy, buy } : inert;
}
