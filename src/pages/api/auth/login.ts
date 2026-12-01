import type { APIRoute } from 'astro';
import { checkUserCredentials, buildSessionCookieHeader } from '../../../lib/auth';
import { logActivity } from '../../../lib/audit';

export const POST: APIRoute = async ({ request }) => {
  const url = new URL(request.url);
  const isApp = url.hostname === 'commandes.togolese.tg';
  const loginUrl = isApp ? '/login?error=1' : '/login?error=1';
  const ordersUrl = isApp ? '/admin/orders' : '/admin/orders';
  const formData = await request.formData();
  const username = formData.get('username')?.toString().trim() ?? '';
  const password = formData.get('password')?.toString() ?? '';

  const user = checkUserCredentials(username, password);

  if (!user) {
    logActivity({ action: 'auth.login_failed', entity_type: 'auth', performed_by: username });
    return new Response(null, {
      status: 303,
      headers: { Location: loginUrl },
    });
  }

  logActivity({ action: 'auth.login', entity_type: 'auth', performed_by: user.full_name ?? username });
  return new Response(null, {
    status: 303,
    headers: {
      Location: ordersUrl,
      'Set-Cookie': buildSessionCookieHeader(user.id),
    },
  });
};
