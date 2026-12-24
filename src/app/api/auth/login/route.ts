import { NextRequest } from "next/server";
import { LoginRequestSchema } from "@twiggy/shared";
import { SESSION_COOKIE_NAME } from "@/lib/auth";
import { loginUser } from "@/lib/commerce-service";
import { handleRouteError } from "@/lib/errors";
import { apiSuccess } from "@/lib/http";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = LoginRequestSchema.parse(body);
    const result = await loginUser(parsed);

    const response = apiSuccess(result, 200);
    response.cookies.set(SESSION_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
