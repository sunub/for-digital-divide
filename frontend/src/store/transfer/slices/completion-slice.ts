import type { StateCreator } from "zustand";
import type { CompletionState, TransferStore } from "../types";

export const initialCompletionState: CompletionState = {
  isTransferCompleted: false,
};

export const createCompletionSlice: StateCreator<
  TransferStore,
  [["zustand/persist", unknown]],
  [],
  CompletionState & Pick<TransferStore, "completeTransfer">
> = (set) => ({
  ...initialCompletionState,
  completeTransfer: () => set({ isTransferCompleted: true }),
});
