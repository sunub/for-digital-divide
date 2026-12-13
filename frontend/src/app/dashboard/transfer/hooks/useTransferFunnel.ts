"use client";

import { useMemo } from "react";
import type { FunnelResult, StepConfig } from "@/shared/hooks/useFunnel/types";
import { useFunnel } from "@/shared/hooks/useFunnel/useFunnel";
import { useTransferStore } from "@/store/transfer/transfer-store";
import { TRANSFER_STEPS, type TransferFunnelState } from "../funnelConfig";

const NO_STEPS: StepConfig<TransferFunnelState>[] = [];

/**
 * 이체 스토어 상태로 단계 접근 조건을 계산해 퍼널에 연결한다.
 * 마운트 전(스토어 복원 전)이거나 출금 계좌가 없을 때는 단계를 비워
 * 퍼널이 URL 을 건드리지 않게 한다. 출금 계좌가 없는 경우의 대시보드
 * 이동은 TransferContentContainer 가 맡는다.
 */
export function useTransferFunnel(
  isMounted: boolean,
): FunnelResult<TransferFunnelState> {
  const hasSourceAccount = useTransferStore(
    (state) => state.sourceAccount !== null,
  );
  const hasRecipient = useTransferStore(
    (state) =>
      state.recipientName !== "" && state.recipientAccountNumber !== "",
  );
  const isAmountConfirmed = useTransferStore(
    (state) => state.isAmountConfirmed,
  );
  const isTransferCompleted = useTransferStore(
    (state) => state.isTransferCompleted,
  );

  const funnelState = useMemo<TransferFunnelState>(
    () => ({ hasRecipient, isAmountConfirmed, isTransferCompleted }),
    [hasRecipient, isAmountConfirmed, isTransferCompleted],
  );

  return useFunnel(
    isMounted && hasSourceAccount ? TRANSFER_STEPS : NO_STEPS,
    funnelState,
  );
}
