import type { RecipientAccountDTO } from "@/shared/mocks/accounts";

export interface RecipientState {
  recipientName: string;
  recipientBank: string;
  recipientAccountNumber: string;
  selectedRecipientAccount: RecipientAccountDTO | null;
}

export interface AmountState {
  transferAmount: string;
  /** 금액 입력 단계에서 "완료"를 눌러 현재 금액을 확정했는지 여부 */
  isAmountConfirmed: boolean;
}

export interface CompletionState {
  /** 이체 실행이 성공적으로 끝났는지 여부 */
  isTransferCompleted: boolean;
}

export interface MemoState {
  memoToRecipient: string;
  memoToMe: string;
}

export interface SourceAccountState {
  sourceAccount: {
    accountNumber: number;
    accountType: string;
  } | null;
}

export interface TransferState
  extends RecipientState,
    AmountState,
    MemoState,
    SourceAccountState,
    CompletionState {}

export interface TransferActions {
  setSourceAccount: (accountNumber: number, accountType: string) => void;
  setRecipient: (name: string, bank: string, accountNumber: string) => void;
  setRecipientFromMock: (account: RecipientAccountDTO) => void;
  setAmount: (amount: string) => void;
  confirmAmount: () => void;
  completeTransfer: () => void;
  setMemos: (toRecipient: string, toMe: string) => void;
  resetTransfer: () => void;
}

export type TransferStore = TransferState & TransferActions;
