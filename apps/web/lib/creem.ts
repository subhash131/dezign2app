import { createCreem } from "creem_io";

const apiKey = process.env.CREEM_API_KEY || "";
const testModeEnv = process.env.TEST_MODE ?? process.env.CREEM_TEST_MODE;
const testMode =
  testModeEnv !== undefined
    ? testModeEnv.toLowerCase() === "true"
    : apiKey.startsWith("creem_test_");

export const creem = createCreem({
  apiKey,
  testMode,
});
