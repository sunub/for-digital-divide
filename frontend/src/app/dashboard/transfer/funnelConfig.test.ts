import { describe, expect, it } from "vitest";
import { TRANSFER_STEPS, type TransferFunnelState } from "./funnelConfig";

function activeStepIds(state: TransferFunnelState): string[] {
  return TRANSFER_STEPS.filter(
    (step) => !step.shouldRender || step.shouldRender(state),
  ).map((step) => step.id);
}

describe("TRANSFER_STEPS", () => {
  it("opens only the recipient steps before a recipient is chosen", () => {
    expect(
      activeStepIds({
        hasRecipient: false,
        isAmountConfirmed: false,
        isTransferCompleted: false,
      }),
    ).toEqual(["recipient-selection", "recipient-input"]);
  });

  it("opens the amount step once a recipient is chosen", () => {
    expect(
      activeStepIds({
        hasRecipient: true,
        isAmountConfirmed: false,
        isTransferCompleted: false,
      }),
    ).toEqual(["recipient-selection", "recipient-input", "amount-input"]);
  });

  it("keeps summary and pin closed when the amount is confirmed without a recipient", () => {
    expect(
      activeStepIds({
        hasRecipient: false,
        isAmountConfirmed: true,
        isTransferCompleted: false,
      }),
    ).toEqual(["recipient-selection", "recipient-input"]);
  });

  it("opens summary and pin once the amount is confirmed", () => {
    expect(
      activeStepIds({
        hasRecipient: true,
        isAmountConfirmed: true,
        isTransferCompleted: false,
      }),
    ).toEqual([
      "recipient-selection",
      "recipient-input",
      "amount-input",
      "summary",
      "confirm-pin",
    ]);
  });

  it("leaves only success after the transfer completes", () => {
    expect(
      activeStepIds({
        hasRecipient: true,
        isAmountConfirmed: true,
        isTransferCompleted: true,
      }),
    ).toEqual(["success"]);
  });
});
