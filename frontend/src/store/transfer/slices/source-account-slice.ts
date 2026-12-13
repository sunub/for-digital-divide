import type { StateCreator } from "zustand";
import type { SourceAccountState, TransferStore } from "../types";

export const initialSourceAccountState: SourceAccountState = {
  sourceAccount: null,
};

export const createSourceAccountSlice: StateCreator<
  TransferStore,
  [["zustand/persist", unknown]],
  [],
  SourceAccountState & Pick<TransferStore, "setSourceAccount">
> = (set) => ({
  ...initialSourceAccountState,
  // 출금 계좌 선택은 새 이체의 시작이므로 이전 이체의 완료 상태를 해제한다.
  setSourceAccount: (accountNumber, accountType) =>
    set({
      sourceAccount: {
        accountNumber,
        accountType,
      },
      isTransferCompleted: false,
    }),
});
