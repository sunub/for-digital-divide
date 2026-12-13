import type { StateCreator } from "zustand";
import type { AmountState, TransferStore } from "../types";

export const initialAmountState: AmountState = {
  transferAmount: "",
  isAmountConfirmed: false,
};

export const createAmountSlice: StateCreator<
  TransferStore,
  [["zustand/persist", unknown]],
  [],
  AmountState & Pick<TransferStore, "setAmount" | "confirmAmount">
> = (set) => ({
  ...initialAmountState,
  // 금액이 바뀌면 이전 확정은 무효가 된다.
  setAmount: (amount) =>
    set({ transferAmount: amount, isAmountConfirmed: false }),
  confirmAmount: () => set({ isAmountConfirmed: true }),
});
