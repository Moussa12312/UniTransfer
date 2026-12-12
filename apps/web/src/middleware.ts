import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Garde de route cote serveur (Audit M9) :
 * Redirige immediatement vers /login toute requete sur /owner/* ou /operator/*
 * depourvue de cookie de session HttpOnly (evite le clignotement SSR).
 */
export function middleware(request: NextRequest) {
  const hasSessionCookie =
    request.cookies.has('ut_access_token') ||
    request.cookies.has('ut_refresh_token');

  if (!hasSessionCookie) {
    const loginUrl = new URL('/login', request.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/superadmin/:path*', '/owner/:path*', '/operator/:path*'],
};
