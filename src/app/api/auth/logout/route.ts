import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { apiSuccess } from "@/lib/http";

export async function POST() {
  const response = apiSuccess({ loggedOut: true }, 200);
  response.cookies.delete(SESSION_COOKIE_NAME);
  return response;
}
