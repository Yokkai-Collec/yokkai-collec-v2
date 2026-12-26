import { getRequestConfig } from "next-intl/server";
import { getLocalePreference } from "./server";

export default getRequestConfig(async () => {
  const { locale } = await getLocalePreference();
  return {
    locale,
    messages: {
      ...(await import(`../messages/${locale}.json`)).default,
      mysteryV2: (await import(`../messages/mystery-v2/${locale}.json`)).default
    },
    timeZone: "UTC"
  };
});
