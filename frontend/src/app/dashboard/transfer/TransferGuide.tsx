"use client";

import { Flex } from "@internal/design-system/primitives";
import { useIsMounted } from "@/shared/hooks/useIsMounted";
import * as styles from "../../onboarding/OnboardingGuide/PhoneVerificationGuide.css";
import { useTransferFunnel } from "./hooks/useTransferFunnel";
import { TRANSFER_GUIDE_CONTENT } from "./TransferGuideParts/guideContentData";
import { TransferGuideContent } from "./TransferGuideParts/TransferGuideContent";

interface TransferGuideProps {
  step?: string;
}

export function TransferGuide({ step }: TransferGuideProps) {
  const isMounted = useIsMounted();
  const funnel = useTransferFunnel(isMounted);
  const currentStep = isMounted ? funnel.currentStepId : step;
  const content = currentStep ? TRANSFER_GUIDE_CONTENT[currentStep] : undefined;

  if (!content) {
    return null;
  }

  return (
    <Flex
      as="aside"
      aria-label="단계 안내"
      tabIndex={0}
      direction="column"
      className={styles.panelContainer}
    >
      <TransferGuideContent content={content} />
    </Flex>
  );
}
