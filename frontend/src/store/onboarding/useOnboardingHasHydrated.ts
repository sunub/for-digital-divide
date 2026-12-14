import { useSyncExternalStore } from "react";
import { useOnboardingStore } from "./onboarding-store";

function subscribe(onStoreChange: () => void): () => void {
  // 스토리지를 사용할 수 없는 환경(SSR 등)에서는 persist API가 부착되지 않는다.
  const persistApi = useOnboardingStore.persist;
  if (!persistApi) {
    return () => {};
  }

  const unsubscribeHydrate = persistApi.onHydrate(onStoreChange);
  const unsubscribeFinishHydration =
    persistApi.onFinishHydration(onStoreChange);

  return () => {
    unsubscribeHydrate();
    unsubscribeFinishHydration();
  };
}

function getSnapshot(): boolean {
  return useOnboardingStore.persist?.hasHydrated() ?? false;
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * 온보딩 스토어가 sessionStorage로부터 복원을 마쳤는지 여부를 반환합니다.
 * 서버 렌더와 하이드레이션 렌더에서는 항상 false이며,
 * 복원이 끝난 뒤의 렌더부터 true가 됩니다.
 */
export function useOnboardingHasHydrated(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
