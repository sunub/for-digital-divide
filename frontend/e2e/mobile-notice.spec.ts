import {
  devices,
  expect,
  type Locator,
  type Page,
  type Response,
  test,
} from "@playwright/test";
import { scanAccessibility } from "./support/checkpoint";

/**
 * 휴대폰으로 연습 화면을 연 방문자 검증.
 * - 404 대신 PC 에서 열어 달라는 안내와 입력할 주소가 보이는가
 * - 주소가 그대로 남아, 그 링크를 PC 로 보내면 원래 화면을 열 수 있는가
 */

const PHONES: readonly string[] = ["iPhone 15", "Pixel 7"];

/** 미들웨어가 휴대폰 접속을 안내 화면으로 돌리는 주소 */
const PRACTICE_PATHS: readonly string[] = [
  "/onboarding",
  "/dashboard",
  "/dashboard/transfer",
  "/sign-up/register-user",
];

function noticeHeading(page: Page): Locator {
  return page.getByRole("heading", { level: 1, name: "PC에서 열어 주세요" });
}

for (const phone of PHONES) {
  // 화면 크기와 User-Agent 만 휴대폰을 따르고, 브라우저는 다른 테스트와 같은 Chromium 을 쓴다.
  const { defaultBrowserType: _, ...device } = devices[phone];

  test.describe(phone, () => {
    test.use(device);

    for (const path of PRACTICE_PATHS) {
      test(`${path} 주소를 열면 PC 안내가 보이고 주소는 그대로다`, async ({
        page,
      }: {
        page: Page;
      }) => {
        const response: Response | null = await page.goto(path);

        expect(response?.status()).toBe(200);
        await expect(noticeHeading(page)).toBeVisible();
        await expect(page).toHaveURL(path);
      });
    }

    test("소개 화면에서 눌러 들어가도 PC 안내가 보인다", async ({
      page,
    }: {
      page: Page;
    }) => {
      await page.goto("/intro");
      await page.getByRole("link", { name: "인증서 발급하기" }).tap();

      await expect(noticeHeading(page)).toBeVisible();
      await expect(page).toHaveURL("/onboarding");
    });

    test("PC 에 입력할 주소가 보이고 접근성 위반이 없다", async ({
      page,
    }: {
      page: Page;
    }) => {
      await page.goto("/onboarding");

      const address: string = new URL(page.url()).host;
      await expect(page.getByText(address, { exact: true })).toBeInViewport({
        ratio: 1,
      });
      expect((await scanAccessibility(page)).violations).toEqual([]);
    });
  });
}
