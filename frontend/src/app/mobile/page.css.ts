import { appStyle } from "@/style/utils";

export const scrollArea = appStyle({
  overflowY: "auto",
  wordBreak: "keep-all",
});

export const address = appStyle({
  overflowWrap: "anywhere",
  // 일부만 눌러도 주소 전체가 선택되어 복사하기 쉽다.
  WebkitUserSelect: "all",
  userSelect: "all",
});
