import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';

function buildPageCsp(nonce: string): string {
  const isDev = process.env.NODE_ENV === 'development';
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  let supabaseOrigin = '';
  try {
    if (supabaseUrl) {
      supabaseOrigin = new URL(supabaseUrl).origin;
    }
  } catch {
    supabaseOrigin = '';
  }

  return [
    "default-src 'self'",
    isDev
      ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
      : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    `connect-src 'self' ${supabaseOrigin} ${supabaseOrigin ? supabaseOrigin.replace('https://', 'wss://') : ''}`.trim(),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Fetch Metadata + Origin isolation on non-webhook API calls
  if (pathname.startsWith('/api/') && !pathname.startsWith('/api/relay/')) {
    const fetchSite = request.headers.get('sec-fetch-site');
    if (
      fetchSite &&
      !['same-origin', 'same-site', 'none'].includes(fetchSite)
    ) {
      return NextResponse.json(
        { error: 'Cross-site API requests are forbidden.' },
        { status: 403 }
      );
    }

    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
      const origin = request.headers.get('origin');
      const expectedHost =
        request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() ||
        request.headers.get('host');
      if (origin && expectedHost) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== expectedHost) {
            return NextResponse.json(
              { error: 'Origin mismatch.' },
              { status: 403 }
            );
          }
        } catch {
          return NextResponse.json(
            { error: 'Invalid Origin header.' },
            { status: 403 }
          );
        }
      }
    }
  }

  const requestHeaders = new Headers(request.headers);
  const isApiRoute = pathname.startsWith('/api/');
  const isPrefetch =
    request.headers.has('next-router-prefetch') ||
    request.headers.get('purpose') === 'prefetch';

  let cspHeaderValue: string | null = null;
  if (!isApiRoute && !isPrefetch) {
    const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
    cspHeaderValue = buildPageCsp(nonce);
    requestHeaders.set('x-nonce', nonce);
    requestHeaders.set('Content-Security-Policy', cspHeaderValue);
  }

  let response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const isProtectedPage =
    pathname.startsWith('/admin') ||
    pathname.startsWith('/app') ||
    pathname.startsWith('/portal') ||
    pathname.startsWith('/account');
  const hasSupabaseCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-'));

  if (isProtectedPage && !hasSupabaseCookie) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  if (supabaseUrl && supabaseAnonKey && !isApiRoute && !isPrefetch && hasSupabaseCookie) {
    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({
            request: {
              headers: requestHeaders,
            },
          });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    });

    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
    const hasSession = !claimsError && Boolean(claimsData?.claims?.sub);

    if (isProtectedPage && !hasSession) {
      const loginUrl = new URL('/login', request.url);
      return NextResponse.redirect(loginUrl);
    }
  }

  if (cspHeaderValue) {
    response.headers.set('Content-Security-Policy', cspHeaderValue);
  } else if (isApiRoute && !pathname.startsWith('/api/attachments/')) {
    response.headers.set(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'"
    );
  }

  response.headers.set('Vary', 'Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site');
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|webp|ico|css|js)$).*)',
  ],
};
