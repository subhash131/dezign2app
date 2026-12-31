import { Redis } from "@upstash/redis";
import { Realtime } from "@upstash/realtime";
import { z } from "zod";

const schema = {
  message: z.string(),
};

function createRealtime() {
  const redis = new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  });
  return new Realtime({
    redis,
    schema,
  });
}

let _realtime: ReturnType<typeof createRealtime> | undefined;

export function getRealtime() {
  if (!_realtime) {
    _realtime = createRealtime();
  }
  return _realtime;
}
