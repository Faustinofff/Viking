import { NextResponse } from "next/server";

export function gymJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, max-age=0, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    },
  });
}

export function gymError(message: string, status = 400) {
  return gymJson({ error: message }, status);
}
