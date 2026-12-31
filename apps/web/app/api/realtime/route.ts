import { handle } from "@upstash/realtime";
import { getRealtime } from "@/lib/redis";
import type { NextRequest } from "next/server";

let _handler: ReturnType<typeof handle> | undefined;
function getHandler() {
  if (!_handler) {
    _handler = handle({ realtime: getRealtime() });
  }
  return _handler;
}

export function POST(req: NextRequest) {
  return getHandler()(req);
}

export function GET(req: NextRequest) {
  return getHandler()(req);
}
