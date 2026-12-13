import type { StepConfig } from "@/shared/hooks/useFunnel/types";

export interface TransferFunnelState {
  /** 받는 사람(이름·계좌번호)이 정해졌는지 여부 */
  hasRecipient: boolean;
  isAmountConfirmed: boolean;
  isTransferCompleted: boolean;
}

/**
 * 각 단계는 앞 단계의 입력이 끝났을 때만 활성화된다.
 * 이체가 완료된 뒤에는 success 만 남겨, 뒤로 가기로 PIN 단계에 돌아가
 * 같은 이체를 다시 실행하는 것을 막는다.
 */
export const TRANSFER_STEPS: StepConfig<TransferFunnelState>[] = [
  {
    id: "recipient-selection",
    shouldRender: (state) => !state.isTransferCompleted,
  },
  {
    id: "recipient-input",
    shouldRender: (state) => !state.isTransferCompleted,
  },
  {
    id: "amount-input",
    shouldRender: (state) => !state.isTransferCompleted && state.hasRecipient,
  },
  {
    id: "summary",
    shouldRender: (state) =>
      !state.isTransferCompleted &&
      state.hasRecipient &&
      state.isAmountConfirmed,
  },
  {
    id: "confirm-pin",
    shouldRender: (state) =>
      !state.isTransferCompleted &&
      state.hasRecipient &&
      state.isAmountConfirmed,
  },
  {
    id: "success",
    shouldRender: (state) => state.isTransferCompleted,
  },
];
