import { Text } from "@internal/design-system/components";
import { Flex } from "@internal/design-system/primitives";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { MdComputer } from "react-icons/md";
import * as guideStyles from "../onboarding/OnboardingGuide/PhoneVerificationGuide.css";
import * as styles from "./page.css";

export const metadata: Metadata = { title: "PC에서 열어 주세요" };

// 휴대폰·태블릿에서 연습 화면을 열면 미들웨어가 주소는 그대로 둔 채 이 화면을 보여 준다.
export default async function MobileNoticePage() {
  const host: string | null = (await headers()).get("host");

  return (
    <Flex
      as="main"
      tabIndex={0}
      direction="column"
      width="full"
      height="full"
      className={styles.scrollArea}
    >
      <Flex
        direction="column"
        alignItems="center"
        gap={6}
        p={6}
        m="auto"
        textAlign="center"
      >
        <div className={guideStyles.badge}>
          <MdComputer size={18} />
          <span>모바일 뱅킹 연습</span>
        </div>
        <Text as="h1" variant="hero" color="text">
          PC에서 열어 주세요
        </Text>
        <p className={guideStyles.description}>
          왼쪽의 설명을 읽으면서 오른쪽의 휴대폰 모양 화면을 눌러 보는
          연습입니다. 둘을 나란히 보려면 넓은 PC 화면이 필요합니다.
        </p>
        <Flex
          direction="column"
          gap={2}
          p={4}
          width="full"
          bg="white"
          borderRadius="md"
        >
          <Text color="descriptionText">PC 주소창에 입력할 주소</Text>
          <Text
            as="strong"
            variant="bodyStrong"
            color="accentText"
            className={styles.address}
          >
            {host}
          </Text>
        </Flex>
      </Flex>
    </Flex>
  );
}
